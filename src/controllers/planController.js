import { z } from 'zod';
import * as planService from '../services/planService.js';
import { logger } from '../config/logger.js';

const limitSchema = z.object({
  minute: z.number().int().positive().optional(),
  hour: z.number().int().positive().optional(),
  daily: z.number().int().positive().optional(),
  monthly: z.number().int().positive().optional(),
});

const limitsObjectSchema = z.record(z.string(), limitSchema);

const createPlanSchema = z.object({
  id: z.string().min(1).max(50).regex(/^[a-z0-9_-]+$/, 'Plan ID must be alphanumeric/lowercase with dashes/underscores'),
  name: z.string().min(1).max(100),
  limits: limitsObjectSchema,
  active: z.boolean().optional().default(true),
});

const updatePlanSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  limits: limitsObjectSchema.optional(),
  active: z.boolean().optional(),
});

export async function getAllPlans(req, res) {
  try {
    const plans = await planService.getAllPlans();
    res.json(plans);
  } catch (error) {
    logger.error(error, 'Error fetching plans');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getPlanById(req, res) {
  try {
    const { id } = req.params;
    const plan = await planService.getPlan(id);
    if (!plan) {
      return res.status(404).json({ error: 'Plan not found' });
    }
    res.json(plan);
  } catch (error) {
    logger.error(error, 'Error fetching plan by ID');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function createPlan(req, res) {
  try {
    const data = createPlanSchema.parse(req.body);
    const existing = await planService.getPlan(data.id);
    
    // The fallback check: if existing has the same ID but is a default fallback, getPlan will return the fallback, which is fine to overwrite.
    // However, if we query DB/cache directly and find it, it means it's already created.
    // Let's allow creating it or return error if it's already in the database/in-memory cache explicitly.
    const allPlans = await planService.getAllPlans();
    if (allPlans.some(p => p.id === data.id)) {
      return res.status(409).json({ error: `Plan with ID "${data.id}" already exists` });
    }

    const plan = await planService.createPlan(data);
    res.status(201).json(plan);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, 'Error creating plan');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function updatePlan(req, res) {
  try {
    const { id } = req.params;
    const data = updatePlanSchema.parse(req.body);
    const plan = await planService.updatePlan(id, data);
    res.json(plan);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, `Error updating plan "${req.params.id}"`);
    res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
}

export async function deletePlan(req, res) {
  try {
    const { id } = req.params;
    if (id === 'free') {
      return res.status(400).json({ error: 'Cannot delete the system default "free" plan' });
    }
    await planService.deletePlan(id);
    res.json({ success: true, message: `Plan "${id}" has been deleted` });
  } catch (error) {
    logger.error(error, `Error deleting plan "${req.params.id}"`);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
