process.env.DB_FALLBACK = 'true';

const assert = require('assert');
const http = require('http');
const app = require('./src/app');

function getJson(port, reqPath) {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${port}${reqPath}`, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
      })
      .on('error', reject);
  });
}

async function run() {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  console.log(`[TestServer] Running on ephemeral port ${port}`);

  try {
    const health = await getJson(port, '/api/health');
    assert.strictEqual(health.status, 200);
    assert.strictEqual(health.body.status, 'ok');
    assert.strictEqual(health.body.database.fallback, true);
    console.log('HEALTH_TEST:', JSON.stringify(health.body));

    const skills = await getJson(port, '/api/skills');
    assert.strictEqual(skills.status, 200);
    assert(Array.isArray(skills.body.data) && skills.body.data.length > 0);
    console.log('SKILLS_COUNT:', skills.body.data.length);

    console.log('[TestServer] All tests passed! Server closed successfully.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[TestServer] FAILED:', err);
    process.exit(1);
  });
