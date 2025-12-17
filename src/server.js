import express from 'express';
import helmet from 'helmet';
import dotenv from 'dotenv';
import routes from './routes.js';

dotenv.config();

const app = express();
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

app.use('/api', routes);
app.get('/health', (_req, res) => res.json({ ok: true }));

const port = process.env.PORT || 8080;
app.listen(port, () => {
  console.log(`Mesibo user backend listening on ${port}`);
});

