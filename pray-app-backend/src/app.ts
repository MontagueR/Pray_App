import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { errorHandler } from './lib/http.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { groupsRouter } from './modules/groups/groups.routes.js';
import { groupProposalsRouter } from './modules/groups/group-proposals.routes.js';
import { moderationRouter } from './modules/moderation/moderation.routes.js';
import { notificationsRouter } from './modules/notifications/notifications.routes.js';
import { prayersRouter } from './modules/prayers/prayers.routes.js';
import { meRouter } from './modules/users/me.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.static('public'));

  app.use('/v1/health', healthRouter);
  app.use('/v1/auth', authRouter);
  app.use('/v1/me', meRouter);
  app.use('/v1/admin', adminRouter);
  app.use('/v1/groups', groupsRouter);
  app.use('/v1/group-proposals', groupProposalsRouter);
  app.use('/v1/moderation', moderationRouter);
  app.use('/v1/notifications', notificationsRouter);
  app.use('/v1/prayers', prayersRouter);

  app.use(errorHandler);

  return app;
}
