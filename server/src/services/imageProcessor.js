const fs = require('fs');
const os = require('os');
const path = require('path');
const { createWorker } = require('tesseract.js');

const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png'];
const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const OCR_TIMEOUT_MS = 30000;
const MIN_READABLE_TEXT_LENGTH = 10;

let customOcrRunner = null;

function _setOcrRunnerForTests(runner) {
  customOcrRunner = typeof runner === 'function' ? runner : null;
}

function isImageExtension(ext) {
  return ALLOWED_IMAGE_EXTENSIONS.includes(String(ext || '').toLowerCase());
}

function isImageMime(mimeType) {
  return ALLOWED_IMAGE_MIMES.includes(String(mimeType || '').toLowerCase());
}

function isImageFile(ext, mimeType) {
  return isImageExtension(ext) || String(mimeType || '').toLowerCase().startsWith('image/');
}

/**
 * Validates PNG and JPEG magic bytes so corrupted or non-image files cannot pass by extension alone.
 */
async function validateImageSignature(filePath, ext) {
  const normalizedExt = String(ext || '').toLowerCase();
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    if (!stat || stat.size < 12) {
      return { valid: false, reason: 'Image file is empty or too small to be valid.' };
    }
    if (stat.size > MAX_IMAGE_BYTES) {
      return { valid: false, reason: 'Image file exceeds the 5 MB size limit.' };
    }

    const header = Buffer.alloc(12);
    await handle.read(header, 0, 12, 0);

    const isPng =
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a;

    const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;

    if (normalizedExt === '.png' && !isPng) {
      return { valid: false, reason: 'File does not have a valid PNG image signature.' };
    }
    if ((normalizedExt === '.jpg' || normalizedExt === '.jpeg') && !isJpeg) {
      return { valid: false, reason: 'File does not have a valid JPEG image signature.' };
    }
    if (!isPng && !isJpeg) {
      return { valid: false, reason: 'Unsupported or corrupted image file header.' };
    }

    return { valid: true };
  } finally {
    await handle.close();
  }
}

async function runTesseractOcr(filePath) {
  if (customOcrRunner) {
    return customOcrRunner(filePath);
  }

  const cachePath = path.join(os.tmpdir(), 'skilltwin-tessdata');
  if (!fs.existsSync(cachePath)) {
    fs.mkdirSync(cachePath, { recursive: true });
  }

  let worker = null;
  let workerError = null;
  let timer = null;

  try {
    const ocrPromise = (async () => {
      worker = await createWorker('eng', 1, {
        cachePath,
        logger: () => {},
        errorHandler: (err) => {
          workerError = err instanceof Error ? err : new Error(String(err || 'OCR worker error'));
        }
      });

      const result = await worker.recognize(filePath);
      if (workerError) {
        throw workerError;
      }
      return result?.data?.text || '';
    })();

    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('OCR processing timed out.'));
      }, OCR_TIMEOUT_MS);
    });

    return await Promise.race([ocrPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    if (worker) {
      try {
        await worker.terminate();
      } catch (_) {
        // Ignore worker termination errors during cleanup
      }
    }
  }
}

/**
 * Extracts readable text from a JPG, JPEG, or PNG image using Tesseract.js OCR.
 * Responsible strictly for image-to-text conversion; never performs skill matching.
 */
async function extractTextFromImage(filePath, mimeType = '', extension = '') {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { status: 'failed', text: '', message: 'Image file not found on disk.' };
    }

    const ext = (extension || path.extname(filePath)).toLowerCase();
    if (!isImageExtension(ext)) {
      return {
        status: 'unsupported',
        text: '',
        message: `Unsupported image format '${ext || 'unknown'}'. Supported image formats: JPG, JPEG, PNG.`
      };
    }

    if (mimeType && !isImageMime(mimeType)) {
      return {
        status: 'unsupported',
        text: '',
        message: 'Invalid image MIME type. Only JPG, JPEG, and PNG images are supported.'
      };
    }

    const sigCheck = await validateImageSignature(filePath, ext);
    if (!sigCheck.valid) {
      return {
        status: 'failed',
        text: '',
        message: 'Unreadable or corrupted image file. Please upload a valid JPG, JPEG, or PNG image.'
      };
    }

    const rawText = await runTesseractOcr(filePath);
    const text = String(rawText || '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    if (text.length < MIN_READABLE_TEXT_LENGTH) {
      return {
        status: 'failed',
        text,
        message: 'No readable text could be extracted from this image via OCR.'
      };
    }

    return { status: 'processed', text, message: null };
  } catch (err) {
    console.warn('[OCR] Image text extraction failed:', err?.message || err);
    return {
      status: 'failed',
      text: '',
      message: 'Could not extract readable text from this image. Please try a clearer JPG, JPEG, or PNG image.'
    };
  }
}

module.exports = {
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_MIMES,
  MAX_IMAGE_BYTES,
  isImageExtension,
  isImageMime,
  isImageFile,
  validateImageSignature,
  extractTextFromImage,
  _setOcrRunnerForTests
};
