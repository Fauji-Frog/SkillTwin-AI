const mongoose = require('mongoose');
const EvidenceChunk = require('../models/EvidenceChunk');
const { readDb, writeDb } = require('./store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

const DEFAULT_EMBED_MODEL = 'Xenova/all-MiniLM-L6-v2';

// Cache per modelName so singleton loads once and switching EMBED_MODEL cleanly loads new model
const extractorPromises = new Map();
let customPipelineLoader = null;

function getEmbedModel() {
  const configured = String(process.env.EMBED_MODEL || DEFAULT_EMBED_MODEL).trim();
  return configured || DEFAULT_EMBED_MODEL;
}

function _setPipelineLoaderForTests(loaderFn) {
  customPipelineLoader = typeof loaderFn === 'function' ? loaderFn : null;
  extractorPromises.clear();
}

function resetExtractorCache() {
  extractorPromises.clear();
}

/**
 * Lazily loads and caches the embedding feature-extraction pipeline once per model name.
 * Returns null (and logs a warning) if loading fails so callers can safely fall back.
 */
async function getExtractor() {
  const modelName = getEmbedModel();
  if (extractorPromises.has(modelName)) {
    return extractorPromises.get(modelName);
  }

  const loadPromise = (async () => {
    try {
      if (customPipelineLoader) {
        return await customPipelineLoader('feature-extraction', modelName);
      }
      const { pipeline } = await import('@huggingface/transformers');
      return await pipeline('feature-extraction', modelName);
    } catch (err) {
      console.warn(`[RAG] Warning: Failed to load embedding model "${modelName}": ${err.message}`);
      extractorPromises.delete(modelName);
      return null;
    }
  })();

  extractorPromises.set(modelName, loadPromise);
  return loadPromise;
}

/**
 * Non-blocking warm-up called at server startup. Never throws or blocks server boot.
 */
function warmUp() {
  getExtractor().catch((err) => {
    console.warn(`[RAG] Warm-up warning: ${err.message}`);
  });
}

/**
 * Splits text into word-bounded chunks of 250-350 words (default 300) with 50-word overlap.
 * Never cuts mid-word and skips chunks shorter than minWords (default 20 words).
 */
function chunkTextWords(text, { targetWords = 300, overlapWords = 50, minWords = 20 } = {}) {
  if (!text || typeof text !== 'string') return [];
  const words = text.replace(/\s+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length < minWords) return [];

  const safeTarget = Math.max(minWords, Number(targetWords) || 300);
  const safeOverlap = Math.min(safeTarget - 1, Math.max(0, Number(overlapWords) || 0));
  const step = Math.max(1, safeTarget - safeOverlap);

  const chunks = [];
  let start = 0;

  while (start < words.length) {
    const end = Math.min(start + safeTarget, words.length);
    const slice = words.slice(start, end);
    if (slice.length >= minWords) {
      chunks.push({
        index: chunks.length,
        text: slice.join(' '),
        wordCount: slice.length
      });
    }
    if (end >= words.length) break;
    start += step;
  }

  return chunks;
}

function normalizeVector(vec) {
  if (!Array.isArray(vec) || vec.length === 0) return [];
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm === 0) return [];
  return vec.map((v) => v / norm);
}

/**
 * Computes cosine similarity via plain dot product over normalized vectors.
 */
function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Generates normalized embedding vectors for an array of texts.
 * Returns null if the embedding model is unavailable so callers can fall back cleanly.
 */
async function embedTexts(texts) {
  if (!Array.isArray(texts)) return [];
  if (texts.length === 0) return [];

  const extractor = await getExtractor();
  if (!extractor) {
    return null;
  }

  try {
    const vectors = [];
    for (const raw of texts) {
      const clean = typeof raw === 'string' ? raw.trim() : '';
      if (!clean) {
        vectors.push([]);
        continue;
      }
      const output = await extractor(clean, { pooling: 'mean', normalize: true });
      const rawData = output && output.data ? Array.from(output.data) : Array.isArray(output) ? output : [];
      vectors.push(normalizeVector(rawData));
    }
    return vectors;
  } catch (err) {
    console.warn(`[RAG] Embedding computation failed: ${err.message}`);
    return null;
  }
}

/**
 * Generates a single normalized embedding vector or returns null on model failure.
 */
async function embedText(text) {
  if (!text || typeof text !== 'string' || !text.trim()) return [];
  const res = await embedTexts([text]);
  if (res === null) return null;
  return res[0] || [];
}

/**
 * Finds the top-k most semantically relevant evidence chunks strictly for one student's profile.
 * Lazily re-embeds any chunk whose stored model differs from EMBED_MODEL.
 * Returns null if the embedding model fails so callers can fall back to keyword search.
 */
async function searchStudentChunks(profileId, queryText, topK = 3) {
  if (!profileId || !queryText || typeof queryText !== 'string' || !queryText.trim()) {
    return [];
  }

  const queryVecs = await embedTexts([queryText]);
  if (queryVecs === null) {
    return null;
  }
  const queryEmbedding = queryVecs[0];
  if (!queryEmbedding || queryEmbedding.length === 0) {
    return [];
  }

  const currentModel = getEmbedModel();
  const normalizedProfileId = profileId.toString();

  if (!isMongoReady()) {
    const db = readDb();
    const allChunks = db.evidenceChunks || [];
    const studentChunks = allChunks.filter(
      (c) => c.studentProfileId && c.studentProfileId.toString() === normalizedProfileId
    );

    const staleChunks = studentChunks.filter(
      (c) => c.text && (!Array.isArray(c.embedding) || c.embedding.length === 0 || c.model !== currentModel)
    );

    if (staleChunks.length > 0) {
      const freshVecs = await embedTexts(staleChunks.map((c) => c.text));
      if (freshVecs === null) return null;
      staleChunks.forEach((chunk, idx) => {
        chunk.embedding = freshVecs[idx] || [];
        chunk.model = currentModel;
      });
      writeDb(db);
    }

    const scored = studentChunks
      .filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0)
      .map((c) => ({
        chunkId: (c.id || c._id || '').toString(),
        evidenceId: (c.evidenceId?._id || c.evidenceId || '').toString(),
        text: c.text,
        model: c.model || currentModel,
        score: Number(cosineSimilarity(queryEmbedding, c.embedding).toFixed(4))
      }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  const chunks = await EvidenceChunk.find({ studentProfileId: profileId }).select('+embedding').lean();
  const stale = chunks.filter(
    (c) => c.text && (!Array.isArray(c.embedding) || c.embedding.length === 0 || c.model !== currentModel)
  );

  if (stale.length > 0) {
    const freshVecs = await embedTexts(stale.map((c) => c.text));
    if (freshVecs === null) return null;
    for (let i = 0; i < stale.length; i++) {
      const newEmb = freshVecs[i] || [];
      stale[i].embedding = newEmb;
      stale[i].model = currentModel;
      await EvidenceChunk.updateOne(
        { _id: stale[i]._id },
        { $set: { embedding: newEmb, model: currentModel } }
      );
    }
  }

  const scored = chunks
    .filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0)
    .map((c) => ({
      chunkId: c._id.toString(),
      evidenceId: (c.evidenceId?._id || c.evidenceId || '').toString(),
      text: c.text,
      model: c.model || currentModel,
      score: Number(cosineSimilarity(queryEmbedding, c.embedding).toFixed(4))
    }));

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

module.exports = {
  DEFAULT_EMBED_MODEL,
  getEmbedModel,
  getExtractor,
  warmUp,
  chunkTextWords,
  normalizeVector,
  cosineSimilarity,
  embedTexts,
  embedText,
  searchStudentChunks,
  // Backward-compatible aliases
  similarity: cosineSimilarity,
  findBestChunks: searchStudentChunks,
  _setPipelineLoaderForTests,
  resetExtractorCache
};
