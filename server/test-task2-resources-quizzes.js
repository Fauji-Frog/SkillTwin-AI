const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const app = require('./src/app');
const { readDb, writeDb, generateId } = require('./src/services/store');
const {
  loadSeedAssessments,
  loadSeedResources,
  seedLearningResourcesJson,
  seedAssessmentsJson
} = require('./src/services/contentSeedService');

function request(port, method, reqPath, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const reqHeaders = { ...headers };
    if (payload) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(payload);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = data ? JSON.parse(data) : null;
          } catch {
            parsed = data;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function validateSeedFiles() {
  console.log('\n--- 1. SEED DATA VALIDATION (learningResources.json & assessments.json) ---');
  const resources = loadSeedResources();
  assert(resources.length >= 7, `Expected >= 7 learning resources, got ${resources.length}`);
  for (const r of resources) {
    assert(r.skillName && r.title && r.url.startsWith('https://'), `Invalid resource: ${JSON.stringify(r)}`);
    assert(['Beginner', 'Intermediate', 'Advanced'].includes(r.level));
  }

  const assessments = loadSeedAssessments();
  const requiredSkills = ['JavaScript', 'Node.js', 'React', 'Python', 'SQL', 'Git', 'Docker', 'HTML', 'CSS', 'MongoDB'];
  for (const skill of requiredSkills) {
    const found = assessments.find((a) => a.skillName === skill);
    assert(found, `Missing assessment for skill: ${skill}`);
    assert(
      Array.isArray(found.questions) && found.questions.length >= 5,
      `Assessment for ${skill} must have >= 5 questions`
    );
    for (const q of found.questions) {
      assert(typeof q.text === 'string' && q.text.trim().length > 0);
      assert(Array.isArray(q.options) && q.options.length >= 4);
      assert(Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < q.options.length);
      assert(typeof q.explanation === 'string' && q.explanation.trim().length > 0);
    }
  }
  console.log(`  [PASS] Validated ${resources.length} learning resources and ${assessments.length} assessments (5+ MCQs each)`);
}

async function runIntegrationTests() {
  console.log('\n--- 2. INTEGRATION TESTS: DB-Backed Learning Paths, Quizzes & Idempotent Seeding ---');

  const dataFile = path.resolve(__dirname, 'data/db.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDbSnapshot = hadDataFile ? fs.readFileSync(dataFile, 'utf-8') : null;

  process.env.DB_FALLBACK = 'true';

  // Reset to clean JSON store for isolated test run
  writeDb({
    users: [],
    profiles: [],
    skills: [],
    studentSkills: [],
    evidences: [],
    evidenceChunks: [],
    jobCirculars: [],
    jobRequirements: [],
    reports: [],
    learningPaths: [],
    learningResources: [],
    assessments: [],
    assessmentResults: []
  });

  // Test idempotent seeding (running twice must NOT duplicate)
  seedLearningResourcesJson();
  seedLearningResourcesJson();
  seedAssessmentsJson();
  seedAssessmentsJson();

  const seededDb = readDb();
  assert.strictEqual(seededDb.learningResources.length, loadSeedResources().length, 'Resources must not duplicate on double seed');
  assert.strictEqual(seededDb.assessments.length, loadSeedAssessments().length, 'Assessments must not duplicate on double seed');
  console.log('  [PASS] Double seeding is idempotent (0 duplicates)');

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const ts = Date.now();
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Task2 Student A',
      email: `task2_a_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regA.status, 201);
    const authA = { Authorization: `Bearer ${regA.body.data.token}` };
    const profileIdA = regA.body.data.profile.id;

    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Task2 Student B',
      email: `task2_b_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regB.status, 201);
    const authB = { Authorization: `Bearer ${regB.body.data.token}` };

    // Modify Docker resource title in DB to prove controller reads from DB (not hardcoded)
    const db = readDb();
    const dockerRes = db.learningResources.find((r) => r.skillName === 'Docker');
    dockerRes.title = 'DB-Verified Docker Guide';

    const reportId = generateId();
    db.reports.push({
      id: reportId,
      _id: reportId,
      studentProfileId: profileIdA,
      circularId: generateId(),
      jobTitle: 'Cloud Systems Engineer',
      company: 'TestCorp',
      matchScore: 20,
      totalRequired: 2,
      matchedCount: 0,
      partialCount: 0,
      missingCount: 0,
      gapCount: 2,
      items: [
        { id: generateId(), skillName: 'Docker', status: 'gap', studentLevel: 'None', reason: 'No evidence' },
        { id: generateId(), skillName: 'Rust', status: 'gap', studentLevel: 'None', reason: 'No evidence' }
      ],
      createdAt: new Date().toISOString()
    });
    writeDb(db);

    // Learning Path: Student B must be blocked (404)
    const crossPath = await request(port, 'GET', `/api/learning-paths/${reportId}`, null, authB);
    assert.strictEqual(crossPath.status, 404, 'Student B must not access Student A report learning path');

    // Learning Path: Student A gets DB resource for Docker and "No curated resource yet" (no invented URL) for Rust
    const pathRes = await request(port, 'GET', `/api/learning-paths/${reportId}`, null, authA);
    assert.strictEqual(pathRes.status, 200);
    const steps = pathRes.body.data.steps;
    assert.strictEqual(steps.length, 2);

    const dockerStep = steps.find((s) => s.skillName === 'Docker');
    assert.strictEqual(dockerStep.title, 'DB-Verified Docker Guide', 'Learning path must read from database');
    assert.strictEqual(dockerStep.url, 'https://docs.docker.com/get-started/');

    const rustStep = steps.find((s) => s.skillName === 'Rust');
    assert(rustStep.title.includes('No curated resource yet'), 'Missing skill must say "No curated resource yet"');
    assert.strictEqual(rustStep.url, '', 'Must never invent links when no curated resource exists');
    assert(rustStep.practiceTask && rustStep.practiceTask.length > 10, 'Practice task must still be provided');
    console.log('  [PASS] Learning path reads from DB, handles missing resources safely, and enforces isolation');

    // Assessments: list and detail must NEVER leak correctIndex or explanation
    const listRes = await request(port, 'GET', '/api/assessments', null, authA);
    assert.strictEqual(listRes.status, 200);
    assert.strictEqual(listRes.body.data.length, 10);
    assert(!JSON.stringify(listRes.body.data).includes('correctIndex'), 'List endpoint leaked correctIndex');

    const pySummary = listRes.body.data.find((a) => a.skillName === 'Python');
    const detailRes = await request(port, 'GET', `/api/assessments/${pySummary.id}`, null, authA);
    assert.strictEqual(detailRes.status, 200);
    const detailStr = JSON.stringify(detailRes.body.data);
    assert(!detailStr.includes('correctIndex'), 'Quiz detail leaked correctIndex');
    assert(!detailStr.includes('explanation'), 'Quiz detail leaked explanation before submit');
    console.log('  [PASS] Assessment endpoints never leak answers or explanations');

    // Submit all correct answers for Python -> 5/5 (100%, Advanced)
    const pySeed = loadSeedAssessments().find((a) => a.skillName === 'Python');
    const allRight = pySeed.questions.map((q) => q.correctIndex);
    const passRes = await request(
      port,
      'POST',
      `/api/assessments/${pySummary.id}/submit`,
      { answers: allRight },
      authA
    );
    assert.strictEqual(passRes.status, 200);
    assert.strictEqual(passRes.body.data.score, 5);
    assert.strictEqual(passRes.body.data.percent, 100);
    assert.strictEqual(passRes.body.data.estimatedLevel, 'Advanced');

    // Submit wrong answers -> lowers score (1/5 -> 20%, Beginner)
    const mostlyWrong = pySeed.questions.map((q, idx) => (idx === 0 ? q.correctIndex : (q.correctIndex + 1) % 4));
    const lowRes = await request(
      port,
      'POST',
      `/api/assessments/${pySummary.id}/submit`,
      { answers: mostlyWrong },
      authA
    );
    assert.strictEqual(lowRes.status, 200);
    assert.strictEqual(lowRes.body.data.score, 1);
    assert.strictEqual(lowRes.body.data.percent, 20);
    assert.strictEqual(lowRes.body.data.estimatedLevel, 'Beginner');
    console.log('  [PASS] Quiz scoring and level estimation verified (wrong answers lower score)');
  } finally {
    server.close();
    if (hadDataFile && originalDbSnapshot !== null) {
      fs.writeFileSync(dataFile, originalDbSnapshot, 'utf-8');
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
}

async function main() {
  validateSeedFiles();
  await runIntegrationTests();
  console.log('\n=== ALL TASK 2 RESOURCE & QUIZ TESTS PASSED ===\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
