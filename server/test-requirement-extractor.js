const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const app = require('./src/app');
const { CANONICAL_MAJORS, canonicalMajor } = require('./src/utils/majorAliases');
const {
  extractProfileRequirements,
  extractProfileRequirementsRuleBased,
  mergeWithVerifiedLlm
} = require('./src/services/requirementExtractor');

function sameStringSet(a = [], b = []) {
  const setA = [...new Set(a)].sort();
  const setB = [...new Set(b)].sort();
  return setA.length === setB.length && setA.every((v, i) => v === setB[i]);
}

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
          resolve({ status: res.statusCode, headers: res.headers, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runEvalSuite() {
  console.log('\n--- 1. EVALUATION SUITE: server/eval/profile-requirements.json ---');
  const evalPath = path.resolve(__dirname, 'eval/profile-requirements.json');
  const cases = JSON.parse(fs.readFileSync(evalPath, 'utf-8'));
  assert(cases.length >= 25, `Expected at least 25 eval cases, got ${cases.length}`);

  let majorCorrect = 0;
  let degreeCorrect = 0;
  let expCorrect = 0;
  const failures = [];

  for (const item of cases) {
    const got = extractProfileRequirementsRuleBased(item.text);
    const majorOk = sameStringSet(got.allowedMajors, item.expected.allowedMajors);
    const degreeOk = got.minDegreeLevel === item.expected.minDegreeLevel;
    const expOk = got.minExperienceYears === item.expected.minExperienceYears;

    if (majorOk) majorCorrect++;
    if (degreeOk) degreeCorrect++;
    if (expOk) expCorrect++;

    // Verify any non-empty sourceText literally exists in the original circular text
    if (got.sourceText.major) {
      for (const s of [got.sourceText.major]) {
        assert(
          item.text.includes(s) || s.split(' ').every((w) => item.text.includes(w)),
          `[${item.id}] sourceText.major not grounded in text`
        );
      }
    }

    if (!majorOk || !degreeOk || !expOk) {
      failures.push({
        id: item.id,
        majorOk,
        degreeOk,
        expOk,
        expected: item.expected,
        got: {
          allowedMajors: got.allowedMajors,
          minDegreeLevel: got.minDegreeLevel,
          minExperienceYears: got.minExperienceYears
        }
      });
    }
  }

  const total = cases.length;
  const majorAcc = (majorCorrect / total) * 100;
  const degreeAcc = (degreeCorrect / total) * 100;
  const expAcc = (expCorrect / total) * 100;

  console.log(`Total evaluation cases: ${total}`);
  console.log('Field Accuracy Table:');
  console.log(`  major      : ${majorCorrect}/${total} (${majorAcc.toFixed(1)}%)`);
  console.log(`  degree     : ${degreeCorrect}/${total} (${degreeAcc.toFixed(1)}%)`);
  console.log(`  experience : ${expCorrect}/${total} (${expAcc.toFixed(1)}%)`);

  if (failures.length > 0) {
    console.log('\nFailing cases:', JSON.stringify(failures, null, 2));
  } else {
    console.log('\nFailing cases: none (0 failures)');
  }

  assert(majorAcc >= 85, `Major accuracy ${majorAcc.toFixed(1)}% is below 85%`);
  assert(degreeAcc >= 85, `Degree accuracy ${degreeAcc.toFixed(1)}% is below 85%`);
  assert(expAcc >= 85, `Experience accuracy ${expAcc.toFixed(1)}% is below 85%`);
}

async function runUnitTests() {
  console.log('\n--- 2. UNIT TESTS: majorAliases, sourceText & LLM Merge Safety ---');

  assert(Array.isArray(CANONICAL_MAJORS) && CANONICAL_MAJORS.includes('Computer Science and Engineering'));
  assert.strictEqual(canonicalMajor('CSE'), 'Computer Science and Engineering');
  assert.strictEqual(canonicalMajor('SWE'), 'Software Engineering');
  assert.strictEqual(canonicalMajor('Not A Real Major XYZ'), null);

  // Open major preserves sentence in sourceText.major while keeping allowedMajors empty
  const openRes = await extractProfileRequirements('Looking for B.Sc. in Computer Science or related field.');
  assert.deepStrictEqual(openRes.allowedMajors, []);
  assert.strictEqual(openRes.minDegreeLevel, 'Bachelor');
  assert(openRes.sourceText.major.includes('Computer Science or related field'));

  // LLM merge: rule-based wins, LLM fills only empty fields when source literally exists
  const sampleText = 'Must hold an advanced quantitative background. Relevant industry exposure preferred.';
  const rules = extractProfileRequirementsRuleBased(sampleText);
  const mergedValid = mergeWithVerifiedLlm(
    rules,
    {
      allowedMajors: ['Data Science'],
      minDegreeLevel: 'Master',
      minExperienceYears: 2,
      sourceText: {
        major: 'Must hold an advanced quantitative background.',
        degree: 'Hallucinated sentence not in circular.',
        experience: 'Relevant industry exposure preferred.'
      }
    },
    sampleText
  );
  assert.deepStrictEqual(mergedValid.allowedMajors, ['Data Science']);
  assert.strictEqual(mergedValid.minDegreeLevel, null, 'Hallucinated sourceText must be rejected');
  assert.strictEqual(mergedValid.minExperienceYears, 2);

  // LLM failure never throws
  const prevKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'fake-test-key';
  try {
    const safeRes = await extractProfileRequirements('B.Sc. in CSE required.', {
      llmFn: async () => {
        throw new Error('Simulated LLM outage');
      }
    });
    assert.deepStrictEqual(safeRes.allowedMajors, ['Computer Science and Engineering']);
    assert.strictEqual(safeRes.minDegreeLevel, 'Bachelor');
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }

  console.log('  [PASS] canonicalMajor, sourceText grounding, LLM verification, and fallback safety');
}

async function runApiTests() {
  console.log('\n--- 3. API INTEGRATION TESTS: Circular Create, GET, PUT profile-requirements & Analyze ---');

  const dataFile = path.resolve(__dirname, 'data/db.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDbSnapshot = hadDataFile ? fs.readFileSync(dataFile, 'utf-8') : null;

  // Force isolated JSON storage for test runs so live MongoDB is never modified
  process.env.DB_FALLBACK = 'true';

  const server = app.listen(0);
  const port = server.address().port;

  try {
    const ts = Date.now();
    const regA = await request(port, 'POST', '/api/auth/register', {
      name: 'Extractor Student A',
      email: `extractor_a_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regA.status, 201);
    const authA = { Authorization: `Bearer ${regA.body.data.token}` };

    const regB = await request(port, 'POST', '/api/auth/register', {
      name: 'Extractor Student B',
      email: `extractor_b_${ts}@university.edu`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    assert.strictEqual(regB.status, 201);
    const authB = { Authorization: `Bearer ${regB.body.data.token}` };

    // Update Student A profile: SWE, Bachelor, 1 year experience
    await request(
      port,
      'PUT',
      '/api/profile',
      { major: 'SWE', degreeLevel: 'Bachelor', degreeProgram: 'B.Sc. in SWE' },
      authA
    );
    await request(
      port,
      'POST',
      '/api/profile/experience',
      { title: 'Intern', organization: 'Tech', type: 'internship', startDate: '2024-01-01', endDate: '2025-01-01' },
      authA
    );

    // 1. Submit circular -> automatically extracts profileRequirements
    const createRes = await request(
      port,
      'POST',
      '/api/job-circulars',
      {
        title: 'Backend Engineer',
        company: 'Dhaka Tech',
        rawText: 'Requirements: B.Sc. in CSE/SWE/EEE. Minimum 2 years of experience with Node.js and Express.'
      },
      authA
    );
    assert.strictEqual(createRes.status, 201);
    const circular = createRes.body.data.circular;
    const circularId = circular.id || circular._id;
    assert.deepStrictEqual(circular.profileRequirements.allowedMajors, [
      'Computer Science and Engineering',
      'Software Engineering',
      'Electrical and Electronic Engineering'
    ]);
    assert.strictEqual(circular.profileRequirements.minDegreeLevel, 'Bachelor');
    assert.strictEqual(circular.profileRequirements.minExperienceYears, 2);

    // 2. GET /api/job-circulars & GET /api/job-circulars/:id return profileRequirements
    const listRes = await request(port, 'GET', '/api/job-circulars', null, authA);
    assert.strictEqual(listRes.status, 200);
    const listed = listRes.body.data.find((c) => (c.id || c._id) === circularId);
    assert(listed && listed.profileRequirements && listed.profileRequirements.minDegreeLevel === 'Bachelor');

    const getRes = await request(port, 'GET', `/api/job-circulars/${circularId}`, null, authA);
    assert.strictEqual(getRes.status, 200);
    assert.strictEqual(getRes.body.data.circular.profileRequirements.minExperienceYears, 2);

    // 3. Cross-student isolation & validation on PUT /api/job-circulars/:id/profile-requirements
    const crossPut = await request(
      port,
      'PUT',
      `/api/job-circulars/${circularId}/profile-requirements`,
      { minExperienceYears: 0 },
      authB
    );
    assert.strictEqual(crossPut.status, 404, 'Student B must not modify Student A circular');

    const badDegreePut = await request(
      port,
      'PUT',
      `/api/job-circulars/${circularId}/profile-requirements`,
      { minDegreeLevel: 'HighSchool' },
      authA
    );
    assert.strictEqual(badDegreePut.status, 400);

    // 4. Student A corrects profileRequirements before analysis
    const updReq = await request(
      port,
      'PUT',
      `/api/job-circulars/${circularId}/profile-requirements`,
      {
        allowedMajors: ['SWE'],
        minDegreeLevel: 'Bachelor',
        minExperienceYears: 1
      },
      authA
    );
    assert.strictEqual(updReq.status, 200);
    assert.deepStrictEqual(updReq.body.data.profileRequirements.allowedMajors, ['Software Engineering']);
    assert.strictEqual(updReq.body.data.profileRequirements.minExperienceYears, 1);

    // 5. Confirm skills & analyze -> eligibility reflects updated requirements (all 3 matched)
    const reqIds = createRes.body.data.requirements.map((r) => (r.skillId || r.id || r._id).toString());
    await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/confirm-requirements`,
      { confirmedSkillIds: reqIds },
      authA
    );

    const analyzeRes = await request(
      port,
      'POST',
      `/api/job-circulars/${circularId}/analyze`,
      {},
      authA
    );
    assert.strictEqual(analyzeRes.status, 201);
    const checks = analyzeRes.body.data.profileChecks;
    assert.strictEqual(checks.length, 3);
    assert.strictEqual(checks.find((c) => c.type === 'major').status, 'matched');
    assert.strictEqual(checks.find((c) => c.type === 'degree').status, 'matched');
    assert.strictEqual(checks.find((c) => c.type === 'experience').status, 'matched');

    console.log('  [PASS] Circular create, GET, PUT /profile-requirements, isolation, and analyze integration');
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
  await runEvalSuite();
  await runUnitTests();
  await runApiTests();
  console.log('\n=== ALL REQUIREMENT EXTRACTOR TESTS PASSED ===\n');
  process.exit(0);
}

main().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
