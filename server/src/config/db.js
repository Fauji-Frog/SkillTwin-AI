const mongoose = require('mongoose');
const env = require('./env');

let listenersAttached = false;

function maskMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/\/\/([^:/?#]+):([^@/?#]+)@/, '//***:***@');
}

function isValidMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed || trimmed === 'your_mongodb_connection_string') return false;
  return trimmed.startsWith('mongodb://') || trimmed.startsWith('mongodb+srv://');
}

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    console.error(`[Database] MongoDB runtime error: ${err.message}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[Database] MongoDB disconnected.');
  });

  mongoose.connection.on('reconnected', () => {
    delete process.env.DB_FALLBACK;
    console.log('[Database] MongoDB reconnected.');
  });
}

async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    delete process.env.DB_FALLBACK;
    return mongoose.connection;
  }

  const mongoUri = env.MONGO_URI || env.MONGODB_URI;
  attachConnectionListeners();

  try {
    if (!isValidMongoUri(mongoUri)) {
      throw new Error(
        'MONGO_URI is missing or still set to placeholder "your_mongodb_connection_string". Set a valid MongoDB or MongoDB Atlas URI in server/.env.'
      );
    }

    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      autoIndex: true
    });

    delete process.env.DB_FALLBACK;
    console.log(`[Database] MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    const safeUri = maskMongoUri(mongoUri) || '(not set)';
    console.error(`[Database] Connection Error: Could not connect to MongoDB (${safeUri}): ${err.message}`);
    const allowFallback = process.env.ALLOW_JSON_FALLBACK === 'true';
    if (allowFallback) {
      console.warn('[Database] Notice: Falling back to zero-config JSON database storage (server/data/db.json).');
      process.env.DB_FALLBACK = 'true';
      return null;
    }

    console.error('[Database] Fatal: MongoDB connection required but unavailable (ALLOW_JSON_FALLBACK is not enabled).');
    throw err;
  }
}

module.exports = { connectDB, mongoose };
