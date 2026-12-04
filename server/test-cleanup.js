const assert = require('assert');
const fs = require('fs');
const path = require('path');

const app = require('./src/app');
const { authenticate, requireRole, validate } = require('./src/middleware/auth');

function runMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

function runTests() {
  console.log('\n--- TASK 1 CLEANUP VERIFICATION TESTS ---');

  // 1. Express app loaded cleanly without deleted duplicate routes/files
  assert.strictEqual(typeof app, 'function', 'Express app must export a callable app');

  // 2. Confirm removed duplicate files do not exist
  const removedPaths = [
    path.resolve(__dirname, '../aiService.js'),
    path.resolve(__dirname, 'src/routes/jobRoutes.js'),
    path.resolve(__dirname, 'src/routes/studentSkillRoutes.js'),
    path.resolve(__dirname, 'src/routes/dashboardRoutes.js'),
    path.resolve(__dirname, 'src/middleware/requireRole.js')
  ];
  for (const p of removedPaths) {
    assert.strictEqual(fs.existsSync(p), false, `Removed file should not exist: ${p}`);
  }
  console.log('  [PASS] Duplicate aiService, unmounted routes, and duplicate requireRole removed');

  // 3. Single requireRole implementation in middleware/auth.js returns 403 with standard error format
  assert.strictEqual(typeof authenticate, 'function');
  assert.strictEqual(typeof requireRole, 'function');
  assert.strictEqual(typeof validate, 'function');

  const middleware = requireRole('admin');

  // Missing req.user -> 403 FORBIDDEN
  const resNoUser = runMockRes();
  let nextCalled = false;
  middleware({}, resNoUser, () => {
    nextCalled = true;
  });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(resNoUser.statusCode, 403);
  assert.deepStrictEqual(resNoUser.body, {
    success: false,
    error: {
      code: 'FORBIDDEN',
      message: 'Access denied: insufficient permissions.'
    }
  });

  // Wrong role -> 403 FORBIDDEN
  const resStudent = runMockRes();
  nextCalled = false;
  middleware({ user: { role: 'student' } }, resStudent, () => {
    nextCalled = true;
  });
  assert.strictEqual(nextCalled, false);
  assert.strictEqual(resStudent.statusCode, 403);
  assert.strictEqual(resStudent.body.success, false);
  assert.strictEqual(resStudent.body.error.code, 'FORBIDDEN');

  // Allowed role -> calls next()
  const resAdmin = runMockRes();
  nextCalled = false;
  middleware({ user: { role: 'admin' } }, resAdmin, () => {
    nextCalled = true;
  });
  assert.strictEqual(nextCalled, true);
  console.log('  [PASS] Single requireRole in middleware/auth.js enforces 403 FORBIDDEN format');

  // 4. Verify .env.example files and .gitignore
  const serverEnvEx = fs.readFileSync(path.resolve(__dirname, '.env.example'), 'utf-8');
  for (const key of [
    'NODE_ENV',
    'PORT',
    'CLIENT_ORIGIN',
    'MONGODB_URI',
    'ALLOW_JSON_FALLBACK',
    'JWT_SECRET',
    'JWT_EXPIRES_IN',
    'UPLOAD_DIR',
    'MAX_UPLOAD_MB',
    'ADMIN_EMAIL',
    'ADMIN_PASSWORD',
    'SEED_STUDENT_PASSWORD',
    'GEMINI_API_KEY',
    'GEMINI_MODEL',
    'OLLAMA_URL',
    'OLLAMA_BASE_URL',
    'OLLAMA_MODEL'
  ]) {
    assert(serverEnvEx.includes(`${key}=`), `server/.env.example missing ${key}`);
  }

  const clientEnvEx = fs.readFileSync(path.resolve(__dirname, '../client/.env.example'), 'utf-8');
  assert(clientEnvEx.includes('VITE_USE_ELIGIBILITY_MOCKS='), 'client/.env.example missing VITE_USE_ELIGIBILITY_MOCKS');

  const gitignore = fs.readFileSync(path.resolve(__dirname, '../.gitignore'), 'utf-8');
  assert(gitignore.includes('.env'), '.gitignore must ignore .env');
  assert(gitignore.includes('*.env'), '.gitignore must ignore *.env');
  console.log('  [PASS] server/.env.example, client/.env.example, and .gitignore verified');

  console.log('\n=== ALL CLEANUP TESTS PASSED ===\n');
}

runTests();
