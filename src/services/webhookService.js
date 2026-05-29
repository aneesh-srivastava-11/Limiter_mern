import * as webhookRepository from '../repositories/webhookRepository.js';
import { logger } from '../config/logger.js';
import crypto from 'crypto';

const RETRY_DELAY_INTERVALS = [2000, 5000, 15000, 30000, 60000]; // 5 retries: 2s, 5s, 15s, 30s, 60s
const WEBHOOK_TIMEOUT_MS = 5000;

export async function createSubscription({ tenantId, url, events }) {
  // Validate URL basic structure
  try {
    new URL(url);
  } catch (err) {
    throw new Error('Invalid Webhook URL format');
  }

  // Validate events
  const validEvents = ['quota_near_limit', 'quota_exceeded', 'quota_reset', 'plan_changed'];
  const invalidEvents = events.filter(e => !validEvents.includes(e));
  if (invalidEvents.length > 0) {
    throw new Error(`Invalid event types: ${invalidEvents.join(', ')}`);
  }

  return await webhookRepository.create({ tenantId, url, events });
}

export async function getSubscriptions() {
  return await webhookRepository.getAll();
}

export async function deleteSubscription(id) {
  const existing = await webhookRepository.getById(id);
  if (!existing) {
    throw new Error(`Webhook subscription "${id}" not found`);
  }
  return await webhookRepository.remove(id);
}

/**
 * Dispatch a webhook event asynchronously.
 */
export async function triggerEvent(tenantId, eventType, data = {}) {
  try {
    // Fetch subscriptions
    const allSubs = await webhookRepository.getAll();
    
    // Filter matching subscriptions:
    // 1. Matches tenantId OR is a global/wildcard subscription
    // 2. Active subscription
    // 3. Subscribed to this eventType
    const matchingSubs = allSubs.filter(sub => 
      (sub.tenantId === tenantId || sub.tenantId === '*' || sub.tenantId === 'global') &&
      sub.active &&
      sub.events.includes(eventType)
    );

    if (matchingSubs.length === 0) {
      return;
    }

    const eventPayload = {
      eventId: crypto.randomUUID(),
      eventType,
      tenantId,
      timestamp: new Date().toISOString(),
      data
    };

    logger.info({ eventType, tenantId, matchesCount: matchingSubs.length }, 'Triggering webhook event');

    for (const sub of matchingSubs) {
      // Async invocation to keep it completely non-blocking
      deliverWebhookWithRetry(sub.url, eventPayload, 0);
    }
  } catch (error) {
    logger.error(error, `Failed to trigger webhook event "${eventType}" for tenant "${tenantId}"`);
  }
}

/**
 * Asynchronously delivers the webhook with exponential backoff.
 */
function deliverWebhookWithRetry(url, payload, attempt = 0) {
  // Define execution block
  const runDelivery = async () => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'LimiterMS-Webhook-Dispatcher/2.0',
          'X-Limiter-Event': payload.eventType
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        logger.info({ url, eventType: payload.eventType, attempt }, 'Webhook delivery successful');
      } else {
        throw new Error(`HTTP status ${response.status}`);
      }
    } catch (error) {
      const isTimeout = error.name === 'AbortError';
      const errorMessage = isTimeout ? 'Request timeout' : error.message;

      logger.warn(
        { url, eventType: payload.eventType, attempt, error: errorMessage },
        'Webhook delivery attempt failed'
      );

      if (attempt < RETRY_DELAY_INTERVALS.length) {
        const delay = RETRY_DELAY_INTERVALS[attempt];
        logger.info({ url, eventType: payload.eventType, nextAttemptIn: delay, attempt: attempt + 1 }, 'Scheduling webhook retry');
        setTimeout(() => {
          deliverWebhookWithRetry(url, payload, attempt + 1);
        }, delay);
      } else {
        logger.error(
          { url, eventId: payload.eventId, eventType: payload.eventType },
          'Webhook delivery failed after maximum retry attempts'
        );
      }
    }
  };

  // Run in immediate tick to free the caller stack
  setImmediate(runDelivery);
}
