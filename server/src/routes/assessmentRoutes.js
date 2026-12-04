const express = require('express');
const { getAssessments, getAssessmentById, submitAssessment } = require('../controllers/assessmentController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/assessments', authenticate, requireRole('student'), getAssessments);
router.get('/assessments/:id', authenticate, requireRole('student'), getAssessmentById);
router.post('/assessments/:id/submit', authenticate, requireRole('student'), submitAssessment);

module.exports = router;
