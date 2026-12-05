process.env.DB_FALLBACK = 'true';

const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('./src/app');

function post(port, reqPath, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: data ? JSON.parse(data) : null
          });
        });
      }
    );
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function get(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
        headers
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: data ? JSON.parse(data) : null
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runAuthTests() {
  const dataFile = path.resolve(__dirname, 'data/db.json');
  const hadDataFile = fs.existsSync(dataFile);
  const originalDbSnapshot = hadDataFile ? fs.readFileSync(dataFile, 'utf-8') : null;

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  try {
    console.log('\n--- STARTING AUTHENTICATION VERIFICATION TESTS ---');

    // Test 1: Register new user with valid details
    const uniqueEmail = `test_${Date.now()}@university.edu`;
    const regRes = await post(port, '/api/auth/register', {
      name: 'Test Student',
      email: uniqueEmail,
      studentId: '241-35-999',
      password: 'SecurePassword123!',
      confirmPassword: 'SecurePassword123!'
    });
    if (regRes.status !== 201) throw new Error(`Test 1 failed: status ${regRes.status}`);
    console.log('Test 1 (Valid Register): PASS (201 Created)', regRes.body?.data?.user?.email);

    // Test 2: Register with duplicate email
    const dupRes = await post(port, '/api/auth/register', {
      name: 'Duplicate Student',
      email: uniqueEmail,
      password: 'SecurePassword123!',
      confirmPassword: 'SecurePassword123!'
    });
    if (dupRes.status !== 409) throw new Error(`Test 2 failed: status ${dupRes.status}`);
    console.log('Test 2 (Duplicate Email): PASS (409 Conflict)', dupRes.body?.error?.message);

    // Test 3: Register with weak password (< 8 chars)
    const weakRes = await post(port, '/api/auth/register', {
      name: 'Weak Pass',
      email: `weak_${Date.now()}@university.edu`,
      password: 'weak',
      confirmPassword: 'weak'
    });
    if (weakRes.status !== 400) throw new Error(`Test 3 failed: status ${weakRes.status}`);
    console.log('Test 3 (Weak Password): PASS (400 Bad Request)', weakRes.body?.error?.message);

    // Test 4: Register with mismatched password
    const mismatchRes = await post(port, '/api/auth/register', {
      name: 'Mismatch',
      email: `mismatch_${Date.now()}@university.edu`,
      password: 'SecurePassword123!',
      confirmPassword: 'DifferentPassword123!'
    });
    if (mismatchRes.status !== 400) throw new Error(`Test 4 failed: status ${mismatchRes.status}`);
    console.log('Test 4 (Password Mismatch): PASS (400 Bad Request)', mismatchRes.body?.error?.message);

    // Test 5: Login with wrong password
    const badLoginRes = await post(port, '/api/auth/login', {
      email: uniqueEmail,
      password: 'WrongPassword123!'
    });
    if (badLoginRes.status !== 401) throw new Error(`Test 5 failed: status ${badLoginRes.status}`);
    console.log('Test 5 (Wrong Password): PASS (401 Unauthenticated)', badLoginRes.body?.error?.message);

    // Test 6: Login with correct password & check cookie
    const goodLoginRes = await post(port, '/api/auth/login', {
      email: uniqueEmail,
      password: 'SecurePassword123!'
    });
    const setCookie = goodLoginRes.headers['set-cookie'];
    const hasHttpOnlyCookie = setCookie && setCookie.some((c) => c.includes('token=') && c.includes('HttpOnly'));
    if (goodLoginRes.status !== 200 || !hasHttpOnlyCookie) {
      throw new Error(`Test 6 failed: status ${goodLoginRes.status}`);
    }
    console.log('Test 6 (Correct Login & httpOnly Cookie): PASS (200 OK + httpOnly Cookie)');

    // Test 7: GET /api/auth/me without token
    const unauthMe = await get(port, '/api/auth/me');
    if (unauthMe.status !== 401) throw new Error(`Test 7 failed: status ${unauthMe.status}`);
    console.log('Test 7 (GET /me unauthenticated): PASS (401 Unauthenticated)');

    // Test 8: GET /api/auth/me with Bearer token
    const token = goodLoginRes.body?.data?.token;
    const authMe = await get(port, '/api/auth/me', {
      Authorization: `Bearer ${token}`
    });
    if (authMe.status !== 200) throw new Error(`Test 8 failed: status ${authMe.status}`);
    console.log('Test 8 (GET /me authenticated): PASS (200 OK)', authMe.body?.data?.user?.name);

    console.log('--- ALL AUTHENTICATION TESTS PASSED SUCCESSFULLY ---\n');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (hadDataFile && originalDbSnapshot !== null) {
      fs.writeFileSync(dataFile, originalDbSnapshot, 'utf-8');
    } else if (!hadDataFile && fs.existsSync(dataFile)) {
      fs.unlinkSync(dataFile);
    }
  }
}

runAuthTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
