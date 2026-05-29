import { dbQuery } from '../config/db.js';
import crypto from 'crypto';

export async function getById(id) {
  const row = await dbQuery.get('SELECT * FROM tenant_overrides WHERE id = ?', [id]);
  if (!row) return null;
  return {
    ...row,
    limits: JSON.parse(row.limits)
  };
}

export async function getByTenantId(tenantId) {
  const row = await dbQuery.get('SELECT * FROM tenant_overrides WHERE tenantId = ?', [tenantId]);
  if (!row) return null;
  return {
    ...row,
    limits: JSON.parse(row.limits)
  };
}

export async function getAll() {
  const rows = await dbQuery.all('SELECT * FROM tenant_overrides');
  return rows.map((row) => ({
    ...row,
    limits: JSON.parse(row.limits)
  }));
}

export async function create({ tenantId, limits }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const limitsStr = JSON.stringify(limits);

  await dbQuery.run(
    'INSERT INTO tenant_overrides (id, tenantId, limits, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)',
    [id, tenantId, limitsStr, now, now]
  );

  return { id, tenantId, limits, createdAt: now, updatedAt: now };
}

export async function update(id, { limits }) {
  const now = new Date().toISOString();
  const limitsStr = JSON.stringify(limits);

  await dbQuery.run(
    'UPDATE tenant_overrides SET limits = ?, updatedAt = ? WHERE id = ?',
    [limitsStr, now, id]
  );

  return getById(id);
}

export async function remove(id) {
  await dbQuery.run('DELETE FROM tenant_overrides WHERE id = ?', [id]);
  return true;
}
