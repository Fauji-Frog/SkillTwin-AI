const express = require('express');
const {
  getAllSkills,
  createSkill,
  getStudentSkills,
  addStudentSkill,
  deleteStudentSkill
} = require('../controllers/skillController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/skills', getAllSkills);
router.post('/skills', authenticate, createSkill);
router.get('/student-skills', authenticate, requireRole('student'), getStudentSkills);
router.post('/student-skills', authenticate, requireRole('student'), addStudentSkill);
router.delete('/student-skills/:id', authenticate, requireRole('student'), deleteStudentSkill);

module.exports = router;
