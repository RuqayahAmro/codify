require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const cookieParser = require('cookie-parser');
const db = require('./lib/db');
const { startProgressDispatcher, dispatchPendingEvents } = require('./lib/progress');

const app = express();
app.set('trust proxy', 2); // CloudFront -> ALB -> app
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'],
      mediaSrc: ["'self'", 'blob:', 'https://*.cloudfront.net'],
      connectSrc: ["'self'", 'https:', 'wss:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(cors({
  origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3001',
  credentials: true
}));

app.use('/api/auth', require('./routes/auth'));
app.use('/api/courses', require('./routes/courses'));
app.use('/api/videos', require('./routes/videos'));
app.use('/api/quizzes', require('./routes/quizzes'));
app.use('/api/quiz-attempts', require('./routes/attempts'));
app.use('/api/lessons', require('./routes/lessons'));
app.use('/api/progress', require('./routes/progress'));
app.use('/api/certificates', require('./routes/certificates'));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/ready', async (_req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({ ok: true, database: 'ready' });
  } catch (error) {
    console.error('Readiness database check failed:', error.message);
    res.status(503).json({ ok: false, database: 'unavailable' });
  }
});
app.use(express.static(path.resolve(__dirname, '..', 'frontend')));
app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.statusCode || 500;
  res.status(status).json({ error: status >= 500 ? 'Internal server error' : err.message });
});

const port = Number(process.env.PORT || 3001);
app.listen(port, () => console.log(`Codify API listening on port ${port}`));
startProgressDispatcher();
dispatchPendingEvents().catch(error => console.error('Initial progress event delivery failed:', error.message));
