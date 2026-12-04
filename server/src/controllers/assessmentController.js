const mongoose = require('mongoose');
const Assessment = require('../models/Assessment');
const AssessmentResult = require('../models/AssessmentResult');
const StudentSkill = require('../models/StudentSkill');
const Skill = require('../models/Skill');
const Evidence = require('../models/Evidence');
const { readDb, writeDb, generateId } = require('../services/store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

function estimateLevelFromPercent(percent) {
  if (percent >= 75) return 'Advanced';
  if (percent >= 40) return 'Intermediate';
  return 'Beginner';
}

exports.getAssessments = async (req, res, next) => {
  try {
    if (!isMongoReady()) {
      const db = readDb();
      const list = (db.assessments || []).map((a) => ({
        id: a.id || a._id,
        _id: a.id || a._id,
        skillName: a.skillName,
        title: a.title,
        category: a.category,
        questionCount: a.questions?.length || 0,
        scoringRule: a.scoringRule
      }));

      return res.status(200).json({ success: true, data: list });
    }

    const list = await Assessment.find().select('skillName title category scoringRule questions');

    const formatted = list.map((a) => ({
      id: a._id.toString(),
      _id: a._id.toString(),
      skillName: a.skillName,
      title: a.title,
      category: a.category,
      questionCount: a.questions.length,
      scoringRule: a.scoringRule
    }));

    res.status(200).json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
};

exports.getAssessmentById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const assessment = (db.assessments || []).find((a) => a.id === id || a._id === id);
      if (!assessment) {
        return res.status(404).json({ success: false, error: { message: 'Assessment not found' } });
      }

      // SECURITY CRITICAL: Strip correctIndex and explanation before sending to client!
      const sanitized = {
        id: assessment.id || assessment._id,
        skillName: assessment.skillName,
        title: assessment.title,
        category: assessment.category,
        scoringRule: assessment.scoringRule,
        questions: (assessment.questions || []).map((q, idx) => ({
          index: idx,
          text: q.text,
          options: q.options
        }))
      };

      return res.status(200).json({ success: true, data: sanitized });
    }

    const assessment = await Assessment.findById(id).select('-questions.correctIndex -questions.explanation');
    if (!assessment) {
      return res.status(404).json({ success: false, error: { message: 'Assessment not found' } });
    }

    const sanitized = {
      id: assessment._id.toString(),
      skillName: assessment.skillName,
      title: assessment.title,
      category: assessment.category,
      scoringRule: assessment.scoringRule,
      questions: assessment.questions.map((q, idx) => ({
        index: idx,
        text: q.text,
        options: q.options
      }))
    };

    res.status(200).json({ success: true, data: sanitized });
  } catch (err) {
    next(err);
  }
};

exports.submitAssessment = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;
    const { answers } = req.body;

    if (!Array.isArray(answers)) {
      return res.status(400).json({ success: false, error: { message: 'Answers array is required' } });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const assessment = (db.assessments || []).find((a) => a.id === id || a._id === id);
      if (!assessment) {
        return res.status(404).json({ success: false, error: { message: 'Assessment not found' } });
      }

      let score = 0;
      const feedback = [];

      assessment.questions.forEach((q, idx) => {
        const isCorrect = answers[idx] === q.correctIndex;
        if (isCorrect) score += 1;
        feedback.push({
          questionIndex: idx,
          correct: isCorrect,
          explanation: q.explanation
        });
      });

      const maxScore = assessment.questions.length;
      const percent = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
      const estimatedLevel = estimateLevelFromPercent(percent);

      const skillInCatalog = (db.skills || []).find(
        (s) => s.name.toLowerCase() === assessment.skillName.toLowerCase()
      );
      const hasStrongEvidence = (db.evidences || []).some(
        (e) =>
          e.studentProfileId === profileId &&
          e.skillId === (skillInCatalog?.id || skillInCatalog?._id) &&
          e.status === 'processed'
      );

      const levelBasis = hasStrongEvidence ? 'score+evidence' : 'score_only';

      const resultId = generateId();
      const result = {
        id: resultId,
        _id: resultId,
        studentProfileId: profileId,
        assessmentId: id,
        skillName: assessment.skillName,
        score,
        maxScore,
        percent,
        estimatedLevel,
        levelBasis,
        feedback,
        takenAt: new Date().toISOString()
      };

      if (!db.assessmentResults) db.assessmentResults = [];
      db.assessmentResults.push(result);

      if (skillInCatalog) {
        const existingSS = (db.studentSkills || []).find(
          (ss) =>
            ss.studentProfileId === profileId &&
            ss.skillId === (skillInCatalog.id || skillInCatalog._id)
        );
        if (existingSS) {
          existingSS.level = estimatedLevel;
          existingSS.levelSource = 'estimated';
          existingSS.note = `Verified via Quiz (${score}/${maxScore}, ${percent}%)`;
        } else {
          if (!db.studentSkills) db.studentSkills = [];
          db.studentSkills.push({
            id: generateId(),
            studentProfileId: profileId,
            skillId: skillInCatalog.id || skillInCatalog._id,
            level: estimatedLevel,
            levelSource: 'estimated',
            note: `Verified via Quiz (${score}/${maxScore}, ${percent}%)`,
            createdAt: new Date().toISOString()
          });
        }
      }

      writeDb(db);

      return res.status(200).json({ success: true, data: result });
    }

    const assessment = await Assessment.findById(id);
    if (!assessment) {
      return res.status(404).json({ success: false, error: { message: 'Assessment not found' } });
    }

    let score = 0;
    const feedback = [];

    assessment.questions.forEach((q, idx) => {
      const isCorrect = answers[idx] === q.correctIndex;
      if (isCorrect) score += 1;
      feedback.push({
        questionIndex: idx,
        correct: isCorrect,
        explanation: q.explanation
      });
    });

    const maxScore = assessment.questions.length;
    const percent = maxScore > 0 ? Math.round((score / maxScore) * 100) : 0;
    const estimatedLevel = estimateLevelFromPercent(percent);

    const skill = await Skill.findOne({ name: assessment.skillName });
    const hasStrongEvidence = skill
      ? Boolean(
          await Evidence.exists({
            studentProfileId: profileId,
            skillId: skill._id,
            status: 'processed'
          })
        )
      : false;

    const result = await AssessmentResult.create({
      studentProfileId: profileId,
      assessmentId: id,
      skillName: assessment.skillName,
      score,
      maxScore,
      percent,
      estimatedLevel,
      levelBasis: hasStrongEvidence ? 'score+evidence' : 'score_only',
      feedback
    });

    if (skill) {
      await StudentSkill.findOneAndUpdate(
        { studentProfileId: profileId, skillId: skill._id },
        {
          level: estimatedLevel,
          levelSource: 'estimated',
          note: `Verified via Quiz (${score}/${maxScore}, ${percent}%)`
        },
        { upsert: true, new: true }
      );
    }

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
};

/**
 * FR-20: Returns chronological assessment attempt history strictly for the logged-in student
 */
exports.getAssessmentHistory = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;

    if (!isMongoReady()) {
      const db = readDb();
      const history = (db.assessmentResults || [])
        .filter((r) => r.studentProfileId === profileId)
        .map((r) => ({
          ...r,
          id: (r.id || r._id || '').toString(),
          takenAt: r.takenAt || r.createdAt || null
        }))
        .sort((a, b) => new Date(b.takenAt || 0) - new Date(a.takenAt || 0));

      return res.status(200).json({ success: true, data: history });
    }

    const history = await AssessmentResult.find({ studentProfileId: profileId }).sort({
      createdAt: -1
    });

    const formatted = history.map((r) => {
      const plain = typeof r.toObject === 'function' ? r.toObject() : r;
      return {
        ...plain,
        id: plain._id.toString(),
        takenAt: plain.takenAt || plain.createdAt
      };
    });

    res.status(200).json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
};
