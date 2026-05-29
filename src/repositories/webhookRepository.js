import { dbQuery } from '../config/db.js';
import crypto from 'crypto';

export async function getById(id) {
  const row = await dbQuery.get('SELECT * FROM webhook_subscriptions WHERE id = ?', [id]);
  if (!row) return null;
  return {
    ...row,
    events: JSON.parse(row.events),
    active: Boolean(row.active)
  };
}

export async function getAll() {
  const rows = await dbQuery.all('SELECT * FROM webhook_subscriptions');
  return rows.map((row) => ({
    ...row,
    events: JSON.parse(row.events),
    active: Boolean(row.active)
  }));
}

export async function getByTenantId(tenantId) {
  const rows = await dbQuery.all('SELECT * FROM webhook_subscriptions WHERE tenantId = ?', [tenantId]);
  return rows.map((row) => ({
    ...row,
    events: JSON.parse(row.events),
    active: Boolean(row.active)
  }));
}

export async function create({ tenantId, url, events, active = true }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const activeVal = active ? 1 : 0;
  const eventsStr = JSON.stringify(events);

  await dbQuery.run(
    'INSERT INTO webhook_subscriptions (id, tenantId, url, events, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, tenantId, url, eventsStr, activeVal, now, now]
  );

  return { id, tenantId, url, events, active, createdAt: now, updatedAt: now };
}

export async function remove(id) {
  await dbQuery.run('DELETE FROM webhook_subscriptions WHERE id = ?', [id]);
  return true;
}
