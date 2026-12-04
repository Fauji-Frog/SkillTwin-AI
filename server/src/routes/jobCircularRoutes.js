const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const {
  submitCircular,
  getCirculars,
  getCircularById,
  confirmRequirements,
  updateProfileRequirements,
  analyzeSkillGap
} = require('../controllers/jobCircularController');
const { authenticate, requireRole } = require('../middleware/auth');
const env = require('../config/env');

const uploadDir = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, `circular-${unique}${ext}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: (env.MAX_UPLOAD_MB || 10) * 1024 * 1024 }
});

const router = express.Router();

// FR-08, FR-09: Circular Submission with pasted text or PDF/DOCX file
const studentOnly = [authenticate, requireRole('student')];

router.post('/job-circulars', ...studentOnly, upload.single('file'), submitCircular);
router.get('/job-circulars', ...studentOnly, getCirculars);
router.get('/job-circulars/:id', ...studentOnly, getCircularById);

// FR-09: Explicit Review & Confirmation of Extracted Skills & Profile Requirements
router.post('/job-circulars/:id/confirm-requirements', ...studentOnly, confirmRequirements);
router.put('/job-circulars/:id/profile-requirements', ...studentOnly, updateProfileRequirements);

// FR-10 - FR-13: Evidence-Grounded Gap Analysis
router.post('/job-circulars/:id/analyze', ...studentOnly, analyzeSkillGap);

module.exports = router;
