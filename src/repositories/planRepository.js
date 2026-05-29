import { dbQuery } from '../config/db.js';

export async function getById(id) {
  const row = await dbQuery.get('SELECT * FROM plans WHERE id = ?', [id]);
  if (!row) return null;
  return {
    ...row,
    limits: JSON.parse(row.limits),
    active: Boolean(row.active)
  };
}

export async function getAll() {
  const rows = await dbQuery.all('SELECT * FROM plans');
  return rows.map((row) => ({
    ...row,
    limits: JSON.parse(row.limits),
    active: Boolean(row.active)
  }));
}

export async function create({ id, name, limits, active = true }) {
  const now = new Date().toISOString();
  const activeVal = active ? 1 : 0;
  const limitsStr = JSON.stringify(limits);

  await dbQuery.run(
    'INSERT INTO plans (id, name, limits, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
    [id, name, limitsStr, activeVal, now, now]
  );

  return { id, name, limits, active, createdAt: now, updatedAt: now };
}

export async function update(id, { name, limits, active }) {
  const now = new Date().toISOString();
  
  const fields = [];
  const params = [];
  
  if (name !== undefined) {
    fields.push('name = ?');
    params.push(name);
  }
  if (limits !== undefined) {
    fields.push('limits = ?');
    params.push(JSON.stringify(limits));
  }
  if (active !== undefined) {
    fields.push('active = ?');
    params.push(active ? 1 : 0);
  }

  if (fields.length === 0) {
    return getById(id);
  }

  fields.push('updatedAt = ?');
  params.push(now);
  params.push(id);

  const query = `UPDATE plans SET ${fields.join(', ')} WHERE id = ?`;
  await dbQuery.run(query, params);

  return getById(id);
}

export async function remove(id) {
  await dbQuery.run('DELETE FROM plans WHERE id = ?', [id]);
  return true;
}
