const http = require('http');
const assert = require('assert');
const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { extractProfileRequirementsFromText } = require('./src/services/eligibilityService');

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
  console.log('\n=== TEST: JOB CIRCULAR PROFILE REQUIREMENTS EXTRACTION ===');

  // Unit tests on extraction
  const ex1 = extractProfileRequirementsFromText(
    'We need a Backend Engineer. Must hold a Bachelor degree or above in CSE or SWE. At least 2 years of experience required. Must know Node.js and Docker.'
  );
  assert.deepStrictEqual(
    ex1.allowedMajors.sort(),
    ['Computer Science and Engineering', 'Software Engineering'].sort()
  );
  assert.strictEqual(ex1.minDegreeLevel, 'Bachelor');
  assert.strictEqual(ex1.minExperienceYears, 2);
  assert.ok(ex1.sourceText.major.includes('CSE or SWE'));
  assert.ok(ex1.sourceText.degree.includes('Bachelor'));
  assert.ok(ex1.sourceText.experience.includes('2 years'));
  console.log('PASS: Extracted CSE/SWE, Bachelor, 2 years with exact sourceText sentences');

  const ex2 = extractProfileRequirementsFromText(
    'Junior Developer. Freshers welcome. Diploma or Bachelor in any discipline. JavaScript and React required.'
  );
  assert.deepStrictEqual(ex2.allowedMajors, []);
  assert.strictEqual(ex2.minDegreeLevel, 'Diploma');
  assert.strictEqual(ex2.minExperienceYears, 0);
  console.log('PASS: Extracted Diploma, 0 years (Freshers welcome), any discipline => []');

  const ex3 = extractProfileRequirementsFromText(
    'Looking for a React developer. It is a remote role with flexible hours.'
  );
  assert.deepStrictEqual(ex3.allowedMajors, []);
  assert.strictEqual(ex3.minDegreeLevel, null);
  assert.strictEqual(ex3.minExperienceYears, null);
  console.log('PASS: Unspecified major/degree/experience returns [], null, null (no false positive on "It")');

  await connectDB();
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const port = server.address().port;

  try {
    const ts = Date.now();
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Circular Student A',
      email: `circ_a_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    const cookieA = getCookie(regA);

    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Circular Student B',
      email: `circ_b_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    const cookieB = getCookie(regB);

    const submitRes = await request(
      port,
      'POST',
      '/api/job-circulars',
      {
        title: 'Mid-Level Backend Engineer',
        company: 'CloudScale',
        rawText:
          "Requirements: B.Sc. in Computer Science and Engineering or Software Engineering. Minimum 1.5 years of backend experience. Proficiency in Node.js, Express, and MongoDB."
      },
      cookieA
    );
    assert.strictEqual(submitRes.status, 201);
    const circular = submitRes.body.data.circular;
    assert.ok(circular.profileRequirements, 'circular.profileRequirements present');
    assert.strictEqual(circular.profileRequirements.minDegreeLevel, 'Bachelor');
    assert.strictEqual(circular.profileRequirements.minExperienceYears, 1.5);
    assert.ok(circular.profileRequirements.allowedMajors.includes('Computer Science and Engineering'));
    assert.ok(circular.profileRequirements.allowedMajors.includes('Software Engineering'));
    console.log('PASS: POST /api/job-circulars stores profileRequirements');

    // Confirm requirements & optionally refine minExperienceYears
    const circularId = circular.id || circular._id;
    const reqIds = (submitRes.body.data.requirements || []).map((r) => r.skillId || r.id || r._id);
    const confirmRes = await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/confirm-requirements`,
      {
        confirmedSkillIds: reqIds,
        profileRequirements: {
          allowedMajors: ['Computer Science and Engineering', 'Software Engineering'],
          minDegreeLevel: 'Bachelor',
          minExperienceYears: 2
        }
      },
      cookieA
    );
    assert.strictEqual(confirmRes.status, 200);
    assert.strictEqual(confirmRes.body.profileRequirements.minExperienceYears, 2);
    console.log('PASS: POST /api/job-circulars/:id/confirm-requirements saves refined profileRequirements');

    // Isolation check: Student B cannot fetch Student A's circular
    const getB = await request(port, 'GET', `/api/job-circulars/${circularId}`, null, cookieB);
    assert.strictEqual(getB.status, 404, 'Student B cannot access Student A circular');
    console.log('PASS: Circular isolation verified (404 for Student B)');

    console.log('=== ALL JOB CIRCULAR ELIGIBILITY TESTS PASSED ===\n');
  } finally {
    server.close();
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
