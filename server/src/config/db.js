const mongoose = require('mongoose');
const env = require('./env');

let listenersAttached = false;

function maskMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/(mongodb(?:\+srv)?:\/\/)([^:/?#\s]+):([^@/?#\s]+)@/gi, '$1***:***@');
}

function isValidMongoUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed || trimmed === 'your_mongodb_connection_string') return false;
  if (trimmed.includes('<username>') || trimmed.includes('<password>') || trimmed.includes('<cluster>')) {
    return false;
  }
  return trimmed.startsWith('mongodb://') || trimmed.startsWith('mongodb+srv://');
}

/**
 * Rewrites a MongoDB/Atlas URI to target a dedicated isolated test database (default: skilltwin_test)
 * while preserving hostnames, credentials, and query options.
 */
function toTestMongoUri(uri, testDbName = 'skilltwin_test') {
  if (!isValidMongoUri(uri)) {
    return `mongodb://127.0.0.1:27017/${testDbName}`;
  }
  const qIndex = uri.indexOf('?');
  const base = qIndex >= 0 ? uri.slice(0, qIndex) : uri;
  const query = qIndex >= 0 ? uri.slice(qIndex) : '';
  const schemeEnd = base.indexOf('://') + 3;
  const slashAfterHost = base.indexOf('/', schemeEnd);
  const root = slashAfterHost >= 0 ? base.slice(0, slashAfterHost) : base;
  return `${root}/${testDbName}${query}`;
}

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('error', (err) => {
    console.error(`[Database] MongoDB runtime error: ${maskMongoUri(err.message)}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[Database] MongoDB disconnected.');
  });

  mongoose.connection.on('reconnected', () => {
    delete process.env.DB_FALLBACK;
    console.log('[Database] MongoDB reconnected.');
  });
}

async function connectDB(options = {}) {
  if (process.env.DB_FALLBACK === 'true') {
    return null;
  }

  if (mongoose.connection.readyState === 1) {
    delete process.env.DB_FALLBACK;
    return mongoose.connection;
  }

  const mongoUri = (options.uri || process.env.MONGODB_URI || env.MONGODB_URI || '').trim();
  attachConnectionListeners();

  try {
    if (!isValidMongoUri(mongoUri)) {
      throw new Error(
        'MONGODB_URI is missing or still set to a placeholder. Set a valid MongoDB or MongoDB Atlas URI in server/.env.'
      );
    }

    const timeoutMs = options.serverSelectionTimeoutMS || 5000;
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: timeoutMs,
      connectTimeoutMS: timeoutMs,
      socketTimeoutMS: 45000,
      autoIndex: true
    });

    delete process.env.DB_FALLBACK;
    console.log(`[Database] MongoDB connected: ${conn.connection.host}/${conn.connection.name}`);
    return conn;
  } catch (err) {
    const safeUri = maskMongoUri(mongoUri) || '(not set)';
    const safeMessage = maskMongoUri(err.message);
    console.error(`[Database] Connection Error: Could not connect to MongoDB (${safeUri}): ${safeMessage}`);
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

module.exports = { connectDB, mongoose, maskMongoUri, isValidMongoUri, toTestMongoUri };
