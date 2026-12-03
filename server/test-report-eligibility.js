const http = require('http');
const assert = require('assert');
const app = require('./src/app');
const { connectDB } = require('./src/config/db');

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
  console.log('\n=== TEST: REPORT ELIGIBILITY CHECKS & GUIDANCE NOTE ===');
  await connectDB();
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  const port = server.address().port;

  try {
    const ts = Date.now();
    // 1. Register Student A (with empty profile -> should produce "unknown" checks)
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Report Student A',
      email: `rep_a_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    const cookieA = getCookie(regA);

    // Register Student B for isolation check
    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Report Student B',
      email: `rep_b_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    const cookieB = getCookie(regB);

    // Add a skill so matchScore can be verified unchanged
    const skillsRes = await request(port, 'GET', '/api/skills');
    const nodeSkill = (skillsRes.body.data || []).find((s) => s.name === 'Node.js');
    if (nodeSkill) {
      await request(
        port,
        'POST',
        '/api/student-skills',
        { skillId: nodeSkill.id || nodeSkill._id, level: 'Intermediate' },
        cookieA
      );
    }

    // Submit circular requiring CSE/SWE, Bachelor+, 1 year experience
    const circ1 = await request(
      port,
      'POST',
      '/api/job-circulars',
      {
        title: 'Backend Engineer',
        company: 'Apex Corp',
        rawText: 'Must have a Bachelor degree in CSE or SWE. At least 1 year of experience required. Skills: Node.js, Docker.'
      },
      cookieA
    );
    const circ1Id = circ1.body.data.circular.id || circ1.body.data.circular._id;
    const req1Ids = (circ1.body.data.requirements || []).map((r) => r.skillId || r.id || r._id);
    await request(port, 'POST', `/api/job-circulars/${circ1Id}/confirm-requirements`, { confirmedSkillIds: req1Ids }, cookieA);

    // Run analysis with empty profile => major=unknown, degree=unknown, experience=unknown
    const repUnknown = await request(port, 'POST', `/api/job-circulars/${circ1Id}/analyze`, {}, cookieA);
    assert.strictEqual(repUnknown.status, 201);
    const checksUnknown = repUnknown.body.data.profileChecks;
    assert.strictEqual(checksUnknown.length, 3);
    assert.strictEqual(checksUnknown.find((c) => c.type === 'major').status, 'unknown');
    assert.strictEqual(checksUnknown.find((c) => c.type === 'degree').status, 'unknown');
    assert.strictEqual(checksUnknown.find((c) => c.type === 'experience').status, 'unknown');
    assert.strictEqual(repUnknown.body.data.eligibilityNote, 'This is a guide, not an official decision.');
    const baselineScore = repUnknown.body.data.matchScore;
    console.log('PASS: Empty profile produces "unknown" checks + guidance note; matchScore =', baselineScore);

    // 2. Update Student A profile: EEE major (not_matched), Diploma degree (not_matched), 8 months exp (not_matched for 1 yr)
    await request(
      port,
      'PUT',
      '/api/profile',
      {
        major: 'EEE',
        degreeLevel: 'Diploma',
        degreeProgram: 'Diploma in EEE',
        experience: [
          {
            title: 'Junior Tech',
            organization: 'Local Shop',
            type: 'job',
            startDate: '2025-01-01',
            endDate: '2025-09-01',
            isCurrent: false
          }
        ]
      },
      cookieA
    );

    const repFail = await request(port, 'POST', `/api/job-circulars/${circ1Id}/analyze`, {}, cookieA);
    assert.strictEqual(repFail.status, 201);
    const checksFail = repFail.body.data.profileChecks;
    assert.strictEqual(checksFail.find((c) => c.type === 'major').status, 'not_matched');
    assert.strictEqual(checksFail.find((c) => c.type === 'degree').status, 'not_matched');
    assert.strictEqual(checksFail.find((c) => c.type === 'experience').status, 'not_matched');
    assert.ok(checksFail.every((c) => c.suggestion && c.suggestion.length > 0), 'Non-matched checks include suggestions');
    assert.strictEqual(repFail.body.data.matchScore, baselineScore, 'matchScore must not change when profile changes');
    console.log('PASS: Failing profile produces "not_matched" checks with suggestions & unchanged skill matchScore');

    // 3. Update Student A profile: CSE major (matched), Master degree >= Bachelor (matched), 15 months exp >= 1 yr (matched)
    await request(
      port,
      'PUT',
      '/api/profile',
      {
        major: 'CSE',
        degreeLevel: 'Master',
        degreeProgram: 'M.Sc. in Computer Science',
        experience: [
          {
            title: 'Software Engineer',
            organization: 'Beta Systems',
            type: 'job',
            startDate: '2024-01-01',
            endDate: '2025-04-01',
            isCurrent: false
          }
        ]
      },
      cookieA
    );

    const repPass = await request(port, 'POST', `/api/job-circulars/${circ1Id}/analyze`, {}, cookieA);
    assert.strictEqual(repPass.status, 201);
    const checksPass = repPass.body.data.profileChecks;
    assert.strictEqual(checksPass.find((c) => c.type === 'major').status, 'matched');
    assert.strictEqual(checksPass.find((c) => c.type === 'degree').status, 'matched');
    assert.strictEqual(checksPass.find((c) => c.type === 'experience').status, 'matched');
    assert.ok(checksPass.every((c) => c.suggestion === ''), 'Matched checks have empty suggestion');
    assert.strictEqual(repPass.body.data.matchScore, baselineScore, 'matchScore still unchanged');
    console.log('PASS: Passing profile (CSE, Master >= Bachelor, 15 months >= 1 yr) produces "matched" with empty suggestions');

    // 4. Circular without major/degree/experience => "not_required"
    const circ2 = await request(
      port,
      'POST',
      '/api/job-circulars',
      {
        title: 'Node Developer',
        company: 'OpenTech',
        rawText: 'Looking for someone skilled in Node.js and Express for a remote project.'
      },
      cookieA
    );
    const circ2Id = circ2.body.data.circular.id || circ2.body.data.circular._id;
    const req2Ids = (circ2.body.data.requirements || []).map((r) => r.skillId || r.id || r._id);
    await request(port, 'POST', `/api/job-circulars/${circ2Id}/confirm-requirements`, { confirmedSkillIds: req2Ids }, cookieA);

    const repNotReq = await request(port, 'POST', `/api/job-circulars/${circ2Id}/analyze`, {}, cookieA);
    assert.strictEqual(repNotReq.status, 201);
    const checksNotReq = repNotReq.body.data.profileChecks;
    assert.strictEqual(checksNotReq.find((c) => c.type === 'major').status, 'not_required');
    assert.strictEqual(checksNotReq.find((c) => c.type === 'degree').status, 'not_required');
    assert.strictEqual(checksNotReq.find((c) => c.type === 'experience').status, 'not_required');
    console.log('PASS: Circular with no eligibility criteria produces "not_required" for all 3 checks');

    // 5. Isolation check: Student B cannot fetch Student A's report
    const reportId = repPass.body.data.id || repPass.body.data._id;
    const getReportB = await request(port, 'GET', `/api/reports/${reportId}`, null, cookieB);
    assert.strictEqual(getReportB.status, 404, 'Student B cannot view Student A report');
    console.log('PASS: Report isolation verified (404 for Student B)');

    console.log('=== ALL REPORT ELIGIBILITY TESTS PASSED ===\n');
  } finally {
    server.close();
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
