const assert = require('assert');
const http = require('http');

const { connectDB, mongoose, maskMongoUri, isValidMongoUri, toTestMongoUri } = require('./src/config/db');
const errorHandler = require('./src/middleware/errorHandler');
const app = require('./src/app');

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

async function runTests() {
  console.log('\n=== TASK N1: DB CONNECTION & ERROR HANDLER TESTS ===\n');

  // 1. URI masking (must never log raw credentials)
  const rawAtlas = 'mongodb+srv://alice:SuperSecretPass!@cluster0.example.mongodb.net/skilltwin?retryWrites=true';
  const masked = maskMongoUri(rawAtlas);
  assert(!masked.includes('SuperSecretPass!'), 'maskMongoUri must redact password');
  assert(!masked.includes('alice'), 'maskMongoUri must redact username');
  assert(masked.includes('mongodb+srv://***:***@cluster0.example.mongodb.net/skilltwin'), 'maskMongoUri format check');
  assert.strictEqual(maskMongoUri(''), '');
  console.log('  [PASS] maskMongoUri redacts credentials cleanly');

  // 2. URI validation (reject placeholders & invalid schemes, accept local & Atlas)
  assert.strictEqual(isValidMongoUri(''), false);
  assert.strictEqual(isValidMongoUri('your_mongodb_connection_string'), false);
  assert.strictEqual(isValidMongoUri('mongodb+srv://<username>:<password>@<cluster>.mongodb.net/skilltwin'), false);
  assert.strictEqual(isValidMongoUri('http://localhost:27017/skilltwin'), false);
  assert.strictEqual(isValidMongoUri('mongodb://127.0.0.1:27017/skilltwin'), true);
  assert.strictEqual(isValidMongoUri(rawAtlas), true);
  console.log('  [PASS] isValidMongoUri accepts local/Atlas URIs and rejects placeholders');

  // 3. Test DB isolation helper
  assert.strictEqual(
    toTestMongoUri('mongodb://127.0.0.1:27017/skilltwin'),
    'mongodb://127.0.0.1:27017/skilltwin_test'
  );
  assert.strictEqual(
    toTestMongoUri(rawAtlas),
    'mongodb+srv://alice:SuperSecretPass!@cluster0.example.mongodb.net/skilltwin_test?retryWrites=true'
  );
  console.log('  [PASS] toTestMongoUri rewrites target DB to isolated skilltwin_test');

  // 4. connectDB non-hanging failure & JSON fallback behavior
  const prevFallback = process.env.DB_FALLBACK;
  const prevAllowFallback = process.env.ALLOW_JSON_FALLBACK;
  try {
    delete process.env.DB_FALLBACK;
    process.env.ALLOW_JSON_FALLBACK = 'true';

    const start = Date.now();
    const resFallback = await connectDB({
      uri: 'mongodb://testuser:testsecret@127.0.0.1:1/skilltwin_test',
      serverSelectionTimeoutMS: 250
    });
    const elapsed = Date.now() - start;
    assert.strictEqual(resFallback, null, 'Fallback returns null');
    assert.strictEqual(process.env.DB_FALLBACK, 'true', 'Fallback sets DB_FALLBACK=true');
    assert(elapsed < 4000, `connectDB must fail fast without hanging (took ${elapsed}ms)`);

    // When ALLOW_JSON_FALLBACK is false, invalid/unreachable URI must throw cleanly
    delete process.env.DB_FALLBACK;
    process.env.ALLOW_JSON_FALLBACK = 'false';
    let threw = false;
    try {
      await connectDB({ uri: 'your_mongodb_connection_string', serverSelectionTimeoutMS: 250 });
    } catch (err) {
      threw = true;
      assert(err.message.includes('MONGODB_URI'), 'Clear error mentioning MONGODB_URI');
    }
    assert(threw, 'connectDB throws when ALLOW_JSON_FALLBACK=false and URI invalid');
    console.log('  [PASS] connectDB fails fast, masks URIs, and honors ALLOW_JSON_FALLBACK');
  } finally {
    if (prevFallback === undefined) delete process.env.DB_FALLBACK;
    else process.env.DB_FALLBACK = prevFallback;
    if (prevAllowFallback === undefined) delete process.env.ALLOW_JSON_FALLBACK;
    else process.env.ALLOW_JSON_FALLBACK = prevAllowFallback;
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }

  // 5. errorHandler standardized shape & credential masking
  const resDup = runMockRes();
  errorHandler({ code: 11000, keyPattern: { email: 1 } }, {}, resDup, () => {});
  assert.strictEqual(resDup.statusCode, 409);
  assert.strictEqual(resDup.body.success, false);
  assert.strictEqual(resDup.body.error.code, 'CONFLICT');

  const resVal = runMockRes();
  errorHandler(
    { name: 'ValidationError', errors: { title: { message: 'Title required' } } },
    {},
    resVal,
    () => {}
  );
  assert.strictEqual(resVal.statusCode, 400);
  assert.strictEqual(resVal.body.error.code, 'VALIDATION_ERROR');
  assert.strictEqual(resVal.body.error.message, 'Title required');

  const resCast = runMockRes();
  errorHandler({ name: 'CastError', path: '_id' }, {}, resCast, () => {});
  assert.strictEqual(resCast.statusCode, 400);
  assert.strictEqual(resCast.body.error.code, 'INVALID_ID');

  const resMask = runMockRes();
  errorHandler(new Error(`Failed to connect to ${rawAtlas}`), {}, resMask, () => {});
  assert.strictEqual(resMask.statusCode, 500);
  assert(!resMask.body.error.message.includes('SuperSecretPass!'), 'errorHandler masks URI secrets in response');

  const resMulter = runMockRes();
  errorHandler({ name: 'MulterError', code: 'LIMIT_FILE_SIZE', message: 'File too large' }, {}, resMulter, () => {});
  assert.strictEqual(resMulter.statusCode, 400);
  assert.strictEqual(resMulter.body.error.code, 'LIMIT_FILE_SIZE');
  console.log('  [PASS] errorHandler preserves { success: false, error: { code, message } }, masks URIs, & maps MulterError to 400');

  // 6. Health endpoint & CORS PATCH preflight
  process.env.DB_FALLBACK = 'true';
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const port = server.address().port;
    const health = await new Promise((resolve, reject) => {
      http
        .get(`http://127.0.0.1:${port}/api/health`, (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        })
        .on('error', reject);
    });
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.status, 'ok');
    assert.strictEqual(typeof health.body.database.status, 'string');
    assert.strictEqual(typeof health.body.database.readyState, 'number');
    assert.strictEqual(health.body.database.fallback, true);

    const corsPreflight = await new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: '/api/admin/users/test',
          method: 'OPTIONS',
          headers: {
            Origin: 'http://localhost:5173',
            'Access-Control-Request-Method': 'PATCH'
          }
        },
        (res) => {
          res.resume();
          res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert(corsPreflight.status === 200 || corsPreflight.status === 204);
    assert((corsPreflight.headers['access-control-allow-methods'] || '').includes('PATCH'));
    console.log('  [PASS] GET /api/health & CORS PATCH preflight verified');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  console.log('\n=== ALL TASK N1 DB CONNECTION TESTS PASSED ===\n');
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('\nTEST FAILED:', err);
    process.exit(1);
  });
