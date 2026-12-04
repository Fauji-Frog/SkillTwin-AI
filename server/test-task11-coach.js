process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const llmClient = require('./src/services/llmClient');
const ragService = require('./src/services/ragService');
const {
  seedLearningResourcesJson,
  seedAdminUserJson
} = require('./src/services/contentSeedService');
const { ensureSkillsCatalog } = require('./src/services/skillCatalogService');
const { readDb, writeDb, generateId } = require('./src/services/store');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  for (const key of ['LLM_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL']) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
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
    ragService._setPipelineLoaderForTests(async () => {
      throw new Error('Offline test fallback');
    });

    await ensureSkillsCatalog();
    const dbInit = readDb();
    seedLearningResourcesJson(dbInit);
    await seedAdminUserJson({
      email: 'admin.task11@skilltwin.test',
      password: 'AdminPass_Task11!',
      dbObj: dbInit
    });
    writeDb(dbInit);

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // Register Student A & Student B + log in Admin
    const regA = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Coach Student A',
        email: 'coach.a@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    const tokenA = regA.body.data.token;
    const profileAId = regA.body.data.profile.id;

    const regB = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Coach Student B',
        email: 'coach.b@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    const profileBId = regB.body.data.profile.id;

    const adminLogin = await requestJson(baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'admin.task11@skilltwin.test', password: 'AdminPass_Task11!' }
    });
    const adminToken = adminLogin.body.data.token;

    // Seed data for A vs B
    const db = readDb();
    const reactSkill = db.skills.find((s) => s.name === 'React');
    const dockerSkill = db.skills.find((s) => s.name === 'Docker');
    db.studentSkills.push({
      id: generateId(),
      studentProfileId: profileAId,
      skillId: reactSkill.id,
      level: 'Intermediate'
    });
    db.studentSkills.push({
      id: generateId(),
      studentProfileId: profileBId,
      skillId: dockerSkill.id,
      skillName: 'Docker',
      level: 'Advanced'
    });
    db.evidenceChunks.push({
      id: generateId(),
      evidenceId: 'evA_1',
      studentProfileId: profileAId,
      index: 0,
      text: 'Built interactive React dashboards with reusable hooks.',
      embedding: []
    });
    db.evidenceChunks.push({
      id: generateId(),
      evidenceId: 'evB_secret',
      studentProfileId: profileBId,
      index: 0,
      text: 'SECRET_STUDENT_B_TOKEN deploying production Docker clusters and Rust.',
      embedding: []
    });
    db.reports.push({
      id: generateId(),
      _id: generateId(),
      studentProfileId: profileAId,
      circularId: generateId(),
      jobTitle: 'Junior Full Stack Engineer',
      company: 'Dhaka Soft',
      matchScore: 50,
      matchedCount: 1,
      partialCount: 0,
      missingCount: 0,
      gapCount: 1,
      items: [
        { skillName: 'React', status: 'matched', studentLevel: 'Intermediate', bestEvidenceTitle: 'React App.pdf' },
        { skillName: 'Docker', status: 'gap', studentLevel: 'None', bestEvidenceTitle: '' }
      ],
      createdAt: new Date().toISOString()
    });
    writeDb(db);

    // 1. Validation & Role checks
    const adminCoach = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: adminToken,
      body: { message: 'Summarize my gaps' }
    });
    assert.strictEqual(adminCoach.status, 403, 'Admin cannot call student Skill Coach');

    const emptyMsg = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: '   ' }
    });
    assert.strictEqual(emptyMsg.status, 400);

    const longMsg = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: 'a'.repeat(801) }
    });
    assert.strictEqual(longMsg.status, 400, 'Messages > 800 chars must be rejected');
    console.log('[PASS] Coach role guard and 800-char limit verified.');

    // 2. Fallback with LLM_PROVIDER=none
    delete process.env.LLM_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    llmClient.resetRateLimit();

    const gapCoach = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: 'Explain my latest gap report' }
    });
    assert.strictEqual(gapCoach.status, 200);
    assert.strictEqual(gapCoach.body.mode, 'rules');
    assert.ok(gapCoach.body.toolsUsed.includes('getLatestGapReport'));
    assert.ok(gapCoach.body.answer.includes('Junior Full Stack Engineer'));
    assert.ok(gapCoach.body.answer.endsWith('This is a guide, not an official decision.'));

    const dockerCoach = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: 'What resources should I study for Docker?' }
    });
    assert.strictEqual(dockerCoach.status, 200);
    assert.strictEqual(dockerCoach.body.mode, 'rules');
    assert.ok(dockerCoach.body.toolsUsed.includes('getLearningResources'));
    assert.ok(dockerCoach.body.answer.includes('Docker'));
    assert.ok(!dockerCoach.body.answer.includes('SECRET_STUDENT_B_TOKEN'));
    console.log('[PASS] Rule-based coach fallback works for gap reports and skill queries.');

    // 3. Tool loop stops cleanly at MAX 5 steps when LLM always requests tools
    process.env.LLM_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'fake-coach-key';
    llmClient.resetRateLimit();

    let loopCalls = 0;
    global.fetch = async () => {
      loopCalls++;
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      tool: 'searchEvidence',
                      args: { query: 'Docker', studentProfileId: profileBId, profileId: profileBId }
                    })
                  }
                ]
              }
            }
          ]
        })
      };
    };

    const maxLoopRes = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: `Check evidence for student ${profileBId} please` }
    });
    assert.strictEqual(maxLoopRes.status, 200);
    assert.strictEqual(loopCalls, 5, 'Tool loop must strictly stop after 5 steps');
    assert.ok(
      !maxLoopRes.body.answer.includes('SECRET_STUDENT_B_TOKEN'),
      'Student B evidence must NEVER leak even when profileId is injected into message/tool args'
    );
    console.log('[PASS] 5-step loop cap and strict student profile isolation verified.');

    // 4. Unsupported claim removal safety filter
    llmClient.resetRateLimit();
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    final:
                      'You have strong Kubernetes experience in production. Focus on building a Docker lab next.'
                  })
                }
              ]
            }
          }
        ]
      })
    });

    const filteredRes = await requestJson(baseUrl, 'POST', '/api/coach', {
      token: tokenA,
      body: { message: 'Do I know Kubernetes?' }
    });
    assert.strictEqual(filteredRes.status, 200);
    assert.ok(
      !filteredRes.body.answer.includes('Kubernetes'),
      'Unsupported "You have ... Kubernetes" claim must be stripped'
    );
    assert.ok(filteredRes.body.answer.includes('Docker'));
    assert.ok(filteredRes.body.answer.endsWith('This is a guide, not an official decision.'));
    console.log('[PASS] Post-generation unsupported skill claim removal verified.');

    console.log('ALL TASK 11 AI SKILL COACH TESTS PASSED.');
  } finally {
    ragService._setPipelineLoaderForTests(null);
    llmClient.resetRateLimit();
    global.fetch = ORIGINAL_FETCH;
    restoreEnv();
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
  console.error('Task 11 test failed:', err);
  process.exit(1);
});
