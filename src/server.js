import express from 'express';
import helmet from 'helmet';
import dotenv from 'dotenv';
import routes from './routes.js';

dotenv.config();

const app = express();
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

// Optional request logging for debugging server-only issues like 404s
const enableRequestLog = process.env.REQUEST_LOG === 'true';
if (enableRequestLog) {
  app.use((req, _res, next) => {
    const bodyPreview =
      typeof req.body === 'object' ? JSON.stringify(req.body).slice(0, 500) : '';
    console.log('[req]', req.method, req.originalUrl, {
      contentType: req.headers['content-type'],
      body: bodyPreview,
      query: req.query
    });
    next();
  });
}

app.use('/api', routes);
app.get('/health', (_req, res) => res.json({ ok: true }));

// Catch-all 404 to see unmatched routes
app.use((req, res) => {
  if (enableRequestLog) {
    console.warn('[404]', req.method, req.originalUrl, {
      body: req.body,
      query: req.query
    });
  }
  return res.status(404).json({ error: 'not found', path: req.originalUrl });
});

const port = process.env.PORT || 8080;
app.listen(port, () => {
  console.log(`Mesibo user backend listening on ${port}`);
});

