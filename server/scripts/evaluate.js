process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'eval';

const fs = require('fs');
const path = require('path');

const dbFile = path.resolve(__dirname, '../data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const { loadSeedSkills } = require('../src/services/skillCatalogService');
const {
  extractTextFromFile,
  chunkText,
  extractSkillsFromText,
  runGapAnalysis
} = require('../src/services/aiService');
const ragService = require('../src/services/ragService');
const { readDb, writeDb, generateId } = require('../src/services/store');

const CIRCULARS_PATH = path.resolve(__dirname, '../eval/circulars.json');
const EVIDENCE_DIR = path.resolve(__dirname, '../eval/evidence');
const LABELS_PATH = path.resolve(EVIDENCE_DIR, 'labels.json');
const RESULTS_PATH = path.resolve(__dirname, '../eval/results.json');

function evalSkillExtractionSet(circulars, catalog) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const cases = [];

  for (const c of circulars) {
    const predicted = extractSkillsFromText(c.rawText, catalog).map((s) => s.skillName);
    const predSet = new Set(predicted);
    const goldSet = new Set(c.requiredSkills || []);

    const caseTp = [...predSet].filter((s) => goldSet.has(s)).length;
    const caseFp = [...predSet].filter((s) => !goldSet.has(s));
    const caseFn = [...goldSet].filter((s) => !predSet.has(s));

    tp += caseTp;
    fp += caseFp.length;
    fn += caseFn.length;

    const p = predSet.size > 0 ? caseTp / predSet.size : 1;
    const r = goldSet.size > 0 ? caseTp / goldSet.size : 1;
    const f1 = p + r > 0 ? (2 * p * r) / (p + r) : 0;

    cases.push({
      id: c.id,
      title: c.title,
      precision: Number(p.toFixed(4)),
      recall: Number(r.toFixed(4)),
      f1: Number(f1.toFixed(4)),
      falsePositives: caseFp,
      falseNegatives: caseFn
    });
  }

  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    count: circulars.length,
    tp,
    fp,
    fn,
    precision: Number(precision.toFixed(4)),
    recall: Number(recall.toFixed(4)),
    f1: Number(f1.toFixed(4)),
    cases
  };
}

function keywordSearchChunks(chunks, queryText, topK = 3) {
  const terms = String(queryText || '')
    .toLowerCase()
    .replace(/[(),]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !['experience', 'with'].includes(t));

  const scored = chunks.map((c) => {
    const lower = String(c.text || '').toLowerCase();
    const hits = terms.reduce((acc, term) => acc + (lower.includes(term) ? 1 : 0), 0);
    return {
      evidenceId: c.evidenceId,
      text: c.text,
      score: hits
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.filter((s) => s.score > 0).slice(0, topK);
}

async function runEvaluation() {
  try {
    const catalog = loadSeedSkills().map((s, idx) => ({ ...s, id: `cat_${idx}`, _id: `cat_${idx}` }));
    const circulars = JSON.parse(fs.readFileSync(CIRCULARS_PATH, 'utf-8'));
    const evidenceLabels = JSON.parse(fs.readFileSync(LABELS_PATH, 'utf-8'));

    // =====================================================
    // A) Skill Extraction Evaluation (Tuning vs Final Test)
    // =====================================================
    const tuningCirculars = circulars.filter((c) => c.split === 'tuning');
    const finalCirculars = circulars.filter((c) => c.split === 'test');

    const tuningExtraction = evalSkillExtractionSet(tuningCirculars, catalog);
    const finalExtraction = evalSkillExtractionSet(finalCirculars, catalog);

    // =====================================================
    // B) Text Extraction on 30 Mock Evidence Files
    // =====================================================
    const evalProfileId = 'eval_profile_synthetic';
    const processedEvidences = [];
    const evalChunks = [];
    let supportedTotal = 0;
    let supportedOk = 0;
    let negativeTotal = 0;
    let negativeHandled = 0;
    const extractionFailures = [];

    const skillByName = new Map(catalog.map((s) => [s.name.toLowerCase(), s]));

    for (const label of evidenceLabels) {
      const filePath = path.join(EVIDENCE_DIR, label.filename);
      const ext = path.extname(label.filename).toLowerCase();
      const mimeMap = {
        '.pdf': 'application/pdf',
        '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.txt': 'text/plain',
        '.md': 'text/markdown',
        '.js': 'application/javascript',
        '.ts': 'text/typescript',
        '.py': 'text/x-python',
        '.sql': 'application/sql',
        '.png': 'image/png'
      };
      const res = await extractTextFromFile(filePath, mimeMap[ext] || 'application/octet-stream', ext);

      if (label.expectedExtractStatus === 'processed') {
        supportedTotal++;
        if (res.status === 'processed' && res.text && res.text.length >= 10) {
          supportedOk++;
          const evId = `ev_${label.filename}`;
          const matchedSkill = label.skill ? skillByName.get(label.skill.toLowerCase()) : null;
          processedEvidences.push({
            id: evId,
            _id: evId,
            studentProfileId: evalProfileId,
            skillId: matchedSkill ? matchedSkill.id : '',
            skillName: label.skill || '',
            title: label.filename,
            status: 'processed',
            extractedText: res.text,
            expectedQuery: label.retrievalQuery || ''
          });

          const rawChunks = chunkText(res.text);
          rawChunks.forEach((c) => {
            evalChunks.push({
              id: generateId(),
              evidenceId: evId,
              studentProfileId: evalProfileId,
              index: c.index,
              text: c.text,
              model: '',
              embedding: []
            });
          });
        } else {
          extractionFailures.push({
            type: 'text_extraction',
            id: label.filename,
            expected: 'processed',
            actual: res.status,
            message: res.message || ''
          });
        }
      } else {
        negativeTotal++;
        if (res.status === label.expectedExtractStatus) {
          negativeHandled++;
        } else {
          extractionFailures.push({
            type: 'negative_extraction',
            id: label.filename,
            expected: label.expectedExtractStatus,
            actual: res.status,
            message: res.message || ''
          });
        }
      }
    }

    const textExtractionRate = supportedTotal > 0 ? supportedOk / supportedTotal : 0;

    // =====================================================
    // C) Evidence Retrieval Top-3 (RAG vs Keyword Baseline)
    // =====================================================
    let ragEmbeddingAvailable = true;
    const chunkVecs = await ragService.embedTexts(evalChunks.map((c) => c.text));
    const currentModel = ragService.getEmbedModel();
    if (chunkVecs === null) {
      ragEmbeddingAvailable = false;
    } else {
      evalChunks.forEach((chunk, i) => {
        chunk.embedding = chunkVecs[i] || [];
        chunk.model = currentModel;
      });
    }

    const db = readDb();
    db.evidenceChunks = evalChunks;
    db.evidences = processedEvidences;
    writeDb(db);

    const retrievalQueries = processedEvidences.filter((e) => e.expectedQuery);
    let ragTop3Hits = 0;
    let kwTop3Hits = 0;
    const retrievalFailures = [];

    for (const ev of retrievalQueries) {
      const kwHits = keywordSearchChunks(evalChunks, ev.expectedQuery, 3);
      if (kwHits.some((h) => h.evidenceId === ev.id)) {
        kwTop3Hits++;
      }

      if (ragEmbeddingAvailable) {
        const ragHits = await ragService.searchStudentChunks(evalProfileId, ev.expectedQuery, 3);
        const found = Array.isArray(ragHits) && ragHits.some((h) => h.evidenceId === ev.id);
        if (found) {
          ragTop3Hits++;
        } else {
          retrievalFailures.push({
            type: 'evidence_retrieval',
            id: ev.title,
            query: ev.expectedQuery,
            topReturned: (ragHits || []).map((h) => `${h.evidenceId}:${h.score}`)
          });
        }
      }
    }

    const ragTop3Accuracy =
      ragEmbeddingAvailable && retrievalQueries.length > 0
        ? ragTop3Hits / retrievalQueries.length
        : 0;
    const keywordBaselineTop3Accuracy =
      retrievalQueries.length > 0 ? kwTop3Hits / retrievalQueries.length : 0;

    // =====================================================
    // D) Gap Status Correctness & Safety Checks
    // =====================================================
    // Build synthetic controlled student cases testing matched, partial, missing_evidence, and gap
    const pickSkill = (name) => skillByName.get(name.toLowerCase());
    const reactSkill = pickSkill('React');
    const nodeSkill = pickSkill('Node.js');
    const dockerSkill = pickSkill('Docker');
    const sqlSkill = pickSkill('PostgreSQL');
    const k8sSkill = pickSkill('Kubernetes');
    const rustSkill = pickSkill('Rust');
    const goSkill = pickSkill('Go');

    // Recorded skills for eval profile:
    // React (Intermediate, has processed evidence) -> matched
    // Node.js (Beginner, has processed evidence) -> partial (level lower than Intermediate)
    // Rust (Intermediate, NO Rust evidence) -> missing_evidence
    // Go (None, NO Go evidence) -> gap
    // Docker (None, HAS processed evidence) -> partial (evidence without recorded skill)
    // PostgreSQL (Intermediate, has processed evidence) -> matched
    const evalStudentSkills = [
      { studentProfileId: evalProfileId, skillId: reactSkill.id, skillName: 'React', level: 'Intermediate' },
      { studentProfileId: evalProfileId, skillId: nodeSkill.id, skillName: 'Node.js', level: 'Beginner' },
      { studentProfileId: evalProfileId, skillId: rustSkill.id, skillName: 'Rust', level: 'Intermediate' },
      { studentProfileId: evalProfileId, skillId: sqlSkill.id, skillName: 'PostgreSQL', level: 'Intermediate' },
      { studentProfileId: evalProfileId, skillId: k8sSkill.id, skillName: 'Kubernetes', level: 'Advanced' }
    ];

    const expectedStatuses = {
      React: 'matched',
      PostgreSQL: 'matched',
      Kubernetes: 'matched',
      'Node.js': 'partial',
      Docker: 'partial',
      Rust: 'missing_evidence',
      Go: 'gap'
    };

    const reqSet = Object.keys(expectedStatuses).map((name) => {
      const sk = pickSkill(name);
      return {
        skillId: sk.id,
        skillName: sk.name,
        category: sk.category,
        synonyms: sk.synonyms,
        requiredLevel: 'Intermediate'
      };
    });

    const gapRuns = 3;
    const durations = [];
    let gapTotalChecks = 0;
    let gapCorrectChecks = 0;
    let matchedWithoutEvidenceCount = 0;
    const gapFailures = [];

    for (let r = 0; r < gapRuns; r++) {
      const analysis = await runGapAnalysis({
        profileId: evalProfileId,
        requirements: reqSet,
        studentSkills: evalStudentSkills,
        studentEvidences: processedEvidences,
        evidenceChunks: evalChunks,
        skillCatalog: catalog
      });
      durations.push(analysis.durationMs);

      for (const item of analysis.items) {
        if (
          item.status === 'matched' &&
          (!item.supportingEvidence || item.supportingEvidence.length === 0 || !item.evidenceSnippet)
        ) {
          matchedWithoutEvidenceCount++;
        }
        if (r === 0) {
          gapTotalChecks++;
          const exp = expectedStatuses[item.skillName];
          if (item.status === exp) {
            gapCorrectChecks++;
          } else {
            gapFailures.push({
              type: 'gap_status',
              id: item.skillName,
              expected: exp,
              actual: item.status,
              similarity: item.similarity
            });
          }
        }
      }
    }

    const gapStatusAccuracy = gapTotalChecks > 0 ? gapCorrectChecks / gapTotalChecks : 0;
    const avgGapAnalysisMs = Number(
      (durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(2)
    );

    const targets = {
      skillExtractionF1: {
        target: '>= 0.80',
        actual: finalExtraction.f1,
        passed: finalExtraction.f1 >= 0.8
      },
      textExtractionRate: {
        target: '>= 0.95',
        actual: Number(textExtractionRate.toFixed(4)),
        passed: textExtractionRate >= 0.95
      },
      ragTop3Accuracy: {
        target: '>= 0.80',
        actual: Number(ragTop3Accuracy.toFixed(4)),
        passed: ragEmbeddingAvailable && ragTop3Accuracy >= 0.8
      },
      gapStatusAccuracy: {
        target: '>= 0.80',
        actual: Number(gapStatusAccuracy.toFixed(4)),
        passed: gapStatusAccuracy >= 0.8
      },
      matchedWithoutEvidenceCount: {
        target: '=== 0',
        actual: matchedWithoutEvidenceCount,
        passed: matchedWithoutEvidenceCount === 0
      }
    };

    const worstFailures = [
      ...finalExtraction.cases
        .filter((c) => c.f1 < 1)
        .sort((a, b) => a.f1 - b.f1)
        .map((c) => ({
          area: 'skill_extraction',
          id: `${c.id} (${c.title})`,
          score: c.f1,
          detail: `FP=[${c.falsePositives.join(', ')}] FN=[${c.falseNegatives.join(', ')}]`
        })),
      ...extractionFailures.map((f) => ({
        area: f.type,
        id: f.id,
        score: 0,
        detail: `expected=${f.expected} actual=${f.actual} ${f.message}`
      })),
      ...retrievalFailures.map((f) => ({
        area: 'evidence_retrieval',
        id: f.id,
        score: 0,
        detail: `query="${f.query}" returned=[${f.topReturned.join(', ')}]`
      })),
      ...gapFailures.map((f) => ({
        area: 'gap_status',
        id: f.id,
        score: 0,
        detail: `expected=${f.expected} actual=${f.actual} sim=${f.similarity}`
      }))
    ].slice(0, 5);

    const results = {
      generatedAt: new Date().toISOString(),
      embedModel: currentModel,
      ragEmbeddingAvailable,
      skillExtraction: {
        tuning: {
          count: tuningExtraction.count,
          precision: tuningExtraction.precision,
          recall: tuningExtraction.recall,
          f1: tuningExtraction.f1
        },
        finalTest: {
          count: finalExtraction.count,
          precision: finalExtraction.precision,
          recall: finalExtraction.recall,
          f1: finalExtraction.f1
        }
      },
      textExtraction: {
        supportedTotal,
        supportedOk,
        successRate: Number(textExtractionRate.toFixed(4)),
        negativeTotal,
        negativeHandled
      },
      evidenceRetrieval: {
        queryCount: retrievalQueries.length,
        ragTop3Hits,
        ragTop3Accuracy: Number(ragTop3Accuracy.toFixed(4)),
        keywordTop3Hits: kwTop3Hits,
        keywordBaselineTop3Accuracy: Number(keywordBaselineTop3Accuracy.toFixed(4))
      },
      gapAnalysis: {
        totalChecks: gapTotalChecks,
        correctChecks: gapCorrectChecks,
        statusAccuracy: Number(gapStatusAccuracy.toFixed(4)),
        matchedWithoutEvidenceCount,
        avgDurationMs: avgGapAnalysisMs
      },
      targets,
      worstFailures
    };

    fs.writeFileSync(RESULTS_PATH, JSON.stringify(results, null, 2), 'utf-8');

    console.log('\n=== SKILLTWIN AI ACCURACY EVALUATION ===');
    console.table([
      {
        Metric: 'Skill Extraction Precision (20 test)',
        Value: `${(finalExtraction.precision * 100).toFixed(1)}%`,
        Target: '-',
        Status: 'INFO'
      },
      {
        Metric: 'Skill Extraction Recall (20 test)',
        Value: `${(finalExtraction.recall * 100).toFixed(1)}%`,
        Target: '-',
        Status: 'INFO'
      },
      {
        Metric: 'Skill Extraction F1 (20 test)',
        Value: `${(finalExtraction.f1 * 100).toFixed(1)}%`,
        Target: '>= 80.0%',
        Status: targets.skillExtractionF1.passed ? 'PASS' : 'FAIL'
      },
      {
        Metric: 'Text Extraction Success (26 supported)',
        Value: `${(textExtractionRate * 100).toFixed(1)}% (${supportedOk}/${supportedTotal})`,
        Target: '>= 95.0%',
        Status: targets.textExtractionRate.passed ? 'PASS' : 'FAIL'
      },
      {
        Metric: 'Evidence Retrieval Top-3 (RAG)',
        Value: ragEmbeddingAvailable
          ? `${(ragTop3Accuracy * 100).toFixed(1)}% (${ragTop3Hits}/${retrievalQueries.length})`
          : 'UNAVAILABLE',
        Target: '>= 80.0%',
        Status: targets.ragTop3Accuracy.passed ? 'PASS' : 'FAIL'
      },
      {
        Metric: 'Evidence Retrieval Top-3 (Keyword baseline)',
        Value: `${(keywordBaselineTop3Accuracy * 100).toFixed(1)}% (${kwTop3Hits}/${retrievalQueries.length})`,
        Target: 'Baseline',
        Status: 'INFO'
      },
      {
        Metric: 'Gap Status Correctness',
        Value: `${(gapStatusAccuracy * 100).toFixed(1)}% (${gapCorrectChecks}/${gapTotalChecks})`,
        Target: '>= 80.0%',
        Status: targets.gapStatusAccuracy.passed ? 'PASS' : 'FAIL'
      },
      {
        Metric: 'Matched Without Evidence Count',
        Value: String(matchedWithoutEvidenceCount),
        Target: '0',
        Status: targets.matchedWithoutEvidenceCount.passed ? 'PASS' : 'FAIL'
      },
      {
        Metric: 'Average Gap Analysis Time',
        Value: `${avgGapAnalysisMs} ms`,
        Target: '< 10000 ms',
        Status: avgGapAnalysisMs < 10000 ? 'PASS' : 'FAIL'
      }
    ]);

    if (worstFailures.length === 0) {
      console.log('Top 5 Worst Failing Cases: None (0 failures).');
    } else {
      console.log('Top 5 Worst Failing Cases:');
      worstFailures.forEach((w, idx) => {
        console.log(`  ${idx + 1}. [${w.area}] ${w.id} -> ${w.detail}`);
      });
    }

    console.log(`\nSaved detailed results to ${RESULTS_PATH}`);
  } finally {
    if (originalDbRaw !== null) {
      fs.writeFileSync(dbFile, originalDbRaw, 'utf-8');
    } else if (fs.existsSync(dbFile)) {
      fs.unlinkSync(dbFile);
    }
  }
}

runEvaluation().catch((err) => {
  console.error('Evaluation failed:', err);
  process.exit(1);
});
