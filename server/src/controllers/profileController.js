const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const StudentSkill = require('../models/StudentSkill');
const Evidence = require('../models/Evidence');
const User = require('../models/User');
const { buildResumePdfBuffer } = require('../services/resumeService');
const { readDb, writeDb, generateId } = require('../services/store');
const {
  VALID_DEGREE_LEVELS,
  computeTotalExperienceMonths,
  validateExperiencePayload
} = require('../utils/experienceUtils');

const isMongoReady = () => mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

function formatExperienceEntry(entry) {
  if (!entry) return null;
  const plain = typeof entry.toObject === 'function' ? entry.toObject() : entry;
  const id = (plain._id || plain.id || '').toString();
  return {
    id,
    _id: id,
    title: plain.title || '',
    organization: plain.organization || '',
    type: plain.type || 'project',
    startDate: plain.startDate || null,
    endDate: plain.endDate || null,
    isCurrent: Boolean(plain.isCurrent),
    description: plain.description || ''
  };
}

function formatProjectEntry(entry) {
  if (!entry) return null;
  const plain = typeof entry.toObject === 'function' ? entry.toObject() : entry;
  const id = (plain._id || plain.id || '').toString();
  return {
    id,
    _id: id,
    title: plain.title || '',
    description: plain.description || ''
  };
}

function formatProfile(profileDoc) {
  if (!profileDoc) {
    return {
      studentId: '',
      department: '',
      batch: '',
      section: '',
      careerInterests: [],
      major: '',
      degreeLevel: '',
      degreeProgram: '',
      summary: '',
      projects: [],
      experience: [],
      totalExperienceMonths: 0
    };
  }

  const plain = typeof profileDoc.toObject === 'function' ? profileDoc.toObject({ virtuals: true }) : profileDoc;
  const experience = Array.isArray(plain.experience) ? plain.experience.map(formatExperienceEntry) : [];
  const projects = Array.isArray(plain.projects) ? plain.projects.map(formatProjectEntry).filter(Boolean) : [];
  const totalExperienceMonths = computeTotalExperienceMonths(experience);
  const id = (plain._id || plain.id || '').toString();

  return {
    ...plain,
    id,
    _id: id,
    studentId: plain.studentId || '',
    department: plain.department || '',
    batch: plain.batch || '',
    section: plain.section || '',
    careerInterests: Array.isArray(plain.careerInterests) ? plain.careerInterests : [],
    major: plain.major || '',
    degreeLevel: plain.degreeLevel || '',
    degreeProgram: plain.degreeProgram || '',
    summary: plain.summary || '',
    projects,
    experience,
    totalExperienceMonths
  };
}

function validateScalarProfileFields(body = {}) {
  const { studentId, department, batch, section, careerInterests, major, degreeLevel, degreeProgram, summary } = body;

  if (studentId !== undefined) {
    if (typeof studentId !== 'string') return 'studentId must be a string.';
    if (studentId.trim().length > 60) return 'studentId cannot exceed 60 characters.';
  }
  if (department !== undefined) {
    if (typeof department !== 'string') return 'department must be a string.';
    if (department.trim().length > 120) return 'department cannot exceed 120 characters.';
  }
  if (batch !== undefined) {
    if (typeof batch !== 'string') return 'batch must be a string.';
    if (batch.trim().length > 60) return 'batch cannot exceed 60 characters.';
  }
  if (section !== undefined) {
    if (typeof section !== 'string') return 'section must be a string.';
    if (section.trim().length > 60) return 'section cannot exceed 60 characters.';
  }
  if (major !== undefined) {
    if (typeof major !== 'string') return 'major must be a string.';
    if (major.trim().length > 120) return 'major cannot exceed 120 characters.';
  }
  if (degreeLevel !== undefined) {
    if (typeof degreeLevel !== 'string' || !VALID_DEGREE_LEVELS.includes(degreeLevel)) {
      return 'degreeLevel must be one of: Diploma, Bachelor, Master, PhD, or empty.';
    }
  }
  if (degreeProgram !== undefined) {
    if (typeof degreeProgram !== 'string') return 'degreeProgram must be a string.';
    if (degreeProgram.trim().length > 160) return 'degreeProgram cannot exceed 160 characters.';
  }
  if (summary !== undefined) {
    if (typeof summary !== 'string') return 'summary must be a string.';
    if (summary.trim().length > 1500) return 'summary cannot exceed 1500 characters.';
  }
  if (careerInterests !== undefined) {
    if (!Array.isArray(careerInterests)) return 'careerInterests must be an array of strings.';
    if (careerInterests.length > 20) return 'careerInterests cannot exceed 20 items.';
    for (const item of careerInterests) {
      if (typeof item !== 'string' || item.trim().length > 80) {
        return 'Each career interest must be a string under 80 characters.';
      }
    }
  }

  return null;
}

function validateProjectsPayload(projects) {
  if (!Array.isArray(projects)) {
    return { error: 'projects must be an array.' };
  }
  if (projects.length > 30) {
    return { error: 'projects cannot exceed 30 entries.' };
  }
  const clean = [];
  for (const item of projects) {
    if (!item || typeof item !== 'object') {
      return { error: 'Each project must be an object with title and description.' };
    }
    if (typeof item.title !== 'string' || !item.title.trim()) {
      return { error: 'Project title is required.' };
    }
    if (item.title.trim().length > 120) {
      return { error: 'Project title cannot exceed 120 characters.' };
    }
    const desc = item.description !== undefined ? String(item.description || '').trim() : '';
    if (desc.length > 800) {
      return { error: 'Project description cannot exceed 800 characters.' };
    }
    clean.push({
      _id: item._id || item.id,
      title: item.title.trim(),
      description: desc
    });
  }
  return { value: clean };
}

function validationError(res, message) {
  return res.status(400).json({
    success: false,
    error: {
      code: 'VALIDATION_ERROR',
      message
    }
  });
}

exports.getProfile = async (req, res, next) => {
  try {
    const userId = req.user.id;

    if (!isMongoReady()) {
      const db = readDb();
      const profile = db.profiles.find((p) => p.userId === userId);
      const user = db.users.find((u) => u.id === userId || u._id === userId);
      return res.status(200).json({
        success: true,
        data: {
          user: { name: user?.name, email: user?.email },
          profile: formatProfile(profile)
        }
      });
    }

    const profile = await StudentProfile.findOne({ userId });
    const user = await User.findById(userId);

    res.status(200).json({
      success: true,
      data: {
        user: { name: user?.name, email: user?.email },
        profile: formatProfile(profile)
      }
    });
  } catch (err) {
    next(err);
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const {
      studentId,
      department,
      batch,
      section,
      careerInterests,
      major,
      degreeLevel,
      degreeProgram,
      summary,
      projects,
      experience
    } = req.body;

    const scalarError = validateScalarProfileFields(req.body);
    if (scalarError) {
      return validationError(res, scalarError);
    }

    let validatedProjects;
    if (projects !== undefined) {
      const pRes = validateProjectsPayload(projects);
      if (pRes.error) {
        return validationError(res, pRes.error);
      }
      validatedProjects = pRes.value;
    }

    let validatedExperience;
    if (experience !== undefined) {
      if (!Array.isArray(experience)) {
        return validationError(res, 'experience must be an array.');
      }
      validatedExperience = [];
      for (const entry of experience) {
        const result = validateExperiencePayload(entry);
        if (result.error) {
          return validationError(res, result.error);
        }
        const existingId = entry._id || entry.id;
        validatedExperience.push(
          existingId ? { ...result.value, _id: existingId, id: existingId } : result.value
        );
      }
    }

    if (!isMongoReady()) {
      const db = readDb();
      let profile = db.profiles.find((p) => p.userId === userId);
      if (!profile) {
        const newId = generateId();
        profile = {
          id: newId,
          _id: newId,
          userId,
          studentId: '',
          department: '',
          batch: '',
          section: '',
          careerInterests: [],
          major: '',
          degreeLevel: '',
          degreeProgram: '',
          experience: []
        };
        db.profiles.push(profile);
      }

      if (studentId !== undefined) profile.studentId = studentId.trim();
      if (department !== undefined) profile.department = department.trim();
      if (batch !== undefined) profile.batch = batch.trim();
      if (section !== undefined) profile.section = section.trim();
      if (careerInterests !== undefined) {
        profile.careerInterests = careerInterests.map((c) => c.trim()).filter(Boolean);
      }
      if (major !== undefined) profile.major = major.trim();
      if (degreeLevel !== undefined) profile.degreeLevel = degreeLevel;
      if (degreeProgram !== undefined) profile.degreeProgram = degreeProgram.trim();
      if (summary !== undefined) profile.summary = summary.trim();
      if (validatedProjects !== undefined) {
        profile.projects = validatedProjects.map((p) => {
          const pid = p._id || generateId();
          return { id: pid, _id: pid, title: p.title, description: p.description };
        });
      }
      if (validatedExperience !== undefined) {
        profile.experience = validatedExperience.map((e) => {
          const eid = e._id || e.id || generateId();
          return { ...e, id: eid, _id: eid };
        });
      }

      profile.updatedAt = new Date().toISOString();
      writeDb(db);

      return res.status(200).json({
        success: true,
        data: formatProfile(profile)
      });
    }

    let profile = await StudentProfile.findOne({ userId });
    if (!profile) {
      profile = new StudentProfile({ userId });
    }

    if (studentId !== undefined) profile.studentId = studentId.trim();
    if (department !== undefined) profile.department = department.trim();
    if (batch !== undefined) profile.batch = batch.trim();
    if (section !== undefined) profile.section = section.trim();
    if (careerInterests !== undefined) {
      profile.careerInterests = careerInterests.map((c) => c.trim()).filter(Boolean);
    }
    if (major !== undefined) profile.major = major.trim();
    if (degreeLevel !== undefined) profile.degreeLevel = degreeLevel;
    if (degreeProgram !== undefined) profile.degreeProgram = degreeProgram.trim();
    if (summary !== undefined) profile.summary = summary.trim();
    if (validatedProjects !== undefined) {
      profile.projects = validatedProjects.map((p) => ({
        ...(p._id && mongoose.Types.ObjectId.isValid(p._id) ? { _id: p._id } : {}),
        title: p.title,
        description: p.description
      }));
    }
    if (validatedExperience !== undefined) {
      profile.experience = validatedExperience.map((e) => ({
        ...(e._id && mongoose.Types.ObjectId.isValid(e._id) ? { _id: e._id } : {}),
        title: e.title,
        organization: e.organization,
        type: e.type,
        startDate: new Date(e.startDate),
        endDate: e.endDate ? new Date(e.endDate) : null,
        isCurrent: e.isCurrent,
        description: e.description
      }));
    }

    await profile.save();

    res.status(200).json({
      success: true,
      data: formatProfile(profile)
    });
  } catch (err) {
    next(err);
  }
};

exports.addExperience = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { error, value } = validateExperiencePayload(req.body);
    if (error) {
      return validationError(res, error);
    }

    if (!isMongoReady()) {
      const db = readDb();
      const profile = db.profiles.find((p) => p.userId === userId);
      if (!profile) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
        });
      }

      if (!Array.isArray(profile.experience)) {
        profile.experience = [];
      }

      const expId = generateId();
      const newEntry = {
        id: expId,
        _id: expId,
        ...value
      };
      profile.experience.push(newEntry);
      profile.updatedAt = new Date().toISOString();
      writeDb(db);

      const formatted = formatProfile(profile);
      return res.status(201).json({
        success: true,
        data: {
          ...formatted,
          entry: formatExperienceEntry(newEntry)
        }
      });
    }

    const profile = await StudentProfile.findOne({ userId });
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
      });
    }

    profile.experience.push({
      title: value.title,
      organization: value.organization,
      type: value.type,
      startDate: new Date(value.startDate),
      endDate: value.endDate ? new Date(value.endDate) : null,
      isCurrent: value.isCurrent,
      description: value.description
    });
    await profile.save();

    const added = profile.experience[profile.experience.length - 1];
    const formatted = formatProfile(profile);
    res.status(201).json({
      success: true,
      data: {
        ...formatted,
        entry: formatExperienceEntry(added)
      }
    });
  } catch (err) {
    next(err);
  }
};

exports.updateExperience = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { expId } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const profile = db.profiles.find((p) => p.userId === userId);
      if (!profile) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
        });
      }

      const entries = Array.isArray(profile.experience) ? profile.experience : [];
      const index = entries.findIndex((e) => (e.id || e._id) === expId);
      if (index === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Experience entry not found.' }
        });
      }

      const mergedPayload = {
        ...entries[index],
        ...req.body
      };
      const { error, value } = validateExperiencePayload(mergedPayload);
      if (error) {
        return validationError(res, error);
      }

      entries[index] = {
        id: entries[index].id || entries[index]._id,
        _id: entries[index]._id || entries[index].id,
        ...value
      };
      profile.updatedAt = new Date().toISOString();
      writeDb(db);

      const formatted = formatProfile(profile);
      return res.status(200).json({
        success: true,
        data: {
          ...formatted,
          entry: formatExperienceEntry(entries[index])
        }
      });
    }

    const profile = await StudentProfile.findOne({ userId });
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
      });
    }

    const existingEntry = profile.experience.id(expId);
    if (!existingEntry) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Experience entry not found.' }
      });
    }

    const mergedPayload = {
      title: existingEntry.title,
      organization: existingEntry.organization,
      type: existingEntry.type,
      startDate: existingEntry.startDate,
      endDate: existingEntry.endDate,
      isCurrent: existingEntry.isCurrent,
      description: existingEntry.description,
      ...req.body
    };
    const { error, value } = validateExperiencePayload(mergedPayload);
    if (error) {
      return validationError(res, error);
    }

    existingEntry.title = value.title;
    existingEntry.organization = value.organization;
    existingEntry.type = value.type;
    existingEntry.startDate = new Date(value.startDate);
    existingEntry.endDate = value.endDate ? new Date(value.endDate) : null;
    existingEntry.isCurrent = value.isCurrent;
    existingEntry.description = value.description;

    await profile.save();

    const formatted = formatProfile(profile);
    res.status(200).json({
      success: true,
      data: {
        ...formatted,
        entry: formatExperienceEntry(existingEntry)
      }
    });
  } catch (err) {
    next(err);
  }
};

exports.deleteExperience = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const { expId } = req.params;

    if (!isMongoReady()) {
      const db = readDb();
      const profile = db.profiles.find((p) => p.userId === userId);
      if (!profile) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
        });
      }

      const entries = Array.isArray(profile.experience) ? profile.experience : [];
      const index = entries.findIndex((e) => (e.id || e._id) === expId);
      if (index === -1) {
        return res.status(404).json({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Experience entry not found.' }
        });
      }

      entries.splice(index, 1);
      profile.experience = entries;
      profile.updatedAt = new Date().toISOString();
      writeDb(db);

      return res.status(200).json({
        success: true,
        data: formatProfile(profile)
      });
    }

    const profile = await StudentProfile.findOne({ userId });
    if (!profile) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Student profile not found.' }
      });
    }

    const existingEntry = profile.experience.id(expId);
    if (!existingEntry) {
      return res.status(404).json({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Experience entry not found.' }
      });
    }

    existingEntry.deleteOne();
    await profile.save();

    res.status(200).json({
      success: true,
      data: formatProfile(profile)
    });
  } catch (err) {
    next(err);
  }
};

/**
 * FR-21: Generates and downloads a multi-page PDF resume strictly from the logged-in student's profile,
 * recorded skills, evidence backing, projects, and experience.
 */
exports.downloadResume = async (req, res, next) => {
  try {
    const userId = req.user.id;
    const profileId = req.user.profileId;

    let user = null;
    let profile = null;
    let studentSkills = [];
    let processedEvidences = [];

    if (!isMongoReady()) {
      const db = readDb();
      user = (db.users || []).find((u) => (u.id || u._id) === userId);
      const rawProfile = (db.profiles || []).find(
        (p) => p.userId === userId || (p.id || p._id) === profileId
      );
      profile = formatProfile(rawProfile);

      const resolvedProfileId = rawProfile ? (rawProfile.id || rawProfile._id) : profileId;
      studentSkills = (db.studentSkills || [])
        .filter((ss) => ss.studentProfileId === resolvedProfileId)
        .map((ss) => {
          const skill = (db.skills || []).find((s) => (s.id || s._id) === ss.skillId);
          return {
            ...ss,
            skillName: skill?.name || ss.skillName || 'Skill'
          };
        });

      processedEvidences = (db.evidences || []).filter(
        (ev) => ev.studentProfileId === resolvedProfileId && ev.status === 'processed'
      );
    } else {
      user = await User.findById(userId).lean();
      const rawProfile = await StudentProfile.findOne({ userId });
      profile = formatProfile(rawProfile);

      const resolvedProfileId = rawProfile ? rawProfile._id : profileId;
      if (resolvedProfileId) {
        studentSkills = await StudentSkill.find({ studentProfileId: resolvedProfileId })
          .populate('skillId')
          .lean();
        processedEvidences = await Evidence.find({
          studentProfileId: resolvedProfileId,
          status: 'processed'
        })
          .populate('skillId')
          .lean();
      }
    }

    const pdfBuffer = await buildResumePdfBuffer({
      user: user || { name: req.user.name, email: req.user.email },
      profile,
      studentSkills,
      processedEvidences
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="resume.pdf"');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (err) {
    next(err);
  }
};
