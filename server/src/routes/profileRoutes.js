const express = require('express');
const {
  getProfile,
  updateProfile,
  addExperience,
  updateExperience,
  deleteExperience,
  downloadResume
} = require('../controllers/profileController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

const studentOnly = [authenticate, requireRole('student')];

router.get('/profile', ...studentOnly, getProfile);
router.put('/profile', ...studentOnly, updateProfile);

router.post('/profile/experience', ...studentOnly, addExperience);
router.put('/profile/experience/:expId', ...studentOnly, updateExperience);
router.delete('/profile/experience/:expId', ...studentOnly, deleteExperience);

router.get('/resume', ...studentOnly, downloadResume);

module.exports = router;
