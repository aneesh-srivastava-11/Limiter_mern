import { z } from 'zod';
import * as planService from '../services/planService.js';
import * as overrideService from '../services/overrideService.js';
import * as usageRepository from '../repositories/usageRepository.js';
import * as eventRepository from '../repositories/eventRepository.js';
import { getUsage as getRedisUsage } from '../services/quotaService.js';
import { logger } from '../config/logger.js';

const paginationSchema = z.object({
  limit: z.coerce.number().int().positive().max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export async function getTenantUsage(req, res) {
  try {
    const { id: tenantId } = req.params;
    const { limit, offset } = paginationSchema.parse(req.query);

    // 1. Get recent database events for this tenant
    const dbHistory = await usageRepository.getTenantUsageHistory(tenantId, limit, offset);

    // 2. Fetch specific active Redis counts if action is passed in query, or general stats
    const analytics = await usageRepository.getTenantAnalytics(tenantId);

    res.json({
      tenantId,
      summary: analytics,
      history: dbHistory.events,
      total: dbHistory.total,
      limit,
      offset
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, `Error fetching usage for tenant "${req.params.id}"`);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getTenantLimits(req, res) {
  try {
    const { id: tenantId } = req.params;
    const { planId = 'free' } = req.query; // Query param to customize check, e.g., ?planId=pro

    const plan = await planService.getPlan(planId);
    const override = await overrideService.getOverrideForTenant(tenantId);

    // Merge plan limits and overrides
    const mergedLimits = { ...(plan ? plan.limits : {}) };
    if (override && override.limits) {
      for (const [action, limitConf] of Object.entries(override.limits)) {
        mergedLimits[action] = {
          ...(mergedLimits[action] || {}),
          ...limitConf
        };
      }
    }

    res.json({
      tenantId,
      planId,
      planName: plan ? plan.name : 'Unknown Plan',
      hasOverride: !!override,
      limits: mergedLimits
    });
  } catch (error) {
    logger.error(error, `Error fetching limits for tenant "${req.params.id}"`);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getTenantEvents(req, res) {
  try {
    const { id: tenantId } = req.params;
    const { limit, offset } = paginationSchema.parse(req.query);

    const result = await eventRepository.getEventsByTenant(tenantId, limit, offset);
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, `Error fetching events for tenant "${req.params.id}"`);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getGlobalHistory(req, res) {
  try {
    const { limit, offset } = paginationSchema.parse(req.query);
    const result = await usageRepository.getGlobalUsageHistory(limit, offset);
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, 'Error fetching global history');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getGlobalAnalytics(req, res) {
  try {
    const result = await usageRepository.getGlobalAnalytics();
    res.json(result);
  } catch (error) {
    logger.error(error, 'Error fetching global analytics');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
