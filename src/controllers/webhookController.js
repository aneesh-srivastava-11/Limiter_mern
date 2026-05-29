import { z } from 'zod';
import * as webhookService from '../services/webhookService.js';
import { logger } from '../config/logger.js';

const createWebhookSchema = z.object({
  tenantId: z.string().min(1).max(100),
  url: z.string().url(),
  events: z.array(z.enum(['quota_near_limit', 'quota_exceeded', 'quota_reset', 'plan_changed'])).min(1),
});

export async function getAllSubscriptions(req, res) {
  try {
    const subscriptions = await webhookService.getSubscriptions();
    res.json(subscriptions);
  } catch (error) {
    logger.error(error, 'Error fetching webhook subscriptions');
    res.status(500).json({ error: 'Internal Server Error' });
  }
}

export async function createSubscription(req, res) {
  try {
    const data = createWebhookSchema.parse(req.body);
    const sub = await webhookService.createSubscription(data);
    res.status(201).json(sub);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Validation Error', details: error.errors });
    }
    logger.error(error, 'Error creating webhook subscription');
    res.status(400).json({ error: error.message || 'Internal Server Error' });
  }
}

export async function deleteSubscription(req, res) {
  try {
    const { id } = req.params;
    await webhookService.deleteSubscription(id);
    res.json({ success: true, message: `Webhook subscription "${id}" has been deleted` });
  } catch (error) {
    logger.error(error, `Error deleting webhook subscription "${req.params.id}"`);
    res.status(400).json({ error: error.message || 'Internal Server Error' });
  }
}
