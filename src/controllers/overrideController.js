import { z } from 'zod';
import * as overrideService from '../services/overrideService.js';
import { logger } from '../config/logger.js';

const limitSchema = z.object({
  minute: z.number().int().positive().optional(),
  hour: z.number().int().positive().optional(),
  daily: z.number().int().positive().optional(),
  monthly: z.number().int().positive().optional(),
});

const limitsObjectSchema = z.record(z.string(), limitSchema);

const createOverrideSchema = z.object({
  tenantId: z.string().min(1).max(100),
  limits: limitsObjectSchema,
});

const updateOverrideSchema = z.object({
  limits: limitsObjectSchema,
});

export async function getAllOverrides(req, res) {
  try {
    const overrides = await overrideService.getAllOverrides();
    res.json(overrides);
  } catch (error) {
    logger.error(error, 'Error fetching overrides');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function getOverrideById(req, res) {
  try {
    const { id } = req.params;
    const override = await overrideService.getOverrideById(id);
    if (!override) {
      return res.status(404).json({ error: 'Override not found' });
    }
    res.json(override);
  } catch (error) {
    logger.error(error, `Error fetching override "${req.params.id}"`);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function createOverride(req, res) {
  try {
    const data = createOverrideSchema.parse(req.body);
    const override = await overrideService.createOverride(data);
    res.status(201).json(override);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, 'Error creating override');
    res.status(400).json({ error: error.message || 'Internal Server Error' });
  }
}

export async function updateOverride(req, res) {
  try {
    const { id } = req.params;
    const data = updateOverrideSchema.parse(req.body);
    const override = await overrideService.updateOverride(id, data);
    res.json(override);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, `Error updating override "${req.params.id}"`);
    res.status(400).json({ error: error.message || 'Internal Server Error' });
  }
}

export async function deleteOverride(req, res) {
  try {
    const { id } = req.params;
    await overrideService.deleteOverride(id);
    res.json({ success: true, message: `Override "${id}" has been deleted` });
  } catch (error) {
    logger.error(error, `Error deleting override "${req.params.id}"`);
    res.status(400).json({ error: error.message || 'Internal Server Error' });
  }
}
