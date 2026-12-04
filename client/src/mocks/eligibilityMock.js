/**
 * Mock data & contract-compliant helpers for Eligibility Checks UI development.
 *
 * HOW TO SWITCH FROM MOCKS TO REAL API:
 * Set USE_ELIGIBILITY_MOCKS = false below (or set VITE_USE_ELIGIBILITY_MOCKS=false in client/.env).
 */
export const USE_ELIGIBILITY_MOCKS =
  import.meta.env.VITE_USE_ELIGIBILITY_MOCKS !== undefined
    ? import.meta.env.VITE_USE_ELIGIBILITY_MOCKS === 'true'
    : false;

export const ELIGIBILITY_GUIDE_NOTE = 'This is a guide, not an official decision.';

export const MAJOR_SUGGESTIONS = [
  { short: 'CSE', canonical: 'Computer Science and Engineering' },
  { short: 'SWE', canonical: 'Software Engineering' },
  { short: 'EEE', canonical: 'Electrical and Electronic Engineering' },
  { short: 'ICT', canonical: 'Information and Communication Technology' },
  { short: 'IT', canonical: 'Information Technology' },
  { short: 'Data Science', canonical: 'Data Science' },
  { short: 'AI', canonical: 'Artificial Intelligence' },
  { short: 'Cyber Security', canonical: 'Cyber Security' }
];

export const DEGREE_LEVEL_OPTIONS = ['Diploma', 'Bachelor', 'Master', 'PhD'];

export const EXPERIENCE_TYPE_OPTIONS = [
  { value: 'job', label: 'Full-time / Part-time Job' },
  { value: 'internship', label: 'Internship' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'project', label: 'Real Project' }
];

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const MS_PER_MONTH = MS_PER_DAY * 30.4375;

/**
 * Mirrors backend interval-merging experience calculation for mock mode & live preview.
 */
export function computeExperienceMonthsClient(experience = []) {
  if (!Array.isArray(experience) || experience.length === 0) return 0;
  const nowMs = Date.now();
  const intervals = [];

  for (const item of experience) {
    if (!item || !item.startDate) continue;
    const startMs = new Date(item.startDate).getTime();
    if (Number.isNaN(startMs)) continue;
    const endMs = item.isCurrent
      ? nowMs
      : item.endDate
      ? new Date(item.endDate).getTime()
      : NaN;
    if (Number.isNaN(endMs) || endMs <= startMs) continue;
    intervals.push([startMs, endMs]);
  }

  if (intervals.length === 0) return 0;
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    const last = merged[merged.length - 1];
    if (s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const totalMs = merged.reduce((sum, [s, e]) => sum + (e - s), 0);
  return Math.max(0, Math.round(totalMs / MS_PER_MONTH));
}

export function formatExperienceDuration(months) {
  const m = Math.max(0, Math.round(Number(months) || 0));
  if (m === 0) return '0 months';
  if (m === 1) return '1 month';
  if (m < 12) return `${m} months`;
  const years = Math.floor(m / 12);
  const rem = m % 12;
  const yearLabel = years === 1 ? '1 year' : `${years} years`;
  if (rem === 0) return yearLabel;
  return `${yearLabel} ${rem === 1 ? '1 month' : `${rem} months`}`;
}

function canonicalizeMajorClient(raw = '') {
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  const aliasMap = {
    cse: 'Computer Science and Engineering',
    cs: 'Computer Science and Engineering',
    'computer science': 'Computer Science and Engineering',
    'computer science and engineering': 'Computer Science and Engineering',
    swe: 'Software Engineering',
    se: 'Software Engineering',
    'software engineering': 'Software Engineering',
    eee: 'Electrical and Electronic Engineering',
    'electrical and electronic engineering': 'Electrical and Electronic Engineering',
    ict: 'Information and Communication Technology',
    'information and communication technology': 'Information and Communication Technology',
    it: 'Information Technology',
    'information technology': 'Information Technology',
    ds: 'Data Science',
    'data science': 'Data Science',
    ai: 'Artificial Intelligence',
    'artificial intelligence': 'Artificial Intelligence',
    'cyber security': 'Cyber Security',
    cybersecurity: 'Cyber Security'
  };
  return aliasMap[lower] || trimmed;
}

const DEGREE_ORDER = { Diploma: 1, Bachelor: 2, Master: 3, PhD: 4 };

function evaluateMockEligibility(profile, reqs = {}) {
  const allowedMajors = Array.isArray(reqs.allowedMajors) ? reqs.allowedMajors.filter(Boolean) : [];
  const studentMajor = (profile.major || '').trim();
  const normStudentMajor = canonicalizeMajorClient(studentMajor).toLowerCase();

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
    const reqText = allowedMajors.map((m) => {
      const found = MAJOR_SUGGESTIONS.find((s) => s.canonical.toLowerCase() === m.toLowerCase());
      return found ? found.short : m;
    }).join(' or ');

    if (!studentMajor) {
      majorCheck = {
        type: 'major',
        status: 'unknown',
        required: reqText,
        studentValue: '',
        message: `This role asks for ${reqText}, and your academic major is currently empty.`,
        suggestion: `Add your academic major in Student Profile to check whether it aligns with ${reqText}.`
      };
    } else if (allowedMajors.some((m) => canonicalizeMajorClient(m).toLowerCase() === normStudentMajor)) {
      majorCheck = {
        type: 'major',
        status: 'matched',
        required: reqText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) matches the circular requirement (${reqText}).`,
        suggestion: ''
      };
    } else {
      majorCheck = {
        type: 'major',
        status: 'not_matched',
        required: reqText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) differs from the listed ${reqText} preference.`,
        suggestion: `Consider highlighting relevant coursework or projects, or explore circulars open to ${studentMajor} or any discipline.`
      };
    }
  }

  const minDeg = reqs.minDegreeLevel && DEGREE_ORDER[reqs.minDegreeLevel] ? reqs.minDegreeLevel : null;
  const studentDeg = (profile.degreeLevel || '').trim();
  let degreeCheck;
  if (!minDeg) {
    degreeCheck = {
      type: 'degree',
      status: 'not_required',
      required: 'Not specified',
      studentValue: studentDeg || 'Not specified',
      message: 'This circular does not specify a minimum degree level.',
      suggestion: ''
    };
  } else {
    const reqText = minDeg === 'PhD' ? 'PhD' : `${minDeg} or above`;
    if (!studentDeg || !DEGREE_ORDER[studentDeg]) {
      degreeCheck = {
        type: 'degree',
        status: 'unknown',
        required: reqText,
        studentValue: '',
        message: `This job expects ${reqText}, and your degree level is not set yet.`,
        suggestion: 'Set your current or completed degree level in Student Profile to check degree eligibility.'
      };
    } else if (DEGREE_ORDER[studentDeg] >= DEGREE_ORDER[minDeg]) {
      degreeCheck = {
        type: 'degree',
        status: 'matched',
        required: reqText,
        studentValue: studentDeg,
        message: `Your degree level (${studentDeg}) meets the ${reqText} requirement.`,
        suggestion: ''
      };
    } else {
      degreeCheck = {
        type: 'degree',
        status: 'not_matched',
        required: reqText,
        studentValue: studentDeg,
        message: `Requires ${reqText}; your profile currently lists ${studentDeg}.`,
        suggestion: `Update your profile if you are pursuing a ${minDeg}, or target roles open to ${studentDeg} candidates.`
      };
    }
  }

  const minExp = reqs.minExperienceYears !== null && reqs.minExperienceYears !== undefined ? Number(reqs.minExperienceYears) : null;
  const expEntries = Array.isArray(profile.experience) ? profile.experience : [];
  const totalMonths = computeExperienceMonthsClient(expEntries);
  let expCheck;
  if (minExp === null || minExp <= 0) {
    expCheck = {
      type: 'experience',
      status: 'not_required',
      required: minExp === 0 ? '0 years (freshers welcome)' : 'Not specified',
      studentValue: totalMonths > 0 ? formatExperienceDuration(totalMonths) : 'Not specified',
      message: minExp === 0
        ? 'This role welcomes freshers with no minimum prior experience.'
        : 'This circular does not specify a minimum experience requirement.',
      suggestion: ''
    };
  } else {
    const reqText = minExp === 1 ? '1 year' : `${minExp} years`;
    const reqMonths = Math.round(minExp * 12);
    if (expEntries.length === 0 && totalMonths === 0) {
      expCheck = {
        type: 'experience',
        status: 'unknown',
        required: reqText,
        studentValue: '',
        message: `Needs ${reqText} of experience, and your Experience section is currently empty.`,
        suggestion: 'Add internships, freelance work, or real projects to your Experience section to calculate your total duration.'
      };
    } else if (totalMonths >= reqMonths) {
      const val = formatExperienceDuration(totalMonths);
      expCheck = {
        type: 'experience',
        status: 'matched',
        required: reqText,
        studentValue: val,
        message: `Your recorded experience (${val}) meets the ${reqText} requirement.`,
        suggestion: ''
      };
    } else {
      const val = formatExperienceDuration(totalMonths);
      expCheck = {
        type: 'experience',
        status: 'not_matched',
        required: reqText,
        studentValue: val,
        message: `Lists ${reqText}; you currently have ${val} recorded.`,
        suggestion: 'Add any additional internships, freelance engagements, or real projects in Student Profile, or look for roles asking for fewer years.'
      };
    }
  }

  return [majorCheck, degreeCheck, expCheck];
}

// Stateful in-memory mock store matching the Shared Data Contract
const mockState = {
  profile: {
    id: 'mock-profile-1',
    studentId: '241-35-134',
    department: 'Computer Science & Engineering',
    batch: '42-B1',
    section: 'B1',
    careerInterests: ['Backend Engineering', 'Cloud Native Systems'],
    major: 'Computer Science and Engineering',
    degreeLevel: 'Bachelor',
    degreeProgram: 'B.Sc. in Computer Science and Engineering',
    experience: [
      {
        id: 'mock-exp-1',
        _id: 'mock-exp-1',
        title: 'Backend Engineering Intern',
        organization: 'BrainStation Tech',
        type: 'internship',
        startDate: '2024-01-01T00:00:00.000Z',
        endDate: '2024-09-01T00:00:00.000Z',
        isCurrent: false,
        description: 'Built Node.js and Express APIs with MongoDB aggregation pipelines.'
      },
      {
        id: 'mock-exp-2',
        _id: 'mock-exp-2',
        title: 'Freelance Full-Stack Developer',
        organization: 'Independent',
        type: 'freelance',
        startDate: '2024-06-01T00:00:00.000Z',
        endDate: '2025-09-01T00:00:00.000Z',
        isCurrent: false,
        description: 'Delivered React + REST API portals for university clubs.'
      }
    ],
    totalExperienceMonths: 20
  },
  circulars: [
    {
      id: 'mock-circ-1',
      _id: 'mock-circ-1',
      title: 'Junior Full-Stack Developer',
      company: 'BrainStation Tech',
      rawText:
        'B.Sc. in CSE/SWE/EEE from a reputed university. Minimum 2 years of experience in Node.js, React, Express, and MongoDB. Familiarity with Git and Docker.',
      status: 'analyzed',
      confirmedSkills: 4,
      totalSkills: 5,
      profileRequirements: {
        allowedMajors: [
          'Computer Science and Engineering',
          'Software Engineering',
          'Electrical and Electronic Engineering'
        ],
        minDegreeLevel: 'Bachelor',
        minExperienceYears: 2,
        sourceText: {
          major: 'B.Sc. in CSE/SWE/EEE from a reputed university.',
          degree: 'B.Sc. in CSE/SWE/EEE from a reputed university.',
          experience: 'Minimum 2 years of experience in Node.js, React, Express, and MongoDB.'
        }
      },
      requirements: [
        { id: 'req-1', skillId: 'sk-node', skillName: 'Node.js', category: 'Backend', confirmed: true },
        { id: 'req-2', skillId: 'sk-react', skillName: 'React', category: 'Frontend', confirmed: true },
        { id: 'req-3', skillId: 'sk-exp', skillName: 'Express', category: 'Backend', confirmed: true },
        { id: 'req-4', skillId: 'sk-mongo', skillName: 'MongoDB', category: 'Database', confirmed: true },
        { id: 'req-5', skillId: 'sk-docker', skillName: 'Docker', category: 'DevOps', confirmed: false }
      ]
    },
    {
      id: 'mock-circ-2',
      _id: 'mock-circ-2',
      title: 'Trainee Software Engineer (Freshers)',
      company: 'Optimizely Labs',
      rawText:
        'Bachelor degree in any discipline. Fresh graduates are encouraged to apply. Strong JavaScript and Git fundamentals.',
      status: 'pending',
      confirmedSkills: 0,
      totalSkills: 2,
      profileRequirements: {
        allowedMajors: [],
        minDegreeLevel: 'Bachelor',
        minExperienceYears: 0,
        sourceText: {
          major: 'Bachelor degree in any discipline.',
          degree: 'Bachelor degree in any discipline.',
          experience: 'Fresh graduates are encouraged to apply.'
        }
      },
      requirements: [
        { id: 'req-6', skillId: 'sk-js', skillName: 'JavaScript', category: 'Language', confirmed: false },
        { id: 'req-7', skillId: 'sk-git', skillName: 'Git', category: 'Tools', confirmed: false }
      ]
    }
  ],
  reports: [
    // Report 1: Showcases Mixed statuses (matched + not_matched + unknown)
    {
      id: 'mock-rep-mixed',
      _id: 'mock-rep-mixed',
      circularId: 'mock-circ-1',
      jobTitle: 'Senior Backend Engineer (Mixed Check Demo)',
      company: 'Dhaka Cloud Labs',
      matchScore: 78,
      totalRequired: 4,
      matchedCount: 3,
      partialCount: 0,
      missingCount: 1,
      gapCount: 0,
      disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated guidance tool based on your profile and uploaded evidence.`,
      profileChecks: [
        {
          type: 'major',
          status: 'not_matched',
          required: 'SWE or ICT',
          studentValue: 'EEE',
          message: 'Your major (EEE) differs from the listed SWE or ICT preference.',
          suggestion: 'Highlight software engineering projects in your portfolio, or apply to roles open to EEE or related disciplines.'
        },
        {
          type: 'degree',
          status: 'not_matched',
          required: 'Master or above',
          studentValue: 'Bachelor',
          message: 'Requires Master or above; your profile lists Bachelor.',
          suggestion: 'Update your degree level if you are enrolled in a Master program, or filter for roles open to Bachelor graduates.'
        },
        {
          type: 'experience',
          status: 'unknown',
          required: '2 years',
          studentValue: '',
          message: 'Needs 2 years of experience, and your Experience section is empty.',
          suggestion: 'Add your jobs, internships, freelance work, or real projects to your Experience section so we can measure your total duration.'
        }
      ],
      items: [
        {
          id: 'item-1',
          skillName: 'Node.js',
          category: 'Backend',
          studentLevel: 'Advanced',
          status: 'matched',
          reason: 'Verified via uploaded backend server codebase and REST controller artifacts.',
          supportingEvidence: [
            { title: 'authController.js', snippet: 'JWT authentication middleware and Express route handlers.' }
          ]
        },
        {
          id: 'item-2',
          skillName: 'MongoDB',
          category: 'Database',
          studentLevel: 'Intermediate',
          status: 'missing_evidence',
          reason: 'Recorded in profile skills without supporting uploaded repository evidence.',
          supportingEvidence: []
        }
      ]
    },
    // Report 2: Showcases Matched + Not Required statuses
    {
      id: 'mock-rep-all4',
      _id: 'mock-rep-all4',
      circularId: 'mock-circ-2',
      jobTitle: 'Junior Web Developer (Matched & Not Required Demo)',
      company: 'Optimizely Labs',
      matchScore: 85,
      totalRequired: 3,
      matchedCount: 2,
      partialCount: 1,
      missingCount: 0,
      gapCount: 0,
      disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated guidance tool based on your profile and uploaded evidence.`,
      profileChecks: [
        {
          type: 'major',
          status: 'not_required',
          required: 'Not specified',
          studentValue: 'Computer Science and Engineering',
          message: 'This circular accepts any discipline and does not restrict academic major.',
          suggestion: ''
        },
        {
          type: 'degree',
          status: 'matched',
          required: 'Bachelor or above',
          studentValue: 'Bachelor',
          message: 'Your degree level (Bachelor) meets the Bachelor or above requirement.',
          suggestion: ''
        },
        {
          type: 'experience',
          status: 'matched',
          required: '1 year',
          studentValue: '1 year 8 months',
          message: 'Your recorded experience (1 year 8 months) meets the 1 year requirement.',
          suggestion: ''
        }
      ],
      items: [
        {
          id: 'item-3',
          skillName: 'JavaScript',
          category: 'Language',
          studentLevel: 'Advanced',
          status: 'matched',
          reason: 'Demonstrated across frontend React components and backend services.',
          supportingEvidence: []
        }
      ]
    },
    // Report 3: All unknown (Empty profile prompt demo)
    {
      id: 'mock-rep-empty-profile',
      _id: 'mock-rep-empty-profile',
      circularId: 'mock-circ-1',
      jobTitle: 'Associate Software Engineer (Empty Profile Demo)',
      company: 'Vertex Systems',
      matchScore: 60,
      totalRequired: 2,
      matchedCount: 1,
      partialCount: 1,
      missingCount: 0,
      gapCount: 0,
      disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated guidance tool based on your profile and uploaded evidence.`,
      profileChecks: [
        {
          type: 'major',
          status: 'unknown',
          required: 'CSE or SWE',
          studentValue: '',
          message: 'This job requires CSE or SWE, and your academic major is not filled in.',
          suggestion: 'Add your academic major in Student Profile to check whether it matches CSE or SWE.'
        },
        {
          type: 'degree',
          status: 'unknown',
          required: 'Bachelor or above',
          studentValue: '',
          message: 'This job requires Bachelor or above, and your degree level is not set in your profile.',
          suggestion: 'Set your current or completed degree level in Student Profile to check degree eligibility.'
        },
        {
          type: 'experience',
          status: 'unknown',
          required: '2 years',
          studentValue: '',
          message: 'Needs 2 years of experience, and your Experience section is empty.',
          suggestion: 'Add your jobs, internships, freelance work, or real projects to your Experience section.'
        }
      ],
      items: [
        {
          id: 'item-4',
          skillName: 'React',
          category: 'Frontend',
          studentLevel: 'Intermediate',
          status: 'partial',
          reason: 'Partial evidence match from UI component submissions.',
          supportingEvidence: []
        }
      ]
    },
    // Report 4: Legacy report without profileChecks (must render normally without card)
    {
      id: 'mock-rep-legacy',
      _id: 'mock-rep-legacy',
      circularId: 'mock-circ-legacy',
      jobTitle: 'Legacy Report (No Profile Checks)',
      company: 'Classic Corp',
      matchScore: 90,
      totalRequired: 2,
      matchedCount: 2,
      partialCount: 0,
      missingCount: 0,
      gapCount: 0,
      disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated guidance tool based on your uploaded evidence.`,
      profileChecks: [],
      items: [
        {
          id: 'item-5',
          skillName: 'Git',
          category: 'Tools',
          studentLevel: 'Advanced',
          status: 'matched',
          reason: 'Verified commit history and branching workflow.',
          supportingEvidence: []
        }
      ]
    }
  ]
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export const mockEligibilityHandlers = {
  async getProfile() {
    mockState.profile.totalExperienceMonths = computeExperienceMonthsClient(mockState.profile.experience);
    return {
      success: true,
      data: {
        user: { name: 'Faujia Farin', email: 'faujia@university.edu' },
        profile: clone(mockState.profile)
      }
    };
  },

  async updateProfile(payload) {
    Object.assign(mockState.profile, {
      ...(payload.studentId !== undefined ? { studentId: payload.studentId } : {}),
      ...(payload.department !== undefined ? { department: payload.department } : {}),
      ...(payload.batch !== undefined ? { batch: payload.batch } : {}),
      ...(payload.section !== undefined ? { section: payload.section } : {}),
      ...(payload.careerInterests !== undefined ? { careerInterests: payload.careerInterests } : {}),
      ...(payload.major !== undefined ? { major: payload.major } : {}),
      ...(payload.degreeLevel !== undefined ? { degreeLevel: payload.degreeLevel } : {}),
      ...(payload.degreeProgram !== undefined ? { degreeProgram: payload.degreeProgram } : {})
    });
    mockState.profile.totalExperienceMonths = computeExperienceMonthsClient(mockState.profile.experience);
    return { success: true, data: clone(mockState.profile) };
  },

  async addExperience(entry) {
    const id = `mock-exp-${Date.now()}`;
    const newEntry = {
      id,
      _id: id,
      title: entry.title.trim(),
      organization: (entry.organization || '').trim(),
      type: entry.type || 'project',
      startDate: new Date(entry.startDate).toISOString(),
      endDate: entry.isCurrent ? null : new Date(entry.endDate).toISOString(),
      isCurrent: Boolean(entry.isCurrent),
      description: (entry.description || '').trim()
    };
    mockState.profile.experience.push(newEntry);
    mockState.profile.totalExperienceMonths = computeExperienceMonthsClient(mockState.profile.experience);
    return {
      success: true,
      data: {
        ...clone(mockState.profile),
        entry: clone(newEntry)
      }
    };
  },

  async updateExperience(expId, entry) {
    const idx = mockState.profile.experience.findIndex((e) => (e.id || e._id) === expId);
    if (idx === -1) throw { message: 'Experience entry not found.' };
    const updated = {
      ...mockState.profile.experience[idx],
      title: entry.title.trim(),
      organization: (entry.organization || '').trim(),
      type: entry.type || 'project',
      startDate: new Date(entry.startDate).toISOString(),
      endDate: entry.isCurrent ? null : new Date(entry.endDate).toISOString(),
      isCurrent: Boolean(entry.isCurrent),
      description: (entry.description || '').trim()
    };
    mockState.profile.experience[idx] = updated;
    mockState.profile.totalExperienceMonths = computeExperienceMonthsClient(mockState.profile.experience);
    return {
      success: true,
      data: {
        ...clone(mockState.profile),
        entry: clone(updated)
      }
    };
  },

  async deleteExperience(expId) {
    mockState.profile.experience = mockState.profile.experience.filter((e) => (e.id || e._id) !== expId);
    mockState.profile.totalExperienceMonths = computeExperienceMonthsClient(mockState.profile.experience);
    return { success: true, data: clone(mockState.profile) };
  },

  async getCirculars() {
    return { success: true, data: clone(mockState.circulars) };
  },

  async getCircularById(id) {
    const found = mockState.circulars.find((c) => (c.id || c._id) === id);
    if (!found) throw { message: 'Job circular not found.' };
    return {
      success: true,
      data: {
        circular: clone(found),
        requirements: clone(found.requirements || [])
      }
    };
  },

  async submitCircular({ title, company, rawText }) {
    const text = rawText || 'B.Sc. in CSE/SWE required. Minimum 2 years of experience in JavaScript and React.';
    const id = `mock-circ-${Date.now()}`;
    const hasCse = /\bcse\b|\bcomputer science\b/i.test(text);
    const hasSwe = /\bswe\b|\bsoftware engineering\b/i.test(text);
    const anyDisc = /\bany discipline\b|\brelated field\b/i.test(text);
    const allowedMajors = anyDisc
      ? []
      : [
          ...(hasCse ? ['Computer Science and Engineering'] : []),
          ...(hasSwe ? ['Software Engineering'] : [])
        ];
    const minDegreeLevel = /\bmaster|m\.sc/i.test(text)
      ? 'Master'
      : /\bdiploma\b/i.test(text)
      ? 'Diploma'
      : /\bbachelor|b\.sc|bsc\b/i.test(text)
      ? 'Bachelor'
      : null;
    const expMatch = text.match(/(\d+(?:\.\d+)?)\s*\+?\s*years?/i);
    const minExperienceYears = /\bfresh/i.test(text)
      ? 0
      : expMatch
      ? Number(expMatch[1])
      : null;

    const circ = {
      id,
      _id: id,
      title: title || 'Software Engineer',
      company: company || 'Target Organization',
      rawText: text,
      status: 'pending',
      confirmedSkills: 0,
      totalSkills: 2,
      profileRequirements: {
        allowedMajors,
        minDegreeLevel,
        minExperienceYears,
        sourceText: {
          major: anyDisc || hasCse || hasSwe ? text.split('\n')[0] : '',
          degree: minDegreeLevel ? text.split('\n')[0] : '',
          experience: minExperienceYears !== null ? text.split('\n')[0] : ''
        }
      },
      requirements: [
        { id: `${id}-r1`, skillId: 'sk-js', skillName: 'JavaScript', category: 'Language', confirmed: false },
        { id: `${id}-r2`, skillId: 'sk-react', skillName: 'React', category: 'Frontend', confirmed: false }
      ]
    };
    mockState.circulars.unshift(circ);
    return {
      success: true,
      data: { circular: clone(circ), requirements: clone(circ.requirements) }
    };
  },

  async updateCircularProfileRequirements(id, payload) {
    const circ = mockState.circulars.find((c) => (c.id || c._id) === id);
    if (!circ) throw { message: 'Job circular not found.' };
    circ.profileRequirements = {
      ...circ.profileRequirements,
      allowedMajors: Array.isArray(payload.allowedMajors)
        ? payload.allowedMajors.map(canonicalizeMajorClient).filter(Boolean)
        : circ.profileRequirements.allowedMajors,
      minDegreeLevel: payload.minDegreeLevel !== undefined ? payload.minDegreeLevel : circ.profileRequirements.minDegreeLevel,
      minExperienceYears:
        payload.minExperienceYears !== undefined ? payload.minExperienceYears : circ.profileRequirements.minExperienceYears
    };
    return { success: true, data: clone(circ) };
  },

  async confirmRequirements(id, confirmedSkillIds) {
    const circ = mockState.circulars.find((c) => (c.id || c._id) === id);
    if (circ) {
      const set = new Set(confirmedSkillIds);
      circ.requirements.forEach((r) => {
        r.confirmed = set.has(r.skillId) || set.has(r.id);
      });
      circ.confirmedSkills = circ.requirements.filter((r) => r.confirmed).length;
    }
    return { success: true, data: clone(circ?.requirements || []) };
  },

  async analyzeCircular(id) {
    const circ = mockState.circulars.find((c) => (c.id || c._id) === id);
    if (!circ) throw { message: 'Job circular not found.' };
    const reportId = `mock-rep-${Date.now()}`;
    const report = {
      id: reportId,
      _id: reportId,
      circularId: id,
      jobTitle: circ.title,
      company: circ.company,
      matchScore: 80,
      totalRequired: circ.requirements.filter((r) => r.confirmed).length || 1,
      matchedCount: 1,
      partialCount: 0,
      missingCount: 0,
      gapCount: 0,
      disclaimer: `${ELIGIBILITY_GUIDE_NOTE} This report is an AI-generated guidance tool based on your profile and uploaded evidence.`,
      profileChecks: evaluateMockEligibility(mockState.profile, circ.profileRequirements),
      items: [
        {
          id: `${reportId}-item-1`,
          skillName: 'JavaScript',
          category: 'Language',
          studentLevel: 'Advanced',
          status: 'matched',
          reason: 'Matched against recorded skills and evidence.',
          supportingEvidence: []
        }
      ]
    };
    mockState.reports.unshift(report);
    return { success: true, data: clone(report) };
  },

  async getReports() {
    return { success: true, data: clone(mockState.reports) };
  },

  async flagItem(reportId, itemId, reason) {
    const rep = mockState.reports.find((r) => (r.id || r._id) === reportId);
    if (!rep) throw { message: 'Report not found.' };
    const skillItem = (rep.items || []).find((i) => (i.id || i._id) === itemId);
    if (skillItem) {
      skillItem.isFlagged = true;
      skillItem.flagReason = reason;
    }
    const checkItem = (rep.profileChecks || []).find((c) => `eligibility-${c.type}` === itemId);
    if (checkItem) {
      checkItem.isFlagged = true;
      checkItem.flagReason = reason;
    }
    return { success: true, data: clone(rep) };
  }
};
