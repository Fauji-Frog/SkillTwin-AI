const express = require('express');
const { getReports, getReportById, flagReportItem } = require('../controllers/reportController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const studentOnly = [authenticate, requireRole('student')];

router.get('/reports', ...studentOnly, getReports);
router.get('/reports/:id', ...studentOnly, getReportById);
router.post('/reports/:id/items/:itemId/flag', ...studentOnly, flagReportItem);

module.exports = router;
