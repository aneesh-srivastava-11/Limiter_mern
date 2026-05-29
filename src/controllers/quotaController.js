import { z } from 'zod';
import * as quotaService from '../services/quotaService.js';
import { logger } from '../config/logger.js';

// Hardened Zod schema for client input validation to prevent oversized/abuse payloads
const checkSchema = z.object({
  tenantId: z.string().min(1).max(100),
  action: z.string().min(1).max(100),
  planId: z.string().min(1).max(50).optional().default('free'),
  cost: z.number().int().positive().max(10000).optional().default(1),
});

export async function checkQuota(req, res) {
  try {
    const data = checkSchema.parse(req.body);
    const result = await quotaService.checkQuota(
      data.tenantId,
      data.action,
      data.planId,
      data.cost,
      req.id // Pass the correlation requestId
    );

    if (!result.allowed) {
      return res.status(429).json(result);
    }

    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error({ error, requestId: req.id }, 'Error in checkQuota controller');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function incrementQuota(req, res) {
  try {
    const data = checkSchema.parse(req.body);
    const result = await quotaService.incrementQuotaSafe(
      data.tenantId,
      data.action,
      data.planId,
      data.cost,
      req.id // Pass the correlation requestId
    );

    if (!result.allowed) {
      return res.status(429).json(result);
    }

    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error({ error, requestId: req.id }, 'Error in incrementQuota controller');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

const usageSchema = z.object({
  tenantId: z.string().min(1).max(100),
  action: z.string().min(1).max(100),
});

export async function getUsage(req, res) {
  try {
    const data = usageSchema.parse(req.query);
    const result = await quotaService.getUsage(data.tenantId, data.action);
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error({ error, requestId: req.id }, 'Error in getUsage controller');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
