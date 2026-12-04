const mongoose = require('mongoose');
const env = require('../src/config/env');
const EvidenceChunk = require('../src/models/EvidenceChunk');
const { embedTexts, getEmbedModel } = require('../src/services/ragService');
const { readDb, writeDb } = require('../src/services/store');

const isMongoReady = () =>
  mongoose.connection && mongoose.connection.readyState === 1 && process.env.DB_FALLBACK !== 'true';

/**
 * Re-embeds all evidence chunks in MongoDB (if connected) or JSON fallback store
 * using the currently configured EMBED_MODEL.
 */
async function reembedAllChunks({ skipMongo = false } = {}) {
  const modelName = getEmbedModel();
  let updatedJson = 0;
  let updatedMongo = 0;

  // 1. JSON store re-embedding
  const db = readDb();
  const chunks = db.evidenceChunks || [];
  if (chunks.length > 0) {
    const vecs = await embedTexts(chunks.map((c) => c.text || ''));
    if (vecs === null) {
      console.warn('[Reembed] Embedding model unavailable; aborted JSON re-embedding.');
      return { updatedJson: 0, updatedMongo: 0, model: modelName, aborted: true };
    }
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].embedding = vecs[i] || [];
      chunks[i].model = modelName;
      updatedJson++;
    }
    writeDb(db);
  }

  // 2. MongoDB re-embedding
  const mongoUri = process.env.MONGODB_URI || env.MONGODB_URI;
  if (!skipMongo && mongoUri) {
    let connectedHere = false;
    try {
      if (!isMongoReady()) {
        await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 3000 });
        connectedHere = true;
      }

      if (isMongoReady()) {
        const docs = await EvidenceChunk.find().select('+embedding');
        const batchSize = 25;
        for (let i = 0; i < docs.length; i += batchSize) {
          const batch = docs.slice(i, i + batchSize);
          const vecs = await embedTexts(batch.map((d) => d.text || ''));
          if (vecs === null) {
            console.warn('[Reembed] Embedding model unavailable; aborted MongoDB re-embedding.');
            break;
          }
          for (let j = 0; j < batch.length; j++) {
            batch[j].embedding = vecs[j] || [];
            batch[j].model = modelName;
            await batch[j].save();
            updatedMongo++;
          }
        }
      }
    } catch (err) {
      console.warn(`[Reembed] MongoDB re-embed skipped (${err.message}).`);
    } finally {
      if (connectedHere && mongoose.connection.readyState === 1) {
        await mongoose.disconnect();
      }
    }
  }

  console.log(
    `[Reembed] Completed using model "${modelName}": JSON=${updatedJson} chunk(s), MongoDB=${updatedMongo} chunk(s).`
  );
  return { updatedJson, updatedMongo, model: modelName, aborted: false };
}

if (require.main === module) {
  reembedAllChunks().catch((err) => {
    console.error('[Reembed] Fatal error:', err);
    process.exit(1);
  });
}

module.exports = { reembedAllChunks };
