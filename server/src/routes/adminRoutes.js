const express = require('express');
const {
  getUsers,
  updateUser,
  getResources,
  createResource,
  updateResource,
  deleteResource,
  getAssessments,
  createAssessmentQuestion,
  updateAssessmentQuestion,
  deleteAssessmentQuestion,
  getSettings,
  updateSetting
} = require('../controllers/adminController');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

// Every admin endpoint requires authentication + explicit admin role
router.use(authenticate, requireRole('admin'));

// Users
router.get('/users', getUsers);
router.patch('/users/:id', updateUser);

// Learning Resources CRUD
router.get('/resources', getResources);
router.post('/resources', createResource);
router.put('/resources/:id', updateResource);
router.delete('/resources/:id', deleteResource);

// Quiz Assessments & Questions CRUD
router.get('/assessments', getAssessments);
router.post('/assessments', createAssessmentQuestion);
router.post('/assessments/:id/questions', createAssessmentQuestion);
router.put('/assessments/:id/questions/:questionId', updateAssessmentQuestion);
router.delete('/assessments/:id/questions/:questionId', deleteAssessmentQuestion);
router.put('/assessments/:id', updateAssessmentQuestion);
router.delete('/assessments/:id', deleteAssessmentQuestion);

// System Settings
router.get('/settings', getSettings);
router.put('/settings', updateSetting);

module.exports = router;
