import { dbQuery } from '../config/db.js';
import crypto from 'crypto';

export async function recordEvent({ tenantId, action, planId, cost }) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await dbQuery.run(
    'INSERT INTO usage_events (id, tenantId, action, planId, cost, timestamp) VALUES (?, ?, ?, ?, ?, ?)',
    [id, tenantId, action, planId, cost, now]
  );

  return { id, tenantId, action, planId, cost, timestamp: now };
}

export async function getTenantUsageHistory(tenantId, limit = 50, offset = 0) {
  const rows = await dbQuery.all(
    'SELECT * FROM usage_events WHERE tenantId = ? ORDER BY timestamp DESC LIMIT ? OFFSET ?',
    [tenantId, limit, offset]
  );
  
  const countRow = await dbQuery.get(
    'SELECT COUNT(*) as count FROM usage_events WHERE tenantId = ?',
    [tenantId]
  );

  return {
    events: rows,
    total: countRow ? countRow.count : 0,
    limit,
    offset
  };
}

export async function getGlobalUsageHistory(limit = 50, offset = 0) {
  const rows = await dbQuery.all(
    'SELECT * FROM usage_events ORDER BY timestamp DESC LIMIT ? OFFSET ?',
    [limit, offset]
  );
  
  const countRow = await dbQuery.get('SELECT COUNT(*) as count FROM usage_events');

  return {
    events: rows,
    total: countRow ? countRow.count : 0,
    limit,
    offset
  };
}

export async function getTenantAnalytics(tenantId) {
  const now = new Date().toISOString();

  // 1. Daily usage by action
  const dailyRows = await dbQuery.all(`
    SELECT action, SUM(cost) as totalCost 
    FROM usage_events 
    WHERE tenantId = ? AND date(timestamp) = date('now') 
    GROUP BY action
  `, [tenantId]);

  // 2. Monthly usage total
  const monthlyRow = await dbQuery.get(`
    SELECT SUM(cost) as totalCost 
    FROM usage_events 
    WHERE tenantId = ? AND strftime('%Y-%m', timestamp) = strftime('%Y-%m', 'now')
  `, [tenantId]);

  // 3. Burn rate (average cost consumed daily over last 7 days)
  const burnRateRow = await dbQuery.get(`
    SELECT COALESCE(SUM(cost), 0) / 7.0 as dailyBurnRate 
    FROM usage_events 
    WHERE tenantId = ? AND timestamp >= datetime('now', '-7 days')
  `, [tenantId]);

  // 4. Top actions
  const topActions = await dbQuery.all(`
    SELECT action, COUNT(*) as callCount, SUM(cost) as totalCost 
    FROM usage_events 
    WHERE tenantId = ? 
    GROUP BY action 
    ORDER BY totalCost DESC 
    LIMIT 10
  `, [tenantId]);

  // 5. Quota trends (last 30 days daily totals)
  const trends = await dbQuery.all(`
    SELECT date(timestamp) as date, SUM(cost) as totalCost 
    FROM usage_events 
    WHERE tenantId = ? AND timestamp >= datetime('now', '-30 days')
    GROUP BY date 
    ORDER BY date ASC
  `, [tenantId]);

  return {
    tenantId,
    dailyUsage: dailyRows.reduce((acc, row) => ({ ...acc, [row.action]: row.totalCost }), {}),
    monthlyUsage: monthlyRow ? (monthlyRow.totalCost || 0) : 0,
    dailyBurnRate: burnRateRow ? parseFloat((burnRateRow.dailyBurnRate || 0).toFixed(2)) : 0,
    topActions: topActions.map(row => ({
      action: row.action,
      calls: row.callCount,
      cost: row.totalCost
    })),
    trends: trends.map(row => ({
      date: row.date,
      cost: row.totalCost
    })),
    generatedAt: now
  };
}

export async function getGlobalAnalytics() {
  const now = new Date().toISOString();

  // 1. Daily usage total
  const dailyRow = await dbQuery.get(`
    SELECT SUM(cost) as totalCost 
    FROM usage_events 
    WHERE date(timestamp) = date('now')
  `);

  // 2. Top active tenants (last 7 days)
  const topTenants = await dbQuery.all(`
    SELECT tenantId, COUNT(*) as callCount, SUM(cost) as totalCost 
    FROM usage_events 
    WHERE timestamp >= datetime('now', '-7 days')
    GROUP BY tenantId 
    ORDER BY totalCost DESC 
    LIMIT 10
  `);

  // 3. Top actions (global)
  const topActions = await dbQuery.all(`
    SELECT action, COUNT(*) as callCount, SUM(cost) as totalCost 
    FROM usage_events 
    GROUP BY action 
    ORDER BY totalCost DESC 
    LIMIT 10
  `);

  // 4. Burn rate (global daily over last 7 days)
  const burnRateRow = await dbQuery.get(`
    SELECT COALESCE(SUM(cost), 0) / 7.0 as dailyBurnRate 
    FROM usage_events 
    WHERE timestamp >= datetime('now', '-7 days')
  `);

  return {
    dailyTotalCost: dailyRow ? (dailyRow.totalCost || 0) : 0,
    dailyBurnRate: burnRateRow ? parseFloat((burnRateRow.dailyBurnRate || 0).toFixed(2)) : 0,
    topTenants: topTenants.map(row => ({
      tenantId: row.tenantId,
      calls: row.callCount,
      cost: row.totalCost
    })),
    topActions: topActions.map(row => ({
      action: row.action,
      calls: row.callCount,
      cost: row.totalCost
    })),
    generatedAt: now
  };
}
