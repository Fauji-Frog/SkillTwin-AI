const assert = require('assert');
const llmClient = require('./src/services/llmClient');
const { extractProfileRequirements } = require('./src/services/requirementExtractor');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  for (const key of ['LLM_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL', 'OLLAMA_URL', 'OLLAMA_BASE_URL', 'OLLAMA_MODEL']) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
}

async function runTests() {
  const capturedLogs = [];
  const origWarn = console.warn;
  const origError = console.error;
  const origLog = console.log;

  const secretKey = 'AIzaSy_SUPER_SECRET_KEY_DO_NOT_LOG_987654321';

  const captureLogsStart = () => {
    capturedLogs.length = 0;
    console.warn = (...args) => capturedLogs.push(args.map(String).join(' '));
    console.error = (...args) => capturedLogs.push(args.map(String).join(' '));
  };
  const captureLogsStop = () => {
    console.warn = origWarn;
    console.error = origError;
  };

  try {
    // 1. Provider = none (default)
    delete process.env.LLM_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    llmClient.resetRateLimit();
    assert.strictEqual(llmClient.isAvailable(), false);

    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      return { ok: true, json: async () => ({}) };
    };

    assert.strictEqual(await llmClient.generateText({ prompt: 'Hello' }), null);
    assert.strictEqual(await llmClient.generateJson({ prompt: 'Hello' }), null);
    assert.strictEqual(fetchCalls, 0, 'Provider none must never call fetch');
    console.log('[PASS] LLM_PROVIDER=none disables availability and returns null.');

    // 2. Gemini provider success (text + fenced JSON + header auth)
    process.env.LLM_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = secretKey;
    process.env.GEMINI_MODEL = 'gemini-2.0-flash';
    llmClient.resetRateLimit();
    assert.strictEqual(llmClient.isAvailable(), true);

    global.fetch = async (url, opts) => {
      fetchCalls++;
      assert.ok(!url.includes(secretKey), 'API key must not be in request URL');
      assert.strictEqual(opts.headers['x-goog-api-key'], secretKey);
      const parsedBody = JSON.parse(opts.body);
      if (parsedBody.generationConfig?.responseMimeType === 'application/json') {
        return {
          ok: true,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: '```json\n{"ok": true, "score": 42}\n```' }] } }]
          })
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Gemini plain response.' }] } }]
        })
      };
    };

    const gText = await llmClient.generateText({ system: 'Be brief.', prompt: 'Hi' });
    assert.strictEqual(gText, 'Gemini plain response.');

    const gJson = await llmClient.generateJson({ prompt: 'Return JSON', schemaHint: '{ok, score}' });
    assert.deepStrictEqual(gJson, { ok: true, score: 42 });
    console.log('[PASS] Gemini generateText and fenced generateJson work cleanly.');

    // 3. Ollama provider success
    process.env.LLM_PROVIDER = 'ollama';
    process.env.OLLAMA_URL = 'http://127.0.0.1:11434';
    process.env.OLLAMA_MODEL = 'llama3.2';
    llmClient.resetRateLimit();
    assert.strictEqual(llmClient.isAvailable(), true);

    global.fetch = async (url, opts) => {
      assert.strictEqual(url, 'http://127.0.0.1:11434/api/generate');
      const body = JSON.parse(opts.body);
      assert.strictEqual(body.stream, false);
      if (body.format === 'json') {
        return { ok: true, json: async () => ({ response: '{"skills":["Docker"]}' }) };
      }
      return { ok: true, json: async () => ({ response: 'Ollama hello' }) };
    };

    assert.strictEqual(await llmClient.generateText({ prompt: 'Ping' }), 'Ollama hello');
    assert.deepStrictEqual(await llmClient.generateJson({ prompt: 'Skills?' }), { skills: ['Docker'] });
    console.log('[PASS] Ollama generateText and generateJson work cleanly.');

    // 4. Network retry once, bad JSON, timeout, and key non-leakage in logs
    process.env.LLM_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = secretKey;
    llmClient.resetRateLimit();

    let attempts = 0;
    global.fetch = async () => {
      attempts++;
      if (attempts === 1) throw new Error(`ECONNRESET near ?key=${secretKey}`);
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Recovered after retry' }] } }] })
      };
    };
    const retryRes = await llmClient.generateText({ prompt: 'Retry test' });
    assert.strictEqual(retryRes, 'Recovered after retry');
    assert.strictEqual(attempts, 2, 'Should retry once on network error');

    // Permanent network error -> null + key never logged
    captureLogsStart();
    global.fetch = async () => {
      throw new Error(`Network boom with key=${secretKey} and ${secretKey}`);
    };
    const failRes = await llmClient.generateText({ prompt: 'Fail test' });
    assert.strictEqual(failRes, null);
    captureLogsStop();
    assert.ok(capturedLogs.length >= 1);
    assert.ok(capturedLogs.every((line) => !line.includes(secretKey)), 'API key must NEVER appear in logs');

    // Timeout test using AbortController
    captureLogsStart();
    global.fetch = (_url, opts) =>
      new Promise((_, reject) => {
        opts.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    const timeoutRes = await llmClient.generateText({ prompt: 'Slow prompt', timeoutMs: 30 });
    assert.strictEqual(timeoutRes, null, 'Timeout must return null without throwing');
    captureLogsStop();

    // Bad JSON test
    captureLogsStart();
    global.fetch = async () => ({
      ok: true,
      json: async () => ({ candidates: [{ content: { parts: [{ text: '{not valid json' }] } }] })
    });
    const badJsonRes = await llmClient.generateJson({ prompt: 'Bad JSON test' });
    assert.strictEqual(badJsonRes, null, 'Invalid JSON must return null');
    captureLogsStop();
    console.log('[PASS] Retry, timeout, bad JSON, and zero-key-leak logging verified.');

    // 5. Rate limit (max 10 calls/minute -> 11th returns null without hitting fetch)
    llmClient.resetRateLimit();
    let countDuringLimit = 0;
    global.fetch = async () => {
      countDuringLimit++;
      return {
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ text: `Call ${countDuringLimit}` }] } }] })
      };
    };

    for (let i = 0; i < 10; i++) {
      const r = await llmClient.generateText({ prompt: `Call ${i}` });
      assert.strictEqual(r, `Call ${i + 1}`);
    }
    captureLogsStart();
    const blocked = await llmClient.generateText({ prompt: 'Call 11' });
    captureLogsStop();
    assert.strictEqual(blocked, null, '11th call within 1 minute must be rate-limited');
    assert.strictEqual(countDuringLimit, 10, '11th call must not invoke fetch');
    console.log('[PASS] In-memory rate limit (10 calls/min) verified.');

    // 6. requirementExtractor delegates through llmClient cleanly
    llmClient.resetRateLimit();
    const circularText = 'Must hold a postgraduate quantitative degree. Must have relevant analytical research work.';
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    allowedMajors: ['Data Science'],
                    minDegreeLevel: 'Master',
                    minExperienceYears: 1,
                    sourceText: {
                      major: 'Must hold a postgraduate quantitative degree.',
                      degree: 'Must hold a postgraduate quantitative degree.',
                      experience: 'Must have relevant analytical research work.'
                    }
                  })
                }
              ]
            }
          }
        ]
      })
    });
    const ext = await extractProfileRequirements(circularText);
    assert.deepStrictEqual(ext.allowedMajors, ['Data Science']);
    assert.strictEqual(ext.minDegreeLevel, 'Master');
    assert.strictEqual(ext.minExperienceYears, 1);
    console.log('[PASS] requirementExtractor integration via llmClient verified.');

    origLog('ALL TASK 4 LLM CLIENT TESTS PASSED.');
  } finally {
    console.warn = origWarn;
    console.error = origError;
    console.log = origLog;
    global.fetch = ORIGINAL_FETCH;
    llmClient.resetRateLimit();
    restoreEnv();
  }
}

runTests().catch((err) => {
  console.error('Task 4 test failed:', err);
  process.exit(1);
});
