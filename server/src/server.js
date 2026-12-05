const app = require('./app');
const env = require('./config/env');
const { connectDB, mongoose } = require('./config/db');
const { warmUp } = require('./services/ragService');

async function startServer() {
  await connectDB();

  const server = app.listen(env.PORT, () => {
    console.log(`[SkillTwin Server] Running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`);
    console.log(`[SkillTwin Server] Health check: http://localhost:${env.PORT}/api/health`);
  });

  // Non-blocking embedding model warm-up
  warmUp();

  const shutdown = (signal) => {
    console.log(`${signal} signal received: closing HTTP server`);
    server.close(async () => {
      try {
        if (mongoose.connection.readyState !== 0) {
          await mongoose.connection.close();
          console.log('[Database] MongoDB connection closed');
        }
      } catch (err) {
        console.error('[Database] Error closing MongoDB connection:', err.message);
      }
      console.log('HTTP server closed');
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('[SkillTwin Server] Startup aborted:', err.message);
  process.exit(1);
});
