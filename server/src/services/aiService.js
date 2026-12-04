const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pdf = require('pdf-parse');
const mammoth = require('mammoth');

/**
 * Extracts plain text from an uploaded evidence or circular file
 * Supports: PDF, DOCX, TXT, JS, JSX, TS, TSX, PY, JAVA, SQL, JSON, MD, HTML, CSS, C, CPP
 */
const extractTextFromFile = async (filePath, mimeType, extension) => {
  try {
    if (!fs.existsSync(filePath)) {
      return { status: 'failed', text: '', message: 'File not found on disk' };
    }

    const ext = (extension || path.extname(filePath)).toLowerCase();

    // 1. Text & Source Code Files
    const codeExtensions = [
      '.txt', '.js', '.jsx', '.ts', '.tsx', '.py', '.java',
      '.sql', '.cpp', '.c', '.cs', '.html', '.css', '.json', '.md'
    ];
    if (codeExtensions.includes(ext)) {
      const rawText = await fs.promises.readFile(filePath, 'utf-8');
      const text = rawText.trim();
      if (text.length < 10) {
        return { status: 'failed', text, message: 'Extracted text is too short (< 10 characters)' };
      }
      return { status: 'processed', text, message: null };
    }

    // 2. PDF Documents
    if (ext === '.pdf' || mimeType === 'application/pdf') {
      try {
        const buffer = await fs.promises.readFile(filePath);
        const pdfData = await pdf(buffer);
        const text = (pdfData.text || '').replace(/\s+/g, ' ').trim();
        if (text.length < 10) {
          return { status: 'failed', text, message: 'Could not extract readable text from PDF (empty or scanned image)' };
        }
        return { status: 'processed', text, message: null };
      } catch (pdfErr) {
        // Fallback for encrypted/corrupt PDFs
        return { status: 'failed', text: '', message: `PDF parsing error: ${pdfErr.message}` };
      }
    }

    // 3. DOCX Documents
    if (ext === '.docx' || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      try {
        const result = await mammoth.extractRawText({ path: filePath });
        const text = (result.value || '').replace(/\s+/g, ' ').trim();
        if (text.length < 10) {
          return { status: 'failed', text, message: 'DOCX file contains no readable text' };
        }
        return { status: 'processed', text, message: null };
      } catch (docxErr) {
        return { status: 'failed', text: '', message: `DOCX parsing error: ${docxErr.message}` };
      }
    }

    // Unsupported format
    return {
      status: 'unsupported',
      text: '',
      message: `Unsupported file format '${ext}'. Please upload PDF, DOCX, TXT, or source code files.`
    };
  } catch (err) {
    return { status: 'failed', text: '', message: err.message };
  }
};

const { chunkTextWords, searchStudentChunks } = require('./ragService');

const LEVEL_ORDER = {
  None: 0,
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3
};

function getSimThresholds() {
  const strongParsed = Number(process.env.STRONG_SIM);
  const weakParsed = Number(process.env.WEAK_SIM);
  return {
    strongSim: Number.isFinite(strongParsed) && process.env.STRONG_SIM !== undefined && process.env.STRONG_SIM !== ''
      ? strongParsed
      : 0.55,
    weakSim: Number.isFinite(weakParsed) && process.env.WEAK_SIM !== undefined && process.env.WEAK_SIM !== ''
      ? weakParsed
      : 0.35
  };
}

// Short/ambiguous skill names or synonyms whose lowercase form is a common English word
const CASE_SENSITIVE_TERMS = new Set(['go', 'rest', 'rag']);

function matchesSkillTerm(rawText, term) {
  if (!rawText || !term) return false;
  const trimmed = String(term).trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (CASE_SENSITIVE_TERMS.has(lower)) {
    const exactToken = lower === 'go' ? 'Go' : trimmed.toUpperCase();
    const escExact = exactToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-zA-Z0-9#+_])${escExact}([^a-zA-Z0-9#+_]|$)`);
    return regex.test(rawText);
  }

  const regex = new RegExp(`(^|[^a-zA-Z0-9#+_])${escaped}([^a-zA-Z0-9#+_]|$)`, 'i');
  return regex.test(rawText);
}

function containsAnyTerm(text, terms) {
  if (!text || !Array.isArray(terms) || terms.length === 0) return false;
  for (const term of terms) {
    if (matchesSkillTerm(text, term)) return true;
  }
  return false;
}

/**
 * Splits text into word-bounded chunks (250-350 words target, 50-word overlap, >= 20 words).
 */
const chunkText = (text, targetWords = 300, overlapWords = 50, minWords = 20) => {
  return chunkTextWords(text, { targetWords, overlapWords, minWords });
};

/**
 * Extracts skills from job text using word-boundary matching against the catalog
 */
const extractSkillsFromText = (text, skillsCatalog = []) => {
  if (!text || typeof text !== 'string') return [];
  const matched = [];
  const seenIds = new Set();

  for (const skill of skillsCatalog) {
    const sId = (skill.id || skill._id || '').toString();
    if (seenIds.has(sId)) continue;

    const terms = [skill.name, ...(skill.synonyms || [])];
    let isFound = false;
    let matchedTerm = skill.name;

    for (const term of terms) {
      if (matchesSkillTerm(text, term)) {
        isFound = true;
        matchedTerm = term;
        break;
      }
    }

    if (isFound) {
      seenIds.add(sId);
      matched.push({
        skillId: skill.id || skill._id,
        skillName: skill.name,
        category: skill.category || 'Technical',
        matchedTerm,
        importance: 'required',
        confirmed: false // Default to unconfirmed per FR-09
      });
    }
  }

  return matched;
};

function buildSkillTerms(req, skillCatalogMap) {
  const reqSkillId = (req.skillId?._id || req.skillId?.id || req.skillId || '').toString();
  const skillName = req.skillName || req.name || 'Required Skill';
  const catalogSkill = skillCatalogMap.get(reqSkillId) || skillCatalogMap.get(skillName.toLowerCase());
  const rawSynonyms = [
    ...(Array.isArray(req.synonyms) ? req.synonyms : []),
    ...(Array.isArray(req.skillId?.synonyms) ? req.skillId.synonyms : []),
    ...(Array.isArray(catalogSkill?.synonyms) ? catalogSkill.synonyms : [])
  ];
  const uniqueSyns = [...new Set(rawSynonyms.map((s) => String(s || '').trim()).filter(Boolean))];
  const skillTerms = [...new Set([skillName.toLowerCase(), ...uniqueSyns.map((s) => s.toLowerCase())])];
  return { skillName, reqSkillId, uniqueSyns, skillTerms };
}

function keywordMatchEvidences(studentEvidences, evidenceChunks, skillTerms) {
  const matches = [];
  for (const ev of studentEvidences) {
    if (ev.status !== 'processed') continue;
    const evId = (ev.id || ev._id || '').toString();
    const chunks = evidenceChunks.filter((c) => (c.evidenceId || '').toString() === evId);
    let foundSnippet = '';

    for (const chunk of chunks) {
      if (containsAnyTerm(chunk.text || '', skillTerms)) {
        foundSnippet = chunk.text;
        break;
      }
    }

    if (!foundSnippet && ev.extractedText && containsAnyTerm(ev.extractedText, skillTerms)) {
      const textLower = ev.extractedText.toLowerCase();
      for (const term of skillTerms) {
        const idx = textLower.indexOf(term);
        if (idx !== -1) {
          const start = Math.max(0, idx - 40);
          const end = Math.min(ev.extractedText.length, idx + 100);
          foundSnippet = ev.extractedText.substring(start, end).trim();
          break;
        }
      }
    }

    if (foundSnippet) {
      matches.push({
        evidenceId: evId,
        title: ev.title || ev.originalName || 'Uploaded Evidence',
        snippet: foundSnippet,
        confidence: 0.92,
        similarity: null
      });
    }
  }
  return matches;
}

/**
 * Core Gap Analysis Engine
 * Uses semantic search over stored student EvidenceChunk embeddings with STRONG_SIM / WEAK_SIM
 * thresholds, plus safe keyword fallback when embedding model is unavailable.
 * Statuses are always determined by deterministic rules and thresholds, never by an LLM.
 */
const runGapAnalysis = async ({
  profileId = null,
  requirements = [],
  studentSkills = [],
  studentEvidences = [],
  evidenceChunks = [],
  skillCatalog = []
}) => {
  const startTime = Date.now();
  const { strongSim, weakSim } = getSimThresholds();
  const gapItems = [];
  let matchedCount = 0;
  let partialCount = 0;
  let missingCount = 0;
  let gapCount = 0;

  const resolvedProfileId = (
    profileId ||
    studentSkills[0]?.studentProfileId ||
    studentEvidences[0]?.studentProfileId ||
    evidenceChunks[0]?.studentProfileId ||
    ''
  ).toString();

  const studentSkillMap = new Map();
  studentSkills.forEach((ss) => {
    const sId = (ss.skillId?._id || ss.skillId?.id || ss.skillId || '').toString();
    if (sId) studentSkillMap.set(sId, ss);
    const sName = (ss.skillId?.name || ss.skillName || '').toLowerCase();
    if (sName) studentSkillMap.set(sName, ss);
  });

  const skillCatalogMap = new Map();
  skillCatalog.forEach((s) => {
    const idStr = (s.id || s._id || '').toString();
    if (idStr) skillCatalogMap.set(idStr, s);
    if (s.name) skillCatalogMap.set(s.name.toLowerCase(), s);
  });

  const evidenceById = new Map();
  studentEvidences.forEach((ev) => {
    if (ev.status === 'processed') {
      evidenceById.set((ev.id || ev._id || '').toString(), ev);
    }
  });

  for (const req of requirements) {
    const { skillName, reqSkillId, uniqueSyns, skillTerms } = buildSkillTerms(req, skillCatalogMap);
    const studentSkill = studentSkillMap.get(reqSkillId) || studentSkillMap.get(skillName.toLowerCase());
    const studentLevel = studentSkill ? (studentSkill.level || 'Beginner') : 'None';
    const requiredLevel = req.requiredLevel || req.level || 'Intermediate';
    const meetsRequiredLevel =
      Boolean(studentSkill) && (LEVEL_ORDER[studentLevel] || 0) >= (LEVEL_ORDER[requiredLevel] || LEVEL_ORDER.Intermediate);

    const directlyTagged = studentEvidences.filter((e) => {
      const eSkillId = (e.skillId?._id || e.skillId?.id || e.skillId || '').toString();
      return eSkillId === reqSkillId && e.status === 'processed';
    });

    const queryText =
      uniqueSyns.length > 0
        ? `experience with ${skillName} (${uniqueSyns.slice(0, 6).join(', ')})`
        : `experience with ${skillName}`;

    // Query stored embeddings strictly for this student's profile
    let semanticHits = null;
    if (resolvedProfileId) {
      try {
        semanticHits = await searchStudentChunks(resolvedProfileId, queryText, 3);
      } catch (err) {
        console.warn(`[GapAnalysis] Semantic search error for "${skillName}", falling back to keywords:`, err.message);
        semanticHits = null;
      }
    }

    let contentMatchedEvidences = [];
    let bestSimilarity = null;
    let hasStrongProof = false;
    let hasWeakOrBetterProof = false;

    if (semanticHits === null) {
      // Embedding model unavailable -> keyword fallback
      if (resolvedProfileId) {
        console.warn(`[GapAnalysis] Embedding unavailable for "${skillName}"; using keyword fallback.`);
      }
      contentMatchedEvidences = keywordMatchEvidences(studentEvidences, evidenceChunks, skillTerms);
      hasStrongProof = contentMatchedEvidences.length > 0;
      hasWeakOrBetterProof = contentMatchedEvidences.length > 0;
    } else {
      // Filter semantic chunks to active processed student evidences and score rule thresholds
      const seenEvIds = new Set();
      for (const hit of semanticHits) {
        const evDoc = evidenceById.get(hit.evidenceId);
        // If studentEvidences was supplied, ensure chunk belongs to a processed evidence
        if (evidenceById.size > 0 && !evDoc) continue;

        const keywordHit = containsAnyTerm(hit.text || '', skillTerms);
        const simScore = typeof hit.score === 'number' ? hit.score : 0;

        if (simScore >= strongSim || keywordHit) {
          hasStrongProof = true;
          hasWeakOrBetterProof = true;
        } else if (simScore >= weakSim) {
          hasWeakOrBetterProof = true;
        }

        if (simScore >= weakSim || keywordHit) {
          if (bestSimilarity === null || simScore > bestSimilarity) {
            bestSimilarity = simScore;
          }
          if (!seenEvIds.has(hit.evidenceId)) {
            seenEvIds.add(hit.evidenceId);
            contentMatchedEvidences.push({
              evidenceId: hit.evidenceId,
              title: evDoc ? (evDoc.title || evDoc.originalName) : 'Uploaded Evidence',
              snippet: hit.text,
              confidence: Number(Math.max(simScore, keywordHit ? 0.85 : simScore).toFixed(2)),
              similarity: simScore
            });
          }
        }
      }

      // If chunks existed only in raw extractedText without stored chunk embeddings (e.g. legacy files)
      if (!hasWeakOrBetterProof && semanticHits.length === 0) {
        const kwFallback = keywordMatchEvidences(studentEvidences, evidenceChunks, skillTerms);
        if (kwFallback.length > 0) {
          contentMatchedEvidences = kwFallback;
          hasStrongProof = true;
          hasWeakOrBetterProof = true;
        }
      }
    }

    const hasTaggedEvidence = directlyTagged.length > 0;

    let status = 'gap';
    let reason = '';
    let combinedSupporting = [];
    let bestEvidenceId = null;
    let bestEvidenceTitle = '';
    let evidenceSnippet = '';
    let itemSimilarity = null;

    if (studentSkill && hasStrongProof && meetsRequiredLevel) {
      status = 'matched';
      matchedCount++;
      reason = `Strong match: Recorded at ${studentLevel} level and substantiated by ${contentMatchedEvidences.length} verified evidence artifact(s).`;
    } else if (hasWeakOrBetterProof || (studentSkill && hasTaggedEvidence)) {
      status = 'partial';
      partialCount++;
      if (!studentSkill && hasWeakOrBetterProof) {
        reason = `Partial match: Evidence found (${contentMatchedEvidences[0]?.title || 'uploaded file'}), though this skill is not yet recorded on your profile.`;
      } else if (studentSkill && !hasWeakOrBetterProof && hasTaggedEvidence) {
        reason = `Unverified match: Tagged in evidence metadata (${directlyTagged[0].title}), but semantic/keyword content proof fell below threshold.`;
      } else {
        reason = `Partial match: Evidence found, or recorded level (${studentLevel}) is below the ${requiredLevel} level.`;
      }
    } else if (studentSkill) {
      status = 'missing_evidence';
      missingCount++;
      reason = `Skill recorded at ${studentLevel} level, but no verified evidence above similarity threshold substantiates it.`;
    } else {
      status = 'gap';
      gapCount++;
      reason = `Skill required by circular is missing from your recorded skills and no evidence substantiates it.`;
    }

    // Never attach or show snippets for missing_evidence or gap
    if (status === 'matched' || status === 'partial') {
      combinedSupporting = [...contentMatchedEvidences];
      for (const tagged of directlyTagged) {
        const tId = (tagged.id || tagged._id || '').toString();
        if (!combinedSupporting.some((s) => s.evidenceId === tId)) {
          combinedSupporting.push({
            evidenceId: tId,
            title: tagged.title || tagged.originalName,
            snippet: tagged.description || `Tagged in evidence metadata (${tagged.title})`,
            confidence: 0.7,
            similarity: null
          });
        }
      }

      if (combinedSupporting.length > 0) {
        const top = combinedSupporting[0];
        bestEvidenceId = top.evidenceId || null;
        bestEvidenceTitle = top.title || '';
        evidenceSnippet = top.snippet || '';
        itemSimilarity = top.similarity !== undefined ? top.similarity : bestSimilarity;
      }
    }

    const itemId = crypto.randomBytes(12).toString('hex');
    gapItems.push({
      id: itemId,
      _id: itemId,
      skillId: reqSkillId,
      skillName,
      category: req.category || 'Technical',
      status,
      studentLevel,
      supportingEvidence: combinedSupporting,
      bestEvidenceId,
      bestEvidenceTitle,
      evidenceSnippet,
      similarity: itemSimilarity,
      reason,
      isFlagged: false,
      flagReason: ''
    });
  }

  const totalRequired = requirements.length;
  const matchScore =
    totalRequired > 0
      ? Math.min(100, Math.round(((matchedCount * 1.0 + partialCount * 0.5) / totalRequired) * 100))
      : 0;

  const durationMs = Date.now() - startTime;

  return {
    matchScore,
    totalRequired,
    matchedCount,
    partialCount,
    missingCount,
    gapCount,
    items: gapItems,
    durationMs
  };
};

module.exports = {
  extractTextFromFile,
  chunkText,
  extractSkillsFromText,
  runGapAnalysis
};
