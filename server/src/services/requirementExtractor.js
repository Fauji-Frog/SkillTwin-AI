const { MAJOR_DEFINITIONS, canonicalMajor } = require('../utils/majorAliases');

const VALID_DEGREE_LEVELS = ['Diploma', 'Bachelor', 'Master', 'PhD'];

const DEGREE_ORDER = {
  Diploma: 1,
  Bachelor: 2,
  Master: 3,
  PhD: 4
};

const WORD_NUMBERS = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10
};

// Abbreviations whose trailing period should NOT end a sentence
const NON_SENTENCE_ABBREVS = new Set([
  'b.sc', 'bsc', 'm.sc', 'msc', 'b.s', 'm.s', 'b.e', 'm.e',
  'b.tech', 'm.tech', 'ph.d', 'phd', 'c.s.e', 's.w.e', 'e.e.e',
  'e.t.e', 'e.c.e', 'i.c.t', 'i.t', 'c.s', 'e.g', 'i.e', 'etc',
  'min', 'max', 'yrs', 'yr', 'exp', 'no', 'sr', 'jr', 'hons', 'dr', 'mr', 'ms'
]);

/**
 * Splits circular text into exact substring sentences/clauses without breaking
 * inside abbreviations like "B.Sc.", "M.Sc.", "Ph.D.", or decimals like "1.5".
 */
function splitIntoSentences(text) {
  if (!text || typeof text !== 'string') return [];

  const results = [];
  const lines = text.split(/\r?\n+/);

  for (const rawLine of lines) {
    // Strip leading bullets/numbering while preserving an exact substring of text
    const strippedLine = rawLine.replace(/^\s*(?:[-*•●▪]+|\d+[.)])\s*/, '').trim();
    if (!strippedLine) continue;

    let start = 0;
    for (let i = 0; i < strippedLine.length; i++) {
      const ch = strippedLine[i];
      const next = strippedLine[i + 1] || '';

      const isSemicolonBreak = ch === ';' && /\s/.test(next);
      const isStrongPunct = (ch === '!' || ch === '?') && (i === strippedLine.length - 1 || /\s/.test(next));
      let isPeriodBreak = false;

      if (ch === '.' && i < strippedLine.length - 1 && /\s/.test(next)) {
        // Check token immediately before this period
        const before = strippedLine.slice(start, i);
        const tokenMatch = before.match(/([A-Za-z0-9.]+)$/);
        const token = tokenMatch ? tokenMatch[1].toLowerCase() : '';
        const afterWs = strippedLine.slice(i + 1).trimStart();
        const startsNewClause = /^[A-Z0-9•\-*]/.test(afterWs);
        const isSingleInitial = /^[a-z]$/.test(token);
        const isDecimal = /^\d+$/.test(token) && /^\d/.test(strippedLine[i + 1] || '');

        if (startsNewClause && !isSingleInitial && !isDecimal && !NON_SENTENCE_ABBREVS.has(token)) {
          isPeriodBreak = true;
        }
      }

      if (isSemicolonBreak || isStrongPunct || isPeriodBreak) {
        const piece = strippedLine.slice(start, i + 1).trim();
        if (piece) results.push(piece);
        start = i + 1;
      }
    }

    const tail = strippedLine.slice(start).trim();
    if (tail) results.push(tail);
  }

  return results;
}

const OPEN_MAJOR_REGEX =
  /\b(?:any\s+(?:relevant\s+)?(?:discipline|field|subject|major|graduate|background|degree|stream)s?|all\s+disciplines|irrespective\s+of\s+(?:discipline|major|field)|open\s+to\s+all\s+majors|or\s+(?:a\s+|any\s+)?(?:related|relevant|allied|similar|cognate|equivalent)\s+(?:field|discipline|subject|major|background|degree|area)s?|(?:related|relevant)\s+(?:field|discipline|subject)s?)\b/i;

const ACADEMIC_CONTEXT_REGEX =
  /\b(?:degree|b\.?\s*sc|bsc|b\.?\s*tech|btech|b\.?\s*e\.?|m\.?\s*sc|msc|m\.?\s*tech|mtech|m\.?\s*e\.?|diploma|bachelor(?:'?s|s)?|master(?:'?s|s)?|ph\.?\s*d|doctorate|honours|hons|bba|mba|graduate|graduates|major|majors|discipline|background|stream|qualification|faculty|department|undergraduate|postgraduate)\b/i;

// Build alias matchers sorted longest-first so multi-word phrases win over short codes
const SHORT_AMBIGUOUS_ALIASES = new Set(['cs', 'c.s', 'se', 'ee', 'it', 'i.t', 'ai', 'ds', 'math', 'maths', 'stat', 'stats', 'physics']);
const DEGREE_COUPLED_MAJORS = new Set(['bba', 'mba']);

const ALIAS_MATCHERS = [];
for (const def of MAJOR_DEFINITIONS) {
  const allTerms = [def.canonical, ...def.aliases];
  for (const term of allTerms) {
    const lower = term.toLowerCase();
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const isShortAmbiguous = SHORT_AMBIGUOUS_ALIASES.has(lower);
    const isBbaMba = DEGREE_COUPLED_MAJORS.has(lower);
    // Short 2-letter acronyms like IT, SE, CS, EE, AI, DS require uppercase when short
    const isTwoLetter = /^[a-z.]{2,4}$/i.test(term) && isShortAmbiguous && !['math', 'maths', 'stat', 'stats', 'physics'].includes(lower);
    const flags = isTwoLetter ? '' : 'i';
    const pattern = isTwoLetter ? escaped.toUpperCase() : escaped;
    const regex = new RegExp(`(^|[^A-Za-z0-9])${pattern}([^A-Za-z0-9]|$)`, flags);

    ALIAS_MATCHERS.push({
      term,
      lower,
      canonical: def.canonical,
      length: term.length,
      isShortAmbiguous,
      isBbaMba,
      regex
    });
  }
}
ALIAS_MATCHERS.sort((a, b) => b.length - a.length);

function overlapsSpan(spans, start, end) {
  return spans.some(([s, e]) => start < e && end > s);
}

/**
 * Extracts canonical majors from a single sentence/clause.
 * Returns { isOpen: boolean, majors: string[] }.
 */
function extractMajorsFromSentence(sentence) {
  if (!sentence) return { isOpen: false, majors: [] };

  if (OPEN_MAJOR_REGEX.test(sentence)) {
    return { isOpen: true, majors: [] };
  }

  const hasAcademicContext = ACADEMIC_CONTEXT_REGEX.test(sentence);
  const matched = [];
  const nonBbaMbaMatched = [];
  const usedSpans = [];

  // Normalize '&' to 'and' only for matching via a parallel string? Keep index exact on sentence,
  // and also check '&' aliases already in MAJOR_DEFINITIONS.
  for (const matcher of ALIAS_MATCHERS) {
    const globalRegex = new RegExp(matcher.regex.source, matcher.regex.flags.includes('i') ? 'gi' : 'g');
    let m;
    while ((m = globalRegex.exec(sentence)) !== null) {
      const prefixLen = m[1] ? m[1].length : 0;
      const suffixLen = m[2] ? m[2].length : 0;
      const matchStart = m.index + prefixLen;
      const matchEnd = m.index + m[0].length - suffixLen;

      if (overlapsSpan(usedSpans, matchStart, matchEnd)) {
        globalRegex.lastIndex = matchStart + 1;
        continue;
      }

      // Guard short/ambiguous tokens so phrases like "Java SE", "IT team", "AI tools" don't false-trigger
      if (matcher.isShortAmbiguous) {
        const surrounding = sentence.slice(Math.max(0, matchStart - 15), Math.min(sentence.length, matchEnd + 20));
        if (matcher.lower === 'se' && /\bjava\s+se\b/i.test(surrounding)) {
          globalRegex.lastIndex = matchStart + 1;
          continue;
        }
        if ((matcher.lower === 'it' || matcher.lower === 'i.t') && /\b(?:it\s+(?:team|department|support|tools?|services?|solutions?|infrastructure|industry|sector|operations|assets))\b/i.test(surrounding)) {
          globalRegex.lastIndex = matchStart + 1;
          continue;
        }
        const inMajorList = /[\/,]\s*(?:IT|CS|SE|EE|AI|DS|CSE|SWE|EEE|ICT)\b|\b(?:CSE|SWE|EEE|ICT|ETE|ECE|CIS|MIS)\s*[\/,]\s*/.test(surrounding);
        if (!hasAcademicContext && !inMajorList) {
          globalRegex.lastIndex = matchStart + 1;
          continue;
        }
      }

      usedSpans.push([matchStart, matchEnd]);
      matched.push({ canonical: matcher.canonical, isBbaMba: matcher.isBbaMba });
      if (!matcher.isBbaMba) {
        nonBbaMbaMatched.push(matcher.canonical);
      }
      globalRegex.lastIndex = matchEnd;
    }
  }

  // If sentence says e.g. "BBA or MBA in MIS", prefer the explicit "in MIS" major over generic Business Administration
  const hasExplicitInMajorAfterBba =
    /\b(?:bba|mba)\b(?:\s*(?:or|\/|,)\s*(?:bba|mba))*\s+in\s+/i.test(sentence) && nonBbaMbaMatched.length > 0;

  const finalList = hasExplicitInMajorAfterBba
    ? nonBbaMbaMatched
    : matched.map((item) => item.canonical);

  const unique = [];
  const seen = new Set();
  for (const name of finalList) {
    if (!seen.has(name)) {
      seen.add(name);
      unique.push(name);
    }
  }

  return { isOpen: false, majors: unique };
}

/**
 * Extracts minimum required degree level from a single sentence.
 */
function extractDegreeFromSentence(sentence) {
  if (!sentence) return null;

  const found = [];

  if (/\b(?:polytechnic\s+)?diploma\b/i.test(sentence)) {
    found.push('Diploma');
  }

  if (
    /\b(?:bachelor(?:'?s|s)?|b\.?\s*sc\.?|b\.?\s*tech\.?|btech|b\.?\s*e\.?|b\.?\s*a\.?|b\.?\s*com\.?|bba|honours|hons\.?|undergraduate(?:\s+degree)?)\b/i.test(sentence) ||
    /\bB\.?S\.?(?=\s+in\b|\s+degree\b|\s*\/|\/|\s+or\b|\b)/ .test(sentence)
  ) {
    found.push('Bachelor');
  }

  if (
    /\b(?:master(?:'?s|s)?|m\.?\s*sc\.?|m\.?\s*tech\.?|mtech|m\.?\s*e\.?|mba|m\.?\s*phil\.?|postgraduate(?:\s+degree)?)\b/i.test(sentence) ||
    /\bM\.?S\.?(?=\s+in\b|\s+degree\b|\s*\/|\/|\s+or\b|\b)/.test(sentence)
  ) {
    found.push('Master');
  }

  if (/\b(?:ph\.?\s*d\.?|doctorate|doctoral(?:\s+degree)?)\b/i.test(sentence)) {
    found.push('PhD');
  }

  if (found.length === 0) return null;

  // Return minimum required degree level (e.g., "Bachelor or Master" -> "Bachelor")
  found.sort((a, b) => DEGREE_ORDER[a] - DEGREE_ORDER[b]);
  return found[0];
}

function parseNumericToken(token) {
  if (!token) return null;
  const lower = String(token).toLowerCase().trim();
  if (Object.prototype.hasOwnProperty.call(WORD_NUMBERS, lower)) {
    return WORD_NUMBERS[lower];
  }
  const num = Number(lower);
  return Number.isFinite(num) ? num : null;
}

const DEGREE_DURATION_SUFFIX_REGEX =
  /^\s*(?:degree|bachelor|master|diploma|b\.?\s*sc|m\.?\s*sc|honours|hons|undergraduate|postgraduate|program|course|contract|bond)\b/i;

const NEGATED_FRESHER_REGEX =
  /\b(?:not\s+(?:for|suitable\s+for|open\s+to)\s+freshers?|freshers?\s+(?:need\s+not|should\s+not|cannot|can't|do\s+not|don't)\s+apply)\b/i;

const ZERO_EXPERIENCE_REGEX =
  /\b(?:no\s+(?:prior\s+|work\s+|previous\s+)?experience(?:\s+(?:is\s+)?(?:required|needed|necessary|mandatory))?|experience\s+(?:is\s+)?not\s+(?:required|needed|necessary|mandatory)|without\s+(?:any\s+)?experience|freshers?\s+(?:are\s+)?(?:welcome|encouraged|can\s+apply|may\s+apply|invited)|open\s+to\s+freshers?|fresh\s+graduates?\s+(?:are\s+)?(?:welcome|encouraged|can\s+apply|may\s+apply)?)\b/i;

/**
 * Extracts minimum required experience (in years) from a single sentence, or null.
 */
function extractExperienceFromSentence(sentence) {
  if (!sentence) return null;

  const hasExpKeyword = /\b(?:experience|exp\.?|fresher|freshers|fresh\s+graduate|fresh\s+graduates|work\s+history|industry)\b/i.test(sentence);
  const candidates = [];

  // 1. Explicit "no experience / freshers welcome / 0 years" (unless negated)
  if (!NEGATED_FRESHER_REGEX.test(sentence) && ZERO_EXPERIENCE_REGEX.test(sentence)) {
    candidates.push(0);
  }

  // 2. Year ranges: "2-4 years", "1 to 3 years", "0-2 years"
  const numWord = '(?:\\d+(?:\\.\\d+)?|zero|one|two|three|four|five|six|seven|eight|nine|ten)';
  const rangeRegex = new RegExp(
    `(${numWord})\\s*(?:-|–|—|to)\\s*(${numWord})\\s*\\+?\\s*(?:years?|yrs?)\\b`,
    'gi'
  );
  let match;
  while ((match = rangeRegex.exec(sentence)) !== null) {
    const after = sentence.slice(match.index + match[0].length);
    if (DEGREE_DURATION_SUFFIX_REGEX.test(after)) continue;
    const isExpContext = hasExpKeyword || /\b(?:of\s+)?(?:relevant\s+|work\s+)?(?:experience|exp)\b/i.test(after);
    if (!isExpContext) continue;
    const minVal = parseNumericToken(match[1]);
    if (minVal !== null && minVal >= 0 && minVal <= 50) {
      candidates.push(minVal);
    }
  }

  // 3. Single / minimum years: "2+ years", "at least 3 years", "minimum 1 year", "Minimum 2 years of experience"
  const minYearRegex = new RegExp(
    `(?:(?:at\\s+least|minimum(?:\\s+of)?|min\\.?)\\s+)?(${numWord})\\s*\\+?\\s*(?:years?|yrs?)\\b`,
    'gi'
  );
  while ((match = minYearRegex.exec(sentence)) !== null) {
    const after = sentence.slice(match.index + match[0].length);
    if (DEGREE_DURATION_SUFFIX_REGEX.test(after)) continue;
    const before = sentence.slice(Math.max(0, match.index - 25), match.index);
    const hasExpInMatch = /\b(?:at\s+least|minimum|min\.?)\b/i.test(before) || hasExpKeyword || /\b(?:of\s+)?(?:[a-z-]+\s+){0,3}(?:experience|exp)\b/i.test(after);
    if (!hasExpInMatch) continue;
    // Skip if this number was the upper bound of a range like "2-4 years"
    if (/[-–—]\s*$|to\s*$/i.test(before)) continue;
    const val = parseNumericToken(match[1]);
    if (val !== null && val >= 0 && val <= 50) {
      candidates.push(val);
    }
  }

  // 4. Months: "6 months", "18 months", "6-12 months"
  const monthRegex = new RegExp(
    `(${numWord})(?:\\s*(?:-|–|—|to)\\s*${numWord})?\\s*\\+?\\s*(?:months?|mos?)\\b`,
    'gi'
  );
  while ((match = monthRegex.exec(sentence)) !== null) {
    const after = sentence.slice(match.index + match[0].length);
    if (DEGREE_DURATION_SUFFIX_REGEX.test(after)) continue;
    if (!hasExpKeyword && !/\b(?:internship|project|work|relevant)\b/i.test(sentence)) continue;
    const months = parseNumericToken(match[1]);
    if (months !== null && months >= 0 && months <= 600) {
      candidates.push(Number((months / 12).toFixed(2)));
    }
  }

  if (candidates.length === 0) return null;

  // If "freshers welcome" AND an explicit positive year range like "1-2 years; freshers can also apply", minimum is 0.
  // Wait: if "Fresh graduates with 1 year of experience" -> prefer explicit positive requirement unless "freshers welcome/encouraged/no experience".
  const hasExplicitZeroPhrase = /\b(?:no\s+(?:prior\s+|work\s+)?experience|experience\s+(?:is\s+)?not\s+required|freshers?\s+(?:are\s+)?(?:welcome|encouraged|can\s+apply)|0\s*\+?\s*years?)\b/i.test(sentence);
  const positiveCandidates = candidates.filter((v) => v > 0);
  if (positiveCandidates.length > 0 && !hasExplicitZeroPhrase) {
    return Math.min(...positiveCandidates);
  }
  return Math.min(...candidates);
}

/**
 * Deterministic rule-based profile requirement extraction from job circular text.
 */
function extractProfileRequirementsRuleBased(text) {
  const emptyResult = {
    allowedMajors: [],
    minDegreeLevel: null,
    minExperienceYears: null,
    sourceText: {
      major: '',
      degree: '',
      experience: ''
    }
  };

  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    return emptyResult;
  }

  const sentences = splitIntoSentences(text);

  let hasOpenMajor = false;
  const allowedMajors = [];
  const seenMajors = new Set();
  const majorSources = [];

  const degreeCandidates = [];
  const degreeSources = [];

  const expCandidates = [];
  const expSources = [];

  for (const sentence of sentences) {
    // Majors
    const majorRes = extractMajorsFromSentence(sentence);
    if (majorRes.isOpen) {
      hasOpenMajor = true;
      majorSources.push(sentence);
    } else if (majorRes.majors.length > 0) {
      majorSources.push(sentence);
      for (const m of majorRes.majors) {
        if (!seenMajors.has(m)) {
          seenMajors.add(m);
          allowedMajors.push(m);
        }
      }
    }

    // Degree
    const deg = extractDegreeFromSentence(sentence);
    if (deg) {
      degreeCandidates.push(deg);
      degreeSources.push(sentence);
    }

    // Experience
    const exp = extractExperienceFromSentence(sentence);
    if (exp !== null) {
      expCandidates.push(exp);
      expSources.push(sentence);
    }
  }

  const finalMajors = hasOpenMajor ? [] : allowedMajors;
  let finalDegree = null;
  if (degreeCandidates.length > 0) {
    degreeCandidates.sort((a, b) => DEGREE_ORDER[a] - DEGREE_ORDER[b]);
    finalDegree = degreeCandidates[0];
  }

  const finalExp = expCandidates.length > 0 ? Math.min(...expCandidates) : null;

  return {
    allowedMajors: finalMajors,
    minDegreeLevel: finalDegree,
    minExperienceYears: finalExp,
    sourceText: {
      major: [...new Set(majorSources)].join(' '),
      degree: [...new Set(degreeSources)].join(' '),
      experience: [...new Set(expSources)].join(' ')
    }
  };
}

const CANDIDATE_SENTENCE_REGEX =
  /\b(?:degree|major|discipline|field|graduate|graduates|fresher|freshers|bachelor|master|diploma|phd|ph\.d|b\.?\s*sc|bsc|m\.?\s*sc|msc|b\.?\s*tech|m\.?\s*tech|bba|mba|experience|years?|yrs?|months?|qualification|eligibility)\b/i;

/**
 * Calls optional Gemini or Ollama endpoint ONLY with candidate sentences for fields still left empty by rules.
 * Returns parsed JSON object or null on any failure.
 */
async function callOptionalLlm(candidateSentences) {
  if (!candidateSentences || candidateSentences.length === 0) return null;

  const geminiKey = process.env.GEMINI_API_KEY;
  const ollamaUrl = process.env.OLLAMA_URL || process.env.OLLAMA_BASE_URL;
  if (!geminiKey && !ollamaUrl) return null;

  const prompt = [
    'Extract job eligibility requirements from ONLY the following circular sentences.',
    'Return strict JSON with exact shape:',
    '{"allowedMajors": string[], "minDegreeLevel": "Diploma"|"Bachelor"|"Master"|"PhD"|null, "minExperienceYears": number|null, "sourceText": {"major": string, "degree": string, "experience": string}}',
    'Rules: If "any discipline" or "or related field" is mentioned, set allowedMajors to []. Copy the exact verbatim sentence from the input into sourceText.',
    '',
    'Sentences:',
    ...candidateSentences.map((s) => `- ${s}`)
  ].join('\n');

  try {
    if (geminiKey) {
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0 }
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return null;
      const json = await res.json();
      const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      return raw ? JSON.parse(raw) : null;
    }

    if (ollamaUrl) {
      const base = ollamaUrl.replace(/\/+$/, '');
      const model = process.env.OLLAMA_MODEL || 'llama3.2';
      const res = await fetch(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          prompt,
          format: 'json',
          stream: false
        }),
        signal: AbortSignal.timeout(8000)
      });
      if (!res.ok) return null;
      const json = await res.json();
      return json?.response ? JSON.parse(json.response) : null;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Merges rule-based extraction with optional verified LLM fallback.
 * Rule-based always wins when it found a value; LLM may only fill empty fields,
 * and an LLM value is accepted ONLY if its sourceText literally exists in circular text.
 */
function mergeWithVerifiedLlm(ruleResult, llmResult, originalText) {
  if (!llmResult || typeof llmResult !== 'object' || typeof originalText !== 'string') {
    return ruleResult;
  }

  const merged = {
    allowedMajors: [...ruleResult.allowedMajors],
    minDegreeLevel: ruleResult.minDegreeLevel,
    minExperienceYears: ruleResult.minExperienceYears,
    sourceText: { ...ruleResult.sourceText }
  };

  const llmSource = llmResult.sourceText && typeof llmResult.sourceText === 'object' ? llmResult.sourceText : {};

  // Major: only fill if rules found neither strict majors nor an open-major source sentence
  if (merged.allowedMajors.length === 0 && !merged.sourceText.major) {
    const src = typeof llmSource.major === 'string' ? llmSource.major.trim() : '';
    if (src && originalText.includes(src) && !OPEN_MAJOR_REGEX.test(src) && Array.isArray(llmResult.allowedMajors)) {
      const resolved = llmResult.allowedMajors
        .map((m) => canonicalMajor(m))
        .filter(Boolean);
      if (resolved.length > 0) {
        merged.allowedMajors = [...new Set(resolved)];
        merged.sourceText.major = src;
      }
    }
  }

  // Degree: only fill if rules left minDegreeLevel null
  if (merged.minDegreeLevel === null) {
    const src = typeof llmSource.degree === 'string' ? llmSource.degree.trim() : '';
    const deg = llmResult.minDegreeLevel;
    if (src && originalText.includes(src) && VALID_DEGREE_LEVELS.includes(deg)) {
      merged.minDegreeLevel = deg;
      merged.sourceText.degree = src;
    }
  }

  // Experience: only fill if rules left minExperienceYears null
  if (merged.minExperienceYears === null) {
    const src = typeof llmSource.experience === 'string' ? llmSource.experience.trim() : '';
    const exp = llmResult.minExperienceYears;
    if (src && originalText.includes(src) && typeof exp === 'number' && Number.isFinite(exp) && exp >= 0 && exp <= 50) {
      merged.minExperienceYears = exp;
      merged.sourceText.experience = src;
    }
  }

  return merged;
}

/**
 * Extracts structured profileRequirements from a job circular text.
 * Uses deterministic rules first, then optional LLM fallback if configured and any field is still empty.
 *
 * @param {string} text
 * @returns {Promise<{allowedMajors: string[], minDegreeLevel: string|null, minExperienceYears: number|null, sourceText: {major: string, degree: string, experience: string}}>}
 */
async function extractProfileRequirements(text, options = {}) {
  const ruleResult = extractProfileRequirementsRuleBased(text);

  if (!text || typeof text !== 'string' || text.trim().length === 0) {
    return ruleResult;
  }

  const needsMajor = ruleResult.allowedMajors.length === 0 && !ruleResult.sourceText.major;
  const needsDegree = ruleResult.minDegreeLevel === null;
  const needsExp = ruleResult.minExperienceYears === null;

  if (!needsMajor && !needsDegree && !needsExp) {
    return ruleResult;
  }

  const hasLlmEnv = Boolean(process.env.GEMINI_API_KEY || process.env.OLLAMA_URL || process.env.OLLAMA_BASE_URL);
  const llmFn = typeof options.llmFn === 'function' ? options.llmFn : (hasLlmEnv ? callOptionalLlm : null);
  if (!llmFn) {
    return ruleResult;
  }

  try {
    const candidateSentences = splitIntoSentences(text).filter((s) => CANDIDATE_SENTENCE_REGEX.test(s));
    if (candidateSentences.length === 0) {
      return ruleResult;
    }
    const llmResult = await llmFn(candidateSentences);
    return mergeWithVerifiedLlm(ruleResult, llmResult, text);
  } catch {
    return ruleResult;
  }
}

module.exports = {
  VALID_DEGREE_LEVELS,
  splitIntoSentences,
  extractProfileRequirementsRuleBased,
  mergeWithVerifiedLlm,
  extractProfileRequirements
};
