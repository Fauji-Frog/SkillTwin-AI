const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const env = require('../src/config/env');
const User = require('../src/models/User');
const StudentProfile = require('../src/models/StudentProfile');
const Skill = require('../src/models/Skill');
const StudentSkill = require('../src/models/StudentSkill');
const Evidence = require('../src/models/Evidence');
const JobCircular = require('../src/models/JobCircular');
const JobRequirement = require('../src/models/JobRequirement');
const SkillGapReport = require('../src/models/SkillGapReport');
const { readDb, writeDb, generateId } = require('../src/services/store');
const {
  seedLearningResourcesJson,
  seedAssessmentsJson,
  seedLearningResourcesMongo,
  seedAssessmentsMongo,
  seedAdminUserJson,
  seedAdminUserMongo
} = require('../src/services/contentSeedService');

const DEFAULT_SKILLS = [
  { name: 'JavaScript', category: 'Programming Language', synonyms: ['js', 'ecmascript', 'es6'] },
  { name: 'TypeScript', category: 'Programming Language', synonyms: ['ts'] },
  { name: 'Python', category: 'Programming Language', synonyms: ['py', 'python3'] },
  { name: 'Java', category: 'Programming Language', synonyms: ['jvm'] },
  { name: 'React', category: 'Frontend', synonyms: ['reactjs', 'react.js'] },
  { name: 'Node.js', category: 'Backend', synonyms: ['node', 'nodejs'] },
  { name: 'Express', category: 'Backend', synonyms: ['expressjs', 'express.js'] },
  { name: 'REST API', category: 'Backend', synonyms: ['rest', 'restful', 'apis'] },
  { name: 'MongoDB', category: 'Database', synonyms: ['mongo', 'nosql', 'mongoose'] },
  { name: 'SQL', category: 'Database', synonyms: ['mysql', 'postgresql', 'postgres'] },
  { name: 'Git', category: 'DevOps & Tools', synonyms: ['github', 'version control', 'gitlab'] },
  { name: 'Docker', category: 'DevOps & Tools', synonyms: ['container', 'dockerfile'] },
  { name: 'Tailwind CSS', category: 'Frontend', synonyms: ['tailwind', 'css framework'] },
  { name: 'Data Structures', category: 'Computer Science', synonyms: ['dsa', 'algorithms'] },
  { name: 'Teamwork', category: 'Soft Skill', synonyms: ['collaboration', 'communication'] },
  { name: 'Problem Solving', category: 'Soft Skill', synonyms: ['analytical thinking'] }
];

async function seed({ skipMongo = false } = {}) {
  console.log('[Seed] Initializing seed data...');
  const db = readDb();

  // 1. Seed Skills Catalog (idempotent upsert by name)
  if (!Array.isArray(db.skills)) db.skills = [];
  for (const s of DEFAULT_SKILLS) {
    const existing = db.skills.find((item) => item.name === s.name);
    if (!existing) {
      const sid = generateId();
      db.skills.push({ ...s, id: sid, _id: sid, isActive: true });
    } else {
      existing.category = s.category;
      existing.synonyms = s.synonyms;
      existing.isActive = true;
    }
  }

  // 2. Seed Curated Learning Resources & Assessments (idempotent)
  seedLearningResourcesJson(db);
  seedAssessmentsJson(db);

  // 3. Seed Demo Student: Sabiha Farin (idempotent: only if not already present)
  if (!Array.isArray(db.users)) db.users = [];
  if (!Array.isArray(db.profiles)) db.profiles = [];
  const demoEmail = 'sabiha.farin@university.edu';
  let demoUser = db.users.find((u) => u.email === demoEmail);
  let demoProfile = demoUser ? db.profiles.find((p) => p.userId === (demoUser.id || demoUser._id)) : null;

  if (!demoUser) {
    const defaultPassword = process.env.SEED_STUDENT_PASSWORD || process.env.SEED_DEFAULT_PASSWORD || 'ChangeMe123!';
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(defaultPassword, salt);
    const userId = generateId();
    const profileId = generateId();

    demoUser = {
      id: userId,
      _id: userId,
      name: 'Sabiha Farin',
      email: demoEmail,
      passwordHash,
      role: 'student',
      isActive: true,
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString()
    };
    db.users.push(demoUser);

    demoProfile = {
      id: profileId,
      _id: profileId,
      userId,
      studentId: '241-35-134',
      department: 'Computer Science & Engineering',
      batch: '42-B1',
      section: 'B1',
      careerInterests: ['Backend Engineering', 'Cloud & DevOps'],
      createdAt: new Date().toISOString()
    };
    db.profiles.push(demoProfile);

    const skillMap = {};
    db.skills.forEach((s) => {
      skillMap[s.name] = s.id || s._id;
    });

    const studentSkillsData = [
      { name: 'JavaScript', level: 'Advanced', note: 'Primary language for 3 semester projects' },
      { name: 'React', level: 'Intermediate', note: 'Built interactive dashboard SPA' },
      { name: 'Node.js', level: 'Advanced', note: 'Engineered REST APIs with Express and JWT' },
      { name: 'Express', level: 'Advanced', note: 'Middleware orchestration and rate limits' },
      { name: 'MongoDB', level: 'Intermediate', note: 'Aggregations and indexing schemas' },
      { name: 'REST API', level: 'Advanced', note: 'Clean API contract design and Postman tests' },
      { name: 'Git', level: 'Intermediate', note: 'Feature branches, PR reviews, merge workflows' },
      { name: 'Docker', level: 'Beginner', note: 'Basic containerization of backend services' }
    ];

    if (!Array.isArray(db.studentSkills)) db.studentSkills = [];
    for (const sk of studentSkillsData) {
      db.studentSkills.push({
        id: generateId(),
        _id: generateId(),
        studentProfileId: profileId,
        skillId: skillMap[sk.name],
        level: sk.level,
        levelSource: 'self',
        note: sk.note,
        createdAt: new Date().toISOString()
      });
    }

    const evidenceSamples = [
      { skill: 'JavaScript', title: 'Algorithms_Lab_JS.pdf', desc: 'Implemented async event-loop simulation and complex closures for SE-211 lab.', ext: '.pdf', type: 'report' },
      { skill: 'JavaScript', title: 'DataFilter_Utility.js', desc: 'Authored functional filtering and mapping algorithms for dataset cleansing.', ext: '.js', type: 'code' },
      { skill: 'Node.js', title: 'Server_Architecture_Report.pdf', desc: 'Designed non-blocking asynchronous REST microservice handling 500 req/s.', ext: '.pdf', type: 'report' },
      { skill: 'Node.js', title: 'auth_controller.js', desc: 'Wrote bcrypt password hashing and HS256 JWT cookie signing routines.', ext: '.js', type: 'code' },
      { skill: 'Express', title: 'middleware_pipeline.js', desc: 'Structured helmet headers, rate limiter, and central error handling middleware.', ext: '.js', type: 'code' },
      { skill: 'Express', title: 'Express_Lab_Final.docx', desc: 'Final course project documentation detailing Express routing and request lifecycle.', ext: '.docx', type: 'report' },
      { skill: 'React', title: 'UI_Component_Library.jsx', desc: 'Created reusable responsive Tailwind cards, status chips, and navbar controls.', ext: '.jsx', type: 'code' },
      { skill: 'React', title: 'Frontend_Architecture.pdf', desc: 'Capstone frontend specification with state management and routing guards.', ext: '.pdf', type: 'report' },
      { skill: 'MongoDB', title: 'database_schema.js', desc: 'Defined Mongoose schemas with compound indexes and validation rules.', ext: '.js', type: 'code' },
      { skill: 'MongoDB', title: 'DB_Optimization_Lab.pdf', desc: 'Analyzed query execution plans using explain() and added indexes for 90% speedup.', ext: '.pdf', type: 'report' },
      { skill: 'REST API', title: 'API_Contract_Spec.json', desc: 'Comprehensive OpenAPI specification for student evidence endpoints.', ext: '.json', type: 'code' },
      { skill: 'REST API', title: 'Integration_Test_Suite.js', desc: 'Automated integration tests verifying response shapes and error status codes.', ext: '.js', type: 'code' },
      { skill: 'Git', title: 'Git_Workflow_Documentation.md', desc: 'Team branching strategy guide with semantic commit conventions.', ext: '.md', type: 'report' },
      { skill: 'Git', title: 'Pull_Request_Review_Log.pdf', desc: 'Code review history documenting 18 peer pull request approvals.', ext: '.pdf', type: 'report' }
    ];

    if (!Array.isArray(db.evidences)) db.evidences = [];
    for (const ev of evidenceSamples) {
      const eid = generateId();
      db.evidences.push({
        id: eid,
        _id: eid,
        studentProfileId: profileId,
        skillId: skillMap[ev.skill],
        skillName: ev.skill,
        title: ev.title,
        description: ev.desc,
        evidenceType: ev.type,
        originalName: ev.title,
        storedName: `${Date.now()}-${ev.title}`,
        mimeType: ev.ext === '.pdf' ? 'application/pdf' : 'text/plain',
        sizeBytes: Math.floor(15000 + Math.random() * 45000),
        extension: ev.ext,
        status: 'processed',
        statusMessage: null,
        extractedText: `Verified student artifact: ${ev.desc} Key competencies validated: ${ev.skill} concepts, coding standards, and project contributions.`,
        chunkCount: 3,
        processedAt: new Date().toISOString(),
        createdAt: new Date().toISOString()
      });
    }

    const circId = generateId();
    if (!Array.isArray(db.jobCirculars)) db.jobCirculars = [];
    db.jobCirculars.push({
      id: circId,
      _id: circId,
      studentProfileId: profileId,
      title: 'Backend Developer',
      company: 'TechCorp Solutions',
      rawText: 'Looking for a skilled Backend Developer proficient in Node.js, Express, REST API, MongoDB, JavaScript, Docker, and Git.',
      status: 'analyzed',
      createdAt: new Date().toISOString()
    });

    const reportId = generateId();
    if (!Array.isArray(db.reports)) db.reports = [];
    db.reports.push({
      id: reportId,
      _id: reportId,
      studentProfileId: profileId,
      circularId: circId,
      jobTitle: 'Backend Developer',
      company: 'TechCorp Solutions',
      matchScore: 78,
      totalRequired: 7,
      matchedCount: 5,
      partialCount: 1,
      missingCount: 0,
      gapCount: 1,
      items: [
        {
          id: generateId(),
          skillName: 'Node.js',
          category: 'Backend',
          status: 'matched',
          studentLevel: 'Advanced',
          reason: 'Strong match: recorded at Advanced level and backed by 2 verified project artifacts.',
          supportingEvidence: [
            { title: 'Server_Architecture_Report.pdf', snippet: 'Designed non-blocking asynchronous REST microservice handling 500 req/s.' }
          ]
        },
        {
          id: generateId(),
          skillName: 'Docker',
          category: 'DevOps & Tools',
          status: 'gap',
          studentLevel: 'Beginner',
          reason: 'Skill Gap: requires hands-on containerization and Dockerfile configuration with supporting evidence.',
          supportingEvidence: []
        }
      ],
      disclaimer: 'This is a guide, not an official decision. This report is an AI-generated guidance tool based on your uploaded evidence.',
      createdAt: new Date().toISOString()
    });
  }

  await seedAdminUserJson({ dbObj: db });

  writeDb(db);
  console.log('[Seed] JSON database updated (skills, learning resources, assessments, admin check, demo user).');

  // Upsert catalog, learning resources, and assessments to MongoDB if configured
  const mongoUri = process.env.MONGODB_URI || env.MONGODB_URI;
  if (!skipMongo && mongoUri) {
    try {
      await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 2000 });
      for (const s of DEFAULT_SKILLS) {
        await Skill.updateOne(
          { name: s.name },
          { $set: { name: s.name, category: s.category, synonyms: s.synonyms, isActive: true } },
          { upsert: true }
        );
      }
      await seedLearningResourcesMongo();
      await seedAssessmentsMongo();
      await seedAdminUserMongo();
      console.log('[Seed] Skills, LearningResources, Assessments, and Admin account synchronized to MongoDB.');
      await mongoose.disconnect();
    } catch (mErr) {
      console.log(`[Seed] MongoDB sync skipped (${mErr.message}).`);
    }
  }
}

if (require.main === module) {
  seed().catch(console.error);
}

module.exports = { seed };
