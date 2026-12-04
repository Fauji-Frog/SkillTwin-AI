process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const ragService = require('./src/services/ragService');
const { runGapAnalysis } = require('./src/services/aiService');
const { readDb, writeDb, generateId } = require('./src/services/store');

// Semantic encoder mapping synonyms/paraphrases to shared concept axes
function createSemanticConceptExtractor() {
  const axes = [
    // Axis 0: Frontend UI / React paraphrases
    ['react', 'reactjs', 'frontend', 'interfaces', 'component', 'components', 'hooks', 'single', 'page', 'responsive'],
    // Axis 1: Containerization / Docker paraphrases
    ['docker', 'container', 'containers', 'containerized', 'images', 'image', 'orchestration', 'microservices'],
    // Axis 2: SQL / Database paraphrases
    ['sql', 'postgres', 'postgresql', 'mysql', 'relational', 'database', 'tables', 'joins', 'queries'],
    // Axis 3: Unrelated noise
    ['baking', 'chocolate', 'flour', 'oven', 'cake', 'pastry']
  ];

  return async (text) => {
    const tokens = String(text || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
    const vec = [0.01, 0.01, 0.01, 0.01];
    for (const tok of tokens) {
      axes.forEach((kwList, axisIdx) => {
        if (kwList.includes(tok)) {
          vec[axisIdx] += 1;
        }
      });
    }
    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0)) || 1;
    return { data: new Float32Array(vec.map((v) => v / norm)) };
  };
}

function requestJson(baseUrl, method, reqPath, { token = null, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(reqPath, baseUrl);
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload = null;
    if (body !== null) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port,
        path: urlObj.pathname + urlObj.search,
        method,
        headers
      },
      (res) => {
        let chunks = '';
        res.on('data', (c) => (chunks += c));
        res.on('end', () => {
          let json = null;
          try {
            json = chunks ? JSON.parse(chunks) : null;
          } catch (_) {
            json = null;
          }
          resolve({ status: res.statusCode, body: json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runTests() {
  let server = null;

  try {
    ragService._setPipelineLoaderForTests(async () => createSemanticConceptExtractor());
    const embedModel = ragService.getEmbedModel();

    const profileA = 'profA_' + generateId();
    const profileB = 'profB_' + generateId();

    const reactSkillId = generateId();
    const dockerSkillId = generateId();
    const sqlSkillId = generateId();
    const k8sSkillId = generateId();

    const evReactId = generateId();
    const evNoiseId = generateId();
    const evOtherBId = generateId();

    // Paraphrased React text WITHOUT the literal word "React"
    const reactParaText = 'Built responsive single page frontend interfaces with reusable component hooks and state management across screens.';
    const noiseText = 'Freshly baked chocolate cake using organic flour and pre-heated oven temperature for pastry classes.';
    const dockerSecretBText = 'Student B deployed Docker containers and microservices images in automated DevOps pipelines.';

    const [reactVec, noiseVec, dockerBVec] = await ragService.embedTexts([
      reactParaText,
      noiseText,
      dockerSecretBText
    ]);

    const db = readDb();
    db.skills = [
      { id: reactSkillId, _id: reactSkillId, name: 'React', category: 'Frontend', synonyms: ['reactjs', 'frontend'] },
      { id: dockerSkillId, _id: dockerSkillId, name: 'Docker', category: 'DevOps', synonyms: ['container'] },
      { id: sqlSkillId, _id: sqlSkillId, name: 'SQL', category: 'Database', synonyms: ['postgresql'] },
      { id: k8sSkillId, _id: k8sSkillId, name: 'Kubernetes', category: 'DevOps', synonyms: ['k8s'] }
    ];
    db.evidenceChunks = [
      {
        id: generateId(),
        evidenceId: evReactId,
        studentProfileId: profileA,
        index: 0,
        text: reactParaText,
        model: embedModel,
        embedding: reactVec
      },
      {
        id: generateId(),
        evidenceId: evNoiseId,
        studentProfileId: profileA,
        index: 0,
        text: noiseText,
        model: embedModel,
        embedding: noiseVec
      },
      {
        // Belongs to Student B ONLY
        id: generateId(),
        evidenceId: evOtherBId,
        studentProfileId: profileB,
        index: 0,
        text: dockerSecretBText,
        model: embedModel,
        embedding: dockerBVec
      }
    ];
    writeDb(db);

    const studentSkills = [
      { studentProfileId: profileA, skillId: reactSkillId, skillName: 'React', level: 'Intermediate' },
      { studentProfileId: profileA, skillId: sqlSkillId, skillName: 'SQL', level: 'Intermediate' }
      // Docker and Kubernetes not recorded on Student A's profile
    ];
    const studentEvidences = [
      {
        id: evReactId,
        studentProfileId: profileA,
        skillId: reactSkillId,
        title: 'Frontend Capstone Report.pdf',
        status: 'processed',
        extractedText: reactParaText
      },
      {
        id: evNoiseId,
        studentProfileId: profileA,
        skillId: k8sSkillId,
        title: 'Unrelated Essay.txt',
        status: 'processed',
        extractedText: noiseText
      }
    ];
    const requirements = [
      { skillId: reactSkillId, skillName: 'React', category: 'Frontend', synonyms: ['reactjs'] },
      { skillId: sqlSkillId, skillName: 'SQL', category: 'Database', synonyms: ['postgresql'] },
      { skillId: dockerSkillId, skillName: 'Docker', category: 'DevOps', synonyms: ['container'] }
    ];

    // 1. Paraphrased match + missing_evidence + gap + isolation (Student B's Docker ignored)
    const analysis = await runGapAnalysis({
      profileId: profileA,
      requirements,
      studentSkills,
      studentEvidences,
      evidenceChunks: db.evidenceChunks.filter((c) => c.studentProfileId === profileA),
      skillCatalog: db.skills
    });

    const reactItem = analysis.items.find((i) => i.skillName === 'React');
    const sqlItem = analysis.items.find((i) => i.skillName === 'SQL');
    const dockerItem = analysis.items.find((i) => i.skillName === 'Docker');

    assert.strictEqual(reactItem.status, 'matched', 'Paraphrased React evidence must match via semantic similarity');
    assert.strictEqual(reactItem.bestEvidenceId, evReactId);
    assert.ok(reactItem.evidenceSnippet.includes('responsive single page frontend interfaces'));
    assert.ok(typeof reactItem.similarity === 'number' && reactItem.similarity >= 0.55);

    assert.strictEqual(sqlItem.status, 'missing_evidence', 'Recorded SQL without relevant evidence must be missing_evidence');
    assert.strictEqual(sqlItem.evidenceSnippet, '', 'missing_evidence must NEVER include snippet');
    assert.strictEqual(sqlItem.supportingEvidence.length, 0);

    assert.strictEqual(dockerItem.status, 'gap', 'Unrecorded Docker with only Student B chunks must be gap');
    assert.strictEqual(dockerItem.evidenceSnippet, '', 'gap must NEVER include snippet');
    assert.strictEqual(dockerItem.supportingEvidence.length, 0);
    console.log('[PASS] Semantic paraphrase matching, thresholds, zero-snippet gaps, and isolation verified.');

    // 2. Fallback when embedding service throws/fails
    ragService._setPipelineLoaderForTests(async () => {
      throw new Error('Embedding runtime crash simulation');
    });

    const literalReactEv = [
      {
        id: 'ev_literal_1',
        studentProfileId: profileA,
        skillId: reactSkillId,
        title: 'React Notes.txt',
        status: 'processed',
        extractedText: 'Implemented production React hooks and component routers for capstone project.'
      }
    ];
    const fallbackAnalysis = await runGapAnalysis({
      profileId: profileA,
      requirements: [{ skillId: reactSkillId, skillName: 'React', synonyms: ['reactjs'] }],
      studentSkills: [{ studentProfileId: profileA, skillId: reactSkillId, skillName: 'React', level: 'Intermediate' }],
      studentEvidences: literalReactEv,
      evidenceChunks: [
        {
          evidenceId: 'ev_literal_1',
          studentProfileId: profileA,
          text: literalReactEv[0].extractedText
        }
      ],
      skillCatalog: db.skills
    });
    assert.strictEqual(fallbackAnalysis.items[0].status, 'matched', 'Keyword fallback must still match literal proof when embedding fails');
    assert.ok(fallbackAnalysis.items[0].evidenceSnippet.includes('React hooks'));
    console.log('[PASS] Embedding model failure keyword fallback verified.');

    // 3. End-to-end analyze API latency (< 10s with 10 evidence files) & response contract
    ragService._setPipelineLoaderForTests(async () => createSemanticConceptExtractor());
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const reg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Task6 Student',
        email: 'task6.semantic@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(reg.status, 201);
    const token = reg.body.data.token;
    const regProfileId = reg.body.data.profile.id;

    // Seed 10 processed evidences with precomputed embeddings in JSON store
    const dbPerf = readDb();
    const catalogReact = dbPerf.skills.find((s) => s.name === 'React') || { id: reactSkillId, name: 'React' };
    await requestJson(baseUrl, 'POST', '/api/student-skills', {
      token,
      body: { skillName: 'React', level: 'Advanced' }
    });

    const dbUpdated = readDb();
    for (let i = 0; i < 10; i++) {
      const evId = generateId();
      dbUpdated.evidences.push({
        id: evId,
        _id: evId,
        studentProfileId: regProfileId,
        skillId: catalogReact.id || catalogReact._id,
        skillName: 'React',
        title: `Project Report #${i + 1}.pdf`,
        status: 'processed',
        extractedText: reactParaText
      });
      dbUpdated.evidenceChunks.push({
        id: generateId(),
        _id: generateId(),
        evidenceId: evId,
        studentProfileId: regProfileId,
        index: 0,
        text: reactParaText,
        model: ragService.getEmbedModel(),
        embedding: reactVec
      });
    }
    writeDb(dbUpdated);

    const circ = await requestJson(baseUrl, 'POST', '/api/job-circulars', {
      token,
      body: {
        title: 'Senior Frontend Developer',
        company: 'DH Labs',
        rawText: 'B.Sc. in CSE. Minimum 1 year experience with React and Docker.'
      }
    });
    assert.strictEqual(circ.status, 201);
    const circId = circ.body.data.circular.id || circ.body.data.circular._id;
    const reqIds = circ.body.data.requirements.map((r) => r.id || r._id);

    await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/confirm-requirements`, {
      token,
      body: { confirmedSkillIds: reqIds }
    });

    const t0 = Date.now();
    const analyzeRes = await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/analyze`, { token });
    const elapsedMs = Date.now() - t0;
    assert.strictEqual(analyzeRes.status, 201);
    assert.ok(elapsedMs < 10000, `Analysis took ${elapsedMs}ms (must be < 10000ms)`);
    assert.ok(Array.isArray(analyzeRes.body.data.profileChecks), 'Eligibility profileChecks must remain intact');
    assert.ok(typeof analyzeRes.body.data.durationMs === 'number');
    assert.ok(analyzeRes.body.data.disclaimer.includes('This is a guide, not an official decision.'));
    console.log(`[PASS] End-to-end analyze completed in ${elapsedMs}ms (< 10s target).`);

    console.log('ALL TASK 6 SEMANTIC GAP ANALYSIS TESTS PASSED.');
  } finally {
    ragService._setPipelineLoaderForTests(null);
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (originalDbRaw !== null) {
      fs.writeFileSync(dbFile, originalDbRaw, 'utf-8');
    } else if (fs.existsSync(dbFile)) {
      fs.unlinkSync(dbFile);
    }
  }
}

runTests().catch((err) => {
  console.error('Task 6 test failed:', err);
  process.exit(1);
});
