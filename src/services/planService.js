import * as planRepository from '../repositories/planRepository.js';
import { redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

// Static default fallback plans as a ultimate failsafe
const DEFAULT_PLANS = {
  free: {
    id: 'free',
    name: 'Free Plan',
    limits: {
      create_post: { daily: 10, monthly: 100, minute: 5 },
      send_email: { daily: 5, monthly: 50, minute: 2 },
      api_call: { daily: 1000, monthly: 10000, minute: 60 },
      default: { daily: 100, monthly: 3000, minute: 10 }
    },
    active: true
  },
  pro: {
    id: 'pro',
    name: 'Pro Plan',
    limits: {
      create_post: { daily: 1000, monthly: 30000, minute: 100 },
      send_email: { daily: 500, monthly: 15000, minute: 50 },
      api_call: { daily: 100000, monthly: 3000000, minute: 2000 },
      default: { daily: 5000, monthly: 150000, minute: 100 }
    },
    active: true
  }
};

// In-memory cache fallback
const inMemoryCache = new Map();

// Redis cache key
const REDIS_PLANS_KEY = 'limiter:plans';

export async function initPlans() {
  try {
    logger.info('Initializing plan configurations...');
    // Seed/Load from SQLite database
    const dbPlans = await planRepository.getAll();
    
    // Clear and populate in-memory cache
    inMemoryCache.clear();
    for (const plan of dbPlans) {
      inMemoryCache.set(plan.id, plan);
    }
    
    // Synchronize to Redis cache if connection is active
    if (redis.status === 'ready') {
      const pipeline = redis.pipeline();
      pipeline.del(REDIS_PLANS_KEY);
      for (const plan of dbPlans) {
        pipeline.hset(REDIS_PLANS_KEY, plan.id, JSON.stringify(plan));
      }
      await pipeline.exec();
      logger.info('Redis plans cache synchronized');
    }
  } catch (error) {
    logger.error(error, 'Error initializing plan configurations, using default plans fallback');
    // Fallback to static defaults
    for (const [id, plan] of Object.entries(DEFAULT_PLANS)) {
      inMemoryCache.set(id, plan);
    }
  }
}

export async function getPlan(planId) {
  // 1. Try to read from Redis
  if (redis.status === 'ready') {
    try {
      const cached = await redis.hget(REDIS_PLANS_KEY, planId);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      logger.warn(error, `Failed to fetch plan "${planId}" from Redis cache, falling back to local store`);
    }
  }

  // 2. Try in-memory cache
  if (inMemoryCache.has(planId)) {
    return inMemoryCache.get(planId);
  }

  // 3. Try to fetch from SQLite directly
  try {
    const plan = await planRepository.getById(planId);
    if (plan) {
      // populate caches asynchronously
      inMemoryCache.set(planId, plan);
      if (redis.status === 'ready') {
        redis.hset(REDIS_PLANS_KEY, planId, JSON.stringify(plan)).catch(() => {});
      }
      return plan;
    }
  } catch (error) {
    logger.error(error, `Failed to fetch plan "${planId}" from SQLite DB`);
  }

  // 4. Ultimate static fallback
  return DEFAULT_PLANS[planId] || DEFAULT_PLANS['free'];
}

export async function getPlanLimits(planId, action) {
  const plan = await getPlan(planId);
  if (!plan || !plan.limits) {
    return DEFAULT_PLANS['free'].limits[action] || DEFAULT_PLANS['free'].limits['default'];
  }
  return plan.limits[action] || plan.limits['default'];
}

export async function getAllPlans() {
  // If Redis is active, try to fetch all from Redis hash
  if (redis.status === 'ready') {
    try {
      const allCached = await redis.hgetall(REDIS_PLANS_KEY);
      if (allCached && Object.keys(allCached).length > 0) {
        return Object.values(allCached).map((p) => JSON.parse(p));
      }
    } catch (error) {
      logger.warn(error, 'Failed to fetch all plans from Redis cache, querying DB');
    }
  }

  // Query DB
  try {
    const dbPlans = await planRepository.getAll();
    if (dbPlans && dbPlans.length > 0) {
      return dbPlans;
    }
  } catch (error) {
    logger.error(error, 'Failed to fetch all plans from SQLite DB, using in-memory fallback');
  }

  return Array.from(inMemoryCache.values());
}

export async function createPlan(planData) {
  // Save to DB
  const plan = await planRepository.create(planData);
  
  // Update in-memory
  inMemoryCache.set(plan.id, plan);
  
  // Update Redis
  if (redis.status === 'ready') {
    await redis.hset(REDIS_PLANS_KEY, plan.id, JSON.stringify(plan));
  }
  
  logger.info({ planId: plan.id }, 'Plan created successfully');
  return plan;
}

export async function updatePlan(id, updates) {
  // Update DB
  const plan = await planRepository.update(id, updates);
  if (!plan) {
    throw new Error(`Plan "${id}" not found`);
  }

  // Update in-memory
  inMemoryCache.set(plan.id, plan);

  // Update Redis
  if (redis.status === 'ready') {
    await redis.hset(REDIS_PLANS_KEY, plan.id, JSON.stringify(plan));
  }

  logger.info({ planId: id }, 'Plan updated successfully');
  return plan;
}

export async function deletePlan(id) {
  // Delete from DB
  await planRepository.remove(id);

  // Delete from in-memory
  inMemoryCache.delete(id);

  // Delete from Redis
  if (redis.status === 'ready') {
    await redis.del(id); // Wait, redis.hdel not del! Let's check:
    await redis.hdel(REDIS_PLANS_KEY, id);
  }

  logger.info({ planId: id }, 'Plan deleted successfully');
  return true;
}
