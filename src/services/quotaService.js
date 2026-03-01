import { redis } from '../config/redis.js';
import { getPlanLimits } from '../config/plans.js';

/**
 * Validates a request against the tenant's plan limits.
 *
 * @param {string} tenantId - The unique ID of the tenant
 * @param {string} action - The action being performed (e.g., 'create_post')
 * @param {string} planId - The tenant's plan ('free', 'pro', etc.)
 * @param {number} cost - The cost of the action (default 1)
 * @returns {Promise<{ allowed: boolean, remaining: number, resetIn: number, error?: string }>}
 */
export async function checkQuota(tenantId, action, planId = 'free', cost = 1) {
    const limits = getPlanLimits(planId, action);

    if (!limits || (!limits.daily && !limits.monthly)) {
        return { allowed: true, remaining: -1, resetIn: 0 }; // No limits defined
    }

    const now = new Date();

    // Format for daily key: YYYY-MM-DD
    const dailyDateStr = now.toISOString().split('T')[0];
    // Format for monthly key: YYYY-MM
    const monthlyDateStr = dailyDateStr.substring(0, 7);

    const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
    const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

    // Fetch current usage
    const [dailyUsageStr, monthlyUsageStr] = await redis.mget(dailyKey, monthlyKey);

    const dailyUsage = parseInt(dailyUsageStr || '0', 10);
    const monthlyUsage = parseInt(monthlyUsageStr || '0', 10);

    // Check if adding cost exceeds limits
    if (limits.daily && dailyUsage + cost > limits.daily) {
        const endOfDay = new Date(now);
        endOfDay.setUTCHours(23, 59, 59, 999);
        const resetIn = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);
        return { allowed: false, remaining: 0, resetIn, error: 'Daily limit exceeded' };
    }

    if (limits.monthly && monthlyUsage + cost > limits.monthly) {
        const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
        const resetIn = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);
        return { allowed: false, remaining: 0, resetIn, error: 'Monthly limit exceeded' };
    }

    // Find the tightest remaining constraint (either daily or monthly)
    let remaining = Infinity;
    let resetIn = 0;

    if (limits.daily) {
        const r = limits.daily - dailyUsage - cost + 1; // +1 because we aren't incrementing here, this represents what's left IF we consumed `cost` now. Wait, the prompt says return `remaining: 42`. Remaining should be what is left after deducting the cost. Wait, `checkQuota` does NOT consume. 
        // Let's rewrite checkQuota to return what would remain currently.
        const rDaily = limits.daily - dailyUsage;
        if (rDaily < remaining) {
            remaining = rDaily;
            const endOfDay = new Date(now);
            endOfDay.setUTCHours(23, 59, 59, 999);
            resetIn = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);
        }
    }

    if (limits.monthly) {
        const rMonthly = limits.monthly - monthlyUsage;
        if (rMonthly < remaining) {
            remaining = rMonthly;
            const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
            resetIn = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);
        }
    }

    return { allowed: true, remaining, resetIn };
}

/**
 * Atomically increments the quota counters using Redis Pipeline.
 * 
 * @param {string} tenantId 
 * @param {string} action 
 * @param {string} planId 
 * @param {number} cost 
 */
export async function incrementQuota(tenantId, action, planId = 'free', cost = 1) {
    // First, check if allowed before we increment
    const quotaStatus = await checkQuota(tenantId, action, planId, cost);

    if (!quotaStatus.allowed) {
        return quotaStatus;
    }

    const limits = getPlanLimits(planId, action);
    const now = new Date();

    const dailyDateStr = now.toISOString().split('T')[0];
    const monthlyDateStr = dailyDateStr.substring(0, 7);

    const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
    const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

    const endOfDay = new Date(now);
    endOfDay.setUTCHours(23, 59, 59, 999);
    const dailyTTL = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);

    const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
    const monthlyTTL = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);

    const pipeline = redis.pipeline();

    if (limits.daily) {
        // Increment and set TTL if not already there, roughly.
        // However, EXPIRE resets the TTL if already set. So we need to only set if absent, or rely on Redis NX option for expire in Redis >= 7.0.
        // To keep compatibility, we use atomic operations or a lua script. Let's write a small Lua script for atomic increment+expire.
    }
}

// A generic Lua script to safely increment by cost and set expiration only if it doesn't have one (or just setting it once when created).
const incrementLua = `
  local current = redis.call('incrby', KEYS[1], ARGV[1])
  if current == tonumber(ARGV[1]) then
    redis.call('expire', KEYS[1], ARGV[2])
  end
  return current
`;

redis.defineCommand('secureIncr', {
    numberOfKeys: 1,
    lua: incrementLua,
});

export async function incrementQuotaSafe(tenantId, action, planId = 'free', cost = 1) {
    const quotaStatus = await checkQuota(tenantId, action, planId, cost);

    if (!quotaStatus.allowed) {
        return quotaStatus;
    }

    const limits = getPlanLimits(planId, action);
    const now = new Date();

    const dailyDateStr = now.toISOString().split('T')[0];
    const monthlyDateStr = dailyDateStr.substring(0, 7);

    const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
    const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

    const endOfDay = new Date(now);
    endOfDay.setUTCHours(23, 59, 59, 999);
    const dailyTTL = Math.ceil((endOfDay.getTime() - now.getTime()) / 1000);

    const endOfMonth = new Date(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999);
    const monthlyTTL = Math.ceil((endOfMonth.getTime() - now.getTime()) / 1000);

    const pipeline = redis.pipeline();

    if (limits.daily) {
        pipeline.secureIncr(dailyKey, cost, dailyTTL);
    }
    if (limits.monthly) {
        pipeline.secureIncr(monthlyKey, cost, monthlyTTL);
    }

    await pipeline.exec();

    // Recalculate remaining correctly after increment
    const updatedStatus = await checkQuota(tenantId, action, planId, 0); // Cost 0 to just get current limits
    return {
        allowed: true,
        remaining: updatedStatus.remaining, // The remaining value after we consumed the cost
        resetIn: updatedStatus.resetIn
    };
}

export async function getUsage(tenantId, action) {
    const now = new Date();
    const dailyDateStr = now.toISOString().split('T')[0];
    const monthlyDateStr = dailyDateStr.substring(0, 7);

    const dailyKey = `quota:tenant:${tenantId}:action:${action}:daily:${dailyDateStr}`;
    const monthlyKey = `quota:tenant:${tenantId}:action:${action}:monthly:${monthlyDateStr}`;

    const [dailyStr, monthlyStr] = await redis.mget(dailyKey, monthlyKey);

    return {
        dailyUsage: parseInt(dailyStr || '0', 10),
        monthlyUsage: parseInt(monthlyStr || '0', 10),
        action
    };
}
