const { majorsMatch, formatAllowedMajors } = require('../utils/majorAliases');
const { computeTotalExperienceMonths, formatExperienceDuration } = require('../utils/experienceUtils');

const DEGREE_ORDER = {
  Diploma: 1,
  Bachelor: 2,
  Master: 3,
  PhD: 4
};

const ELIGIBILITY_GUIDE_NOTE = 'This is a guide, not an official decision.';

/**
 * Formats required years cleanly, e.g. "1 year", "2 years", "1.5 years".
 */
function formatRequiredYears(years) {
  const num = Number(years);
  if (num === 1) return '1 year';
  return `${num} years`;
}

/**
 * Evaluates a student's profile against a job circular's profileRequirements.
 * Always returns an array of 3 checks: major, degree, experience.
 *
 * @param {Object} profile - StudentProfile object (Mongoose doc or plain JSON)
 * @param {Object} profileRequirements - JobCircular.profileRequirements
 * @returns {Array<{type: string, status: string, required: string, studentValue: string, message: string, suggestion: string}>}
 */
function evaluateEligibility(profile = {}, profileRequirements = {}) {
  const safeProfile = profile || {};
  const reqs = profileRequirements || {};

  // 1. MAJOR CHECK
  const allowedMajors = Array.isArray(reqs.allowedMajors)
    ? reqs.allowedMajors.filter((m) => typeof m === 'string' && m.trim().length > 0)
    : [];
  const studentMajor = typeof safeProfile.major === 'string' ? safeProfile.major.trim() : '';

  let majorCheck;
  if (allowedMajors.length === 0) {
    majorCheck = {
      type: 'major',
      status: 'not_required',
      required: 'Not specified',
      studentValue: studentMajor || 'Not specified',
      message: 'This circular does not specify a required academic major.',
      suggestion: ''
    };
  } else {
    const requiredText = formatAllowedMajors(allowedMajors);
    if (!studentMajor) {
      majorCheck = {
        type: 'major',
        status: 'unknown',
        required: requiredText,
        studentValue: '',
        message: `This job requires a ${requiredText} background, but your major is not filled in.`,
        suggestion: `Add your academic major in Student Profile to check whether it matches ${requiredText}.`
      };
    } else if (majorsMatch(studentMajor, allowedMajors)) {
      majorCheck = {
        type: 'major',
        status: 'matched',
        required: requiredText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) matches the circular requirement (${requiredText}).`,
        suggestion: ''
      };
    } else {
      majorCheck = {
        type: 'major',
        status: 'not_matched',
        required: requiredText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) does not match the required ${requiredText}.`,
        suggestion: `This job accepts only ${requiredText} graduates. If your degree is different, look for circulars that accept your major.`
      };
    }
  }

  // 2. DEGREE LEVEL CHECK
  const minDegreeLevel =
    reqs.minDegreeLevel && DEGREE_ORDER[reqs.minDegreeLevel] ? reqs.minDegreeLevel : null;
  const studentDegree =
    typeof safeProfile.degreeLevel === 'string' ? safeProfile.degreeLevel.trim() : '';

  let degreeCheck;
  if (!minDegreeLevel) {
    degreeCheck = {
      type: 'degree',
      status: 'not_required',
      required: 'Not specified',
      studentValue: studentDegree || 'Not specified',
      message: 'This circular does not specify a minimum degree level.',
      suggestion: ''
    };
  } else {
    const requiredText = minDegreeLevel === 'PhD' ? 'PhD' : `${minDegreeLevel} or above`;
    if (!studentDegree || !DEGREE_ORDER[studentDegree]) {
      degreeCheck = {
        type: 'degree',
        status: 'unknown',
        required: requiredText,
        studentValue: '',
        message: `This job requires ${requiredText}, but your degree level is not set in your profile.`,
        suggestion: 'Set your current or completed degree level in Student Profile to check degree eligibility.'
      };
    } else if (DEGREE_ORDER[studentDegree] >= DEGREE_ORDER[minDegreeLevel]) {
      degreeCheck = {
        type: 'degree',
        status: 'matched',
        required: requiredText,
        studentValue: studentDegree,
        message: `Your degree level (${studentDegree}) meets the ${requiredText} requirement.`,
        suggestion: ''
      };
    } else {
      degreeCheck = {
        type: 'degree',
        status: 'not_matched',
        required: requiredText,
        studentValue: studentDegree,
        message: `Needs ${requiredText}; your profile lists ${studentDegree}.`,
        suggestion: `This role requires at least a ${minDegreeLevel} degree. Look for positions open to ${studentDegree} candidates, or update your profile if you are pursuing or have completed a higher degree.`
      };
    }
  }

  // 3. EXPERIENCE CHECK
  const rawMinExp = reqs.minExperienceYears;
  const minExperienceYears =
    rawMinExp !== null && rawMinExp !== undefined && !Number.isNaN(Number(rawMinExp))
      ? Number(rawMinExp)
      : null;

  const experienceEntries = Array.isArray(safeProfile.experience) ? safeProfile.experience : [];
  const totalExperienceMonths =
    typeof safeProfile.totalExperienceMonths === 'number' && !Number.isNaN(safeProfile.totalExperienceMonths)
      ? safeProfile.totalExperienceMonths
      : computeTotalExperienceMonths(experienceEntries);

  let experienceCheck;
  if (minExperienceYears === null || minExperienceYears <= 0) {
    const hasEntries = experienceEntries.length > 0 || totalExperienceMonths > 0;
    experienceCheck = {
      type: 'experience',
      status: 'not_required',
      required: minExperienceYears === 0 ? '0 years (freshers welcome)' : 'Not specified',
      studentValue: hasEntries ? formatExperienceDuration(totalExperienceMonths) : 'Not specified',
      message:
        minExperienceYears === 0
          ? 'This role welcomes freshers with no minimum prior experience.'
          : 'This circular does not specify a minimum years of experience requirement.',
      suggestion: ''
    };
  } else {
    const requiredText = formatRequiredYears(minExperienceYears);
    const requiredMonths = Math.round(minExperienceYears * 12);

    if (experienceEntries.length === 0 && totalExperienceMonths === 0) {
      experienceCheck = {
        type: 'experience',
        status: 'unknown',
        required: requiredText,
        studentValue: '',
        message: `Needs ${requiredText} of experience, but your Experience section is empty.`,
        suggestion:
          'Add your jobs, internships, freelance work, or real projects to your Experience section so we can measure your total experience.'
      };
    } else if (totalExperienceMonths >= requiredMonths) {
      const studentText = formatExperienceDuration(totalExperienceMonths);
      experienceCheck = {
        type: 'experience',
        status: 'matched',
        required: requiredText,
        studentValue: studentText,
        message: `Your recorded experience (${studentText}) meets the ${requiredText} requirement.`,
        suggestion: ''
      };
    } else {
      const studentText = formatExperienceDuration(totalExperienceMonths);
      experienceCheck = {
        type: 'experience',
        status: 'not_matched',
        required: requiredText,
        studentValue: studentText,
        message: `Needs ${requiredText}; you have ${studentText}.`,
        suggestion: `Needs ${requiredText}; you have ${studentText}. Add internships, freelance work or real projects to your Experience section, or apply to roles asking for less.`
      };
    }
  }

  return [majorCheck, degreeCheck, experienceCheck];
}

module.exports = {
  DEGREE_ORDER,
  ELIGIBILITY_GUIDE_NOTE,
  evaluateEligibility
};
