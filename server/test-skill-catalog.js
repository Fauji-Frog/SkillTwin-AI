process.env.DB_FALLBACK = 'true';
process.env.NODE_ENV = 'test';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const dbFile = path.resolve(__dirname, 'data/db.json');
const originalDbRaw = fs.existsSync(dbFile) ? fs.readFileSync(dbFile, 'utf-8') : null;

const { loadSeedSkills, ensureSkillsCatalog } = require('./src/services/skillCatalogService');
const { extractSkillsFromText } = require('./src/services/aiService');
const { readDb, writeDb } = require('./src/services/store');

async function runTests() {
  try {
    const skills = loadSeedSkills();
    assert.ok(Array.isArray(skills) && skills.length >= 115, `Expected ~120 skills, got ${skills.length}`);

    const nameSet = new Set();
    const synonymOwner = new Map();
    const categorySet = new Set();

    for (const s of skills) {
      assert.strictEqual(typeof s.name, 'string');
      const cleanName = s.name.trim();
      assert.ok(cleanName.length >= 2, `Single-letter skill name not allowed: "${cleanName}"`);
      assert.strictEqual(typeof s.category, 'string');
      assert.ok(s.category.trim().length > 0);
      assert.ok(Array.isArray(s.synonyms), `${cleanName} synonyms must be an array`);

      const lowerName = cleanName.toLowerCase();
      assert.ok(!nameSet.has(lowerName), `Duplicate skill name detected: "${cleanName}"`);
      nameSet.add(lowerName);
      categorySet.add(s.category.trim());

      for (const syn of s.synonyms) {
        const cleanSyn = String(syn || '').trim();
        assert.ok(cleanSyn.length >= 2, `Single-letter or empty synonym under "${cleanName}": "${cleanSyn}"`);
        const lowerSyn = cleanSyn.toLowerCase();
        assert.ok(
          !synonymOwner.has(lowerSyn),
          `Duplicate synonym "${cleanSyn}" shared by "${synonymOwner.get(lowerSyn)}" and "${cleanName}"`
        );
        synonymOwner.set(lowerSyn, cleanName);
      }
    }

    // Verify no synonym duplicates another skill's canonical name
    for (const [syn, owner] of synonymOwner.entries()) {
      assert.ok(
        !nameSet.has(syn) || syn === owner.toLowerCase(),
        `Synonym "${syn}" under "${owner}" collides with another skill name`
      );
    }

    console.log(`[PASS] Validated ${skills.length} unique skills across ${categorySet.size} categories with 0 duplicates.`);

    // Idempotent double seeding check
    const dbStart = readDb();
    dbStart.skills = [];
    writeDb(dbStart);

    await ensureSkillsCatalog();
    const afterFirst = readDb().skills.length;
    await ensureSkillsCatalog();
    const afterSecond = readDb().skills.length;
    assert.strictEqual(afterFirst, skills.length);
    assert.strictEqual(afterSecond, skills.length, 'Double seeding must remain strictly idempotent');
    console.log('[PASS] Idempotent double catalog seeding verified.');

    // Build catalog list with IDs for extraction testing
    const catalogWithIds = readDb().skills;

    // 15 realistic sample sentences testing precision and false-positive prevention
    const sampleCases = [
      {
        sentence: 'Must have strong JavaScript and TypeScript experience for frontend engineering.',
        mustInclude: ['JavaScript', 'TypeScript'],
        mustExclude: ['Java']
      },
      {
        sentence: 'We want to go live quickly and deliver value to customers.',
        mustInclude: [],
        mustExclude: ['Go']
      },
      {
        sentence: 'Backend microservice experience in Go, gRPC, and Docker containers.',
        mustInclude: ['Go', 'gRPC', 'Docker'],
        mustExclude: ['Java']
      },
      {
        sentence: 'Manage Postgres databases, Redis caching, and k8s deployments.',
        mustInclude: ['PostgreSQL', 'Redis', 'Kubernetes'],
        mustExclude: ['MySQL']
      },
      {
        sentence: 'Proficiency in Core Java, Spring Boot, and RESTful APIs is essential.',
        mustInclude: ['Java', 'Spring Boot', 'REST API'],
        mustExclude: ['JavaScript']
      },
      {
        sentence: 'For the rest of the internship you will document workflows.',
        mustInclude: [],
        mustExclude: ['REST API']
      },
      {
        sentence: 'Looking for JS developer familiar with React hooks, Redux Toolkit, and Tailwind.',
        mustInclude: ['JavaScript', 'React', 'Redux', 'Tailwind CSS'],
        mustExclude: ['Java']
      },
      {
        sentence: 'Build cross-platform apps using Flutter framework or React Native with Expo.',
        mustInclude: ['Flutter', 'React Native'],
        mustExclude: ['SwiftUI']
      },
      {
        sentence: 'Experience training PyTorch neural networks and retrieval augmented generation pipelines.',
        mustInclude: ['Deep Learning', 'RAG'],
        mustExclude: ['Computer Vision']
      },
      {
        sentence: 'Familiarity with C++, C#, and Python3 scripting is preferred.',
        mustInclude: ['C++', 'C#', 'Python'],
        mustExclude: ['Go']
      },
      {
        sentence: 'Automated E2E testing with Playwright, Cypress, and Jest unit tests.',
        mustInclude: ['End-to-End Testing', 'Unit Testing'],
        mustExclude: ['Selenium']
      },
      {
        sentence: 'Cloud provisioning on AWS S3, Terraform IaC, and GitHub Actions CI/CD.',
        mustInclude: ['AWS', 'Terraform', 'CI/CD'],
        mustExclude: ['Google Cloud']
      },
      {
        sentence: 'Implement OAuth2 authentication, JWT tokens, and OWASP security hardening.',
        mustInclude: ['OAuth 2.0', 'JWT', 'OWASP Top 10'],
        mustExclude: ['Penetration Testing']
      },
      {
        sentence: 'Design wireframes and interactive prototypes in Figma for responsive UI/UX.',
        mustInclude: ['Wireframing', 'Prototyping', 'Figma', 'UI/UX Design'],
        mustExclude: ['Bootstrap']
      },
      {
        sentence: 'Strong teamwork, problem solving, and Agile scrum sprint collaboration.',
        mustInclude: ['Teamwork', 'Problem Solving', 'Agile'],
        mustExclude: ['Leadership']
      }
    ];

    sampleCases.forEach((tc, idx) => {
      const extracted = extractSkillsFromText(tc.sentence, catalogWithIds).map((s) => s.skillName);
      for (const reqSkill of tc.mustInclude) {
        assert.ok(
          extracted.includes(reqSkill),
          `Case #${idx + 1} expected "${reqSkill}" in [${extracted.join(', ')}] for "${tc.sentence}"`
        );
      }
      for (const badSkill of tc.mustExclude) {
        assert.ok(
          !extracted.includes(badSkill),
          `Case #${idx + 1} must NOT false-positive "${badSkill}" in [${extracted.join(', ')}] for "${tc.sentence}"`
        );
      }
    });

    console.log('[PASS] All 15 extraction precision & false-positive test sentences passed.');
    console.log('ALL TASK 7 SKILL CATALOG TESTS PASSED.');
  } finally {
    if (originalDbRaw !== null) {
      fs.writeFileSync(dbFile, originalDbRaw, 'utf-8');
    } else if (fs.existsSync(dbFile)) {
      fs.unlinkSync(dbFile);
    }
  }
}

runTests().catch((err) => {
  console.error('Skill catalog test failed:', err);
  process.exit(1);
});
