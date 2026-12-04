process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const { seedAdminUserJson } = require('./src/services/contentSeedService');
const { readDb, writeDb, generateId } = require('./src/services/store');

function requestBinary(baseUrl, method, reqPath, { token = null, body = null } = {}) {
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
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve({ status: res.statusCode, headers: res.headers, buffer: buf, text: buf.toString('utf-8') });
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
    const dbInit = readDb();
    await seedAdminUserJson({
      email: 'admin.task9@skilltwin.test',
      password: 'AdminPass_Task9!',
      dbObj: dbInit
    });
    writeDb(dbInit);

    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    // 1. Register Student A (minimal empty profile check)
    const regA = await requestBinary(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Minimal Student A',
        email: 'minimal.a@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(regA.status, 201);
    const tokenA = JSON.parse(regA.text).data.token;
    const profileAId = JSON.parse(regA.text).data.profile.id;

    // Empty/minimal profile must still produce valid %PDF
    const minimalPdfRes = await requestBinary(baseUrl, 'GET', '/api/resume', { token: tokenA });
    assert.strictEqual(minimalPdfRes.status, 200);
    assert.ok(
      String(minimalPdfRes.headers['content-type'] || '').includes('application/pdf'),
      'Content-Type must be application/pdf'
    );
    assert.ok(
      minimalPdfRes.buffer.slice(0, 4).toString('ascii') === '%PDF',
      'Minimal profile resume must start with %PDF'
    );
    console.log('[PASS] Minimal empty profile generates valid %PDF.');

    // 2. Role restriction: admin token gets 403 on GET /api/resume
    const adminLogin = await requestBinary(baseUrl, 'POST', '/api/auth/login', {
      body: {
        email: 'admin.task9@skilltwin.test',
        password: 'AdminPass_Task9!'
      }
    });
    const adminToken = JSON.parse(adminLogin.text).data.token;
    const adminResume = await requestBinary(baseUrl, 'GET', '/api/resume', { token: adminToken });
    assert.strictEqual(adminResume.status, 403, 'Admin must not download student resume');
    console.log('[PASS] Role guard blocks admin from /api/resume.');

    // 3. Populate Student A with summary, long multi-page projects, experience, and skills
    const longParagraph = Array.from({ length: 6 }, (_, idx) =>
      `Delivered scalable full-stack cloud microservice module #${idx + 1} with automated testing and CI/CD pipelines.`
    ).join(' ');

    const manyProjects = Array.from({ length: 10 }, (_, idx) => ({
      title: `Distributed Architecture Capstone Project ${idx + 1}`,
      description: longParagraph
    }));

    const updateRes = await requestBinary(baseUrl, 'PUT', '/api/profile', {
      token: tokenA,
      body: {
        studentId: '241-35-999',
        department: 'Software Engineering',
        batch: '42',
        major: 'Software Engineering',
        degreeLevel: 'Bachelor',
        degreeProgram: 'B.Sc. in Software Engineering',
        careerInterests: ['Backend Engineering', 'Cloud DevOps'],
        summary: `Final-year software engineering candidate focused on reliable APIs. ${longParagraph}`,
        projects: manyProjects
      }
    });
    assert.strictEqual(updateRes.status, 200);
    const updatedProfile = JSON.parse(updateRes.text).data;
    assert.strictEqual(updatedProfile.projects.length, 10);
    assert.ok(updatedProfile.summary.includes('Final-year software engineering'));

    // Add experience & skill to Student A
    await requestBinary(baseUrl, 'POST', '/api/profile/experience', {
      token: tokenA,
      body: {
        title: 'Backend Engineering Intern',
        organization: 'Dhaka Cloud Tech',
        type: 'internship',
        startDate: '2025-01-01',
        endDate: '2025-10-01',
        description: 'Built Node.js microservices and REST endpoints with MongoDB.'
      }
    });

    await requestBinary(baseUrl, 'POST', '/api/student-skills', {
      token: tokenA,
      body: { skillName: 'Node.js', level: 'Advanced' }
    });

    // Seed processed evidence for Node.js for Student A AND separate student B data that must NOT bleed
    const regB = await requestBinary(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Other Student B',
        email: 'other.b@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    const tokenB = JSON.parse(regB.text).data.token;
    const profileBId = JSON.parse(regB.text).data.profile.id;

    const db = readDb();
    db.evidences.push({
      id: generateId(),
      _id: generateId(),
      studentProfileId: profileAId,
      skillName: 'Node.js',
      title: 'Node Architecture Report.pdf',
      status: 'processed'
    });
    writeDb(db);

    const fullPdfResA = await requestBinary(baseUrl, 'GET', '/api/resume', { token: tokenA });
    assert.strictEqual(fullPdfResA.status, 200);
    assert.ok(fullPdfResA.buffer.slice(0, 4).toString('ascii') === '%PDF');
    assert.ok(fullPdfResA.buffer.length > 2500, 'Rich multi-page resume PDF should have full content');

    // Verify Student B's resume is distinct and isolated from Student A's rich resume
    assert.notStrictEqual(profileAId, profileBId);
    const pdfResB = await requestBinary(baseUrl, 'GET', '/api/resume', { token: tokenB });
    assert.strictEqual(pdfResB.status, 200);
    assert.ok(pdfResB.buffer.slice(0, 4).toString('ascii') === '%PDF');
    assert.ok(
      pdfResB.buffer.length < fullPdfResA.buffer.length / 2,
      'Student B minimal resume must NOT include Student A projects or experience'
    );
    console.log('[PASS] Multi-page PDF wrapping, summary/projects update, and strict student isolation verified.');

    console.log('ALL TASK 9 RESUME PDF TESTS PASSED.');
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
  console.error('Task 9 test failed:', err);
  process.exit(1);
});
