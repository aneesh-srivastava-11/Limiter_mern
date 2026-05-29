import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { loggerMiddleware } from './config/logger.js';
import { serviceAuthMiddleware } from './middlewares/auth.js';
import { requestIdMiddleware } from './middlewares/requestId.js';

// Import Controllers / Routes
import * as healthController from './controllers/healthController.js';
import quotaRoutes from './routes/quotaRoutes.js';
import planRoutes from './routes/planRoutes.js';
import overrideRoutes from './routes/overrideRoutes.js';
import webhookRoutes from './routes/webhookRoutes.js';
import adminRoutes from './routes/adminRoutes.js';

// Initialization helpers
import { initDb } from './config/db.js';
import { initPlans } from './services/planService.js';
import { startResetJobs } from './jobs/resetScheduler.js';
import { logger } from './config/logger.js';

const app = express();

// Initialize DB and Caches
initDb()
  .then(() => initPlans())
  .then(() => {
    // Only run Cron reset jobs in non-serverless environments
    if (process.env.VERCEL !== '1') {
      startResetJobs();
    }
  })
  .catch((err) => {
    logger.fatal(err, 'Application boot initialization failed');
    process.exit(1);
  });

// Core middleware stack
app.use(requestIdMiddleware); // Assign correlation ID before logging
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '10kb' })); // Hardened payload limits to prevent abuse
app.use(loggerMiddleware);

// 1. Public Unauthenticated Routes
app.get('/health', healthController.getHealth);
app.get('/ready', healthController.getReadiness);

// Apply Service Authentication to all downstream endpoints
app.use(serviceAuthMiddleware);

// 2. Protected Routes
app.use('/quota', quotaRoutes);
app.use('/plans', planRoutes);
app.use('/overrides', overrideRoutes);
app.use('/webhooks', webhookRoutes);
app.use('/', adminRoutes); // Mounts /tenants/... and /usage/...

// 404 handler
app.use((req, res) => {
    res.status(404).json({ error: 'Not Found' });
});

// Global error handler
app.use((err, req, res, next) => {
    const reqLogger = req.log || logger;
    reqLogger.error(err, 'Unhandled application error');
    res.status(500).json({ error: 'Internal Server Error' });
});

export default app;
