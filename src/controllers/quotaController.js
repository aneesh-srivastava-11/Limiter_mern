import { z } from 'zod';
import * as quotaService from '../services/quotaService.js';
import { logger } from '../config/logger.js';

// Zod schemas for validation
const checkSchema = z.object({
    tenantId: z.string().min(1),
    action: z.string().min(1),
    planId: z.string().optional().default('free'),
    cost: z.number().int().positive().optional().default(1),
});

export async function checkQuota(req, res) {
    try {
        const data = checkSchema.parse(req.body);
        const result = await quotaService.checkQuota(data.tenantId, data.action, data.planId, data.cost);

        if (!result.allowed) {
            return res.status(429).json(result);
        }

        res.json(result);
    } catch (error) {
        if (error instanceof z.ZodError) {
            return res.status(400).json({ error: 'Validation Error', details: error.errors });
        }
        logger.error(error, 'Error in checkQuota controller');
        res.status(500).json({ error: 'Internal Server Error' });
    }
}

export async function incrementQuota(req, res) {
    try {
        const data = checkSchema.parse(req.body);
        const result = await quotaService.incrementQuotaSafe(data.tenantId, data.action, data.planId, data.cost);

        if (!result.allowed) {
            return res.status(429).json(result);
        }

        res.json(result);
    } catch (error) {
        if (error instanceof z.ZodError) {
            return res.status(400).json({ error: 'Validation Error', details: error.errors });
        }
        logger.error(error, 'Error in incrementQuota controller');
        res.status(500).json({ error: 'Internal Server Error' });
    }
}

const usageSchema = z.object({
    tenantId: z.string().min(1),
    action: z.string().min(1),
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
        logger.error(error, 'Error in getUsage controller');
        res.status(500).json({ error: 'Internal Server Error' });
    }
}
