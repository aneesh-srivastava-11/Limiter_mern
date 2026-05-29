import sqlite3 from 'sqlite3';
import path from 'path';
import fs from 'fs';
import { logger } from './logger.js';

const DB_DIR = path.resolve('src/data');
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const DB_PATH = path.join(DB_DIR, 'limiter.db');

const db = new sqlite3.Database(DB_PATH, (err) => {
  if (err) {
    logger.error(err, 'Failed to connect to SQLite database');
  } else {
    logger.info(`SQLite database connected at ${DB_PATH}`);
  }
});

// Wrap sqlite3 methods in Promises
export const dbQuery = {
  run(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.run(sql, params, function (err) {
        if (err) {
          reject(err);
        } else {
          resolve({ lastID: this.lastID, changes: this.changes });
        }
      });
    });
  },

  get(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) {
          reject(err);
        } else {
          resolve(row);
        }
      });
    });
  },

  all(sql, params = []) {
    return new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows);
        }
      });
    });
  }
};

// Initialize database schema
export async function initDb() {
  try {
    // 1. Plans table
    await dbQuery.run(`
      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        limits TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      )
    `);

    // 2. Tenant Overrides table
    await dbQuery.run(`
      CREATE TABLE IF NOT EXISTS tenant_overrides (
        id TEXT PRIMARY KEY,
        tenantId TEXT UNIQUE NOT NULL,
        limits TEXT NOT NULL,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      )
    `);

    // 3. Usage Events table
    await dbQuery.run(`
      CREATE TABLE IF NOT EXISTS usage_events (
        id TEXT PRIMARY KEY,
        tenantId TEXT NOT NULL,
        action TEXT NOT NULL,
        planId TEXT NOT NULL,
        cost INTEGER NOT NULL,
        timestamp TEXT NOT NULL
      )
    `);

    // Create index on usage_events for performance
    await dbQuery.run(`
      CREATE INDEX IF NOT EXISTS idx_usage_tenant_time ON usage_events (tenantId, timestamp)
    `);

    // 4. Quota Events table (exceeded, near_limit, reset, etc.)
    await dbQuery.run(`
      CREATE TABLE IF NOT EXISTS quota_events (
        id TEXT PRIMARY KEY,
        tenantId TEXT NOT NULL,
        eventType TEXT NOT NULL,
        action TEXT,
        planId TEXT,
        details TEXT,
        timestamp TEXT NOT NULL
      )
    `);

    await dbQuery.run(`
      CREATE INDEX IF NOT EXISTS idx_quota_events_tenant ON quota_events (tenantId, timestamp)
    `);

    // 5. Webhook Subscriptions table
    await dbQuery.run(`
      CREATE TABLE IF NOT EXISTS webhook_subscriptions (
        id TEXT PRIMARY KEY,
        tenantId TEXT NOT NULL,
        url TEXT NOT NULL,
        events TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        createdAt TEXT NOT NULL,
        updatedAt TEXT NOT NULL
      )
    `);

    logger.info('Database tables initialized successfully');

    // Seed default plans if table is empty
    const planCount = await dbQuery.get('SELECT COUNT(*) as count FROM plans');
    if (planCount.count === 0) {
      const now = new Date().toISOString();
      const defaultPlans = [
        {
          id: 'free',
          name: 'Free Plan',
          limits: JSON.stringify({
            create_post: { daily: 10, monthly: 100, minute: 5 },
            send_email: { daily: 5, monthly: 50, minute: 2 },
            api_call: { daily: 1000, monthly: 10000, minute: 60 },
            default: { daily: 100, monthly: 3000, minute: 10 }
          }),
          active: 1,
          createdAt: now,
          updatedAt: now
        },
        {
          id: 'pro',
          name: 'Pro Plan',
          limits: JSON.stringify({
            create_post: { daily: 1000, monthly: 30000, minute: 100 },
            send_email: { daily: 500, monthly: 15000, minute: 50 },
            api_call: { daily: 100000, monthly: 3000000, minute: 2000 },
            default: { daily: 5000, monthly: 150000, minute: 100 }
          }),
          active: 1,
          createdAt: now,
          updatedAt: now
        }
      ];

      for (const plan of defaultPlans) {
        await dbQuery.run(
          'INSERT INTO plans (id, name, limits, active, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
          [plan.id, plan.name, plan.limits, plan.active, plan.createdAt, plan.updatedAt]
        );
      }
      logger.info('Default plans seeded in database');
    }
  } catch (error) {
    logger.error(error, 'Error during database initialization');
    throw error;
  }
}

export default db;
