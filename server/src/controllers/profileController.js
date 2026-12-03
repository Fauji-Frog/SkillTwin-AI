const mongoose = require('mongoose');
const StudentProfile = require('../models/StudentProfile');
const User = require('../models/User');
const { readDb, writeDb, generateId } = require('../services/store');
const {
  DEGREE_LEVELS,
  EXPERIENCE_TYPES,
  computeTotalExperienceMonths
} = require('../services/eligibilityService');

const isMongoReady = () => mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

function formatProfileResponse(profile) {
  if (!profile) {
    return {
      studentId: '',
      department: '',
      batch: '',
      section: '',
      careerInterests: [],
      major: '',
      degreeLevel: '',
      degreeProgram: '',
      experience: [],
      totalExperienceMonths: 0
    };
  }
  const plain = typeof profile.toObject === 'function' ? profile.toObject({ virtuals: true }) : { ...profile };
  plain.major = plain.major || '';
  plain.degreeLevel = plain.degreeLevel || '';
  plain.degreeProgram = plain.degreeProgram || '';
  plain.experience = Array.isArray(plain.experience) ? plain.experience : [];
  plain.totalExperienceMonths = computeTotalExperienceMonths(plain.experience);
  return plain;
}

function sanitizeExperienceEntries(entries) {
  if (!Array.isArray(entries)) {
    return { error: 'Experience must be an array.' };
  }

  const sanitized = [];
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i] || {};
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) {
      return { error: `Experience entry #${i + 1} requires a title.` };
    }

    const type = typeof item.type === 'string' && EXPERIENCE_TYPES.includes(item.type) ? item.type : 'job';
    if (item.type && !EXPERIENCE_TYPES.includes(item.type)) {
      return { error: `Experience entry #${i + 1} has invalid type "${item.type}".` };
    }

    if (!item.startDate || Number.isNaN(new Date(item.startDate).getTime())) {
      return { error: `Experience entry #${i + 1} requires a valid startDate.` };
    }

    const isCurrent = Boolean(item.isCurrent);
    let endDate = null;
    if (!isCurrent && item.endDate) {
      const parsedEnd = new Date(item.endDate);
      if (Number.isNaN(parsedEnd.getTime())) {
        return { error: `Experience entry #${i + 1} has an invalid endDate.` };
      }
      if (parsedEnd.getTime() < new Date(item.startDate).getTime()) {
        return { error: `Experience entry #${i + 1} endDate cannot be earlier than startDate.` };
      }
      endDate = parsedEnd.toISOString();
    }

    const entryId = item._id || item.id || generateId();
    sanitized.push({
      ...(mongoose.Types.ObjectId.isValid(String(entryId)) ? { _id: entryId } : { _id: entryId, id: entryId }),
      title,
      organization: typeof item.organization === 'string' ? item.organization.trim() : '',
      type,
      startDate: new Date(item.startDate).toISOString(),
      endDate,
      isCurrent,
      description: typeof item.description === 'string' ? item.description.trim() : ''
    });
  }

  return { data: sanitized };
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
          profile: formatProfileResponse(profile)
        }
      });
    }

    const profile = await StudentProfile.findOne({ userId });
    const user = await User.findById(userId);

    res.status(200).json({
      success: true,
      data: {
        user: { name: user?.name, email: user?.email },
        profile: formatProfileResponse(profile)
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
      experience
    } = req.body;

    if (degreeLevel !== undefined && degreeLevel !== '' && !DEGREE_LEVELS.includes(degreeLevel)) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: `Invalid degreeLevel. Allowed values: ${DEGREE_LEVELS.join(', ')}`
        }
      });
    }

    let sanitizedExperience;
    if (experience !== undefined) {
      const check = sanitizeExperienceEntries(experience);
      if (check.error) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: check.error
          }
        });
      }
      sanitizedExperience = check.data;
    }

    if (!isMongoReady()) {
      const db = readDb();
      let profile = db.profiles.find((p) => p.userId === userId);
      if (!profile) {
        profile = {
          id: userId,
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

      if (studentId !== undefined) profile.studentId = String(studentId).trim();
      if (department !== undefined) profile.department = String(department).trim();
      if (batch !== undefined) profile.batch = String(batch).trim();
      if (section !== undefined) profile.section = String(section).trim();
      if (careerInterests !== undefined) profile.careerInterests = Array.isArray(careerInterests) ? careerInterests : [];
      if (major !== undefined) profile.major = String(major).trim();
      if (degreeLevel !== undefined) profile.degreeLevel = degreeLevel;
      if (degreeProgram !== undefined) profile.degreeProgram = String(degreeProgram).trim();
      if (sanitizedExperience !== undefined) profile.experience = sanitizedExperience;

      profile.updatedAt = new Date().toISOString();
      writeDb(db);

      return res.status(200).json({
        success: true,
        data: formatProfileResponse(profile)
      });
    }

    let profile = await StudentProfile.findOne({ userId });
    if (!profile) {
      profile = new StudentProfile({ userId });
    }

    if (studentId !== undefined) profile.studentId = String(studentId).trim();
    if (department !== undefined) profile.department = String(department).trim();
    if (batch !== undefined) profile.batch = String(batch).trim();
    if (section !== undefined) profile.section = String(section).trim();
    if (careerInterests !== undefined) profile.careerInterests = Array.isArray(careerInterests) ? careerInterests : [];
    if (major !== undefined) profile.major = String(major).trim();
    if (degreeLevel !== undefined) profile.degreeLevel = degreeLevel;
    if (degreeProgram !== undefined) profile.degreeProgram = String(degreeProgram).trim();
    if (sanitizedExperience !== undefined) {
      profile.experience = sanitizedExperience.map((item) => ({
        ...(mongoose.Types.ObjectId.isValid(String(item._id)) ? { _id: item._id } : {}),
        title: item.title,
        organization: item.organization,
        type: item.type,
        startDate: item.startDate,
        endDate: item.endDate,
        isCurrent: item.isCurrent,
        description: item.description
      }));
    }

    await profile.save();

    res.status(200).json({
      success: true,
      data: formatProfileResponse(profile)
    });
  } catch (err) {
    next(err);
  }
};
