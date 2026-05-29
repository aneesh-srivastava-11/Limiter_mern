import cron from 'node-cron';
import { redis } from '../config/redis.js';
import * as webhookService from '../services/webhookService.js';
import * as eventRepository from '../repositories/eventRepository.js';
import { logger } from '../config/logger.js';

export function startResetJobs() {
  logger.info('Initializing scheduled quota reset cron jobs...');

  // 1. Daily Reset Job: Run every day at 00:00 (midnight) UTC
  // We can customize the timezone via node-cron options
  cron.schedule('0 0 * * *', async () => {
    await runResetJob('daily');
  }, {
    timezone: "UTC"
  });

  // 2. Monthly Reset Job: Run on the 1st of every month at 00:00 UTC
  cron.schedule('0 0 1 * *', async () => {
    await runResetJob('monthly');
  }, {
    timezone: "UTC"
  });

  logger.info('Scheduled quota reset cron jobs started');
}

async function runResetJob(resetType) {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const lockKey = `limiter:reset_job:${resetType}:lock:${resetType === 'daily' ? dateStr : dateStr.substring(0, 7)}`;

  if (redis.status !== 'ready') {
    logger.warn(`Skipping ${resetType} reset job: Redis not connected`);
    return;
  }

  try {
    // Acquire a distributed Redis lock with a 1-hour expiration
    // SET lockKey "1" EX 3600 NX ensures only one instance performs the reset
    const acquired = await redis.set(lockKey, '1', 'EX', 3600, 'NX');

    if (acquired !== 'OK') {
      logger.info({ resetType }, `Reset job already executed by another instance or skipped`);
      return;
    }

    logger.info({ resetType }, `Starting scheduled ${resetType} quota reset job...`);

    // Log the reset event to DB
    await eventRepository.createEvent({
      tenantId: 'global',
      eventType: 'quota_reset',
      details: { resetType, date: dateStr }
    });

    // Trigger Webhook Event for all global/affected subscribers
    await webhookService.triggerEvent('global', 'quota_reset', {
      resetType,
      date: dateStr,
      timestamp: now.toISOString()
    });

    logger.info({ resetType }, `Scheduled ${resetType} quota reset job completed successfully`);
  } catch (error) {
    logger.error(error, `Error executing ${resetType} reset job`);
  }
}
