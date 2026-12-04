/**
 * Canonical major names, alias normalization, and human-readable display helpers.
 * Note: CSE and SWE are kept strictly distinct so SWE is never treated as CSE automatically.
 */

const MAJOR_DEFINITIONS = [
  {
    canonical: 'Computer Science and Engineering',
    short: 'CSE',
    aliases: [
      'cse',
      'c.s.e',
      'cs',
      'c.s',
      'computer science',
      'computer science and engineering',
      'computer science & engineering',
      'comp sci',
      'computer engineering'
    ]
  },
  {
    canonical: 'Software Engineering',
    short: 'SWE',
    aliases: [
      'swe',
      's.w.e',
      'se',
      'software engineering',
      'software development'
    ]
  },
  {
    canonical: 'Electrical and Electronic Engineering',
    short: 'EEE',
    aliases: [
      'eee',
      'e.e.e',
      'ee',
      'electrical and electronic engineering',
      'electrical & electronic engineering',
      'electrical and electronics engineering',
      'electrical engineering'
    ]
  },
  {
    canonical: 'Electronics and Telecommunication Engineering',
    short: 'ETE',
    aliases: [
      'ete',
      'e.t.e',
      'electronics and telecommunication engineering',
      'electronics & telecommunication engineering',
      'telecommunication engineering'
    ]
  },
  {
    canonical: 'Electronics and Communication Engineering',
    short: 'ECE',
    aliases: [
      'ece',
      'e.c.e',
      'electronics and communication engineering',
      'electronics & communication engineering'
    ]
  },
  {
    canonical: 'Information and Communication Technology',
    short: 'ICT',
    aliases: [
      'ict',
      'i.c.t',
      'information and communication technology',
      'information & communication technology'
    ]
  },
  {
    canonical: 'Information Technology',
    short: 'IT',
    aliases: [
      'it',
      'i.t',
      'information technology',
      'info tech'
    ]
  },
  {
    canonical: 'Computing and Information Systems',
    short: 'CIS',
    aliases: [
      'cis',
      'c.i.s',
      'computing and information systems',
      'computing & information systems'
    ]
  },
  {
    canonical: 'Management Information Systems',
    short: 'MIS',
    aliases: [
      'mis',
      'm.i.s',
      'management information systems'
    ]
  },
  {
    canonical: 'Data Science',
    short: 'Data Science',
    aliases: [
      'ds',
      'data science',
      'data science and analytics',
      'data analytics'
    ]
  },
  {
    canonical: 'Artificial Intelligence',
    short: 'AI',
    aliases: [
      'ai',
      'artificial intelligence',
      'ai and ml',
      'ai & ml',
      'machine learning'
    ]
  },
  {
    canonical: 'Cyber Security',
    short: 'Cyber Security',
    aliases: [
      'cyber security',
      'cybersecurity',
      'information security',
      'infosec'
    ]
  },
  {
    canonical: 'Mathematics',
    short: 'Mathematics',
    aliases: ['math', 'maths', 'mathematics', 'applied mathematics']
  },
  {
    canonical: 'Statistics',
    short: 'Statistics',
    aliases: ['stat', 'stats', 'statistics', 'applied statistics']
  },
  {
    canonical: 'Physics',
    short: 'Physics',
    aliases: ['physics', 'applied physics']
  },
  {
    canonical: 'Business Administration',
    short: 'BBA/MBA',
    aliases: ['bba', 'mba', 'business administration']
  }
];

const CANONICAL_MAJORS = MAJOR_DEFINITIONS.map((d) => d.canonical);

const ALIAS_TO_CANONICAL = new Map();
const CANONICAL_TO_SHORT = new Map();

for (const def of MAJOR_DEFINITIONS) {
  CANONICAL_TO_SHORT.set(def.canonical.toLowerCase(), def.short);
  ALIAS_TO_CANONICAL.set(def.canonical.toLowerCase(), def.canonical);
  for (const alias of def.aliases) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), def.canonical);
  }
}

const DEGREE_PREFIX_REGEX =
  /^(?:b\.?\s*sc\.?|b\.?\s*s\.?|b\.?\s*tech\.?|b\.?\s*e\.?|m\.?\s*sc\.?|m\.?\s*s\.?|m\.?\s*tech\.?|bachelor(?:\s+of\s+(?:science|engineering|technology|arts))?|master(?:\s+of\s+(?:science|engineering|technology|arts))?)\s*(?:in|of)?\s+/i;

/**
 * Resolves a raw major string to a known canonical major name, or null if unknown.
 */
function canonicalMajor(rawMajor) {
  if (!rawMajor || typeof rawMajor !== 'string') {
    return null;
  }

  const cleaned = rawMajor.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return null;
  }

  const directKey = cleaned.toLowerCase().replace(/\s*&\s*/g, ' and ');
  if (ALIAS_TO_CANONICAL.has(directKey)) {
    return ALIAS_TO_CANONICAL.get(directKey);
  }
  if (ALIAS_TO_CANONICAL.has(cleaned.toLowerCase())) {
    return ALIAS_TO_CANONICAL.get(cleaned.toLowerCase());
  }

  const stripped = cleaned.replace(DEGREE_PREFIX_REGEX, '').trim();
  if (stripped && stripped !== cleaned) {
    const strippedKey = stripped.toLowerCase().replace(/\s*&\s*/g, ' and ');
    if (ALIAS_TO_CANONICAL.has(strippedKey)) {
      return ALIAS_TO_CANONICAL.get(strippedKey);
    }
    if (ALIAS_TO_CANONICAL.has(stripped.toLowerCase())) {
      return ALIAS_TO_CANONICAL.get(stripped.toLowerCase());
    }
  }

  return null;
}

/**
 * Normalizes a major string into its canonical name if known,
 * or returns a cleaned/trimmed string otherwise.
 */
function normalizeMajor(rawMajor) {
  if (!rawMajor || typeof rawMajor !== 'string') {
    return '';
  }

  const cleaned = rawMajor.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return '';
  }

  return canonicalMajor(cleaned) || cleaned;
}

/**
 * Returns true if the student's major matches any allowed major after canonical normalization.
 */
function majorsMatch(studentMajor, allowedMajors = []) {
  const normalizedStudent = normalizeMajor(studentMajor);
  if (!normalizedStudent || !Array.isArray(allowedMajors) || allowedMajors.length === 0) {
    return false;
  }

  const studentKey = normalizedStudent.toLowerCase();
  return allowedMajors.some((allowed) => {
    const normAllowed = normalizeMajor(allowed);
    return normAllowed && normAllowed.toLowerCase() === studentKey;
  });
}

/**
 * Returns a concise human-readable label (e.g. "CSE") for a canonical/raw major.
 */
function getMajorDisplayLabel(major) {
  const canonical = normalizeMajor(major);
  if (!canonical) return '';
  return CANONICAL_TO_SHORT.get(canonical.toLowerCase()) || canonical;
}

/**
 * Formats allowed majors into readable text, e.g. "CSE or SWE".
 */
function formatAllowedMajors(allowedMajors = []) {
  if (!Array.isArray(allowedMajors) || allowedMajors.length === 0) {
    return '';
  }
  const uniqueLabels = [];
  const seen = new Set();
  for (const m of allowedMajors) {
    const label = getMajorDisplayLabel(m);
    if (label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      uniqueLabels.push(label);
    }
  }
  if (uniqueLabels.length === 0) return '';
  if (uniqueLabels.length === 1) return uniqueLabels[0];
  if (uniqueLabels.length === 2) return `${uniqueLabels[0]} or ${uniqueLabels[1]}`;
  return `${uniqueLabels.slice(0, -1).join(', ')}, or ${uniqueLabels[uniqueLabels.length - 1]}`;
}

module.exports = {
  MAJOR_DEFINITIONS,
  CANONICAL_MAJORS,
  canonicalMajor,
  normalizeMajor,
  majorsMatch,
  getMajorDisplayLabel,
  formatAllowedMajors
};
