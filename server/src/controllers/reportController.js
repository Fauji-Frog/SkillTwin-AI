const mongoose = require('mongoose');
const SkillGapReport = require('../models/SkillGapReport');
const { ELIGIBILITY_GUIDE_NOTE } = require('../services/eligibilityService');
const { readDb, writeDb } = require('../services/store');

const isMongoReady = () => mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

function computeReportComparison(currentReport, previousReport) {
  if (!currentReport || !previousReport) return null;

  const prevPlain = typeof previousReport.toObject === 'function' ? previousReport.toObject() : previousReport;
  const currPlain = typeof currentReport.toObject === 'function' ? currentReport.toObject() : currentReport;

  const prevStatusBySkill = new Map();
  for (const item of prevPlain.items || []) {
    if (item && item.skillName) {
      prevStatusBySkill.set(String(item.skillName).toLowerCase(), item.status);
    }
  }

  const changedSkills = [];
  for (const item of currPlain.items || []) {
    if (!item || !item.skillName) continue;
    const prevStatus = prevStatusBySkill.get(String(item.skillName).toLowerCase());
    if (prevStatus && prevStatus !== item.status) {
      changedSkills.push({
        skillName: item.skillName,
        fromStatus: prevStatus,
        toStatus: item.status
      });
    }
  }

  const previousScore = Number(prevPlain.matchScore || 0);
  const currentScore = Number(currPlain.matchScore || 0);

  return {
    previousReportId: (prevPlain._id || prevPlain.id || '').toString(),
    previousCreatedAt: prevPlain.createdAt || null,
    previousScore,
    currentScore,
    scoreDelta: currentScore - previousScore,
    changedSkills
  };
}

function formatReport(report, previousReport = null) {
  if (!report) return report;
  const plain = typeof report.toObject === 'function' ? report.toObject() : report;
  const existingDisclaimer = plain.disclaimer || '';
  const disclaimer = existingDisclaimer.includes(ELIGIBILITY_GUIDE_NOTE)
    ? existingDisclaimer
    : existingDisclaimer
      ? `${ELIGIBILITY_GUIDE_NOTE} ${existingDisclaimer}`
      : ELIGIBILITY_GUIDE_NOTE;

  const comparison =
    plain.previousReportComparison || (previousReport ? computeReportComparison(plain, previousReport) : null);

  return {
    ...plain,
    profileChecks: Array.isArray(plain.profileChecks) ? plain.profileChecks : [],
    previousReportComparison: comparison,
    disclaimer
  };
}

exports.computeReportComparison = computeReportComparison;

exports.getReports = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;

    if (!isMongoReady()) {
      const db = readDb();
      const studentReports = (db.reports || []).filter((r) => r.studentProfileId === profileId);
      // Chronological order in db.json -> compute comparison against prior report for same circularId
      const lastSeenByCircular = new Map();
      const enriched = studentReports.map((r) => {
        const cKey = (r.circularId || '').toString();
        const prev = cKey ? lastSeenByCircular.get(cKey) : null;
        if (cKey) lastSeenByCircular.set(cKey, r);
        return formatReport(r, prev);
      });
      return res.status(200).json({ success: true, data: enriched.reverse() });
    }

    const list = await SkillGapReport.find({ studentProfileId: profileId }).sort({ createdAt: -1 });
    // list is newest-first; previous report for same circular appears later in list
    const formatted = list.map((r, idx) => {
      const cId = (r.circularId || '').toString();
      const prev = list.slice(idx + 1).find((cand) => (cand.circularId || '').toString() === cId) || null;
      return formatReport(r, prev);
    });
    res.status(200).json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
};

exports.getReportById = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const report = db.reports.find((r) => (r.id === id || r._id === id) && r.studentProfileId === profileId);
      if (!report) {
        return res.status(404).json({ success: false, error: { message: 'Skill-gap report not found.' } });
      }
      const sameCircular = (db.reports || []).filter(
        (r) => r.studentProfileId === profileId && (r.circularId || '') === (report.circularId || '')
      );
      const currIdx = sameCircular.findIndex((r) => (r.id || r._id) === (report.id || report._id));
      const prev = currIdx > 0 ? sameCircular[currIdx - 1] : null;
      return res.status(200).json({ success: true, data: formatReport(report, prev) });
    }

    const report = await SkillGapReport.findOne({ _id: id, studentProfileId: profileId });
    if (!report) {
      return res.status(404).json({ success: false, error: { message: 'Skill-gap report not found.' } });
    }
    const prev = await SkillGapReport.findOne({
      studentProfileId: profileId,
      circularId: report.circularId,
      _id: { $ne: report._id },
      createdAt: { $lt: report.createdAt }
    }).sort({ createdAt: -1 });
    res.status(200).json({ success: true, data: formatReport(report, prev) });
  } catch (err) {
    next(err);
  }
};

exports.flagReportItem = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id, itemId } = req.params;
    const { reason, correctedStatus } = req.body;

    if (!isMongoReady()) {
      const db = readDb();
      const report = db.reports.find((r) => (r.id === id || r._id === id) && r.studentProfileId === profileId);
      if (!report) {
        return res.status(404).json({ success: false, error: { message: 'Report not found' } });
      }
      if (String(itemId).startsWith('eligibility-')) {
        const checkType = String(itemId).replace('eligibility-', '');
        const check = (report.profileChecks || []).find((c) => c.type === checkType);
        if (check) {
          check.isFlagged = true;
          check.flagReason = reason || 'Reviewed by student';
          writeDb(db);
        }
      } else {
        const item = (report.items || []).find((it) => it.id === itemId || it._id === itemId);
        if (item) {
          item.isFlagged = true;
          item.flagReason = reason || 'Reviewed by student';
          if (correctedStatus) item.status = correctedStatus;
          writeDb(db);
        }
      }
      return res.status(200).json({ success: true, data: formatReport(report) });
    }

    const report = await SkillGapReport.findOne({ _id: id, studentProfileId: profileId });
    if (!report) {
      return res.status(404).json({ success: false, error: { message: 'Report not found' } });
    }

    if (String(itemId).startsWith('eligibility-')) {
      const checkType = String(itemId).replace('eligibility-', '');
      const check = (report.profileChecks || []).find((c) => c.type === checkType);
      if (check) {
        check.isFlagged = true;
        check.flagReason = reason || 'Reviewed by student';
        await report.save();
      }
    } else {
      const item = report.items.id(itemId);
      if (item) {
        item.isFlagged = true;
        item.flagReason = reason || 'Reviewed by student';
        if (correctedStatus) item.status = correctedStatus;
        await report.save();
      }
    }

    res.status(200).json({ success: true, data: formatReport(report) });
  } catch (err) {
    next(err);
  }
};
