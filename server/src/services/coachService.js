const mongoose = require('mongoose');
const StudentSkill = require('../models/StudentSkill');
const SkillGapReport = require('../models/SkillGapReport');
const AssessmentResult = require('../models/AssessmentResult');
const LearningResource = require('../models/LearningResource');
const EvidenceChunk = require('../models/EvidenceChunk');
const Evidence = require('../models/Evidence');
const Skill = require('../models/Skill');
const llmClient = require('./llmClient');
const ragService = require('./ragService');
const { extractSkillsFromText } = require('./aiService');
const { loadSeedSkills } = require('./skillCatalogService');
const { ELIGIBILITY_GUIDE_NOTE } = require('./eligibilityService');
const { readDb } = require('./store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

const MAX_STEPS = 5;
const OVERALL_TIMEOUT_MS = 20000;
const MAX_MESSAGE_LENGTH = 800;

async function loadActiveCatalog() {
  if (!isMongoReady()) {
    const db = readDb();
    if (Array.isArray(db.skills) && db.skills.length > 0) return db.skills;
    return loadSeedSkills().map((s, i) => ({ ...s, id: `seed_${i}` }));
  }
  const dbSkills = await Skill.find({ isActive: true }).lean();
  if (dbSkills.length > 0) return dbSkills;
  return loadSeedSkills();
}

/**
 * Builds isolated tool functions bound strictly to the authenticated student's profileId.
 * Request body or LLM arguments can never override profileId.
 */
function createStudentTools(profileId) {
  const pid = (profileId || '').toString();

  async function getSkills() {
    if (!pid) return [];
    if (!isMongoReady()) {
      const db = readDb();
      return (db.studentSkills || [])
        .filter((ss) => String(ss.studentProfileId || '') === pid)
        .map((ss) => {
          const skill = (db.skills || []).find(
            (s) => (s.id || s._id) === ss.skillId
          );
          return {
            skillName: skill?.name || ss.skillName || 'Skill',
            level: ss.level || 'Beginner',
            levelSource: ss.levelSource || 'self'
          };
        });
    }
    const list = await StudentSkill.find({ studentProfileId: pid }).populate('skillId').lean();
    return list.map((ss) => ({
      skillName: ss.skillId?.name || ss.skillName || 'Skill',
      level: ss.level || 'Beginner',
      levelSource: ss.levelSource || 'self'
    }));
  }

  async function searchEvidence(query) {
    const cleanQuery = typeof query === 'string' ? query.trim().slice(0, 200) : '';
    if (!pid || !cleanQuery) return [];

    let hits = await ragService.searchStudentChunks(pid, cleanQuery, 3);
    if (hits === null) {
      // Keyword search fallback restricted strictly to this student's chunks
      const terms = cleanQuery.toLowerCase().split(/\s+/).filter(Boolean);
      let chunks = [];
      if (!isMongoReady()) {
        const db = readDb();
        chunks = (db.evidenceChunks || []).filter(
          (c) => String(c.studentProfileId || '') === pid
        );
      } else {
        chunks = await EvidenceChunk.find({ studentProfileId: pid }).lean();
      }
      hits = chunks
        .map((c) => {
          const lower = String(c.text || '').toLowerCase();
          const matchedTerms = terms.filter((t) => lower.includes(t)).length;
          return {
            evidenceId: (c.evidenceId?._id || c.evidenceId || '').toString(),
            text: c.text,
            score: terms.length > 0 ? Number((matchedTerms / terms.length).toFixed(4)) : 0
          };
        })
        .filter((h) => h.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
    }

    // Filter meaningful hits (avoid returning noisy low-similarity unrelated snippets as proof)
    const relevantHits = (hits || []).filter((h) => {
      if (typeof h.score === 'number' && h.score >= 0.35) return true;
      const lowerText = String(h.text || '').toLowerCase();
      return cleanQuery
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
        .some((tok) => lowerText.includes(tok));
    });

    if (relevantHits.length === 0) return [];

    // Enrich with student's own evidence title cleanly
    if (!isMongoReady()) {
      const db = readDb();
      const evMap = new Map(
        (db.evidences || [])
          .filter((e) => String(e.studentProfileId || '') === pid)
          .map((e) => [(e.id || e._id || '').toString(), e.title || e.originalName])
      );
      return relevantHits.map((h) => ({
        evidenceId: h.evidenceId,
        title: evMap.get(h.evidenceId) || 'Uploaded Evidence',
        snippet: String(h.text || '').slice(0, 280),
        score: h.score
      }));
    }

    const evDocs = await Evidence.find({ studentProfileId: pid }).select('title originalName').lean();
    const evMap = new Map(evDocs.map((e) => [e._id.toString(), e.title || e.originalName]));
    return relevantHits.map((h) => ({
      evidenceId: h.evidenceId,
      title: evMap.get(h.evidenceId) || 'Uploaded Evidence',
      snippet: String(h.text || '').slice(0, 280),
      score: h.score
    }));
  }

  async function getLatestGapReport() {
    if (!pid) return null;
    let rep = null;
    if (!isMongoReady()) {
      const db = readDb();
      const ownReports = (db.reports || []).filter((r) => String(r.studentProfileId || '') === pid);
      if (ownReports.length === 0) return null;
      ownReports.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      rep = ownReports[0];
    } else {
      rep = await SkillGapReport.findOne({ studentProfileId: pid }).sort({ createdAt: -1 }).lean();
    }
    if (!rep) return null;
    return {
      jobTitle: rep.jobTitle,
      company: rep.company,
      matchScore: rep.matchScore,
      matchedCount: rep.matchedCount,
      partialCount: rep.partialCount,
      missingCount: rep.missingCount,
      gapCount: rep.gapCount,
      items: (rep.items || []).map((i) => ({
        skillName: i.skillName,
        status: i.status,
        studentLevel: i.studentLevel,
        bestEvidenceTitle: i.bestEvidenceTitle || ''
      }))
    };
  }

  async function getAssessmentHistory() {
    if (!pid) return [];
    if (!isMongoReady()) {
      const db = readDb();
      return (db.assessmentResults || [])
        .filter((r) => String(r.studentProfileId || '') === pid)
        .sort((a, b) => new Date(b.takenAt || b.createdAt || 0) - new Date(a.takenAt || a.createdAt || 0))
        .slice(0, 10)
        .map((r) => ({
          skillName: r.skillName,
          score: r.score,
          maxScore: r.maxScore,
          percent: r.percent,
          estimatedLevel: r.estimatedLevel,
          takenAt: r.takenAt || r.createdAt
        }));
    }
    const rows = await AssessmentResult.find({ studentProfileId: pid })
      .sort({ createdAt: -1 })
      .limit(10)
      .lean();
    return rows.map((r) => ({
      skillName: r.skillName,
      score: r.score,
      maxScore: r.maxScore,
      percent: r.percent,
      estimatedLevel: r.estimatedLevel,
      takenAt: r.takenAt || r.createdAt
    }));
  }

  async function getLearningResources(skill) {
    const cleanSkill = typeof skill === 'string' ? skill.trim().toLowerCase() : '';
    if (!cleanSkill) return [];
    if (!isMongoReady()) {
      const db = readDb();
      return (db.learningResources || [])
        .filter((r) => r.isActive !== false && String(r.skillName || '').toLowerCase() === cleanSkill)
        .map((r) => ({
          skillName: r.skillName,
          level: r.level,
          title: r.title,
          url: r.url,
          type: r.type,
          practiceTask: r.practiceTask || ''
        }));
    }
    const esc = cleanSkill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const docs = await LearningResource.find({
      isActive: true,
      skillName: new RegExp(`^${esc}$`, 'i')
    }).lean();
    return docs.map((r) => ({
      skillName: r.skillName,
      level: r.level,
      title: r.title,
      url: r.url,
      type: r.type,
      practiceTask: r.practiceTask || ''
    }));
  }

  return {
    getSkills,
    searchEvidence,
    getLatestGapReport,
    getAssessmentHistory,
    getLearningResources
  };
}

/**
 * Post-generation safety filter:
 * Removes any sentence stating "you have" / "you know" a catalog skill when searchEvidence
 * found no supporting evidence for that skill for this student.
 * Ensures the mandatory guide disclaimer is always present at the end.
 */
async function sanitizeCoachAnswer(rawAnswer, tools, catalog) {
  let text = String(rawAnswer || '').trim();
  if (!text) {
    return `Here is your skill summary based on your current profile records. ${ELIGIBILITY_GUIDE_NOTE}`;
  }

  // Strip trailing existing guide note before sentence filtering so we re-append cleanly once at the end
  text = text.replace(/This is a guide, not an official decision\.?/gi, '').trim();

  const rawSentences = text
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const evidenceCache = new Map();
  const keptSentences = [];

  for (const sentence of rawSentences) {
    const makesOwnershipClaim = /\byou\s+(?:have|know|already\s+know|already\s+have|possess|mastered|demonstrated)\b/i.test(
      sentence
    );
    if (!makesOwnershipClaim) {
      keptSentences.push(sentence);
      continue;
    }

    const mentionedSkills = extractSkillsFromText(sentence, catalog);
    if (mentionedSkills.length === 0) {
      keptSentences.push(sentence);
      continue;
    }

    let allSupported = true;
    for (const ms of mentionedSkills) {
      const key = ms.skillName.toLowerCase();
      if (!evidenceCache.has(key)) {
        const hits = await tools.searchEvidence(ms.skillName);
        evidenceCache.set(key, Array.isArray(hits) && hits.length > 0);
      }
      if (!evidenceCache.get(key)) {
        allSupported = false;
        break;
      }
    }

    if (allSupported) {
      keptSentences.push(sentence);
    }
  }

  const body = keptSentences.join(' ').trim();
  if (!body) {
    return `Based on your current records, upload verified evidence artifacts to substantiate additional skills. ${ELIGIBILITY_GUIDE_NOTE}`;
  }
  return `${body}\n\n${ELIGIBILITY_GUIDE_NOTE}`;
}

async function runRuleBasedCoach(message, tools, catalog) {
  const toolsUsed = [];
  const lower = String(message || '').toLowerCase();
  const mentioned = extractSkillsFromText(message, catalog);
  const parts = [];

  if (mentioned.length > 0) {
    const primarySkill = mentioned[0].skillName;
    const skills = await tools.getSkills();
    toolsUsed.push('getSkills');

    const evHits = await tools.searchEvidence(primarySkill);
    toolsUsed.push('searchEvidence');

    const resources = await tools.getLearningResources(primarySkill);
    toolsUsed.push('getLearningResources');

    const recorded = skills.find(
      (s) => String(s.skillName || '').toLowerCase() === primarySkill.toLowerCase()
    );
    if (recorded && evHits.length > 0) {
      parts.push(
        `For ${primarySkill}, your profile lists ${recorded.level} level and ${evHits.length} supporting evidence match(es) were found (for example "${evHits[0].title}").`
      );
    } else if (evHits.length > 0) {
      parts.push(
        `Found ${evHits.length} evidence match(es) related to ${primarySkill} in "${evHits[0].title}". Consider adding ${primarySkill} to your recorded skills profile.`
      );
    } else if (recorded) {
      parts.push(
        `${primarySkill} is recorded at ${recorded.level} level, but no processed evidence proves ${primarySkill} yet.`
      );
    } else {
      parts.push(`No verified evidence or skill record was found for ${primarySkill} yet.`);
    }

    if (resources.length > 0) {
      const rList = resources.slice(0, 2).map((r) => `${r.title} (${r.url})`).join('; ');
      parts.push(`Recommended learning resources: ${rList}.`);
    } else {
      parts.push(`Practice by building a focused project demonstrating ${primarySkill} and upload your code or report as evidence.`);
    }

    return {
      rawAnswer: parts.join(' '),
      toolsUsed: [...new Set(toolsUsed)]
    };
  }

  if (/\b(?:gap|gaps|report|circular|job|missing|match)\b/i.test(lower)) {
    const rep = await tools.getLatestGapReport();
    toolsUsed.push('getLatestGapReport');
    if (!rep) {
      parts.push('You have not generated a skill-gap report yet. Submit and analyze a job circular to identify gaps.');
    } else {
      const gapNames = rep.items
        .filter((i) => i.status === 'gap' || i.status === 'missing_evidence')
        .map((i) => i.skillName);
      parts.push(
        `Your latest report for ${rep.jobTitle} (${rep.company}) has a ${rep.matchScore}% match score (${rep.matchedCount} matched, ${rep.partialCount} partial, ${rep.missingCount} missing evidence, ${rep.gapCount} gaps).`
      );
      if (gapNames.length > 0) {
        parts.push(`Priority skills to address: ${gapNames.slice(0, 4).join(', ')}.`);
        const resList = await tools.getLearningResources(gapNames[0]);
        toolsUsed.push('getLearningResources');
        if (resList.length > 0) {
          parts.push(`Starter resource for ${gapNames[0]}: ${resList[0].title} (${resList[0].url}).`);
        }
      }
    }
    return { rawAnswer: parts.join(' '), toolsUsed: [...new Set(toolsUsed)] };
  }

  if (/\b(?:quiz|assessment|test|score|history|attempt)\b/i.test(lower)) {
    const hist = await tools.getAssessmentHistory();
    toolsUsed.push('getAssessmentHistory');
    if (hist.length === 0) {
      parts.push('No skill quiz attempts are recorded yet. Take an assessment on the Assessments page to verify your level.');
    } else {
      const summary = hist
        .slice(0, 3)
        .map((h) => `${h.skillName}: ${h.percent}% (${h.estimatedLevel})`)
        .join('; ');
      parts.push(`Your recent assessment results: ${summary}.`);
    }
    return { rawAnswer: parts.join(' '), toolsUsed: [...new Set(toolsUsed)] };
  }

  // General overview fallback using same student tools
  const skills = await tools.getSkills();
  toolsUsed.push('getSkills');
  const rep = await tools.getLatestGapReport();
  toolsUsed.push('getLatestGapReport');

  if (skills.length === 0 && !rep) {
    parts.push('Start by adding your skills, uploading project evidence files, and analyzing a job circular.');
  } else {
    parts.push(`You currently track ${skills.length} recorded skill(s).`);
    if (rep) {
      parts.push(`Latest target role "${rep.jobTitle}" match score is ${rep.matchScore}%.`);
    }
  }
  return { rawAnswer: parts.join(' '), toolsUsed: [...new Set(toolsUsed)] };
}

/**
 * Runs the AI Skill Coach for an authenticated student.
 * Uses up to 5 tool-calling steps with 20s overall timeout, strict profile isolation,
 * post-answer evidence claim verification, and deterministic rule-based fallback.
 */
async function askCoach({ profileId, message }) {
  const cleanMessage = String(message || '').trim();
  const tools = createStudentTools(profileId);
  const catalog = await loadActiveCatalog();

  if (!llmClient.isAvailable()) {
    const ruleRes = await runRuleBasedCoach(cleanMessage, tools, catalog);
    const answer = await sanitizeCoachAnswer(ruleRes.rawAnswer, tools, catalog);
    return {
      answer,
      mode: 'rules',
      toolsUsed: ruleRes.toolsUsed
    };
  }

  const deadline = Date.now() + OVERALL_TIMEOUT_MS;
  const toolsUsed = [];
  const transcript = [];

  const systemPrompt = [
    'You are the SkillTwin AI Skill Coach helping a single authenticated student.',
    'Rules:',
    '1. ONLY discuss the current student based on tool outputs. Never assume or fabricate user IDs.',
    '2. NEVER claim a student has or knows a skill unless searchEvidence returned supporting evidence.',
    '3. ONLY recommend learning resource URLs returned by getLearningResources.',
    '4. At each step reply with STRICT JSON: either {"tool": "<name>", "args": {...}} or {"final": "<concise helpful advice>"}.',
    'Allowed tools: getSkills(), searchEvidence({"query": "..."}), getLatestGapReport(), getAssessmentHistory(), getLearningResources({"skill": "..."}).'
  ].join('\n');

  let finalText = null;
  let llmFailed = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 500) {
      llmFailed = true;
      break;
    }

    const stepPrompt = [
      `Student question: ${cleanMessage}`,
      transcript.length > 0 ? `\nTool observations so far:\n${transcript.join('\n')}` : '',
      step === MAX_STEPS - 1
        ? '\nThis is your final step. Respond with {"final": "..."} summarizing what the tools found.'
        : '\nChoose the next tool or return {"final": "..."}.'
    ]
      .filter(Boolean)
      .join('\n');

    const reply = await llmClient.generateJson({
      system: systemPrompt,
      prompt: stepPrompt,
      schemaHint: '{"tool": string, "args": object} OR {"final": string}',
      timeoutMs: Math.min(remainingMs, 10000)
    });

    if (!reply || typeof reply !== 'object') {
      llmFailed = true;
      break;
    }

    if (typeof reply.final === 'string' && reply.final.trim()) {
      finalText = reply.final.trim();
      break;
    }

    const toolName = typeof reply.tool === 'string' ? reply.tool.trim() : '';
    const args = reply.args && typeof reply.args === 'object' ? reply.args : {};

    if (!Object.prototype.hasOwnProperty.call(tools, toolName)) {
      llmFailed = true;
      break;
    }

    let toolOutput;
    if (toolName === 'searchEvidence') {
      toolOutput = await tools.searchEvidence(args.query || cleanMessage);
    } else if (toolName === 'getLearningResources') {
      toolOutput = await tools.getLearningResources(args.skill || '');
    } else {
      toolOutput = await tools[toolName]();
    }

    toolsUsed.push(toolName);
    transcript.push(`Step ${step + 1} -> ${toolName}(${JSON.stringify(args)}) => ${JSON.stringify(toolOutput).slice(0, 1200)}`);
  }

  if (finalText) {
    const answer = await sanitizeCoachAnswer(finalText, tools, catalog);
    return {
      answer,
      mode: 'llm',
      toolsUsed: [...new Set(toolsUsed)]
    };
  }

  if (!llmFailed && transcript.length > 0) {
    // Hit MAX_STEPS (5) without explicit final -> fall back cleanly summarizing gathered tools
    const fallback = await runRuleBasedCoach(cleanMessage, tools, catalog);
    const mergedTools = [...new Set([...toolsUsed, ...fallback.toolsUsed])];
    const answer = await sanitizeCoachAnswer(fallback.rawAnswer, tools, catalog);
    return {
      answer,
      mode: 'llm',
      toolsUsed: mergedTools
    };
  }

  // LLM failed or timed out -> deterministic rule-based coach fallback
  const fallback = await runRuleBasedCoach(cleanMessage, tools, catalog);
  const answer = await sanitizeCoachAnswer(fallback.rawAnswer, tools, catalog);
  return {
    answer,
    mode: 'rules',
    toolsUsed: fallback.toolsUsed
  };
}

module.exports = {
  MAX_STEPS,
  OVERALL_TIMEOUT_MS,
  MAX_MESSAGE_LENGTH,
  createStudentTools,
  sanitizeCoachAnswer,
  runRuleBasedCoach,
  askCoach
};
