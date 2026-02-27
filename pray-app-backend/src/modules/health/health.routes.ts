import { Router } from 'express';
import { ok } from '../../lib/http.js';

export const healthRouter = Router();

healthRouter.get('/live', (_req, res) => {
  return ok(res, { status: 'ok' });
});

healthRouter.get('/ready', async (_req, res) => {
  return ok(res, { status: 'ok' });
});
