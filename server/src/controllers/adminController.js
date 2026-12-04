const mongoose = require('mongoose');
const User = require('../models/User');
const LearningResource = require('../models/LearningResource');
const Assessment = require('../models/Assessment');
const Setting = require('../models/Setting');
const { readDb, writeDb, generateId } = require('../services/store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

const ALLOWED_ROLES = ['student', 'admin'];
const ALLOWED_LEVELS = ['Beginner', 'Intermediate', 'Advanced'];

function sanitizeUser(userDoc) {
  if (!userDoc) return null;
  const plain = typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  const id = (plain._id || plain.id || '').toString();
  return {
    id,
    _id: id,
    name: plain.name,
    email: plain.email,
    role: plain.role || 'student',
    isActive: plain.isActive !== false,
    lastLoginAt: plain.lastLoginAt || null,
    createdAt: plain.createdAt || null
  };
}

function validateHttpsUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { valid: false, message: 'A resource URL is required.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) {
    return { valid: false, message: 'Resource URL must start with https://.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return { valid: false, message: 'Invalid https URL.' };
    }
    return { valid: true, url: trimmed };
  } catch (_) {
    return { valid: false, message: 'Invalid https URL format.' };
  }
}

function validateResourcePayload(body, { partial = false } = {}) {
  const { skillName, level, title, url, type, description, practiceTask, isActive } = body || {};

  if (!partial || skillName !== undefined) {
    if (typeof skillName !== 'string' || !skillName.trim()) {
      return { error: 'skillName is required.' };
    }
  }
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) {
      return { error: 'title is required.' };
    }
  }
  if (!partial || level !== undefined) {
    if (!ALLOWED_LEVELS.includes(level)) {
      return { error: `level must be one of: ${ALLOWED_LEVELS.join(', ')}.` };
    }
  }
  if (!partial || url !== undefined) {
    const urlCheck = validateHttpsUrl(url);
    if (!urlCheck.valid) {
      return { error: urlCheck.message };
    }
  }

  const clean = {};
  if (skillName !== undefined) clean.skillName = skillName.trim();
  if (level !== undefined) clean.level = level;
  if (title !== undefined) clean.title = title.trim();
  if (url !== undefined) clean.url = url.trim();
  if (type !== undefined) clean.type = String(type || 'documentation').trim();
  if (description !== undefined) clean.description = String(description || '').trim();
  if (practiceTask !== undefined) clean.practiceTask = String(practiceTask || '').trim();
  if (isActive !== undefined) clean.isActive = Boolean(isActive);

  return { data: clean };
}

function validateQuestionPayload(body) {
  const { text, options, correctIndex, explanation, points } = body || {};
  if (typeof text !== 'string' || !text.trim()) {
    return { error: 'Question text is required.' };
  }
  if (!Array.isArray(options) || options.length < 2) {
    return { error: 'At least 2 answer options are required.' };
  }
  const cleanOptions = options.map((o) => String(o || '').trim());
  if (cleanOptions.some((o) => !o)) {
    return { error: 'All answer options must be non-empty strings.' };
  }
  const idx = Number(correctIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= cleanOptions.length) {
    return { error: `correctIndex must be an integer between 0 and ${cleanOptions.length - 1}.` };
  }
  const pts = points !== undefined ? Number(points) : 1;
  if (!Number.isFinite(pts) || pts <= 0) {
    return { error: 'points must be a positive number.' };
  }
  return {
    data: {
      text: text.trim(),
      options: cleanOptions,
      correctIndex: idx,
      explanation: String(explanation || '').trim(),
      points: pts
    }
  };
}

// ==========================================
// 1. User Management
// ==========================================

exports.getUsers = async (req, res, next) => {
  try {
    if (!isMongoReady()) {
      const db = readDb();
      const users = (db.users || []).map(sanitizeUser);
      return res.status(200).json({ success: true, data: users });
    }

    const users = await User.find().select('-passwordHash').sort({ createdAt: -1 });
    return res.status(200).json({ success: true, data: users.map(sanitizeUser) });
  } catch (err) {
    next(err);
  }
};

exports.updateUser = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { role, isActive } = req.body || {};

    if (role === undefined && isActive === undefined) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_REQUEST', message: 'Provide role or isActive to update.' }
      });
    }

    if (role !== undefined && !ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_ROLE', message: `Role must be one of: ${ALLOWED_ROLES.join(', ')}.` }
      });
    }

    if (isActive !== undefined && typeof isActive !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_STATUS', message: 'isActive must be a boolean.' }
      });
    }

    const currentAdminId = (req.user.id || req.user._id || '').toString();
    if (id === currentAdminId && (role === 'student' || isActive === false)) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'SELF_MODIFICATION_FORBIDDEN',
          message: 'Admins cannot disable or demote their own account.'
        }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const idx = (db.users || []).findIndex((u) => (u.id || u._id) === id);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'User not found.' }
        });
      }
      if (role !== undefined) db.users[idx].role = role;
      if (isActive !== undefined) db.users[idx].isActive = isActive;
      db.users[idx].updatedAt = new Date().toISOString();
      writeDb(db);
      return res.status(200).json({ success: true, data: sanitizeUser(db.users[idx]) });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'User not found.' }
      });
    }

    const updates = {};
    if (role !== undefined) updates.role = role;
    if (isActive !== undefined) updates.isActive = isActive;

    const updated = await User.findByIdAndUpdate(id, { $set: updates }, { new: true }).select('-passwordHash');
    if (!updated) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'User not found.' }
      });
    }

    return res.status(200).json({ success: true, data: sanitizeUser(updated) });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 2. Learning Resources CRUD
// ==========================================

exports.getResources = async (req, res, next) => {
  try {
    if (!isMongoReady()) {
      const db = readDb();
      const list = [...(db.learningResources || [])].sort((a, b) =>
        (a.skillName || '').localeCompare(b.skillName || '')
      );
      return res.status(200).json({ success: true, data: list });
    }

    const list = await LearningResource.find().sort({ skillName: 1, level: 1, title: 1 });
    return res.status(200).json({
      success: true,
      data: list.map((r) => ({ ...r.toObject(), id: r._id.toString() }))
    });
  } catch (err) {
    next(err);
  }
};

exports.createResource = async (req, res, next) => {
  try {
    const check = validateResourcePayload(req.body, { partial: false });
    if (check.error) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: check.error }
      });
    }

    const payload = {
      type: 'documentation',
      description: '',
      practiceTask: '',
      isActive: true,
      ...check.data
    };

    if (!isMongoReady()) {
      const db = readDb();
      if (!Array.isArray(db.learningResources)) db.learningResources = [];
      const id = generateId();
      const created = {
        id,
        _id: id,
        ...payload,
        createdAt: new Date().toISOString()
      };
      db.learningResources.push(created);
      writeDb(db);
      return res.status(201).json({ success: true, data: created });
    }

    const created = await LearningResource.create(payload);
    return res.status(201).json({
      success: true,
      data: { ...created.toObject(), id: created._id.toString() }
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({
        success: false,
        error: { code: 'DUPLICATE_RESOURCE', message: 'A resource with this skill and title already exists.' }
      });
    }
    next(err);
  }
};

exports.updateResource = async (req, res, next) => {
  try {
    const { id } = req.params;
    const check = validateResourcePayload(req.body, { partial: true });
    if (check.error) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: check.error }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const idx = (db.learningResources || []).findIndex((r) => (r.id || r._id) === id);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
        });
      }
      db.learningResources[idx] = {
        ...db.learningResources[idx],
        ...check.data,
        updatedAt: new Date().toISOString()
      };
      writeDb(db);
      return res.status(200).json({ success: true, data: db.learningResources[idx] });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
      });
    }

    const updated = await LearningResource.findByIdAndUpdate(
      id,
      { $set: check.data },
      { new: true, runValidators: true }
    );
    if (!updated) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
      });
    }

    return res.status(200).json({
      success: true,
      data: { ...updated.toObject(), id: updated._id.toString() }
    });
  } catch (err) {
    next(err);
  }
};

exports.deleteResource = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const idx = (db.learningResources || []).findIndex((r) => (r.id || r._id) === id);
      if (idx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
        });
      }
      db.learningResources.splice(idx, 1);
      writeDb(db);
      return res.status(200).json({ success: true, data: { deletedId: id } });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
      });
    }

    const deleted = await LearningResource.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Learning resource not found.' }
      });
    }

    return res.status(200).json({ success: true, data: { deletedId: id } });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 3. Quiz Assessments & Questions CRUD
// ==========================================

function formatAssessmentAdmin(doc) {
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  const id = (plain._id || plain.id || '').toString();
  return {
    id,
    _id: id,
    skillName: plain.skillName,
    title: plain.title,
    category: plain.category || 'Technical',
    type: plain.type || 'quiz',
    scoringRule: plain.scoringRule || '',
    questions: (plain.questions || []).map((q, idx) => ({
      id: (q._id || q.id || String(idx)).toString(),
      _id: (q._id || q.id || String(idx)).toString(),
      index: idx,
      text: q.text,
      options: q.options || [],
      correctIndex: q.correctIndex,
      points: q.points || 1,
      explanation: q.explanation || ''
    }))
  };
}

exports.getAssessments = async (req, res, next) => {
  try {
    if (!isMongoReady()) {
      const db = readDb();
      const list = (db.assessments || []).map(formatAssessmentAdmin);
      return res.status(200).json({ success: true, data: list });
    }

    const list = await Assessment.find().sort({ skillName: 1 });
    return res.status(200).json({ success: true, data: list.map(formatAssessmentAdmin) });
  } catch (err) {
    next(err);
  }
};

exports.createAssessmentQuestion = async (req, res, next) => {
  try {
    const assessmentParamId = req.params.id;
    const { skillName, title, category } = req.body || {};

    const qCheck = validateQuestionPayload(req.body);
    if (qCheck.error) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: qCheck.error }
      });
    }

    if (!assessmentParamId && (typeof skillName !== 'string' || !skillName.trim())) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'skillName is required when creating a quiz question.' }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();
      if (!Array.isArray(db.assessments)) db.assessments = [];

      let targetIdx = -1;
      if (assessmentParamId) {
        targetIdx = db.assessments.findIndex((a) => (a.id || a._id) === assessmentParamId);
        if (targetIdx === -1) {
          return res.status(404).json({
            success: false,
            error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
          });
        }
      } else {
        targetIdx = db.assessments.findIndex(
          (a) => String(a.skillName || '').toLowerCase() === skillName.trim().toLowerCase()
        );
      }

      const qId = generateId();
      const newQuestion = { id: qId, _id: qId, ...qCheck.data };

      if (targetIdx === -1) {
        const aId = generateId();
        const created = {
          id: aId,
          _id: aId,
          skillName: skillName.trim(),
          title: (title && String(title).trim()) || `${skillName.trim()} Proficiency Assessment`,
          category: (category && String(category).trim()) || 'Technical',
          type: 'quiz',
          scoringRule: 'Beginner (<40%), Intermediate (40-74%), Advanced (>=75%)',
          questions: [newQuestion],
          createdAt: new Date().toISOString()
        };
        db.assessments.push(created);
        writeDb(db);
        return res.status(201).json({ success: true, data: formatAssessmentAdmin(created) });
      }

      if (!Array.isArray(db.assessments[targetIdx].questions)) {
        db.assessments[targetIdx].questions = [];
      }
      db.assessments[targetIdx].questions.push(newQuestion);
      db.assessments[targetIdx].updatedAt = new Date().toISOString();
      writeDb(db);
      return res.status(201).json({ success: true, data: formatAssessmentAdmin(db.assessments[targetIdx]) });
    }

    let assessment = null;
    if (assessmentParamId) {
      if (!mongoose.Types.ObjectId.isValid(assessmentParamId)) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
        });
      }
      assessment = await Assessment.findById(assessmentParamId);
      if (!assessment) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
        });
      }
    } else {
      assessment = await Assessment.findOne({
        skillName: new RegExp(`^${skillName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
      });
    }

    if (!assessment) {
      assessment = await Assessment.create({
        skillName: skillName.trim(),
        title: (title && String(title).trim()) || `${skillName.trim()} Proficiency Assessment`,
        category: (category && String(category).trim()) || 'Technical',
        type: 'quiz',
        scoringRule: 'Beginner (<40%), Intermediate (40-74%), Advanced (>=75%)',
        questions: [qCheck.data]
      });
    } else {
      assessment.questions.push(qCheck.data);
      await assessment.save();
    }

    return res.status(201).json({ success: true, data: formatAssessmentAdmin(assessment) });
  } catch (err) {
    next(err);
  }
};

exports.updateAssessmentQuestion = async (req, res, next) => {
  try {
    const assessmentId = req.params.id;
    const questionId = req.params.questionId || req.body?.questionId;

    if (!questionId) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'questionId is required.' }
      });
    }

    const qCheck = validateQuestionPayload(req.body);
    if (qCheck.error) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: qCheck.error }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const assessment = (db.assessments || []).find((a) => (a.id || a._id) === assessmentId);
      if (!assessment) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
        });
      }

      const qIdx = (assessment.questions || []).findIndex(
        (q, i) => (q.id || q._id || String(i)) === questionId
      );
      if (qIdx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Question not found.' }
        });
      }

      assessment.questions[qIdx] = {
        ...assessment.questions[qIdx],
        ...qCheck.data
      };
      assessment.updatedAt = new Date().toISOString();
      writeDb(db);
      return res.status(200).json({ success: true, data: formatAssessmentAdmin(assessment) });
    }

    if (!mongoose.Types.ObjectId.isValid(assessmentId)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
      });
    }

    const assessment = await Assessment.findById(assessmentId);
    if (!assessment) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
      });
    }

    const targetQ =
      assessment.questions.id(questionId) ||
      assessment.questions.find((_, idx) => String(idx) === questionId);

    if (!targetQ) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Question not found.' }
      });
    }

    targetQ.text = qCheck.data.text;
    targetQ.options = qCheck.data.options;
    targetQ.correctIndex = qCheck.data.correctIndex;
    targetQ.explanation = qCheck.data.explanation;
    targetQ.points = qCheck.data.points;
    await assessment.save();

    return res.status(200).json({ success: true, data: formatAssessmentAdmin(assessment) });
  } catch (err) {
    next(err);
  }
};

exports.deleteAssessmentQuestion = async (req, res, next) => {
  try {
    const assessmentId = req.params.id;
    const questionId = req.params.questionId || req.query.questionId;

    if (!isMongoReady()) {
      const db = readDb();
      const aIdx = (db.assessments || []).findIndex((a) => (a.id || a._id) === assessmentId);
      if (aIdx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
        });
      }

      if (!questionId) {
        db.assessments.splice(aIdx, 1);
        writeDb(db);
        return res.status(200).json({ success: true, data: { deletedAssessmentId: assessmentId } });
      }

      const questions = db.assessments[aIdx].questions || [];
      const qIdx = questions.findIndex((q, i) => (q.id || q._id || String(i)) === questionId);
      if (qIdx === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Question not found.' }
        });
      }
      questions.splice(qIdx, 1);
      db.assessments[aIdx].updatedAt = new Date().toISOString();
      writeDb(db);
      return res.status(200).json({ success: true, data: formatAssessmentAdmin(db.assessments[aIdx]) });
    }

    if (!mongoose.Types.ObjectId.isValid(assessmentId)) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
      });
    }

    if (!questionId) {
      const deleted = await Assessment.findByIdAndDelete(assessmentId);
      if (!deleted) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
        });
      }
      return res.status(200).json({ success: true, data: { deletedAssessmentId: assessmentId } });
    }

    const assessment = await Assessment.findById(assessmentId);
    if (!assessment) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Assessment not found.' }
      });
    }

    const qSub = assessment.questions.id(questionId);
    if (qSub) {
      qSub.deleteOne();
    } else {
      const numericIdx = Number(questionId);
      if (!Number.isInteger(numericIdx) || numericIdx < 0 || numericIdx >= assessment.questions.length) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Question not found.' }
        });
      }
      assessment.questions.splice(numericIdx, 1);
    }

    await assessment.save();
    return res.status(200).json({ success: true, data: formatAssessmentAdmin(assessment) });
  } catch (err) {
    next(err);
  }
};

// ==========================================
// 4. System Settings
// ==========================================

exports.getSettings = async (req, res, next) => {
  try {
    if (!isMongoReady()) {
      const db = readDb();
      const list = [...(db.settings || [])].sort((a, b) => (a.key || '').localeCompare(b.key || ''));
      return res.status(200).json({ success: true, data: list });
    }

    const list = await Setting.find().sort({ key: 1 });
    return res.status(200).json({
      success: true,
      data: list.map((s) => ({
        id: s._id.toString(),
        _id: s._id.toString(),
        key: s.key,
        value: s.value,
        description: s.description || '',
        updatedAt: s.updatedAt
      }))
    });
  } catch (err) {
    next(err);
  }
};

exports.updateSetting = async (req, res, next) => {
  try {
    const items = Array.isArray(req.body?.settings)
      ? req.body.settings
      : req.body?.key !== undefined
      ? [req.body]
      : [];

    if (items.length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide { key, value } or { settings: [...] }.' }
      });
    }

    for (const item of items) {
      if (typeof item.key !== 'string' || !item.key.trim()) {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'Setting key must be a non-empty string.' }
        });
      }
      if (item.value === undefined) {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: `Setting value is required for key "${item.key}".` }
        });
      }
    }

    if (!isMongoReady()) {
      const db = readDb();
      if (!Array.isArray(db.settings)) db.settings = [];
      const updatedRecords = [];

      for (const item of items) {
        const cleanKey = item.key.trim();
        const idx = db.settings.findIndex((s) => s.key === cleanKey);
        if (idx === -1) {
          const id = generateId();
          const created = {
            id,
            _id: id,
            key: cleanKey,
            value: item.value,
            description: String(item.description || ''),
            updatedAt: new Date().toISOString()
          };
          db.settings.push(created);
          updatedRecords.push(created);
        } else {
          db.settings[idx] = {
            ...db.settings[idx],
            value: item.value,
            description:
              item.description !== undefined
                ? String(item.description)
                : db.settings[idx].description || '',
            updatedAt: new Date().toISOString()
          };
          updatedRecords.push(db.settings[idx]);
        }
      }

      writeDb(db);
      return res.status(200).json({
        success: true,
        data: items.length === 1 && !Array.isArray(req.body?.settings) ? updatedRecords[0] : updatedRecords
      });
    }

    const updatedRecords = [];
    for (const item of items) {
      const cleanKey = item.key.trim();
      const setObj = { value: item.value };
      if (item.description !== undefined) setObj.description = String(item.description);
      const doc = await Setting.findOneAndUpdate(
        { key: cleanKey },
        { $set: setObj },
        { upsert: true, new: true }
      );
      updatedRecords.push({
        id: doc._id.toString(),
        _id: doc._id.toString(),
        key: doc.key,
        value: doc.value,
        description: doc.description || '',
        updatedAt: doc.updatedAt
      });
    }

    return res.status(200).json({
      success: true,
      data: items.length === 1 && !Array.isArray(req.body?.settings) ? updatedRecords[0] : updatedRecords
    });
  } catch (err) {
    next(err);
  }
};
