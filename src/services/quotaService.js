import { redis } from '../config/redis.js';
import * as planService from './planService.js';
import * as overrideService from './overrideService.js';
import * as usageRepository from '../repositories/usageRepository.js';
import * as eventRepository from '../repositories/eventRepository.js';
import * as webhookService from './webhookService.js';
import { logger } from '../config/logger.js';
import crypto from 'crypto';

/**
 * Merges plan limits and overrides for a specific tenant and action.
 */
async function getMergedLimits(tenantId, planId, action) {
  const planLimits = await planService.getPlanLimits(planId, action);
  const override = await overrideService.getOverrideForTenant(tenantId);
  
  if (override && override.limits && override.limits[action]) {
    return override.limits[action];
  }
  
  return planLimits;
}

/**
 * Validates a request against the tenant's plan limits and overrides.
 * Returns information on whether the request is allowed.
 *
 * @param {string} tenantId - The unique ID of the tenant
 * @param {string} action - The action being performed (e.g., 'create_post')
 * @param {string} planId - The tenant's plan ('free', 'pro', etc.)
 * @param {number} cost - The cost of the action (default 1)
 * @param {string} requestId - The correlation ID of the request
 */
export async function checkQuota(tenantId, action, planId = 'free', cost = 1, requestId = null) {
  const limits = await getMergedLimits(tenantId, planId, action);

  if (!limits || (!limits.minute && !limits.hour && !limits.daily && !limits.monthly)) {
    return { allowed: true, remaining: -1, resetIn: 0 }; // No limits defined
  }

  const now = new Date();
  const nowMs = now.getTime();
  const reqId = requestId || crypto.randomUUID();

  // We need to evaluate each limit category: minute, hour, daily, monthly
  let tightestRemaining = Infinity;
  let maxResetIn = 0;

  // 1. Sliding Window: Minute Limit
  if (limits.minute) {
    if (redis.status === 'ready') {
      const key = `quota:tenant:${tenantId}:action:${action}:minute`;
      // checkSlidingWindow returns [allowed (0 or 1), remaining, reset_in]
      const [allowed, remaining, resetIn] = await redis.checkSlidingWindow(key, nowMs, 60000, limits.minute, cost);
      if (allowed === 0) {
        return { allowed: false, remaining: 0, resetIn, error: 'Minute limit exceeded' };
      }
      if (remaining < tightestRemaining) {
        tightestRemaining = remaining;
        maxResetIn = Math.max(maxResetIn, resetIn);
      }
    } else {
      logger.warn('Redis unavailable. Skipping minute-limit check.');
    }
  }

  // 2. Sliding Window: Hour Limit
  if (limits.hour) {
    if (redis.status === 'ready') {
      const key = `quota:tenant:${tenantId}:action:${action}:hour`;
      const [allowed, remaining, resetIn] = await redis.checkSlidingWindow(key, nowMs, 3600000, limits.hour, cost);
      if (allowed === 0) {
        return { allowed: false, remaining: 0, resetIn, error: 'Hour limit exceeded' };
      }
      if (remaining < tightestRemaining) {
        tightestRemaining = remaining;
        maxResetIn = Math.max(maxResetIn, resetIn);
      }
    } else {
      logger.warn('Redis unavailable. Skipping hour-limit check.');
    }
  }

  // Helper date formats for fixed windows
  const dailyDateStr = now.toISOString().split('T')[0];
  const monthlyDateStr = dailyDateStr.substring(0, 7);

  const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
  const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

  // Fetch current usage for daily/monthly limits
  let dailyUsage = 0;
  let monthlyUsage = 0;

  if (redis.status === 'ready') {
    const [dailyUsageStr, monthlyUsageStr] = await redis.mget(dailyKey, monthlyKey);
    dailyUsage = parseInt(dailyUsageStr || '0', 10);
    monthlyUsage = parseInt(monthlyUsageStr || '0', 10);
  }

  // 3. Fixed Window: Daily Limit
  if (limits.daily) {
    if (dailyUsage + cost > limits.daily) {
      const endOfDay = new Date(now);
      endOfDay.setUTCHours(23, 59, 59, 999);
      const resetIn = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);
      return { allowed: false, remaining: 0, resetIn, error: 'Daily limit exceeded' };
    }
    const remaining = limits.daily - dailyUsage;
    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      const endOfDay = new Date(now);
      endOfDay.setUTCHours(23, 59, 59, 999);
      maxResetIn = Math.max(maxResetIn, Math.ceil((endOfDay.getTime() - now.getTime()) / 1000));
    }
  }

  // 4. Fixed Window: Monthly Limit
  if (limits.monthly) {
    if (monthlyUsage + cost > limits.monthly) {
      const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
      const resetIn = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);
      return { allowed: false, remaining: 0, resetIn, error: 'Monthly limit exceeded' };
    }
    const remaining = limits.monthly - monthlyUsage;
    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
      maxResetIn = Math.max(maxResetIn, Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000));
    }
  }

  return {
    allowed: true,
    remaining: tightestRemaining === Infinity ? -1 : tightestRemaining,
    resetIn: maxResetIn
  };
}

/**
 * Atomically increments the quota counters using Redis Pipeline and Lua scripts.
 * Emits webhooks on failure or threshold crossing.
 */
export async function incrementQuotaSafe(tenantId, action, planId = 'free', cost = 1, requestId = null) {
  const reqId = requestId || crypto.randomUUID();
  const limits = await getMergedLimits(tenantId, planId, action);

  // Check quota first (read-only verification)
  const status = await checkQuota(tenantId, action, planId, cost, reqId);

  if (!status.allowed) {
    // Exceeded Event logging
    logger.warn({ tenantId, action, error: status.error, requestId: reqId }, 'Quota check rejected');
    
    // Log to DB
    eventRepository.createEvent({
      tenantId,
      eventType: 'quota_exceeded',
      action,
      planId,
      details: { error: status.error, cost, limitValue: limits }
    }).catch(() => {});

    // Trigger webhook event
    webhookService.triggerEvent(tenantId, 'quota_exceeded', {
      action,
      error: status.error,
      cost,
      limits,
      requestId: reqId
    }).catch(() => {});

    return status;
  }

  // If we reach here, check succeeded. Let's perform the increment.
  if (redis.status !== 'ready') {
    // If Redis is not connected, allow but log warning.
    logger.error({ tenantId, action, requestId: reqId }, 'Redis disconnected. Allowing request without incrementing.');
    return { allowed: true, remaining: -1, resetIn: 0 };
  }

  const now = new Date();
  const nowMs = now.getTime();

  // Helper date formats for fixed windows
  const dailyDateStr = now.toISOString().split('T')[0];
  const monthlyDateStr = dailyDateStr.substring(0, 7);

  const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
  const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

  const endOfDay = new Date(now);
  endOfDay.setUTCHours(23, 59, 59, 999);
  const dailyTTL = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);

  const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
  const monthlyTTL = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);

  // We will perform actual increments
  let tightestRemaining = Infinity;
  let maxResetIn = 0;

  // 1. Sliding Window: Minute Limit Increment
  if (limits.minute) {
    const key = `quota:tenant:${tenantId}:action:${action}:minute`;
    // Returns [allowed, remaining, reset_in]
    const [allowed, remaining, resetIn] = await redis.incrementSlidingWindow(key, nowMs, 60000, limits.minute, cost, reqId, 60);
    if (allowed === 0) {
      // Should not happen as we checked above, but handle race conditions safely
      return { allowed: false, remaining: 0, resetIn, error: 'Minute limit exceeded' };
    }
    
    // Check 90% threshold for minute window
    const usage = limits.minute - remaining;
    if (usage / limits.minute >= 0.9) {
      triggerNearLimitAlert(tenantId, action, planId, 'minute', usage, limits.minute, 60);
    }

    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      maxResetIn = Math.max(maxResetIn, resetIn);
    }
  }

  // 2. Sliding Window: Hour Limit Increment
  if (limits.hour) {
    const key = `quota:tenant:${tenantId}:action:${action}:hour`;
    const [allowed, remaining, resetIn] = await redis.incrementSlidingWindow(key, nowMs, 3600000, limits.hour, cost, reqId, 3600);
    if (allowed === 0) {
      return { allowed: false, remaining: 0, resetIn, error: 'Hour limit exceeded' };
    }

    // Check 90% threshold for hour window
    const usage = limits.hour - remaining;
    if (usage / limits.hour >= 0.9) {
      triggerNearLimitAlert(tenantId, action, planId, 'hour', usage, limits.hour, 3600);
    }

    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      maxResetIn = Math.max(maxResetIn, resetIn);
    }
  }

  // Fixed limits: daily and monthly increments
  const pipeline = redis.pipeline();
  
  if (limits.daily) {
    pipeline.secureIncr(dailyKey, cost, dailyTTL);
  }
  if (limits.monthly) {
    pipeline.secureIncr(monthlyKey, cost, monthlyTTL);
  }

  const execResult = await pipeline.exec();
  
  // Extract results
  let idx = 0;
  if (limits.daily) {
    const dailyCount = parseInt(execResult[idx][1] || '0', 10);
    const remaining = limits.daily - dailyCount;

    // Check 90% threshold for daily window
    if (dailyCount / limits.daily >= 0.9) {
      triggerNearLimitAlert(tenantId, action, planId, 'daily', dailyCount, limits.daily, dailyTTL);
    }

    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      maxResetIn = Math.max(maxResetIn, dailyTTL);
    }
    idx++;
  }

  if (limits.monthly) {
    const monthlyCount = parseInt(execResult[idx][1] || '0', 10);
    const remaining = limits.monthly - monthlyCount;

    // Check 90% threshold for monthly window
    if (monthlyCount / limits.monthly >= 0.9) {
      triggerNearLimitAlert(tenantId, action, planId, 'monthly', monthlyCount, limits.monthly, monthlyTTL);
    }

    if (remaining < tightestRemaining) {
      tightestRemaining = remaining;
      maxResetIn = Math.max(maxResetIn, monthlyTTL);
    }
  }

  // Record successful usage event in DB
  usageRepository.recordEvent({ tenantId, action, planId, cost }).catch((err) => {
    logger.error(err, 'Failed to record usage event in database');
  });

  logger.info(
    { tenantId, action, cost, remaining: tightestRemaining, requestId: reqId },
    'Quota successfully incremented'
  );

  return {
    allowed: true,
    remaining: tightestRemaining === Infinity ? -1 : tightestRemaining,
    resetIn: maxResetIn
  };
}

/**
 * Triggers a quota_near_limit alert with a Redis cooldown lock.
 */
async function triggerNearLimitAlert(tenantId, action, planId, windowName, currentUsage, limitValue, ttl) {
  const cooldownKey = `limiter:near_limit_cooldown:${tenantId}:${action}:${windowName}`;
  try {
    const isLocked = await redis.set(cooldownKey, '1', 'EX', ttl, 'NX');
    if (isLocked === 'OK') {
      logger.warn(
        { tenantId, action, windowName, currentUsage, limitValue },
        'Tenant reached near-limit threshold (>=90%)'
      );

      // Save event to DB
      eventRepository.createEvent({
        tenantId,
        eventType: 'quota_near_limit',
        action,
        planId,
        details: { windowName, currentUsage, limitValue }
      }).catch(() => {});

      // Dispatch Webhook
      webhookService.triggerEvent(tenantId, 'quota_near_limit', {
        action,
        windowName,
        currentUsage,
        limitValue
      }).catch(() => {});
    }
  } catch (error) {
    logger.error(error, 'Error executing near limit alert trigger');
  }
}

/**
 * Original checkQuota function - kept to avoid breaking changes.
 * Calls checkQuota with default arguments.
 */
export async function checkQuotaOriginal(tenantId, action, planId = 'free', cost = 1) {
  return await checkQuota(tenantId, action, planId, cost);
}

/**
 * Returns current daily/monthly usage counts.
 */
export async function getUsage(tenantId, action) {
  const now = new Date();
  const dailyDateStr = now.toISOString().split('T')[0];
  const monthlyDateStr = dailyDateStr.substring(0, 7);

  const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
  const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

  if (redis.status !== 'ready') {
    return { dailyUsage: 0, monthlyUsage: 0, action };
  }

  const [dailyStr, monthlyStr] = await redis.mget(dailyKey, monthlyKey);

  return {
    dailyUsage: parseInt(dailyStr || '0', 10),
    monthlyUsage: parseInt(monthlyStr || '0', 10),
    action
  };
}
