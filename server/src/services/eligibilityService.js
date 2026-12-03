const DEGREE_LEVELS = ['Diploma', 'Bachelor', 'Master', 'PhD'];

const DEGREE_ORDER = {
  Diploma: 1,
  Bachelor: 2,
  Master: 3,
  PhD: 4
};

const EXPERIENCE_TYPES = ['job', 'internship', 'freelance', 'project'];

const GUIDANCE_NOTE = 'This is a guide, not an official decision.';

const MAJOR_CATALOG = [
  {
    canonical: 'Computer Science and Engineering',
    aliases: ['computer science and engineering', 'computer science & engineering', 'computer science', 'cse', 'cs', 'comp sci'],
    // Aliases that are safe to match anywhere vs only in academic/degree context
    strictContextAliases: ['cs']
  },
  {
    canonical: 'Software Engineering',
    aliases: ['software engineering', 'swe'],
    strictContextAliases: []
  },
  {
    canonical: 'Information Technology',
    aliases: ['information technology', 'it'],
    strictContextAliases: ['it']
  },
  {
    canonical: 'Electrical and Electronic Engineering',
    aliases: ['electrical and electronic engineering', 'electrical & electronic engineering', 'electrical engineering', 'eee', 'ee'],
    strictContextAliases: ['ee']
  },
  {
    canonical: 'Electronics and Telecommunication Engineering',
    aliases: ['electronics and telecommunication engineering', 'electronics & telecommunication', 'telecommunication engineering', 'ete', 'ece'],
    strictContextAliases: []
  },
  {
    canonical: 'Computer Engineering',
    aliases: ['computer engineering', 'cpe'],
    strictContextAliases: []
  },
  {
    canonical: 'Data Science',
    aliases: ['data science', 'data analytics'],
    strictContextAliases: []
  },
  {
    canonical: 'Artificial Intelligence',
    aliases: ['artificial intelligence', 'ai engineering'],
    strictContextAliases: []
  },
  {
    canonical: 'Management Information Systems',
    aliases: ['management information systems', 'mis'],
    strictContextAliases: ['mis']
  },
  {
    canonical: 'Mathematics',
    aliases: ['applied mathematics', 'mathematics'],
    strictContextAliases: []
  },
  {
    canonical: 'Statistics',
    aliases: ['applied statistics', 'statistics'],
    strictContextAliases: []
  },
  {
    canonical: 'Business Administration',
    aliases: ['business administration', 'bba', 'mba'],
    strictContextAliases: []
  }
];

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function canonicalizeMajor(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase().replace(/\s+/g, ' ');

  for (const entry of MAJOR_CATALOG) {
    if (entry.canonical.toLowerCase() === lower) {
      return entry.canonical;
    }
    for (const alias of entry.aliases) {
      if (alias === lower) {
        return entry.canonical;
      }
    }
  }
  return trimmed;
}

function majorsMatch(studentMajor, allowedMajors = []) {
  if (!studentMajor || !Array.isArray(allowedMajors) || allowedMajors.length === 0) {
    return false;
  }
  const canonicalStudent = canonicalizeMajor(studentMajor).toLowerCase();
  const rawStudent = studentMajor.trim().toLowerCase();

  return allowedMajors.some((allowed) => {
    const canonicalAllowed = canonicalizeMajor(allowed).toLowerCase();
    const rawAllowed = String(allowed || '').trim().toLowerCase();
    return canonicalStudent === canonicalAllowed || rawStudent === rawAllowed;
  });
}

/**
 * Computes total experience in months from experience entries.
 * Overlapping periods are counted once. Entries with isCurrent=true use today's date.
 */
function computeTotalExperienceMonths(experience = [], now = new Date()) {
  if (!Array.isArray(experience) || experience.length === 0) {
    return 0;
  }

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const intervals = [];

  for (const entry of experience) {
    if (!entry || !entry.startDate) continue;
    const startMs = new Date(entry.startDate).getTime();
    if (Number.isNaN(startMs)) continue;

    let endMs;
    if (entry.isCurrent || !entry.endDate) {
      endMs = nowMs;
    } else {
      endMs = new Date(entry.endDate).getTime();
      if (Number.isNaN(endMs)) continue;
    }

    if (endMs <= startMs) continue;
    intervals.push({ start: startMs, end: endMs });
  }

  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a.start - b.start);

  const merged = [{ ...intervals[0] }];
  for (let i = 1; i < intervals.length; i++) {
    const current = intervals[i];
    const last = merged[merged.length - 1];
    if (current.start <= last.end) {
      last.end = Math.max(last.end, current.end);
    } else {
      merged.push({ ...current });
    }
  }

  const totalMs = merged.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
  const MS_PER_MONTH = 1000 * 60 * 60 * 24 * 30.4375;
  return Math.max(0, Math.round(totalMs / MS_PER_MONTH));
}

function formatMonthsHuman(totalMonths) {
  const m = Math.max(0, Math.round(Number(totalMonths) || 0));
  return `${m} month${m === 1 ? '' : 's'}`;
}

/**
 * Splits circular text into sentences/lines preserving original phrasing for sourceText proof.
 */
function splitCircularSentences(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  return rawText
    .split(/(?:\r?\n)+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Extracts major, degree level, and experience requirements from a job circular text.
 */
function extractProfileRequirementsFromText(rawText) {
  const result = {
    allowedMajors: [],
    minDegreeLevel: null,
    minExperienceYears: null,
    sourceText: {
      major: '',
      degree: '',
      experience: ''
    }
  };

  if (!rawText || typeof rawText !== 'string') {
    return result;
  }

  const sentences = splitCircularSentences(rawText);

  // 1. Extract Majors
  const anyDisciplinePattern = /\b(any\s+(?:discipline|major|graduate|subject|field|background)|all\s+majors|open\s+to\s+all\s+disciplines)\b/i;
  const academicContextPattern = /\b(major|degree|b\.?\s?sc|m\.?\s?sc|bachelor|master|diploma|phd|doctorate|graduate|graduates|student|students|background|discipline|field|department|cse|swe|eee|ete|ece|computer science|software engineering|information technology|electrical)\b/i;

  const foundMajors = new Set();
  const majorSentences = [];

  for (const sentence of sentences) {
    if (anyDisciplinePattern.test(sentence)) {
      continue;
    }

    const hasAcademicContext = academicContextPattern.test(sentence);
    let sentenceMatched = false;

    for (const entry of MAJOR_CATALOG) {
      for (const alias of entry.aliases) {
        const isStrict = entry.strictContextAliases.includes(alias);
        if (isStrict) {
          // Only match short ambiguous tokens like 'it', 'cs', 'ee', 'mis' when used in explicit major/degree context
          const contextSlashRegex = new RegExp(`(?:^|[\\s/,(])${escapeRegex(alias)}(?=[\\s/,).;:]|$)`, 'i');
          const explicitMajorPhrase = new RegExp(
            `\\b(?:in|from|major(?:ing)?\\s+in|degree\\s+in|b\\.?\\s?sc\\.?\\s+in|m\\.?\\s?sc\\.?\\s+in|cse\\s*/|/)\\s*${escapeRegex(alias)}\\b`,
            'i'
          );
          if (hasAcademicContext && (explicitMajorPhrase.test(sentence) || (/[A-Z]{2,}/.test(sentence) && contextSlashRegex.test(sentence)))) {
            // Check exact uppercase or slash-separated pattern for 'it'/'cs'/'ee'/'mis'
            const strictCaseRegex = new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(alias.toUpperCase())}([^a-zA-Z0-9]|$)`);
            const inSlashGroup = new RegExp(`(?:cse|swe|cs|eee|ece|ete)\\s*[/,&]\\s*${escapeRegex(alias)}|\\b${escapeRegex(alias)}\\s*[/,&]\\s*(?:cse|swe|cs|eee)`, 'i');
            if (strictCaseRegex.test(sentence) || inSlashGroup.test(sentence)) {
              foundMajors.add(entry.canonical);
              sentenceMatched = true;
              break;
            }
          }
        } else {
          const regex = new RegExp(`(^|[^a-zA-Z0-9])${escapeRegex(alias)}([^a-zA-Z0-9]|$)`, 'i');
          if (regex.test(sentence)) {
            foundMajors.add(entry.canonical);
            sentenceMatched = true;
            break;
          }
        }
      }
    }

    if (sentenceMatched) {
      majorSentences.push(sentence);
    }
  }

  result.allowedMajors = Array.from(foundMajors);
  result.sourceText.major = majorSentences.join(' ').trim();

  // 2. Extract Minimum Degree Level (Diploma < Bachelor < Master < PhD)
  const degreePatterns = [
    { level: 'Diploma', regex: /\b(diploma)\b/i },
    { level: 'Bachelor', regex: /\b(bachelor(?:'s|s)?|b\.?\s?sc\.?|b\.?\s?tech\.?|b\.?\s?eng\.?|b\.?\s?e\.?\s+in|b\.?\s?a\.?\s+in|bba|undergraduate\s+degree)\b/i },
    { level: 'Master', regex: /\b(master(?:'s|s)?|m\.?\s?sc\.?|m\.?\s?tech\.?|m\.?\s?eng\.?|mba|postgraduate\s+degree)\b/i },
    { level: 'PhD', regex: /\b(ph\.?\s?d\.?|doctorate|doctoral)\b/i }
  ];

  let lowestDegreeRank = Infinity;
  let detectedDegree = null;
  const degreeSentences = [];

  for (const sentence of sentences) {
    let sentenceHasDegree = false;
    for (const dp of degreePatterns) {
      if (dp.regex.test(sentence)) {
        sentenceHasDegree = true;
        const rank = DEGREE_ORDER[dp.level];
        if (rank < lowestDegreeRank) {
          lowestDegreeRank = rank;
          detectedDegree = dp.level;
        }
      }
    }
    if (sentenceHasDegree) {
      degreeSentences.push(sentence);
    }
  }

  result.minDegreeLevel = detectedDegree;
  result.sourceText.degree = degreeSentences.join(' ').trim();

  // 3. Extract Minimum Experience (Years)
  const fresherPattern = /\b(freshers?\s*(?:are\s*)?welcome|no\s+(?:prior\s+)?experience\s+(?:is\s+)?required|0\s*\+?\s*(?:years?|yrs?)\s*(?:of\s+)?experience|fresh\s+graduates?)\b/i;
  const yearsPatterns = [
    /(?:minimum|at\s+least|min\.?)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:to|-|–)?\s*(?:\d+(?:\.\d+)?\s*)?(?:years?|yrs?)(?:\s+of)?(?:\s+[a-zA-Z]+){0,3}\s+experience/i,
    /experience\s*(?:of|:|-)?\s*(?:at\s+least|minimum|min\.?)?\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:to|-|–)?\s*(?:\d+(?:\.\d+)?\s*)?(?:years?|yrs?)/i,
    /(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)\b/i
  ];
  const monthsPattern = /(?:minimum|at\s+least|min\.?)?\s*(\d+)\s*\+?\s*(?:to|-|–)?\s*(?:\d+\s*)?months?\s+(?:of\s+)?(?:\w+\s+){0,2}experience/i;

  let detectedExpYears = null;
  const expSentences = [];

  for (const sentence of sentences) {
    let matchedYears = null;

    for (const pattern of yearsPatterns) {
      const m = sentence.match(pattern);
      if (m && m[1] !== undefined) {
        const val = parseFloat(m[1]);
        if (!Number.isNaN(val) && val >= 0) {
          matchedYears = val;
          break;
        }
      }
    }

    if (matchedYears === null) {
      const mMonth = sentence.match(monthsPattern);
      if (mMonth && mMonth[1] !== undefined) {
        const months = parseInt(mMonth[1], 10);
        if (!Number.isNaN(months) && months >= 0) {
          matchedYears = Number((months / 12).toFixed(2));
        }
      }
    }

    if (matchedYears === null && fresherPattern.test(sentence)) {
      matchedYears = 0;
    }

    if (matchedYears !== null) {
      if (detectedExpYears === null || matchedYears < detectedExpYears) {
        detectedExpYears = matchedYears;
      }
      expSentences.push(sentence);
    }
  }

  result.minExperienceYears = detectedExpYears;
  result.sourceText.experience = expSentences.join(' ').trim();

  return result;
}

/**
 * Evaluates student's profile against JobCircular profileRequirements.
 * Always produces major, degree, and experience checks following the Shared Data Contract.
 */
function runProfileEligibilityChecks(profile = {}, profileRequirements = {}) {
  const safeProfile = profile || {};
  const reqs = profileRequirements || {};

  const allowedMajors = Array.isArray(reqs.allowedMajors)
    ? reqs.allowedMajors.map((m) => String(m || '').trim()).filter(Boolean)
    : [];
  const minDegreeLevel = reqs.minDegreeLevel || null;
  const minExperienceYears =
    reqs.minExperienceYears === 0 || (typeof reqs.minExperienceYears === 'number' && !Number.isNaN(reqs.minExperienceYears))
      ? reqs.minExperienceYears
      : null;

  const checks = [];

  // 1. MAJOR CHECK
  const studentMajor = (safeProfile.major || '').trim();
  if (allowedMajors.length === 0) {
    checks.push({
      type: 'major',
      status: 'not_required',
      required: 'Not specified',
      studentValue: studentMajor || 'Not provided',
      message: 'This job circular does not restrict candidates by academic major.',
      suggestion: ''
    });
  } else {
    const requiredText = allowedMajors.join(' or ');
    if (!studentMajor) {
      checks.push({
        type: 'major',
        status: 'unknown',
        required: requiredText,
        studentValue: 'Not provided',
        message: `The circular requires a major in ${requiredText}, but your profile major is empty.`,
        suggestion: 'Add your academic major in your Student Profile so eligibility can be verified.'
      });
    } else if (majorsMatch(studentMajor, allowedMajors)) {
      checks.push({
        type: 'major',
        status: 'matched',
        required: requiredText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) matches the circular requirement (${requiredText}).`,
        suggestion: ''
      });
    } else {
      checks.push({
        type: 'major',
        status: 'not_matched',
        required: requiredText,
        studentValue: studentMajor,
        message: `Your major (${studentMajor}) does not match the required major(s): ${requiredText}.`,
        suggestion: `If your degree specialization overlaps with ${requiredText}, clarify it in your Degree Program or target roles open to ${studentMajor}.`
      });
    }
  }

  // 2. DEGREE CHECK
  const studentDegree = (safeProfile.degreeLevel || '').trim();
  const studentProgram = (safeProfile.degreeProgram || '').trim();
  const degreeDisplay = studentDegree
    ? (studentProgram ? `${studentDegree} (${studentProgram})` : studentDegree)
    : 'Not provided';

  if (!minDegreeLevel || !DEGREE_ORDER[minDegreeLevel]) {
    checks.push({
      type: 'degree',
      status: 'not_required',
      required: 'Not specified',
      studentValue: degreeDisplay,
      message: 'This job circular does not specify a minimum degree level.',
      suggestion: ''
    });
  } else {
    const requiredText = `${minDegreeLevel} or above`;
    if (!studentDegree || !DEGREE_ORDER[studentDegree]) {
      checks.push({
        type: 'degree',
        status: 'unknown',
        required: requiredText,
        studentValue: 'Not provided',
        message: `The circular requires a ${requiredText} degree, but your degree level is not set in your profile.`,
        suggestion: `Set your current or completed degree level (e.g., ${minDegreeLevel}) in your Student Profile.`
      });
    } else if (DEGREE_ORDER[studentDegree] >= DEGREE_ORDER[minDegreeLevel]) {
      checks.push({
        type: 'degree',
        status: 'matched',
        required: requiredText,
        studentValue: degreeDisplay,
        message: `Your degree level (${studentDegree}) meets the minimum requirement (${requiredText}).`,
        suggestion: ''
      });
    } else {
      checks.push({
        type: 'degree',
        status: 'not_matched',
        required: requiredText,
        studentValue: degreeDisplay,
        message: `Your degree level (${studentDegree}) is below the required minimum (${requiredText}).`,
        suggestion: `Pursue or update your profile with a ${minDegreeLevel} degree or look for roles accepting ${studentDegree} candidates.`
      });
    }
  }

  // 3. EXPERIENCE CHECK
  const experienceList = Array.isArray(safeProfile.experience) ? safeProfile.experience : [];
  const totalMonths =
    typeof safeProfile.totalExperienceMonths === 'number' && experienceList.length === 0
      ? safeProfile.totalExperienceMonths
      : computeTotalExperienceMonths(experienceList);
  const expDisplay = experienceList.length > 0 ? formatMonthsHuman(totalMonths) : 'Not provided';

  if (minExperienceYears === null) {
    checks.push({
      type: 'experience',
      status: 'not_required',
      required: 'Not specified',
      studentValue: expDisplay,
      message: 'This job circular does not specify a minimum experience duration.',
      suggestion: ''
    });
  } else if (minExperienceYears === 0) {
    checks.push({
      type: 'experience',
      status: 'matched',
      required: '0 years (Freshers welcome)',
      studentValue: experienceList.length > 0 ? formatMonthsHuman(totalMonths) : '0 months (Fresher)',
      message: 'This circular welcomes freshers (0 years minimum experience), so you meet the requirement.',
      suggestion: ''
    });
  } else {
    const requiredMonths = Math.round(minExperienceYears * 12);
    const requiredText = `${minExperienceYears} year${minExperienceYears === 1 ? '' : 's'} (${requiredMonths} months)`;

    if (experienceList.length === 0) {
      checks.push({
        type: 'experience',
        status: 'unknown',
        required: requiredText,
        studentValue: 'Not provided',
        message: `The circular requires ${requiredText} of experience, but no experience entries are listed in your profile.`,
        suggestion: 'Add your jobs, internships, freelance work, or academic projects with dates in your Student Profile.'
      });
    } else if (totalMonths >= requiredMonths) {
      checks.push({
        type: 'experience',
        status: 'matched',
        required: requiredText,
        studentValue: formatMonthsHuman(totalMonths),
        message: `Your total experience (${formatMonthsHuman(totalMonths)}) meets the required ${requiredText}.`,
        suggestion: ''
      });
    } else {
      const deficit = requiredMonths - totalMonths;
      checks.push({
        type: 'experience',
        status: 'not_matched',
        required: requiredText,
        studentValue: formatMonthsHuman(totalMonths),
        message: `Your recorded experience (${formatMonthsHuman(totalMonths)}) is below the required ${requiredText}.`,
        suggestion: `Add any unrecorded internships, freelance, or project work to your profile, or gain ${formatMonthsHuman(deficit)} more experience.`
      });
    }
  }

  return checks;
}

module.exports = {
  DEGREE_LEVELS,
  DEGREE_ORDER,
  EXPERIENCE_TYPES,
  GUIDANCE_NOTE,
  MAJOR_CATALOG,
  canonicalizeMajor,
  majorsMatch,
  computeTotalExperienceMonths,
  formatMonthsHuman,
  extractProfileRequirementsFromText,
  runProfileEligibilityChecks
};
