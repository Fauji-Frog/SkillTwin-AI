const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const JobCircular = require('../models/JobCircular');
const JobRequirement = require('../models/JobRequirement');
const SkillGapReport = require('../models/SkillGapReport');
const Skill = require('../models/Skill');
const StudentSkill = require('../models/StudentSkill');
const Evidence = require('../models/Evidence');
const EvidenceChunk = require('../models/EvidenceChunk');
const StudentProfile = require('../models/StudentProfile');
const {
  extractTextFromFile,
  extractSkillsFromText,
  extractSkillsWithOptionalLlm,
  runGapAnalysis
} = require('../services/aiService');
const { evaluateEligibility, ELIGIBILITY_GUIDE_NOTE } = require('../services/eligibilityService');
const { computeReportComparison } = require('./reportController');
const { extractProfileRequirements, VALID_DEGREE_LEVELS } = require('../services/requirementExtractor');
const { normalizeMajor } = require('../utils/majorAliases');
const { ensureSkillsCatalog, resolveOrCreateSkill } = require('../services/skillCatalogService');
const { readDb, writeDb, generateId } = require('../services/store');

const isMongoReady = () => mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

function normalizeProfileRequirements(raw = {}) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const src = safe.sourceText && typeof safe.sourceText === 'object' ? safe.sourceText : {};
  return {
    allowedMajors: Array.isArray(safe.allowedMajors) ? safe.allowedMajors.filter((m) => typeof m === 'string' && m.trim()) : [],
    minDegreeLevel: VALID_DEGREE_LEVELS.includes(safe.minDegreeLevel) ? safe.minDegreeLevel : null,
    minExperienceYears:
      safe.minExperienceYears !== null && safe.minExperienceYears !== undefined && Number.isFinite(Number(safe.minExperienceYears))
        ? Number(safe.minExperienceYears)
        : null,
    sourceText: {
      major: typeof src.major === 'string' ? src.major : '',
      degree: typeof src.degree === 'string' ? src.degree : '',
      experience: typeof src.experience === 'string' ? src.experience : ''
    }
  };
}

/**
 * FR-08: Submit Job Circular (via text paste OR PDF/DOCX file upload)
 * Extracts skills using word-boundary matching and creates UNCONFIRMED requirements (FR-09)
 */
exports.submitCircular = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { title, company = 'Target Organization' } = req.body;
    let rawText = req.body.rawText ? req.body.rawText.trim() : '';
    const file = req.file;

    if (!title || title.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: { code: 'MISSING_TITLE', message: 'Job title is required.' }
      });
    }

    // If file uploaded, extract actual text from PDF/DOCX
    if (file) {
      const ext = path.extname(file.originalname).toLowerCase();
      const extracted = await extractTextFromFile(file.path, file.mimetype, ext);
      if (extracted.status === 'failed' || extracted.status === 'unsupported') {
        return res.status(400).json({
          success: false,
          error: { code: 'EXTRACTION_FAILED', message: extracted.message || 'Failed to extract text from circular file.' }
        });
      }
      rawText = extracted.text;
    }

    if (!rawText || rawText.length < 15) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_TEXT',
          message: 'Job circular text is required (paste description or upload PDF/DOCX document with at least 15 characters).'
        }
      });
    }

    await ensureSkillsCatalog();

    if (!isMongoReady()) {
      const db = readDb();
      const circularId = generateId();

      const circular = {
        id: circularId,
        _id: circularId,
        studentProfileId: profileId,
        title: title.trim(),
        company: company.trim() || 'Target Organization',
        rawText,
        status: 'pending',
        createdAt: new Date().toISOString()
      };

      const detected = await extractSkillsWithOptionalLlm(rawText, db.skills || [], {
        resolveSkillFn: resolveOrCreateSkill
      });
      const profileRequirements = await extractProfileRequirements(rawText);
      circular.profileRequirements = profileRequirements;

      // Never automatically set confirmed: true without explicit user confirmation!
      const requirements = detected.map((s) => ({
        id: generateId(),
        _id: generateId(),
        circularId,
        skillId: s.skillId,
        skillName: s.skillName,
        category: s.category || 'Technical',
        importance: 'required',
        requiredLevel: s.requiredLevel || 'Intermediate',
        source: s.source || 'rules',
        sourceSentence: s.sourceSentence || '',
        confirmed: false, // Unconfirmed per FR-09
        createdAt: new Date().toISOString()
      }));

      db.jobCirculars.push(circular);
      if (!db.jobRequirements) db.jobRequirements = [];
      db.jobRequirements.push(...requirements);
      writeDb(db);

      return res.status(201).json({
        success: true,
        data: {
          circular,
          requirements,
          warning: requirements.length === 0 ? 'NO_SKILLS_FOUND' : null
        }
      });
    }

    // Mongoose persistence
    const catalog = await Skill.find({ isActive: true });
    const detected = await extractSkillsWithOptionalLlm(rawText, catalog, {
      resolveSkillFn: resolveOrCreateSkill
    });
    const profileRequirements = await extractProfileRequirements(rawText);

    const circular = await JobCircular.create({
      studentProfileId: profileId,
      title: title.trim(),
      company: company.trim() || 'Target Organization',
      rawText,
      status: 'pending',
      profileRequirements
    });

    const reqDocs = detected.map((s) => ({
      circularId: circular._id,
      skillId: s.skillId,
      skillName: s.skillName,
      importance: 'required',
      requiredLevel: s.requiredLevel || 'Intermediate',
      source: s.source || 'rules',
      sourceSentence: s.sourceSentence || '',
      confirmed: false // Explicitly unconfirmed until student reviews
    }));

    let requirements = [];
    if (reqDocs.length > 0) {
      requirements = await JobRequirement.insertMany(reqDocs);
    }

    res.status(201).json({
      success: true,
      data: {
        circular,
        requirements,
        warning: requirements.length === 0 ? 'NO_SKILLS_FOUND' : null
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * List all job circulars for authenticated user
 */
exports.getCirculars = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    await ensureSkillsCatalog();

    if (!isMongoReady()) {
      const db = readDb();
      let dbChanged = false;
      const list = (db.jobCirculars || [])
        .filter((c) => c.studentProfileId === profileId)
        .map((c) => {
          let reqs = (db.jobRequirements || []).filter((r) => r.circularId === (c.id || c._id));
          if (reqs.length === 0 && c.rawText) {
            const detected = extractSkillsFromText(c.rawText, db.skills || []);
            reqs = detected.map((s) => ({
              id: generateId(),
              _id: generateId(),
              circularId: c.id || c._id,
              skillId: s.skillId,
              skillName: s.skillName,
              category: s.category || 'Technical',
              importance: 'required',
              confirmed: false,
              createdAt: new Date().toISOString()
            }));
            if (!db.jobRequirements) db.jobRequirements = [];
            db.jobRequirements.push(...reqs);
            dbChanged = true;
          }
          return {
            ...c,
            profileRequirements: normalizeProfileRequirements(c.profileRequirements),
            totalSkills: reqs.length,
            confirmedSkills: reqs.filter((r) => r.confirmed === true).length
          };
        })
        .reverse();

      if (dbChanged) writeDb(db);
      return res.status(200).json({ success: true, data: list });
    }

    const circulars = await JobCircular.find({ studentProfileId: profileId }).sort({ createdAt: -1 });
    const formatted = await Promise.all(
      circulars.map(async (c) => {
        let reqs = await JobRequirement.find({ circularId: c._id });
        if (reqs.length === 0 && c.rawText) {
          const catalog = await Skill.find({ isActive: true });
          const detected = extractSkillsFromText(c.rawText, catalog);
          if (detected.length > 0) {
            const reqDocs = detected.map((s) => ({
              circularId: c._id,
              skillId: s.skillId,
              skillName: s.skillName,
              category: s.category || 'Technical',
              importance: 'required',
              confirmed: false
            }));
            reqs = await JobRequirement.insertMany(reqDocs);
          }
        }
        return {
          id: c._id.toString(),
          _id: c._id.toString(),
          title: c.title,
          company: c.company,
          rawText: c.rawText,
          status: c.status,
          profileRequirements: normalizeProfileRequirements(c.profileRequirements),
          totalSkills: reqs.length,
          confirmedSkills: reqs.filter((r) => r.confirmed === true).length,
          createdAt: c.createdAt
        };
      })
    );

    res.status(200).json({ success: true, data: formatted });
  } catch (err) {
    next(err);
  }
};

/**
 * Get circular details and its extracted requirements for review
 */
exports.getCircularById = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;

    await ensureSkillsCatalog();

    if (!isMongoReady()) {
      const db = readDb();
      const circular = (db.jobCirculars || []).find(
        (c) => (c.id === id || c._id === id) && c.studentProfileId === profileId
      );
      if (!circular) {
        return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
      }

      let requirements = (db.jobRequirements || []).filter(
        (r) => r.circularId === (circular.id || circular._id)
      );

      // If requirements were empty (e.g. submitted when skills catalog was empty), extract them now
      if (requirements.length === 0 && circular.rawText) {
        const detected = extractSkillsFromText(circular.rawText, db.skills || []);
        requirements = detected.map((s) => ({
          id: generateId(),
          _id: generateId(),
          circularId: circular.id || circular._id,
          skillId: s.skillId,
          skillName: s.skillName,
          category: s.category || 'Technical',
          importance: 'required',
          confirmed: false,
          createdAt: new Date().toISOString()
        }));
        if (!db.jobRequirements) db.jobRequirements = [];
        db.jobRequirements.push(...requirements);
        writeDb(db);
      }

      return res.status(200).json({
        success: true,
        data: {
          circular: {
            ...circular,
            profileRequirements: normalizeProfileRequirements(circular.profileRequirements)
          },
          requirements
        }
      });
    }

    const circular = await JobCircular.findOne({ _id: id, studentProfileId: profileId });
    if (!circular) {
      return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
    }

    let requirements = await JobRequirement.find({ circularId: id });
    if (requirements.length === 0 && circular.rawText) {
      const catalog = await Skill.find({ isActive: true });
      const detected = extractSkillsFromText(circular.rawText, catalog);
      if (detected.length > 0) {
        const reqDocs = detected.map((s) => ({
          circularId: circular._id,
          skillId: s.skillId,
          skillName: s.skillName,
          category: s.category || 'Technical',
          importance: 'required',
          confirmed: false
        }));
        requirements = await JobRequirement.insertMany(reqDocs);
      }
    }

    const circularObj = typeof circular.toObject === 'function' ? circular.toObject() : circular;
    res.status(200).json({
      success: true,
      data: {
        circular: {
          ...circularObj,
          profileRequirements: normalizeProfileRequirements(circularObj.profileRequirements)
        },
        requirements
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * FR-09: User Review & Confirmation of Extracted Skills
 * Persists confirmed requirements in JobRequirement collection
 */
exports.confirmRequirements = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;
    const { confirmedSkillIds = [] } = req.body;

    const confirmedSet = new Set(confirmedSkillIds.map((sid) => sid.toString()));

    if (!isMongoReady()) {
      const db = readDb();
      const circular = (db.jobCirculars || []).find(
        (c) => (c.id === id || c._id === id) && c.studentProfileId === profileId
      );
      if (!circular) {
        return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
      }

      const reqs = (db.jobRequirements || []).filter(
        (r) => r.circularId === (circular.id || circular._id)
      );

      for (const r of reqs) {
        const rId = (r.id || r._id).toString();
        const sId = (r.skillId || '').toString();
        r.confirmed = confirmedSet.has(rId) || confirmedSet.has(sId);
      }

      writeDb(db);

      return res.status(200).json({
        success: true,
        message: 'Requirements confirmation saved',
        data: reqs
      });
    }

    const circular = await JobCircular.findOne({ _id: id, studentProfileId: profileId });
    if (!circular) {
      return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
    }

    const reqs = await JobRequirement.find({ circularId: id });
    for (const r of reqs) {
      const rId = r._id.toString();
      const sId = r.skillId.toString();
      r.confirmed = confirmedSet.has(rId) || confirmedSet.has(sId);
      await r.save();
    }

    res.status(200).json({
      success: true,
      message: 'Requirements confirmation saved',
      data: reqs
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Update/confirm extracted profileRequirements (major, degree, experience) for a circular
 */
exports.updateProfileRequirements = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;
    const { allowedMajors, minDegreeLevel, minExperienceYears, sourceText } = req.body || {};

    let nextAllowedMajors;
    if (allowedMajors !== undefined) {
      if (!Array.isArray(allowedMajors)) {
        return res.status(400).json({
          success: false,
          error: { code: 'VALIDATION_ERROR', message: 'allowedMajors must be an array of strings.' }
        });
      }
      const seen = new Set();
      nextAllowedMajors = [];
      for (const raw of allowedMajors) {
        if (typeof raw !== 'string') {
          return res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'Each allowedMajor must be a string.' }
          });
        }
        const norm = normalizeMajor(raw);
        if (norm && !seen.has(norm.toLowerCase())) {
          seen.add(norm.toLowerCase());
          nextAllowedMajors.push(norm);
        }
      }
    }

    let nextMinDegreeLevel;
    if (minDegreeLevel !== undefined) {
      if (minDegreeLevel === null || minDegreeLevel === '') {
        nextMinDegreeLevel = null;
      } else if (typeof minDegreeLevel === 'string' && VALID_DEGREE_LEVELS.includes(minDegreeLevel)) {
        nextMinDegreeLevel = minDegreeLevel;
      } else {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: 'minDegreeLevel must be one of: Diploma, Bachelor, Master, PhD, or null.'
          }
        });
      }
    }

    let nextMinExperienceYears;
    if (minExperienceYears !== undefined) {
      if (minExperienceYears === null || minExperienceYears === '') {
        nextMinExperienceYears = null;
      } else {
        const num = Number(minExperienceYears);
        if (!Number.isFinite(num) || num < 0 || num > 50) {
          return res.status(400).json({
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'minExperienceYears must be a number between 0 and 50, or null.'
            }
          });
        }
        nextMinExperienceYears = num;
      }
    }

    if (sourceText !== undefined && (typeof sourceText !== 'object' || sourceText === null || Array.isArray(sourceText))) {
      return res.status(400).json({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'sourceText must be an object.' }
      });
    }

    if (!isMongoReady()) {
      const db = readDb();
      const circular = (db.jobCirculars || []).find(
        (c) => (c.id === id || c._id === id) && c.studentProfileId === profileId
      );
      if (!circular) {
        return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
      }

      const current = normalizeProfileRequirements(circular.profileRequirements);
      circular.profileRequirements = {
        allowedMajors: nextAllowedMajors !== undefined ? nextAllowedMajors : current.allowedMajors,
        minDegreeLevel: nextMinDegreeLevel !== undefined ? nextMinDegreeLevel : current.minDegreeLevel,
        minExperienceYears: nextMinExperienceYears !== undefined ? nextMinExperienceYears : current.minExperienceYears,
        sourceText: {
          major: typeof sourceText?.major === 'string' ? sourceText.major.trim() : current.sourceText.major,
          degree: typeof sourceText?.degree === 'string' ? sourceText.degree.trim() : current.sourceText.degree,
          experience: typeof sourceText?.experience === 'string' ? sourceText.experience.trim() : current.sourceText.experience
        }
      };

      writeDb(db);

      return res.status(200).json({
        success: true,
        message: 'Profile requirements saved',
        data: circular
      });
    }

    const circular = await JobCircular.findOne({ _id: id, studentProfileId: profileId });
    if (!circular) {
      return res.status(404).json({ success: false, error: { message: 'Job circular not found' } });
    }

    const current = normalizeProfileRequirements(circular.profileRequirements);
    circular.profileRequirements = {
      allowedMajors: nextAllowedMajors !== undefined ? nextAllowedMajors : current.allowedMajors,
      minDegreeLevel: nextMinDegreeLevel !== undefined ? nextMinDegreeLevel : current.minDegreeLevel,
      minExperienceYears: nextMinExperienceYears !== undefined ? nextMinExperienceYears : current.minExperienceYears,
      sourceText: {
        major: typeof sourceText?.major === 'string' ? sourceText.major.trim() : current.sourceText.major,
        degree: typeof sourceText?.degree === 'string' ? sourceText.degree.trim() : current.sourceText.degree,
        experience: typeof sourceText?.experience === 'string' ? sourceText.experience.trim() : current.sourceText.experience
      }
    };

    await circular.save();

    res.status(200).json({
      success: true,
      message: 'Profile requirements saved',
      data: circular
    });
  } catch (err) {
    next(err);
  }
};

/**
 * FR-10 - FR-13: Evidence-Grounded Gap Analysis
 * Searches actual extracted evidence content when matching candidate skills
 */
exports.analyzeSkillGap = async (req, res, next) => {
  try {
    const profileId = req.user.profileId;
    const { id } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const circular = (db.jobCirculars || []).find(
        (c) => (c.id === id || c._id === id) && c.studentProfileId === profileId
      );
      if (!circular) {
        return res.status(404).json({ success: false, error: { message: 'Job circular not found.' } });
      }

      // Check requirements extracted for circular
      const allReqs = (db.jobRequirements || []).filter(
        (r) => r.circularId === (circular.id || circular._id)
      );

      if (allReqs.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'NO_SKILLS_FOUND',
            message: 'No skills found in circular. Please upload a circular with technical requirements or add skills manually.'
          }
        });
      }

      const confirmedReqs = allReqs.filter((r) => r.confirmed === true);
      if (confirmedReqs.length === 0) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'REQUIREMENTS_UNCONFIRMED',
            message: 'Requirements have not been confirmed yet. Please review and confirm extracted skills before running analysis.'
          }
        });
      }

      const reqs = confirmedReqs;

      const studentSkills = (db.studentSkills || []).filter((ss) => ss.studentProfileId === profileId);
      const studentEvidences = (db.evidences || []).filter(
        (e) => e.studentProfileId === profileId && e.status === 'processed'
      );
      const evidenceChunks = (db.evidenceChunks || []).filter((c) => c.studentProfileId === profileId);
      const studentProfile = (db.profiles || []).find(
        (p) => (p.id || p._id) === profileId || p.userId === req.user.id
      );

      // Perform genuine evidence-grounded RAG gap analysis
      const analysis = await runGapAnalysis({
        profileId,
        requirements: reqs,
        studentSkills,
        studentEvidences,
        evidenceChunks,
        skillCatalog: db.skills || []
      });

      const profileChecks = circular.profileRequirements
        ? evaluateEligibility(studentProfile || {}, circular.profileRequirements)
        : [];

      const circularIdStr = (circular.id || circular._id).toString();
      const priorReports = (db.reports || []).filter(
        (r) => r.studentProfileId === profileId && (r.circularId || '').toString() === circularIdStr
      );
      const previousReport = priorReports.length > 0 ? priorReports[priorReports.length - 1] : null;

      const reportId = generateId();
      const report = {
        id: reportId,
        _id: reportId,
        studentProfileId: profileId,
        circularId: circular.id || circular._id,
        jobTitle: circular.title,
        company: circular.company,
        matchScore: analysis.matchScore,
        totalRequired: analysis.totalRequired,
        matchedCount: analysis.matchedCount,
        partialCount: analysis.partialCount,
        missingCount: analysis.missingCount,
        gapCount: analysis.gapCount,
        durationMs: analysis.durationMs || 0,
        items: analysis.items,
        profileChecks,
        disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated tool based on your profile and uploaded evidence.`,
        createdAt: new Date().toISOString()
      };
      report.previousReportComparison = computeReportComparison(report, previousReport);

      if (!db.reports) db.reports = [];
      db.reports.push(report);
      circular.status = 'analyzed';
      writeDb(db);

      return res.status(201).json({
        success: true,
        data: report
      });
    }

    // Mongoose execution
    const circular = await JobCircular.findOne({ _id: id, studentProfileId: profileId });
    if (!circular) {
      return res.status(404).json({ success: false, error: { message: 'Job circular not found.' } });
    }

    const allReqs = await JobRequirement.find({ circularId: id }).populate('skillId');
    if (allReqs.length === 0) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'NO_SKILLS_FOUND',
          message: 'No skills found in circular. Please upload a circular with technical requirements or add skills manually.'
        }
      });
    }

    const confirmedReqs = allReqs.filter((r) => r.confirmed === true);
    if (confirmedReqs.length === 0) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'REQUIREMENTS_UNCONFIRMED',
          message: 'Requirements have not been confirmed yet. Please review and confirm extracted skills before running analysis.'
        }
      });
    }

    const reqs = confirmedReqs;

    const studentSkills = await StudentSkill.find({ studentProfileId: profileId }).populate('skillId');
    const studentEvidences = await Evidence.find({ studentProfileId: profileId, status: 'processed' }).select('+extractedText');
    const evidenceChunks = await EvidenceChunk.find({ studentProfileId: profileId });
    const studentProfile = await StudentProfile.findById(profileId);
    const skillCatalog = await Skill.find({ isActive: true }).lean();

    const analysis = await runGapAnalysis({
      profileId,
      requirements: reqs,
      studentSkills,
      studentEvidences,
      evidenceChunks,
      skillCatalog
    });

    const profileChecks = circular.profileRequirements
      ? evaluateEligibility(studentProfile ? studentProfile.toObject({ virtuals: true }) : {}, circular.profileRequirements)
      : [];

    const previousReport = await SkillGapReport.findOne({
      studentProfileId: profileId,
      circularId: circular._id
    }).sort({ createdAt: -1 });

    const previousReportComparison = computeReportComparison(
      { matchScore: analysis.matchScore, items: analysis.items },
      previousReport
    );

    const report = await SkillGapReport.create({
      studentProfileId: profileId,
      circularId: circular._id,
      jobTitle: circular.title,
      company: circular.company,
      matchScore: analysis.matchScore,
      totalRequired: analysis.totalRequired,
      matchedCount: analysis.matchedCount,
      partialCount: analysis.partialCount,
      missingCount: analysis.missingCount,
      gapCount: analysis.gapCount,
      durationMs: analysis.durationMs || 0,
      items: analysis.items,
      profileChecks,
      previousReportComparison
    });

    circular.status = 'analyzed';
    await circular.save();

    res.status(201).json({
      success: true,
      data: report
    });
  } catch (err) {
    next(err);
  }
};
