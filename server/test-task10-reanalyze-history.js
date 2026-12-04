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
const { seedAssessmentsJson } = require('./src/services/contentSeedService');
const { ensureSkillsCatalog } = require('./src/services/skillCatalogService');
const { readDb, writeDb, generateId } = require('./src/services/store');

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
    ragService._setPipelineLoaderForTests(async () => {
      throw new Error('Offline keyword fallback for test-task10');
    });

    await ensureSkillsCatalog();
    const initDb = readDb();
    seedAssessmentsJson(initDb);
    writeDb(initDb);

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Register Student A & Student B
    const regA = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Task10 Student A',
        email: 'task10.a@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(regA.status, 201);
    const tokenA = regA.body.data.token;
    const profileAId = regA.body.data.profile.id;

    const regB = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Task10 Student B',
        email: 'task10.b@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(regB.status, 201);
    const tokenB = regB.body.data.token;

    // 1. Submit circular & run initial analysis
    const circRes = await requestJson(baseUrl, 'POST', '/api/job-circulars', {
      token: tokenA,
      body: {
        title: 'Frontend Developer',
        company: 'SkillCorp',
        rawText: 'B.Sc. in CSE required. Strong skills in React and TypeScript required.'
      }
    });
    assert.strictEqual(circRes.status, 201);
    const circId = circRes.body.data.circular.id;
    const reqIds = circRes.body.data.requirements.map((r) => r.id);

    await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/confirm-requirements`, {
      token: tokenA,
      body: { confirmedSkillIds: reqIds }
    });

    const firstRep = await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/analyze`, {
      token: tokenA
    });
    assert.strictEqual(firstRep.status, 201);
    const firstReportId = firstRep.body.data.id;
    assert.strictEqual(firstRep.body.data.matchScore, 0);
    assert.strictEqual(firstRep.body.data.previousReportComparison, null);

    // 2. Student B CANNOT re-analyze Student A's circular
    const hijackRes = await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/analyze`, {
      token: tokenB
    });
    assert.strictEqual(hijackRes.status, 404, 'Another student must get 404 trying to re-analyze circular');

    // 3. Student A adds React skill, processed React evidence, and updates profile
    await requestJson(baseUrl, 'POST', '/api/student-skills', {
      token: tokenA,
      body: { skillName: 'React', level: 'Intermediate' }
    });
    await requestJson(baseUrl, 'PUT', '/api/profile', {
      token: tokenA,
      body: { major: 'CSE', degreeLevel: 'Bachelor' }
    });

    const dbEv = readDb();
    const reactSkill = dbEv.skills.find((s) => s.name === 'React');
    const evId = generateId();
    const reactText =
      'Built React hooks components and state management dashboards with comprehensive interactive tests across screens.';
    dbEv.evidences.push({
      id: evId,
      _id: evId,
      studentProfileId: profileAId,
      skillId: reactSkill.id,
      skillName: 'React',
      title: 'React Portfolio App.pdf',
      status: 'processed',
      extractedText: reactText
    });
    dbEv.evidenceChunks.push({
      id: generateId(),
      _id: generateId(),
      evidenceId: evId,
      studentProfileId: profileAId,
      index: 0,
      text: reactText,
      embedding: []
    });
    writeDb(dbEv);

    // 4. Re-analyze circular -> creates a NEW report, keeps old one, returns previousReportComparison
    const secondRep = await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/analyze`, {
      token: tokenA
    });
    assert.strictEqual(secondRep.status, 201);
    const secondReportId = secondRep.body.data.id;
    assert.notStrictEqual(secondReportId, firstReportId, 'Re-analyze must create a new report document');
    assert.ok(secondRep.body.data.matchScore > firstRep.body.data.matchScore);
    assert.ok(Array.isArray(secondRep.body.data.profileChecks) && secondRep.body.data.profileChecks.length === 3);

    const cmp = secondRep.body.data.previousReportComparison;
    assert.ok(cmp, 'previousReportComparison must be computed');
    assert.strictEqual(cmp.previousReportId, firstReportId);
    assert.strictEqual(cmp.previousScore, 0);
    assert.strictEqual(cmp.currentScore, secondRep.body.data.matchScore);
    assert.ok(cmp.scoreDelta > 0);
    const reactChange = cmp.changedSkills.find((c) => c.skillName === 'React');
    assert.ok(reactChange && reactChange.fromStatus === 'gap' && reactChange.toStatus === 'matched');

    // Old report MUST still exist in history
    const listReps = await requestJson(baseUrl, 'GET', '/api/reports', { token: tokenA });
    assert.strictEqual(listReps.status, 200);
    assert.strictEqual(listReps.body.data.length, 2, 'Both old and new reports must be kept in history');
    assert.strictEqual(listReps.body.data[0].id, secondReportId);
    assert.strictEqual(listReps.body.data[1].id, firstReportId);
    console.log('[PASS] Re-analyze creates second report, keeps history, computes diff, and blocks unauthorized access.');

    // 5. Assessment attempt history: Student A retakes twice, Student B takes once -> strict isolation
    const quizzesRes = await requestJson(baseUrl, 'GET', '/api/assessments', { token: tokenA });
    assert.strictEqual(quizzesRes.status, 200);
    const firstQuiz = quizzesRes.body.data[0];

    const dbQuiz = readDb();
    const rawQuiz = dbQuiz.assessments.find((a) => (a.id || a._id) === firstQuiz.id);
    const wrongAnswers = rawQuiz.questions.map((q) => (q.correctIndex + 1) % q.options.length);
    const rightAnswers = rawQuiz.questions.map((q) => q.correctIndex);

    await requestJson(baseUrl, 'POST', `/api/assessments/${firstQuiz.id}/submit`, {
      token: tokenA,
      body: { answers: wrongAnswers }
    });
    await new Promise((r) => setTimeout(r, 15));
    await requestJson(baseUrl, 'POST', `/api/assessments/${firstQuiz.id}/submit`, {
      token: tokenA,
      body: { answers: rightAnswers }
    });
    await requestJson(baseUrl, 'POST', `/api/assessments/${firstQuiz.id}/submit`, {
      token: tokenB,
      body: { answers: rightAnswers }
    });

    const histA = await requestJson(baseUrl, 'GET', '/api/assessments/history', { token: tokenA });
    const histB = await requestJson(baseUrl, 'GET', '/api/assessments/history', { token: tokenB });
    assert.strictEqual(histA.status, 200);
    assert.strictEqual(histB.status, 200);
    assert.strictEqual(histA.body.data.length, 2, 'Student A history must contain exactly 2 own attempts');
    assert.strictEqual(histB.body.data.length, 1, 'Student B history must contain exactly 1 own attempt');
    assert.strictEqual(histA.body.data[0].percent, 100, 'History must be ordered newest-first');
    assert.strictEqual(histA.body.data[1].percent, 0);
    console.log('[PASS] Assessment attempt history returns own attempts only in newest-first order.');

    console.log('ALL TASK 10 RE-ANALYZE & ATTEMPT HISTORY TESTS PASSED.');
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
  console.error('Task 10 test failed:', err);
  process.exit(1);
});
