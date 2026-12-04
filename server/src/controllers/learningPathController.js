const mongoose = require('mongoose');
const LearningPath = require('../models/LearningPath');
const LearningResource = require('../models/LearningResource');
const SkillGapReport = require('../models/SkillGapReport');
const { generateLearningPathIntro } = require('../services/aiService');
const { ELIGIBILITY_GUIDE_NOTE } = require('../services/eligibilityService');
const { readDb, writeDb, generateId } = require('../services/store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

/**
 * Selects the best matching active LearningResource for a skill and target level,
 * or returns null when no curated resource exists (never invents URLs).
 */
function pickResourceForSkill(resources, skillName, targetLevel) {
  const candidates = (resources || []).filter(
    (r) => r && r.isActive !== false && String(r.skillName || '').toLowerCase() === String(skillName || '').toLowerCase()
  );
  if (candidates.length === 0) return null;

  if (targetLevel) {
    const exactLevel = candidates.find(
      (r) => String(r.level || '').toLowerCase() === String(targetLevel).toLowerCase()
    );
    if (exactLevel) return exactLevel;
  }
  return candidates[0];
}

function buildStepFromItem(item, resources) {
  const targetLevel = item.studentLevel === 'None' ? 'Beginner' : item.studentLevel || 'Beginner';
  const matched = pickResourceForSkill(resources, item.skillName, targetLevel);

  if (matched) {
    return {
      skillName: item.skillName,
      title: matched.title,
      description: matched.description || `Curated ${matched.level || targetLevel} learning resource for ${item.skillName}.`,
      resourceType: matched.type || 'documentation',
      url: matched.url || '',
      level: matched.level || targetLevel,
      practiceTask:
        matched.practiceTask ||
        `Complete a hands-on exercise using ${item.skillName} and upload your artifact as evidence.`,
      status: 'todo',
      gapType: item.status
    };
  }

  return {
    skillName: item.skillName,
    title: `${item.skillName}: No curated resource yet`,
    description: `No curated resource yet for ${item.skillName}. Complete the practice task below to build verifiable evidence.`,
    resourceType: 'practice',
    url: '',
    level: targetLevel,
    practiceTask: `Implement a focused mini-project or lab exercise demonstrating ${item.skillName} and upload your code or report as evidence.`,
    status: 'todo',
    gapType: item.status
  };
}

exports.getOrGeneratePath = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { reportId } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      let pathObj = (db.learningPaths || []).find(
        (p) => p.reportId === reportId && p.studentProfileId === profileId
      );

      if (!pathObj) {
        const report = (db.reports || []).find(
          (r) => (r.id === reportId || r._id === reportId) && r.studentProfileId === profileId
        );
        if (!report) {
          return res.status(404).json({ success: false, error: { message: 'Report not found' } });
        }

        // Order: gap (priority 1) -> missing_evidence (priority 2) -> partial (priority 3)
        const sortedItems = [...(report.items || [])].sort((a, b) => {
          const rank = { gap: 1, missing_evidence: 2, partial: 3, matched: 4 };
          return (rank[a.status] || 5) - (rank[b.status] || 5);
        });

        const resources = (db.learningResources || []).filter((r) => r.isActive !== false);
        const steps = sortedItems
          .filter((it) => it.status !== 'matched')
          .map((it) => ({
            id: generateId(),
            ...buildStepFromItem(it, resources)
          }));

        const intro = await generateLearningPathIntro({
          jobTitle: report.jobTitle,
          steps,
          skillCatalog: db.skills || []
        });

        const pathId = generateId();
        pathObj = {
          id: pathId,
          _id: pathId,
          studentProfileId: profileId,
          reportId,
          jobTitle: report.jobTitle,
          intro,
          disclaimer: ELIGIBILITY_GUIDE_NOTE,
          steps,
          completedSteps: 0,
          totalSteps: steps.length,
          createdAt: new Date().toISOString()
        };

        if (!db.learningPaths) db.learningPaths = [];
        db.learningPaths.push(pathObj);
        writeDb(db);
      }

      return res.status(200).json({ success: true, data: pathObj });
    }

    let learningPath = await LearningPath.findOne({ reportId, studentProfileId: profileId });

    if (!learningPath) {
      const report = await SkillGapReport.findOne({ _id: reportId, studentProfileId: profileId });
      if (!report) {
        return res.status(404).json({ success: false, error: { message: 'Report not found' } });
      }

      const sortedItems = [...report.items].sort((a, b) => {
        const rank = { gap: 1, missing_evidence: 2, partial: 3, matched: 4 };
        return (rank[a.status] || 5) - (rank[b.status] || 5);
      });

      const resources = await LearningResource.find({ isActive: true });
      const steps = sortedItems
        .filter((it) => it.status !== 'matched')
        .map((it) => buildStepFromItem(it, resources));

      const intro = await generateLearningPathIntro({
        jobTitle: report.jobTitle,
        steps
      });

      learningPath = await LearningPath.create({
        studentProfileId: profileId,
        reportId,
        jobTitle: report.jobTitle,
        intro,
        disclaimer: ELIGIBILITY_GUIDE_NOTE,
        steps,
        completedSteps: 0,
        totalSteps: steps.length
      });
    }

    res.status(200).json({ success: true, data: learningPath });
  } catch (err) {
    next(err);
  }
};

exports.updateStepStatus = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { pathId, stepId } = req.params;
    const { status } = req.body;

    if (!['todo', 'in_progress', 'done'].includes(status)) {
      return res.status(400).json({ success: false, error: { message: 'Invalid status' } });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const p = (db.learningPaths || []).find(
        (item) => (item.id === pathId || item._id === pathId) && item.studentProfileId === profileId
      );
      if (!p) {
        return res.status(404).json({ success: false, error: { message: 'Path not found' } });
      }

      const step = (p.steps || []).find((s) => s.id === stepId || s._id === stepId);
      if (step) {
        step.status = status;
        p.completedSteps = p.steps.filter((s) => s.status === 'done').length;
        writeDb(db);
      }
      return res.status(200).json({ success: true, data: p });
    }

    const learningPath = await LearningPath.findOne({ _id: pathId, studentProfileId: profileId });
    if (!learningPath) {
      return res.status(404).json({ success: false, error: { message: 'Path not found' } });
    }

    const step = learningPath.steps.id(stepId);
    if (step) {
      step.status = status;
      learningPath.completedSteps = learningPath.steps.filter((s) => s.status === 'done').length;
      await learningPath.save();
    }

    res.status(200).json({ success: true, data: learningPath });
  } catch (err) {
    next(err);
  }
};
