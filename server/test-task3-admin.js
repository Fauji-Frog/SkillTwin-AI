process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const { readDb, writeDb } = require('./src/services/store');
const {
  seedAdminUserJson,
  seedAssessmentsJson,
  seedLearningResourcesJson
} = require('./src/services/contentSeedService');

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
        res.on('data', (c) => {
          chunks += c;
        });
        res.on('end', () => {
          let json = null;
          try {
            json = chunks ? JSON.parse(chunks) : null;
          } catch (_) {
            json = null;
          }
          resolve({ status: res.statusCode, body: json, raw: chunks });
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
    // 1. Admin seed skipping when env vars missing
    const skipRes = await seedAdminUserJson({ email: '', password: '' });
    assert.strictEqual(skipRes.skipped, true, 'Missing ADMIN_EMAIL/ADMIN_PASSWORD must skip safely');
    assert.strictEqual(skipRes.seeded, false);

    // Prepare isolated JSON state in test
    const seedDb = readDb();
    seedLearningResourcesJson(seedDb);
    seedAssessmentsJson(seedDb);
    await seedAdminUserJson({
      email: 'admin.task3@skilltwin.test',
      password: 'AdminPass_Test123!',
      dbObj: seedDb
    });
    // Idempotency check: second seed does not duplicate admin user
    const countBefore = seedDb.users.filter((u) => u.email === 'admin.task3@skilltwin.test').length;
    await seedAdminUserJson({
      email: 'admin.task3@skilltwin.test',
      password: 'AdminPass_Test123!',
      dbObj: seedDb
    });
    const countAfter = seedDb.users.filter((u) => u.email === 'admin.task3@skilltwin.test').length;
    assert.strictEqual(countBefore, 1);
    assert.strictEqual(countAfter, 1, 'Admin seeding must be idempotent');
    writeDb(seedDb);

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 2. Register student & login admin
    const studentReg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Task3 Student',
        email: 'student.task3@skilltwin.test',
        password: 'StudentPass_Test123!',
        confirmPassword: 'StudentPass_Test123!'
      }
    });
    assert.strictEqual(studentReg.status, 201, `Student register failed: ${studentReg.raw}`);
    const studentToken = studentReg.body.data.token;
    const studentUserId = studentReg.body.data.user.id;

    const adminLogin = await requestJson(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'admin.task3@skilltwin.test',
        password: 'AdminPass_Test123!'
      }
    });
    assert.strictEqual(adminLogin.status, 200, `Admin login failed: ${adminLogin.raw}`);
    const adminToken = adminLogin.body.data.token;
    const adminUserId = adminLogin.body.data.user.id;

    // 3. Student token MUST get 403 on every /api/admin/* route
    const adminRoutesForStudentCheck = [
      ['GET', '/api/admin/users'],
      ['PATCH', `/api/admin/users/${studentUserId}`, { isActive: false }],
      ['GET', '/api/admin/resources'],
      ['POST', '/api/admin/resources', { skillName: 'Rust', level: 'Beginner', title: 'Book', url: 'https://doc.rust-lang.org/book/' }],
      ['PUT', '/api/admin/resources/fakeid', { title: 'X' }],
      ['DELETE', '/api/admin/resources/fakeid'],
      ['GET', '/api/admin/assessments'],
      ['POST', '/api/admin/assessments', { skillName: 'Rust', text: 'Q?', options: ['A', 'B'], correctIndex: 0 }],
      ['PUT', '/api/admin/assessments/fakeid/questions/fakeq', { text: 'Q2?', options: ['A', 'B'], correctIndex: 0 }],
      ['DELETE', '/api/admin/assessments/fakeid/questions/fakeq'],
      ['GET', '/api/admin/settings'],
      ['PUT', '/api/admin/settings', { key: 'x', value: 1 }]
    ];

    for (const [method, routePath, body] of adminRoutesForStudentCheck) {
      const r = await requestJson(baseUrl, method, routePath, { token: studentToken, body: body || null });
      assert.strictEqual(r.status, 403, `Student should get 403 on ${method} ${routePath}, got ${r.status}`);
    }
    console.log('[PASS] Student gets 403 on all /api/admin/* routes.');

    // 4. Admin token MUST get 403 (or 404) on EVERY student data route
    const studentDataRoutes = [
      ['GET', '/api/evidence'],
      ['POST', '/api/evidence'],
      ['GET', '/api/evidence/search?q=node'],
      ['GET', '/api/evidence/some-id'],
      ['DELETE', '/api/evidence/some-id'],
      ['GET', '/api/reports'],
      ['GET', '/api/reports/some-id'],
      ['POST', '/api/reports/some-id/items/item-id/flag'],
      ['GET', '/api/job-circulars'],
      ['POST', '/api/job-circulars'],
      ['GET', '/api/job-circulars/some-id'],
      ['POST', '/api/job-circulars/some-id/confirm-requirements'],
      ['PUT', '/api/job-circulars/some-id/profile-requirements'],
      ['POST', '/api/job-circulars/some-id/analyze'],
      ['GET', '/api/profile'],
      ['PUT', '/api/profile'],
      ['POST', '/api/profile/experience'],
      ['GET', '/api/learning-paths/some-id'],
      ['GET', '/api/dashboard/stats'],
      ['GET', '/api/student-skills'],
      ['POST', '/api/student-skills'],
      ['DELETE', '/api/student-skills/some-id'],
      ['GET', '/api/assessments'],
      ['POST', '/api/assessments/some-id/submit']
    ];

    for (const [method, routePath] of studentDataRoutes) {
      const r = await requestJson(baseUrl, method, routePath, { token: adminToken });
      assert.ok(
        r.status === 403 || r.status === 404,
        `Admin must get 403 or 404 on student route ${method} ${routePath}, got ${r.status}`
      );
    }
    console.log('[PASS] Admin gets 403/404 on all student data routes.');

    // 5. GET /api/admin/users never returns password hashes + self-protection
    const usersRes = await requestJson(baseUrl, 'GET', '/api/admin/users', { token: adminToken });
    assert.strictEqual(usersRes.status, 200);
    assert.ok(Array.isArray(usersRes.body.data) && usersRes.body.data.length >= 2);
    for (const u of usersRes.body.data) {
      assert.strictEqual(u.passwordHash, undefined, 'passwordHash must never be exposed');
    }

    const selfDemote = await requestJson(baseUrl, 'PATCH', `/api/admin/users/${adminUserId}`, {
      token: adminToken,
      body: { role: 'student' }
    });
    assert.strictEqual(selfDemote.status, 400, 'Admin cannot demote self');

    const selfDisable = await requestJson(baseUrl, 'PATCH', `/api/admin/users/${adminUserId}`, {
      token: adminToken,
      body: { isActive: false }
    });
    assert.strictEqual(selfDisable.status, 400, 'Admin cannot disable self');

    // Disable student -> login returns 403, active token returns 401
    const disableRes = await requestJson(baseUrl, 'PATCH', `/api/admin/users/${studentUserId}`, {
      token: adminToken,
      body: { isActive: false }
    });
    assert.strictEqual(disableRes.status, 200);
    assert.strictEqual(disableRes.body.data.isActive, false);

    const disabledLogin = await requestJson(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'student.task3@skilltwin.test',
        password: 'StudentPass_Test123!'
      }
    });
    assert.strictEqual(disabledLogin.status, 403, 'Disabled user must not be able to log in');
    assert.ok(
      disabledLogin.body.error.message.toLowerCase().includes('deactivated'),
      'Clear deactivated message expected'
    );

    const disabledTokenMe = await requestJson(baseUrl, 'GET', '/api/auth/me', { token: studentToken });
    assert.strictEqual(disabledTokenMe.status, 401, 'Disabled user existing JWT must be rejected');

    // Re-enable student
    await requestJson(baseUrl, 'PATCH', `/api/admin/users/${studentUserId}`, {
      token: adminToken,
      body: { isActive: true }
    });
    console.log('[PASS] User management, self-guard, and disabled-user blocking verified.');

    // 6. Learning Resources CRUD + validation
    const badUrlRes = await requestJson(baseUrl, 'POST', '/api/admin/resources', {
      token: adminToken,
      body: {
        skillName: 'Rust',
        level: 'Beginner',
        title: 'Insecure Link',
        url: 'http://example.com'
      }
    });
    assert.strictEqual(badUrlRes.status, 400, 'Non-https URL must be rejected');

    const badLevelRes = await requestJson(baseUrl, 'POST', '/api/admin/resources', {
      token: adminToken,
      body: {
        skillName: 'Rust',
        level: 'Expert',
        title: 'Bad Level',
        url: 'https://doc.rust-lang.org/book/'
      }
    });
    assert.strictEqual(badLevelRes.status, 400, 'Invalid level must be rejected');

    const createRes = await requestJson(baseUrl, 'POST', '/api/admin/resources', {
      token: adminToken,
      body: {
        skillName: 'Rust',
        level: 'Intermediate',
        title: 'The Rust Programming Language',
        url: 'https://doc.rust-lang.org/book/',
        description: 'Official Rust book',
        practiceTask: 'Implement an ownership-safe CLI parser'
      }
    });
    assert.strictEqual(createRes.status, 201);
    const createdResId = createRes.body.data.id;

    const updateRes = await requestJson(baseUrl, 'PUT', `/api/admin/resources/${createdResId}`, {
      token: adminToken,
      body: { level: 'Advanced', title: 'The Rust Book (Updated)' }
    });
    assert.strictEqual(updateRes.status, 200);
    assert.strictEqual(updateRes.body.data.level, 'Advanced');

    const delRes = await requestJson(baseUrl, 'DELETE', `/api/admin/resources/${createdResId}`, {
      token: adminToken
    });
    assert.strictEqual(delRes.status, 200);
    console.log('[PASS] Admin LearningResource CRUD and validation verified.');

    // 7. Quiz Assessments CRUD
    const createQ = await requestJson(baseUrl, 'POST', '/api/admin/assessments', {
      token: adminToken,
      body: {
        skillName: 'Rust',
        text: 'Which keyword defines an immutable binding by default in Rust?',
        options: ['let', 'var', 'mut', 'const'],
        correctIndex: 0,
        explanation: 'Bindings declared with let are immutable by default.'
      }
    });
    assert.strictEqual(createQ.status, 201);
    const rustAssessmentId = createQ.body.data.id;
    const rustQuestionId = createQ.body.data.questions[0].id;

    const updateQ = await requestJson(
      baseUrl,
      'PUT',
      `/api/admin/assessments/${rustAssessmentId}/questions/${rustQuestionId}`,
      {
        token: adminToken,
        body: {
          text: 'Which keyword creates a mutable variable binding in Rust?',
          options: ['let', 'let mut', 'var', 'val'],
          correctIndex: 1
        }
      }
    );
    assert.strictEqual(updateQ.status, 200);
    assert.strictEqual(updateQ.body.data.questions[0].correctIndex, 1);

    const delQ = await requestJson(
      baseUrl,
      'DELETE',
      `/api/admin/assessments/${rustAssessmentId}/questions/${rustQuestionId}`,
      { token: adminToken }
    );
    assert.strictEqual(delQ.status, 200);
    assert.strictEqual(delQ.body.data.questions.length, 0);
    console.log('[PASS] Admin Assessment question CRUD verified.');

    // 8. System Settings GET/PUT
    const putSetting = await requestJson(baseUrl, 'PUT', '/api/admin/settings', {
      token: adminToken,
      body: {
        key: 'maxUploadMb',
        value: 15,
        description: 'Maximum evidence upload size in MB'
      }
    });
    assert.strictEqual(putSetting.status, 200);
    assert.strictEqual(putSetting.body.data.value, 15);

    const getSettings = await requestJson(baseUrl, 'GET', '/api/admin/settings', { token: adminToken });
    assert.strictEqual(getSettings.status, 200);
    assert.ok(getSettings.body.data.some((s) => s.key === 'maxUploadMb' && s.value === 15));
    console.log('[PASS] Admin Settings GET/PUT verified.');

    console.log('ALL TASK 3 ADMIN TESTS PASSED.');
  } finally {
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
  console.error('Task 3 test failed:', err);
  process.exit(1);
});
