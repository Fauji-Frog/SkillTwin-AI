process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const app = require('./src/app');
const llmClient = require('./src/services/llmClient');
const ragService = require('./src/services/ragService');
const {
  extractSkillsWithOptionalLlm,
  runGapAnalysis,
  generateGapExplanations,
  generateLearningPathIntro,
  buildTemplateExplanation
} = require('./src/services/aiService');
const { loadSeedSkills } = require('./src/services/skillCatalogService');
const { readDb, writeDb } = require('./src/services/store');

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  for (const key of ['LLM_PROVIDER', 'GEMINI_API_KEY', 'GEMINI_MODEL']) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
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
  const catalog = loadSeedSkills().map((s, idx) => ({ ...s, id: `cat_${idx}` }));

  try {
    ragService._setPipelineLoaderForTests(async () => {
      throw new Error('Offline embedding test');
    });

    // 1. Provider = none path works 100% deterministically
    delete process.env.LLM_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    llmClient.resetRateLimit();

    let fetchCount = 0;
    global.fetch = async () => {
      fetchCount++;
      return { ok: true, json: async () => ({}) };
    };

    const circularText = 'Seeking engineer skilled in React and Node.js. Experience deploying scalable cloud APIs is valued.';
    const noneSkills = await extractSkillsWithOptionalLlm(circularText, catalog);
    assert.strictEqual(fetchCount, 0);
    assert.ok(noneSkills.length >= 2);
    assert.ok(noneSkills.every((s) => s.source === 'rules'));

    const noneAnalysis = await runGapAnalysis({
      profileId: 'none_prof',
      requirements: noneSkills,
      studentSkills: [],
      studentEvidences: [],
      evidenceChunks: [],
      skillCatalog: catalog
    });
    assert.ok(noneAnalysis.items.every((it) => it.explanation && it.explanation.length <= 300));

    const noneIntro = await generateLearningPathIntro({
      jobTitle: 'Frontend Engineer',
      steps: [{ skillName: 'React', gapType: 'gap', level: 'Beginner' }],
      skillCatalog: catalog
    });
    assert.ok(noneIntro && noneIntro.length <= 300);
    console.log('[PASS] LLM_PROVIDER=none works 100% with template explanations & intro <= 300 chars.');

    // 2. Enabled LLM skill extraction: rule conflict wins, hallucinated source rejected, verified technical skill accepted
    process.env.LLM_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'fake-task8-test-key';
    llmClient.resetRateLimit();

    const textForLlm =
      'Build web apps with React. Bonus experience with distributed streaming engines like KafkaesqueMQX and GraphQL schema design.';
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    skills: [
                      // Rule conflict: React was already extracted by rules -> must stay source: 'rules'
                      { name: 'React', requiredLevel: 'Advanced', sourceSentence: 'Build web apps with React.' },
                      // Hallucinated sourceSentence not present in circularText -> MUST be rejected
                      {
                        name: 'Kubernetes',
                        requiredLevel: 'Intermediate',
                        sourceSentence: 'Must manage Kubernetes clusters daily.'
                      },
                      // Generic fluff even with valid sentence -> MUST be rejected
                      {
                        name: 'team player',
                        requiredLevel: 'Beginner',
                        sourceSentence: 'Build web apps with React.'
                      },
                      // Valid verified technical skill absent from rules -> wait: GraphQL is in catalog, test a non-catalog tech too:
                      {
                        name: 'Apache Kafka',
                        requiredLevel: 'Intermediate',
                        sourceSentence:
                          'Bonus experience with distributed streaming engines like KafkaesqueMQX and GraphQL schema design.'
                      },
                      // Valid custom technical term with literal sourceSentence
                      {
                        name: 'WebAssembly',
                        requiredLevel: 'Beginner',
                        sourceSentence:
                          'Bonus experience with distributed streaming engines like KafkaesqueMQX and GraphQL schema design.'
                      }
                    ]
                  })
                }
              ]
            }
          }
        ]
      })
    });

    const createdCustom = [];
    const mergedSkills = await extractSkillsWithOptionalLlm(textForLlm, catalog, {
      resolveSkillFn: async ({ skillName, category }) => {
        const rec = { id: `custom_${skillName}`, name: skillName, category };
        createdCustom.push(rec);
        return rec;
      }
    });

    const reactEntry = mergedSkills.find((s) => s.skillName === 'React');
    const k8sEntry = mergedSkills.find((s) => s.skillName === 'Kubernetes');
    const fluffEntry = mergedSkills.find((s) => s.skillName.toLowerCase() === 'team player');
    const kafkaEntry = mergedSkills.find((s) => s.skillName === 'Apache Kafka');
    const wasmEntry = mergedSkills.find((s) => s.skillName === 'WebAssembly');

    assert.strictEqual(reactEntry.source, 'rules', 'Rule-based match must win on conflict');
    assert.strictEqual(k8sEntry, undefined, 'Hallucinated sourceSentence must be rejected');
    assert.strictEqual(fluffEntry, undefined, 'Generic non-technical fluff must be rejected');
    assert.ok(kafkaEntry && kafkaEntry.source === 'llm', 'Verified catalog LLM skill must be accepted');
    assert.ok(wasmEntry && wasmEntry.source === 'llm', 'Verified technical LLM skill must be accepted');
    console.log('[PASS] LLM skill extraction grounding & rule precedence verified.');

    // 3. Gap explanation validation: invented skill rejected -> template fallback, valid clamped <= 300
    llmClient.resetRateLimit();
    const sampleItems = [
      {
        skillName: 'React',
        status: 'gap',
        studentLevel: 'None',
        bestEvidenceTitle: '',
        evidenceSnippet: ''
      },
      {
        skillName: 'Docker',
        status: 'matched',
        studentLevel: 'Intermediate',
        bestEvidenceTitle: 'DevOps Lab.md',
        evidenceSnippet: 'Containerized Node service with Dockerfile.'
      }
    ];

    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    explanations: [
                      // Mentions invented skill "Terraform" not present in React item input!
                      {
                        skillName: 'React',
                        explanation: 'React is missing, and you should also practice Terraform and Ansible.'
                      },
                      // Valid grounded explanation (> 300 chars test clamping too!)
                      {
                        skillName: 'Docker',
                        explanation:
                          'Your DevOps Lab report demonstrates Docker containerization at Intermediate level clearly. ' +
                          'This helpful summary keeps going to test that overly wordy LLM explanations get trimmed cleanly below three hundred characters so UI cards remain concise and scannable across desktop and mobile viewports without overflowing anything at all ever.'
                      }
                    ]
                  })
                }
              ]
            }
          }
        ]
      })
    });

    await generateGapExplanations(sampleItems, catalog);
    const reactExpectedTemplate = buildTemplateExplanation(sampleItems[0]);
    assert.strictEqual(
      sampleItems[0].explanation,
      reactExpectedTemplate,
      'Explanation mentioning invented skill must fall back to deterministic template'
    );
    assert.ok(sampleItems[1].explanation.length <= 300, 'LLM explanation must be <= 300 chars');
    assert.ok(sampleItems[1].explanation.includes('Docker'));
    console.log('[PASS] Gap explanation invented-skill rejection & 300-char cap verified.');

    // 4. Learning path intro invented-skill guard + end-to-end disclaimer check
    llmClient.resetRateLimit();
    global.fetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: 'Master Kubernetes and Flutter now to become a top React developer!' }]
            }
          }
        ]
      })
    });
    const guardedIntro = await generateLearningPathIntro({
      jobTitle: 'React Intern',
      steps: [{ skillName: 'React', gapType: 'gap', level: 'Beginner' }],
      skillCatalog: catalog
    });
    assert.ok(!guardedIntro.includes('Kubernetes') && !guardedIntro.includes('Flutter'));
    assert.ok(guardedIntro.length <= 300);

    // End-to-end HTTP check with LLM_PROVIDER=none
    delete process.env.LLM_PROVIDER;
    delete process.env.GEMINI_API_KEY;
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const reg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
      body: {
        name: 'Task8 Student',
        email: 'task8.llm@skilltwin.test',
        password: 'Password123!',
        confirmPassword: 'Password123!'
      }
    });
    assert.strictEqual(reg.status, 201);
    const token = reg.body.data.token;

    const circRes = await requestJson(baseUrl, 'POST', '/api/job-circulars', {
      token,
      body: {
        title: 'Backend Developer',
        company: 'Cloud Ltd',
        rawText: 'Requirements: React and Node.js with MongoDB databases.'
      }
    });
    assert.strictEqual(circRes.status, 201);
    const circId = circRes.body.data.circular.id;
    const reqIds = circRes.body.data.requirements.map((r) => r.id);
    assert.ok(circRes.body.data.requirements.every((r) => r.source === 'rules'));

    await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/confirm-requirements`, {
      token,
      body: { confirmedSkillIds: reqIds }
    });
    const repRes = await requestJson(baseUrl, 'POST', `/api/job-circulars/${circId}/analyze`, { token });
    assert.strictEqual(repRes.status, 201);
    assert.ok(repRes.body.data.disclaimer.includes('This is a guide, not an official decision.'));
    assert.ok(repRes.body.data.items.every((it) => it.explanation && it.explanation.length <= 300));

    const lpRes = await requestJson(baseUrl, 'GET', `/api/learning-paths/${repRes.body.data.id}`, { token });
    assert.strictEqual(lpRes.status, 200);
    assert.ok(lpRes.body.data.intro && lpRes.body.data.intro.length <= 300);
    assert.ok(lpRes.body.data.disclaimer.includes('This is a guide, not an official decision.'));
    console.log('[PASS] End-to-end report explanation & learning path intro + disclaimer verified.');

    console.log('ALL TASK 8 LLM-ASSISTED EXTRACTION & EXPLANATION TESTS PASSED.');
  } finally {
    ragService._setPipelineLoaderForTests(null);
    llmClient.resetRateLimit();
    global.fetch = ORIGINAL_FETCH;
    restoreEnv();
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
  console.error('Task 8 test failed:', err);
  process.exit(1);
});
