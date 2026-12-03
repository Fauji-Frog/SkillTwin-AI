const http = require('http');
const assert = require('assert');
const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { computeTotalExperienceMonths } = require('./src/services/eligibilityService');

function request(port, method, path, body = null, cookie = '') {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (cookie) headers.Cookie = cookie;

    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: data ? JSON.parse(data) : null });
        } catch {
          resolve({ status: res.statusCode, headers: res.headers, body: data });
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function getCookie(res) {
  const cookies = res.headers['set-cookie'] || [];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

async function run() {
  console.log('\n=== TEST: PROFILE ELIGIBILITY FIELDS & EXPERIENCE CALCULATION ===');

  // Unit check: overlapping experience periods counted once + isCurrent
  const fixedNow = new Date('2026-07-01T00:00:00.000Z');
  const overlapMonths = computeTotalExperienceMonths(
    [
      { title: 'Intern', type: 'internship', startDate: '2025-01-01', endDate: '2025-07-01', isCurrent: false }, // 6 mo
      { title: 'Freelance', type: 'freelance', startDate: '2025-04-01', endDate: '2025-10-01', isCurrent: false }, // overlaps Apr-Jul (3 mo), adds 3 mo => 9 mo
      { title: 'Current Job', type: 'job', startDate: '2026-01-01', isCurrent: true } // Jan-Jul 2026 => 6 mo
    ],
    fixedNow
  );
  assert.strictEqual(overlapMonths, 15, `Expected 15 months with overlap merged, got ${overlapMonths}`);
  console.log('PASS: Unit test overlapping periods merged + isCurrent (15 months)');

  await connectDB();
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const port = server.address().port;

  try {
    const ts = Date.now();
    // Register Student A and Student B
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Profile Test A',
      email: `profile_a_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!',
      studentId: '241-35-001'
    });
    assert.strictEqual(regA.status, 201, 'Register Student A returns 201');
    const cookieA = getCookie(regA);

    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Profile Test B',
      email: `profile_b_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!',
      studentId: '241-35-002'
    });
    assert.strictEqual(regB.status, 201, 'Register Student B returns 201');
    const cookieB = getCookie(regB);

    // 1. Update Student A profile with major, degreeLevel, degreeProgram, and overlapping experience
    const updateA = await request(
      port,
      'PUT',
      '/api/profile',
      {
        major: 'Computer Science and Engineering',
        degreeLevel: 'Bachelor',
        degreeProgram: 'B.Sc. in Computer Science and Engineering',
        experience: [
          {
            title: 'Backend Intern',
            organization: 'Alpha Tech',
            type: 'internship',
            startDate: '2025-01-01',
            endDate: '2025-07-01',
            isCurrent: false,
            description: 'Built REST APIs'
          },
          {
            title: 'Capstone Project Lead',
            organization: 'University Lab',
            type: 'project',
            startDate: '2025-04-01',
            endDate: '2025-10-01',
            isCurrent: false,
            description: 'Overlapping project'
          }
        ]
      },
      cookieA
    );
    assert.strictEqual(updateA.status, 200, 'PUT /api/profile returns 200');
    assert.strictEqual(updateA.body.data.major, 'Computer Science and Engineering');
    assert.strictEqual(updateA.body.data.degreeLevel, 'Bachelor');
    assert.strictEqual(updateA.body.data.degreeProgram, 'B.Sc. in Computer Science and Engineering');
    assert.strictEqual(updateA.body.data.experience.length, 2);
    assert.strictEqual(updateA.body.data.totalExperienceMonths, 9, 'Overlapping Jan-Jul and Apr-Oct = 9 months');
    console.log('PASS: PUT /api/profile saves new fields and computes totalExperienceMonths=9');

    // 2. Partial update backward compatibility (updating only department should preserve major/degree/experience)
    const partialA = await request(
      port,
      'PUT',
      '/api/profile',
      { department: 'CSE' },
      cookieA
    );
    assert.strictEqual(partialA.status, 200);
    assert.strictEqual(partialA.body.data.department, 'CSE');
    assert.strictEqual(partialA.body.data.major, 'Computer Science and Engineering');
    assert.strictEqual(partialA.body.data.experience.length, 2);
    console.log('PASS: Partial PUT /api/profile preserves existing eligibility fields');

    // 3. Invalid degreeLevel returns 400
    const badDegree = await request(
      port,
      'PUT',
      '/api/profile',
      { degreeLevel: 'Associate' },
      cookieA
    );
    assert.strictEqual(badDegree.status, 400, 'Invalid degreeLevel rejected with 400');
    console.log('PASS: Invalid degreeLevel rejected with 400');

    // 4. Isolation check: Student B sees empty/default profile fields
    const getB = await request(port, 'GET', '/api/profile', null, cookieB);
    assert.strictEqual(getB.status, 200);
    assert.strictEqual(getB.body.data.profile.major, '');
    assert.strictEqual(getB.body.data.profile.degreeLevel, '');
    assert.strictEqual(getB.body.data.profile.totalExperienceMonths, 0);
    console.log('PASS: Student isolation verified (Student B sees clean defaults)');

    console.log('=== ALL PROFILE ELIGIBILITY TESTS PASSED ===\n');
  } finally {
    server.close();
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
