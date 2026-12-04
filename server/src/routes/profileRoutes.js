const express = require('express');
const {
  getProfile,
  updateProfile,
  addExperience,
  updateExperience,
  deleteExperience
} = require('../controllers/profileController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/profile', authenticate, getProfile);
router.put('/profile', authenticate, updateProfile);

router.post('/profile/experience', authenticate, addExperience);
router.put('/profile/experience/:expId', authenticate, updateExperience);
router.delete('/profile/experience/:expId', authenticate, deleteExperience);

module.exports = router;
