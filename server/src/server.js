const app = require('./app');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const { warmUp } = require('./services/ragService');

async function startServer() {
  await connectDB();

  const server = app.listen(env.PORT, () => {
    console.log(`[SkillTwin Server] Running in ${env.NODE_ENV} mode on http://localhost:${env.PORT}`);
    console.log(`[SkillTwin Server] Health check: http://localhost:${env.PORT}/api/health`);
  });

  // Non-blocking embedding model warm-up
  warmUp();

  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(() => {
      console.log('HTTP server closed');
    });
  });
}

startServer();
