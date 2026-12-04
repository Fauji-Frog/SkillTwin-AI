const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const LearningResource = require('../models/LearningResource');
const Assessment = require('../models/Assessment');
const User = require('../models/User');
const { readDb, writeDb, generateId } = require('./store');

const RESOURCES_SEED_PATH = path.resolve(__dirname, '../../seed/learningResources.json');
const ASSESSMENTS_SEED_PATH = path.resolve(__dirname, '../../seed/assessments.json');

function loadSeedResources() {
  return JSON.parse(fs.readFileSync(RESOURCES_SEED_PATH, 'utf-8'));
}

function loadSeedAssessments() {
  return JSON.parse(fs.readFileSync(ASSESSMENTS_SEED_PATH, 'utf-8'));
}

/**
 * Idempotently upserts curated learning resources into JSON store.
 */
function seedLearningResourcesJson(dbObj = null) {
  const db = dbObj || readDb();
  if (!Array.isArray(db.learningResources)) db.learningResources = [];
  const resources = loadSeedResources();

  for (const resItem of resources) {
    const idx = db.learningResources.findIndex(
      (r) =>
        String(r.skillName || '').toLowerCase() === resItem.skillName.toLowerCase() &&
        String(r.title || '').toLowerCase() === resItem.title.toLowerCase()
    );
    if (idx === -1) {
      const id = generateId();
      db.learningResources.push({
        id,
        _id: id,
        ...resItem,
        isActive: resItem.isActive !== false,
        createdAt: new Date().toISOString()
      });
    } else {
      db.learningResources[idx] = {
        ...db.learningResources[idx],
        ...resItem,
        isActive: resItem.isActive !== false,
        updatedAt: new Date().toISOString()
      };
    }
  }

  if (!dbObj) writeDb(db);
  return db.learningResources;
}

/**
 * Idempotently upserts assessments into JSON store.
 */
function seedAssessmentsJson(dbObj = null) {
  const db = dbObj || readDb();
  if (!Array.isArray(db.assessments)) db.assessments = [];
  const assessments = loadSeedAssessments();

  for (const aItem of assessments) {
    const questions = (aItem.questions || []).map((q) => {
      const qid = generateId();
      return { ...q, id: qid, _id: qid };
    });
    const idx = db.assessments.findIndex(
      (a) => String(a.skillName || '').toLowerCase() === aItem.skillName.toLowerCase()
    );
    if (idx === -1) {
      const id = generateId();
      db.assessments.push({
        id,
        _id: id,
        ...aItem,
        questions,
        createdAt: new Date().toISOString()
      });
    } else {
      db.assessments[idx] = {
        ...db.assessments[idx],
        ...aItem,
        questions,
        updatedAt: new Date().toISOString()
      };
    }
  }

  if (!dbObj) writeDb(db);
  return db.assessments;
}

/**
 * Idempotently upserts LearningResource documents into MongoDB.
 */
async function seedLearningResourcesMongo() {
  const resources = loadSeedResources();
  for (const resItem of resources) {
    await LearningResource.updateOne(
      { skillName: resItem.skillName, title: resItem.title },
      {
        $set: {
          skillName: resItem.skillName,
          level: resItem.level || 'Beginner',
          title: resItem.title,
          url: resItem.url,
          type: resItem.type || 'documentation',
          description: resItem.description || '',
          practiceTask: resItem.practiceTask || '',
          isActive: resItem.isActive !== false
        }
      },
      { upsert: true }
    );
  }
}

/**
 * Idempotently upserts Assessment documents into MongoDB.
 */
async function seedAssessmentsMongo() {
  const assessments = loadSeedAssessments();
  for (const aItem of assessments) {
    await Assessment.updateOne(
      { skillName: aItem.skillName },
      {
        $set: {
          skillName: aItem.skillName,
          title: aItem.title,
          category: aItem.category || 'Technical',
          type: aItem.type || 'quiz',
          scoringRule: aItem.scoringRule,
          questions: aItem.questions
        }
      },
      { upsert: true }
    );
  }
}

/**
 * Idempotently seeds or updates the admin user in the JSON store using env credentials.
 * Never hardcodes a password: skips with warning when email or password is not provided.
 */
async function seedAdminUserJson({
  email = process.env.ADMIN_EMAIL,
  password = process.env.ADMIN_PASSWORD,
  name = process.env.ADMIN_NAME || 'System Administrator',
  dbObj = null
} = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !cleanPassword) {
    console.warn('[Seed] ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping admin user seed.');
    return { seeded: false, skipped: true, reason: 'ADMIN_EMAIL and ADMIN_PASSWORD are required' };
  }

  const db = dbObj || readDb();
  if (!Array.isArray(db.users)) db.users = [];

  const passwordHash = await bcrypt.hash(cleanPassword, 10);
  const idx = db.users.findIndex((u) => String(u.email || '').toLowerCase() === cleanEmail);

  let record;
  if (idx === -1) {
    const id = generateId();
    record = {
      id,
      _id: id,
      name,
      email: cleanEmail,
      passwordHash,
      role: 'admin',
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date().toISOString()
    };
    db.users.push(record);
  } else {
    db.users[idx] = {
      ...db.users[idx],
      name: db.users[idx].name || name,
      email: cleanEmail,
      passwordHash,
      role: 'admin',
      isActive: true,
      updatedAt: new Date().toISOString()
    };
    record = db.users[idx];
  }

  if (!dbObj) writeDb(db);
  return { seeded: true, skipped: false, userId: record.id || record._id, email: cleanEmail };
}

/**
 * Idempotently seeds or updates the admin user in MongoDB using env credentials.
 */
async function seedAdminUserMongo({
  email = process.env.ADMIN_EMAIL,
  password = process.env.ADMIN_PASSWORD,
  name = process.env.ADMIN_NAME || 'System Administrator'
} = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !cleanPassword) {
    console.warn('[Seed] ADMIN_EMAIL or ADMIN_PASSWORD not set — skipping MongoDB admin user seed.');
    return { seeded: false, skipped: true, reason: 'ADMIN_EMAIL and ADMIN_PASSWORD are required' };
  }

  const passwordHash = await bcrypt.hash(cleanPassword, 10);
  const res = await User.findOneAndUpdate(
    { email: cleanEmail },
    {
      $set: {
        name,
        email: cleanEmail,
        passwordHash,
        role: 'admin',
        isActive: true
      }
    },
    { upsert: true, new: true }
  );

  return { seeded: true, skipped: false, userId: res._id.toString(), email: cleanEmail };
}

module.exports = {
  loadSeedResources,
  loadSeedAssessments,
  seedLearningResourcesJson,
  seedAssessmentsJson,
  seedLearningResourcesMongo,
  seedAssessmentsMongo,
  seedAdminUserJson,
  seedAdminUserMongo
};
