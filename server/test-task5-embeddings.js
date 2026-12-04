process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const ragService = require('./src/services/ragService');
const { reembedAllChunks } = require('./scripts/reembed');
const { readDb, writeDb, generateId } = require('./src/services/store');

// Deterministic bag-of-concepts bag-encoder mimicking normalized sentence embeddings
function createDeterministicExtractor() {
  const buckets = [
    ['react', 'frontend', 'component', 'jsx', 'hooks', 'ui'],
    ['docker', 'container', 'kubernetes', 'dockerfile', 'devops'],
    ['sql', 'postgres', 'postgresql', 'mysql', 'database', 'query'],
    ['baking', 'cake', 'flour', 'oven', 'pastry', 'recipe']
  ];

  return async (text) => {
    const words = String(text || '')
      .toLowerCase()
      .split(/\W+/)
      .filter(Boolean);
    const vec = [0.05, 0.05, 0.05, 0.05];
    for (const w of words) {
      buckets.forEach((keywords, idx) => {
        if (keywords.includes(w)) vec[idx] += 1;
      });
    }
    const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
    return { data: new Float32Array(vec.map((v) => v / norm)) };
  };
}

function requestJson(baseUrl, method, reqPath, { token = null, body = null } = {}) {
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
        let chunks = '';
        res.on('data', (c) => (chunks += c));
        res.on('end', () => {
          let json = null;
          try {
            json = chunks ? JSON.parse(chunks) : null;
          } catch (_) {
            json = null;
          }
          resolve({ status: res.statusCode, body: json });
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
  const origEmbedModel = process.env.EMBED_MODEL;

  try {
    // 1. Word-bounded chunking with overlap & minWords threshold
    const shortWords = Array.from({ length: 15 }, (_, i) => `word${i}`).join(' ');
    assert.deepStrictEqual(ragService.chunkTextWords(shortWords), [], 'Chunks < 20 words must be skipped');

    const words620 = Array.from({ length: 620 }, (_, i) => `tok_${String(i).padStart(3, '0')}`).join(' ');
    const chunks = ragService.chunkTextWords(words620);
    assert.strictEqual(chunks.length, 3, '620 words with target=300 & overlap=50 yields 3 chunks');

    const w0 = chunks[0].text.split(/\s+/);
    const w1 = chunks[1].text.split(/\s+/);
    const w2 = chunks[2].text.split(/\s+/);
    assert.strictEqual(w0.length, 300);
    assert.strictEqual(w1.length, 300);
    assert.strictEqual(w2.length, 120);
    // Check exact 50-word overlap between chunk 0 tail and chunk 1 head
    assert.deepStrictEqual(w0.slice(250), w1.slice(0, 50), 'Must overlap cleanly by 50 words');
    // Verify no word was split mid-token
    assert.ok(w0.every((t) => /^tok_\d{3}$/.test(t)) && w1.every((t) => /^tok_\d{3}$/.test(t)));
    console.log('[PASS] Chunk word counts (300/50 overlap), no mid-word splits, and <20 skip verified.');

    // 2. Singleton loader & similar sentences > unrelated sentences
    let loaderCalls = 0;
    ragService._setPipelineLoaderForTests(async () => {
      loaderCalls++;
      return createDeterministicExtractor();
    });

    const vecs = await ragService.embedTexts([
      'Built interactive React frontend components using hooks and JSX',
      'Designed React UI screens with reusable JSX hooks',
      'Baked chocolate cake using flour and oven temperatures'
    ]);
    assert.strictEqual(loaderCalls, 1, 'Pipeline loader should run once (singleton cache)');
    assert.strictEqual(vecs.length, 3);
    const simRelated = ragService.cosineSimilarity(vecs[0], vecs[1]);
    const simUnrelated = ragService.cosineSimilarity(vecs[0], vecs[2]);
    assert.ok(
      simRelated > simUnrelated && simRelated > 0.9,
      `Similar sentences (${simRelated}) must score much higher than unrelated (${simUnrelated})`
    );
    console.log('[PASS] Singleton embedding loader and cosine similarity ranking verified.');

    // 3. Profile isolation & lazy re-embedding on EMBED_MODEL mismatch
    const db = readDb();
    const profileA = 'profile_a_' + generateId();
    const profileB = 'profile_b_' + generateId();

    const chunkAId = generateId();
    const chunkBId = generateId();
    db.evidenceChunks = [
      {
        id: chunkAId,
        _id: chunkAId,
        evidenceId: 'ev_a',
        studentProfileId: profileA,
        index: 0,
        text: 'Student A built containerized Node and Docker microservices deployed on Kubernetes.',
        model: 'old/outdated-model-v1',
        embedding: [0, 0, 0, 1] // stale wrong vector from old model
      },
      {
        id: chunkBId,
        _id: chunkBId,
        evidenceId: 'ev_b_secret',
        studentProfileId: profileB,
        index: 0,
        text: 'Student B secret Docker container production architecture file.',
        model: ragService.getEmbedModel(),
        embedding: vecs[0]
      }
    ];
    writeDb(db);

    process.env.EMBED_MODEL = 'Xenova/all-MiniLM-L6-v2';
    const hitsA = await ragService.searchStudentChunks(profileA, 'Docker container DevOps', 5);
    assert.strictEqual(hitsA.length, 1);
    assert.strictEqual(hitsA[0].evidenceId, 'ev_a');
    assert.ok(hitsA.every((h) => h.evidenceId !== 'ev_b_secret'), 'Must NEVER return another student chunks');
    assert.ok(hitsA[0].score > 0.9, 'Stale chunk must have been lazily re-embedded with current model');

    const dbAfterLazy = readDb();
    const updatedChunkA = dbAfterLazy.evidenceChunks.find((c) => c.id === chunkAId);
    assert.strictEqual(updatedChunkA.model, 'Xenova/all-MiniLM-L6-v2');
    console.log('[PASS] Student isolation and lazy model-mismatch re-embedding verified.');

    // 4. reembedAllChunks script
    process.env.EMBED_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
    const reembedRes = await reembedAllChunks({ skipMongo: true });
    assert.strictEqual(reembedRes.aborted, false);
    assert.strictEqual(reembedRes.updatedJson, 2);
    const dbAfterScript = readDb();
    assert.ok(
      dbAfterScript.evidenceChunks.every((c) => c.model === 'Xenova/paraphrase-multilingual-MiniLM-L12-v2')
    );
    console.log('[PASS] server/scripts/reembed.js re-embedded all chunks under new EMBED_MODEL.');

    // 5. Model load failure -> returns null safely & semanticSearch falls back to keyword search
    ragService._setPipelineLoaderForTests(async () => {
      throw new Error('Simulated HuggingFace offline error');
    });
    ragService.warmUp(); // non-blocking, must not throw
    assert.strictEqual(await ragService.embedTexts(['hello world']), null);
    assert.strictEqual(await ragService.embedText('hello world'), null);
    assert.strictEqual(await ragService.searchStudentChunks(profileA, 'Docker', 3), null);

    // Check /api/evidence/search fallback when model fails
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const reg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Fallback Student',
        email: 'task5.fallback@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(reg.status, 201);
    const token = reg.body.data.token;
    const regProfileId = reg.body.data.profile.id;

    const dbFallback = readDb();
    dbFallback.evidenceChunks.push({
      id: generateId(),
      _id: generateId(),
      evidenceId: 'ev_fallback_1',
      studentProfileId: regProfileId,
      index: 0,
      text: 'Implemented PostgreSQL SQL queries and relational database indexing for analytics.',
      model: '',
      embedding: []
    });
    writeDb(dbFallback);

    const searchRes = await requestJson(baseUrl, 'GET', '/api/evidence/search?q=PostgreSQL', { token });
    assert.strictEqual(searchRes.status, 200);
    assert.strictEqual(searchRes.body.data.length, 1);
    assert.strictEqual(searchRes.body.data[0].evidenceId, 'ev_fallback_1');
    console.log('[PASS] Model failure fallback (null return + keyword search fallback) verified.');

    console.log('ALL TASK 5 EMBEDDING PIPELINE TESTS PASSED.');
  } finally {
    ragService._setPipelineLoaderForTests(null);
    if (origEmbedModel === undefined) delete process.env.EMBED_MODEL;
    else process.env.EMBED_MODEL = origEmbedModel;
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
  console.error('Task 5 test failed:', err);
  process.exit(1);
});
