const express = require('express');
const { getDashboardStats } = require('../controllers/statsController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/dashboard/stats', authenticate, requireRole('student'), getDashboardStats);

module.exports = router;
