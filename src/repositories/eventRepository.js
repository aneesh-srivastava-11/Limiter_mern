import { dbQuery } from '../config/db.js';
import crypto from 'crypto';

export async function createEvent({ tenantId, eventType, action = null, planId = null, details = {} }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const detailsStr = JSON.stringify(details);

  await dbQuery.run(
    'INSERT INTO quota_events (id, tenantId, eventType, action, planId, details, timestamp) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, tenantId, eventType, action, planId, detailsStr, now]
  );

  return { id, tenantId, eventType, action, planId, details, timestamp: now };
}

export async function getEventsByTenant(tenantId, limit = 50, offset = 0) {
  const rows = await dbQuery.all(
    'SELECT * FROM quota_events WHERE tenantId = ? ORDER BY timestamp DESC LIMIT ? OFFSET ?',
    [tenantId, limit, offset]
  );

  const countRow = await dbQuery.get(
    'SELECT COUNT(*) as count FROM quota_events WHERE tenantId = ?',
    [tenantId]
  );

  return {
    events: rows.map(row => ({ ...row, details: JSON.parse(row.details) })),
    total: countRow ? countRow.count : 0,
    limit,
    offset
  };
}

export async function getGlobalEvents(limit = 50, offset = 0) {
  const rows = await dbQuery.all(
    'SELECT * FROM quota_events ORDER BY timestamp DESC LIMIT ? OFFSET ?',
    [limit, offset]
  );

  const countRow = await dbQuery.get('SELECT COUNT(*) as count FROM quota_events');

  return {
    events: rows.map(row => ({ ...row, details: JSON.parse(row.details) })),
    total: countRow ? countRow.count : 0,
    limit,
    offset
  };
}
