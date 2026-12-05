process.env.DB_FALLBACK = 'true';

const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');

const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { normalizeMajor, majorsMatch } = require('./src/utils/majorAliases');
const { computeTotalExperienceMonths } = require('./src/utils/experienceUtils');
const { evaluateEligibility, ELIGIBILITY_GUIDE_NOTE } = require('./src/services/eligibilityService');
const { readDb, writeDb } = require('./src/services/store');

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
          } catch (e) {
            parsed = data;
          }
          resolve({ status: res.statusCode, headers: res.headers, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function runUnitTests() {
  console.log('\n--- 1. UNIT TESTS: majorAliases & eligibilityService ---');

  // Alias matching: CSE vs Computer Science and Engineering, and SWE isolation
  assert.strictEqual(normalizeMajor('CSE'), 'Computer Science and Engineering');
  assert.strictEqual(normalizeMajor('cs'), 'Computer Science and Engineering');
  assert.strictEqual(normalizeMajor('Computer Science'), 'Computer Science and Engineering');
  assert.strictEqual(normalizeMajor('B.Sc. in CSE'), 'Computer Science and Engineering');
  assert.strictEqual(normalizeMajor('SWE'), 'Software Engineering');
  assert.strictEqual(normalizeMajor('Software Engineering'), 'Software Engineering');
  assert.strictEqual(majorsMatch('CSE', ['Computer Science and Engineering']), true);
  assert.strictEqual(majorsMatch('Computer Science and Engineering', ['CSE']), true);
  assert.strictEqual(majorsMatch('SWE', ['Computer Science and Engineering']), false);
  assert.strictEqual(majorsMatch('CSE', ['Software Engineering']), false);
  console.log('  [PASS] Major alias normalization & CSE vs SWE strict separation');

  // Overlapping experience calculation
  const overlappingEntries = [
    { startDate: '2024-01-01', endDate: '2024-07-01', isCurrent: false }, // 6 months
    { startDate: '2024-04-01', endDate: '2024-10-01', isCurrent: false }  // overlaps Apr-Jul; total span Jan-Oct = 9 months
  ];
  const overlapMonths = computeTotalExperienceMonths(overlappingEntries);
  assert.strictEqual(overlapMonths, 9, `Expected 9 months for overlapping entries, got ${overlapMonths}`);

  // isCurrent uses referenceDate (today)
  const refDate = new Date('2026-12-03T00:00:00.000Z');
  const currentEntry = [{ startDate: '2026-06-03', endDate: null, isCurrent: true }];
  assert.strictEqual(computeTotalExperienceMonths(currentEntry, refDate), 6);
  console.log('  [PASS] Overlapping experience merged once & isCurrent uses today');

  // Empty profile against full requirements -> all "unknown"
  const fullReqs = {
    allowedMajors: ['Computer Science and Engineering', 'Software Engineering'],
    minDegreeLevel: 'Bachelor',
    minExperienceYears: 2
  };
  const emptyChecks = evaluateEligibility({}, fullReqs);
  assert.strictEqual(emptyChecks.length, 3);
  assert.deepStrictEqual(
    emptyChecks.map((c) => [c.type, c.status]),
    [
      ['major', 'unknown'],
      ['degree', 'unknown'],
      ['experience', 'unknown']
    ]
  );
  console.log('  [PASS] Empty profile produces unknown for all required checks');

  // All not_required checks (including minExperienceYears: 0)
  const notReqChecks = evaluateEligibility(
    { major: 'EEE', degreeLevel: 'Bachelor', experience: [] },
    { allowedMajors: [], minDegreeLevel: null, minExperienceYears: 0 }
  );
  assert.deepStrictEqual(
    notReqChecks.map((c) => [c.type, c.status]),
    [
      ['major', 'not_required'],
      ['degree', 'not_required'],
      ['experience', 'not_required']
    ]
  );
  console.log('  [PASS] Unspecified / 0-year experience produces not_required');

  // Matched checks (CSE alias, Master >= Bachelor, 24 months >= 2 years)
  const matchedChecks = evaluateEligibility(
    {
      major: 'CSE',
      degreeLevel: 'Master',
      experience: [{ startDate: '2023-01-01', endDate: '2025-01-01', isCurrent: false }]
    },
    fullReqs
  );
  assert.deepStrictEqual(
    matchedChecks.map((c) => [c.type, c.status]),
    [
      ['major', 'matched'],
      ['degree', 'matched'],
      ['experience', 'matched']
    ]
  );
  assert(matchedChecks.every((c) => c.suggestion === ''), 'Matched checks must have empty suggestion');
  console.log('  [PASS] Matched status for major, degree (Master >= Bachelor), and experience');

  // Not matched checks (EEE != CSE/SWE, Diploma < Bachelor, 8 months < 2 years)
  const notMatchedChecks = evaluateEligibility(
    {
      major: 'EEE',
      degreeLevel: 'Diploma',
      experience: [{ startDate: '2024-01-01', endDate: '2024-09-01', isCurrent: false }]
    },
    fullReqs
  );
  assert.deepStrictEqual(
    notMatchedChecks.map((c) => [c.type, c.status]),
    [
      ['major', 'not_matched'],
      ['degree', 'not_matched'],
      ['experience', 'not_matched']
    ]
  );
  assert(notMatchedChecks[0].suggestion.includes('CSE or SWE'));
  assert(notMatchedChecks[2].suggestion.includes('8 months'));
  console.log('  [PASS] Not matched status for major, degree, and experience with clear suggestions');
}

async function runApiTests() {
  console.log('\n--- 2. API & ISOLATION TESTS: Profile, Experience CRUD & Report Wiring ---');

  const dataFile = path.resolve(__dirname, 'data/db.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDbSnapshot = hadDataFile ? fs.readFileSync(dataFile, 'utf-8') : null;

  await connectDB();

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    const ts = Date.now();
    // Register Student A and Student B
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Student Alpha',
      email: `alpha_${ts}@university.edu`,
      studentId: '241-35-101',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regA.status, 201, `Student A register failed: ${JSON.stringify(regA.body)}`);
    const tokenA = regA.body.data.token;
    const authA = { Authorization: `Bearer ${tokenA}` };

    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Student Beta',
      email: `beta_${ts}@university.edu`,
      studentId: '241-35-102',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regB.status, 201);
    const tokenB = regB.body.data.token;
    const authB = { Authorization: `Bearer ${tokenB}` };

    // Validation checks on PUT /api/profile
    const badDegree = await request(
      port,
      'PUT',
      '/api/profile',
      { degreeLevel: 'HighSchool' },
      authA
    );
    assert.strictEqual(badDegree.status, 400, 'Invalid degreeLevel must fail with 400');

    // Update Student A profile fields
    const putProfile = await request(
      port,
      'PUT',
      '/api/profile',
      {
        major: 'Computer Science and Engineering',
        degreeLevel: 'Bachelor',
        degreeProgram: 'B.Sc. in Computer Science and Engineering',
        department: 'CSE'
      },
      authA
    );
    assert.strictEqual(putProfile.status, 200);
    assert.strictEqual(putProfile.body.data.major, 'Computer Science and Engineering');
    assert.strictEqual(putProfile.body.data.degreeLevel, 'Bachelor');
    assert.strictEqual(putProfile.body.data.totalExperienceMonths, 0);
    console.log('  [PASS] PUT /api/profile validates and updates new profile fields');

    // Validation checks on POST /api/profile/experience
    const badOrder = await request(
      port,
      'POST',
      '/api/profile/experience',
      {
        title: 'Backend Intern',
        organization: 'Acme',
        type: 'internship',
        startDate: '2024-06-01',
        endDate: '2024-01-01',
        isCurrent: false
      },
      authA
    );
    assert.strictEqual(badOrder.status, 400, 'endDate before startDate must fail with 400');

    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    const badFuture = await request(
      port,
      'POST',
      '/api/profile/experience',
      {
        title: 'Future Job',
        type: 'job',
        startDate: '2024-01-01',
        endDate: futureDate,
        isCurrent: false
      },
      authA
    );
    assert.strictEqual(badFuture.status, 400, 'Future endDate when isCurrent=false must fail with 400');

    // Add two overlapping experience entries for Student A
    const exp1 = await request(
      port,
      'POST',
      '/api/profile/experience',
      {
        title: 'Backend Intern',
        organization: 'TechCorp',
        type: 'internship',
        startDate: '2024-01-01',
        endDate: '2024-07-01',
        isCurrent: false,
        description: 'Built REST APIs with Express'
      },
      authA
    );
    assert.strictEqual(exp1.status, 201);
    assert.strictEqual(exp1.body.data.totalExperienceMonths, 6);
    const exp1Id = exp1.body.data.entry.id;

    const exp2 = await request(
      port,
      'POST',
      '/api/profile/experience',
      {
        title: 'Freelance Developer',
        organization: 'Self',
        type: 'freelance',
        startDate: '2024-04-01',
        endDate: '2024-10-01',
        isCurrent: false
      },
      authA
    );
    assert.strictEqual(exp2.status, 201);
    assert.strictEqual(
      exp2.body.data.totalExperienceMonths,
      9,
      'Overlapping experience entries must count overlapping months once (9 months total)'
    );
    const exp2Id = exp2.body.data.entry.id;

    // Update experience entry
    const updExp = await request(
      port,
      'PUT',
      `/api/profile/experience/${exp2Id}`,
      {
        title: 'Freelance Full-Stack Developer',
        endDate: '2024-11-01'
      },
      authA
    );
    assert.strictEqual(updExp.status, 200);
    assert.strictEqual(updExp.body.data.totalExperienceMonths, 10);

    // Student B CANNOT read or edit or delete Student A's profile/experience
    const getProfileB = await request(port, 'GET', '/api/profile', null, authB);
    assert.strictEqual(getProfileB.status, 200);
    assert.strictEqual(getProfileB.body.data.profile.major, '', 'Student B must only see own empty major');
    assert.strictEqual(getProfileB.body.data.profile.experience.length, 0);

    const crossUpdate = await request(
      port,
      'PUT',
      `/api/profile/experience/${exp1Id}`,
      { title: 'Hacked Title' },
      authB
    );
    assert.strictEqual(crossUpdate.status, 404, 'Student B must not edit Student A experience');

    const crossDelete = await request(
      port,
      'DELETE',
      `/api/profile/experience/${exp1Id}`,
      null,
      authB
    );
    assert.strictEqual(crossDelete.status, 404, 'Student B must not delete Student A experience');

    // Delete exp2 as Student A -> back to 6 months
    const delExp = await request(port, 'DELETE', `/api/profile/experience/${exp2Id}`, null, authA);
    assert.strictEqual(delExp.status, 200);
    assert.strictEqual(delExp.body.data.totalExperienceMonths, 6);
    console.log('  [PASS] Experience CRUD, validation, overlap dedup, and cross-student isolation');

    // Report wiring test (both with missing profileRequirements and with populated profileRequirements)
    const circularRes = await request(
      port,
      'POST',
      '/api/job-circulars',
      {
        title: 'Junior Software Engineer',
        company: 'SkillTwin Labs',
        rawText: 'Requirements: JavaScript, Node.js, MongoDB, Git.'
      },
      authA
    );
    assert.strictEqual(circularRes.status, 201);
    const circularId = circularRes.body.data.circular.id || circularRes.body.data.circular._id;
    const reqIds = circularRes.body.data.requirements.map((r) => (r.skillId || r.id || r._id).toString());

    const confirmRes = await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/confirm-requirements`,
      { confirmedSkillIds: reqIds },
      authA
    );
    assert.strictEqual(confirmRes.status, 200);

    // Run analysis when profileRequirements is missing in JSON DB -> profileChecks = []
    const analyzeNoReq = await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/analyze`,
      {},
      authA
    );
    assert.strictEqual(analyzeNoReq.status, 201);
    assert(Array.isArray(analyzeNoReq.body.data.profileChecks));
    assert(analyzeNoReq.body.data.disclaimer.includes(ELIGIBILITY_GUIDE_NOTE));

    // Now attach profileRequirements to that circular (in DB) and re-analyze
    if (process.env.DB_FALLBACK === 'true') {
      const db = readDb();
      const targetCircular = db.jobCirculars.find((c) => (c.id || c._id) === circularId);
      targetCircular.profileRequirements = {
        allowedMajors: ['Computer Science and Engineering', 'Software Engineering'],
        minDegreeLevel: 'Bachelor',
        minExperienceYears: 2,
        sourceText: {
          major: 'B.Sc. in CSE or SWE required.',
          degree: 'Bachelor degree or above.',
          experience: 'Minimum 2 years of experience.'
        }
      };
      writeDb(db);
    } else {
      const JobCircular = require('./src/models/JobCircular');
      await JobCircular.findByIdAndUpdate(circularId, {
        profileRequirements: {
          allowedMajors: ['Computer Science and Engineering', 'Software Engineering'],
          minDegreeLevel: 'Bachelor',
          minExperienceYears: 2,
          sourceText: {
            major: 'B.Sc. in CSE or SWE required.',
            degree: 'Bachelor degree or above.',
            experience: 'Minimum 2 years of experience.'
          }
        }
      });
    }

    const analyzeWithReq = await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/analyze`,
      {},
      authA
    );
    assert.strictEqual(analyzeWithReq.status, 201);
    const reportId = analyzeWithReq.body.data.id || analyzeWithReq.body.data._id;
    const checks = analyzeWithReq.body.data.profileChecks;
    assert.strictEqual(checks.length, 3);
    assert.strictEqual(checks.find((c) => c.type === 'major').status, 'matched');
    assert.strictEqual(checks.find((c) => c.type === 'degree').status, 'matched');
    assert.strictEqual(checks.find((c) => c.type === 'experience').status, 'not_matched');

    // Verify GET /api/reports/:id and GET /api/reports return profileChecks
    const getReport = await request(port, 'GET', `/api/reports/${reportId}`, null, authA);
    assert.strictEqual(getReport.status, 200);
    assert.strictEqual(getReport.body.data.profileChecks.length, 3);
    assert(getReport.body.data.disclaimer.includes(ELIGIBILITY_GUIDE_NOTE));

    const getReportsList = await request(port, 'GET', '/api/reports', null, authA);
    assert.strictEqual(getReportsList.status, 200);
    const listed = getReportsList.body.data.find((r) => (r.id || r._id) === reportId);
    assert(listed && Array.isArray(listed.profileChecks) && listed.profileChecks.length === 3);

    console.log('  [PASS] Gap report creation and GET endpoints return profileChecks & guide disclaimer');
    console.log('\nSample profileChecks JSON:\n', JSON.stringify(checks, null, 2));
  } finally {
    server.close();
    // Restore original db.json state so test artifacts do not pollute workspace
    if (hadDataFile && originalDbSnapshot !== null) {
      fs.writeFileSync(dataFile, originalDbSnapshot, 'utf-8');
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
}

async function main() {
  runUnitTests();
  await runApiTests();
  console.log('\n=== ALL ELIGIBILITY CHECK TESTS PASSED ===\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
