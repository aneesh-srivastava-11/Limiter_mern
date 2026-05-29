import * as overrideRepository from '../repositories/overrideRepository.js';
import { redis } from '../config/redis.js';
import { logger } from '../config/logger.js';

const getRedisKey = (tenantId) => `limiter:override:tenant:${tenantId}`;

export async function getOverrideForTenant(tenantId) {
  // 1. Try Redis cache
  if (redis.status === 'ready') {
    try {
      const cached = await redis.get(getRedisKey(tenantId));
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (error) {
      logger.warn(error, `Failed to fetch override for tenant "${tenantId}" from Redis cache`);
    }
  }

  // 2. Query SQLite
  try {
    const override = await overrideRepository.getByTenantId(tenantId);
    if (override) {
      // populate cache asynchronously
      if (redis.status === 'ready') {
        redis.set(getRedisKey(tenantId), JSON.stringify(override)).catch(() => {});
      }
      return override;
    }
  } catch (error) {
    logger.error(error, `Error fetching override for tenant "${tenantId}" from DB`);
  }

  return null;
}

export async function getAllOverrides() {
  try {
    return await overrideRepository.getAll();
  } catch (error) {
    logger.error(error, 'Error fetching all overrides from DB');
    throw error;
  }
}

export async function getOverrideById(id) {
  try {
    return await overrideRepository.getById(id);
  } catch (error) {
    logger.error(error, `Error fetching override "${id}" from DB`);
    throw error;
  }
}

export async function createOverride({ tenantId, limits }) {
  // Check if tenant already has an override
  const existing = await overrideRepository.getByTenantId(tenantId);
  if (existing) {
    throw new Error(`Override already exists for tenant "${tenantId}". Use PATCH /overrides/${existing.id} to update.`);
  }

  const override = await overrideRepository.create({ tenantId, limits });

  // Update Redis cache
  if (redis.status === 'ready') {
    await redis.set(getRedisKey(tenantId), JSON.stringify(override));
  }

  logger.info({ tenantId, overrideId: override.id }, 'Tenant override created successfully');
  return override;
}

export async function updateOverride(id, { limits }) {
  const existing = await overrideRepository.getById(id);
  if (!existing) {
    throw new Error(`Override "${id}" not found`);
  }

  const override = await overrideRepository.update(id, { limits });

  // Update Redis cache
  if (redis.status === 'ready') {
    await redis.set(getRedisKey(override.tenantId), JSON.stringify(override));
  }

  logger.info({ tenantId: override.tenantId, overrideId: id }, 'Tenant override updated successfully');
  return override;
}

export async function deleteOverride(id) {
  const existing = await overrideRepository.getById(id);
  if (!existing) {
    throw new Error(`Override "${id}" not found`);
  }

  await overrideRepository.remove(id);

  // Clear Redis cache
  if (redis.status === 'ready') {
    await redis.del(getRedisKey(existing.tenantId));
  }

  logger.info({ tenantId: existing.tenantId, overrideId: id }, 'Tenant override deleted successfully');
  return true;
}
