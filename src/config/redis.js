import Redis from 'ioredis';
import { logger } from './logger.js';

const redisHost = process.env.REDIS_HOST || '127.0.0.1';
const redisPort = process.env.REDIS_PORT || 6379;
const redisPassword = process.env.REDIS_PASSWORD || undefined;

const redisUrl = process.env.REDIS_URL;

const redisOptions = redisUrl
    ? { url: redisUrl }
    : { host: redisHost, port: redisPort, password: redisPassword };

export const redis = new Redis(redisUrl || redisOptions);

redis.on('connect', () => {
    logger.info(`Redis connected to ${redisHost}:${redisPort}`);
});

redis.on('error', (err) => {
    logger.error(err, 'Redis connection error');
});

// Graceful shutdown
process.on('SIGINT', async () => {
    logger.info('Shutting down Redis connections...');
    await redis.quit();
    process.exit(0);
});
