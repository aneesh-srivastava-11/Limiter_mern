import { redis } from '../config/redis.js';
import * as planService from '../services/planService.js';
import { logger } from '../config/logger.js';

export function getHealth(req, res) {
  res.status(200).json({
    status: 'healthy',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  });
}

export async function getReadiness(req, res) {
  let redisStatus = 'disconnected';
  let cacheStatus = 'error';
  let isReady = true;

  // 1. Check Redis Connectivity
  try {
    if (redis.status === 'ready') {
      redisStatus = 'connected';
    } else {
      isReady = false;
    }
  } catch (error) {
    logger.error(error, 'Readiness check: Redis connection error');
    isReady = false;
  }

  // 2. Check Plan Cache
  try {
    const plans = await planService.getAllPlans();
    if (plans && plans.length > 0) {
      cacheStatus = 'ok';
    } else {
      isReady = false;
    }
  } catch (error) {
    logger.error(error, 'Readiness check: Plan cache reading failed');
    isReady = false;
  }

  const responseBody = {
    status: isReady ? 'ready' : 'not_ready',
    redis: redisStatus,
    cache: cacheStatus,
    timestamp: new Date().toISOString()
  };

  if (!isReady) {
    return res.status(503).json(responseBody);
  }

  res.status(200).json(responseBody);
}
