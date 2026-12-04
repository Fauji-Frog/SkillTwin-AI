const express = require('express');
const { getOrGeneratePath, updateStepStatus } = require('../controllers/learningPathController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const studentOnly = [authenticate, requireRole('student')];

router.get('/learning-paths/:reportId', ...studentOnly, getOrGeneratePath);
router.patch('/learning-paths/:pathId/steps/:stepId', ...studentOnly, updateStepStatus);

module.exports = router;
