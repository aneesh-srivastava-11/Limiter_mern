import Redis from 'ioredis';
import { logger } from './logger.js';

const redisHost = process.env.REDIS_HOST || '127.0.0.1';
const redisPort = process.env.REDIS_PORT || 6379;
const redisPassword = process.env.REDIS_PASSWORD || undefined;

// If REDIS_URL is wrapped in quotes in .env, remove them
let redisUrl = process.env.REDIS_URL;
if (redisUrl && redisUrl.startsWith('"') && redisUrl.endsWith('"')) {
    redisUrl = redisUrl.slice(1, -1);
}

const redisOptions = redisUrl
    ? { tls: redisUrl.startsWith('rediss://') ? {} : undefined } // ioredis needs tls: {} for rediss://
    : { host: redisHost, port: redisPort, password: redisPassword };

export const redis = redisUrl ? new Redis(redisUrl, redisOptions) : new Redis(redisOptions);

// Define custom Lua commands
const secureIncrLua = `
  local current = redis.call('incrby', KEYS[1], ARGV[1])
  if current == tonumber(ARGV[1]) then
    redis.call('expire', KEYS[1], ARGV[2])
  end
  return current
`;

const checkSlidingWindowLua = `
  local zset_key = KEYS[1]
  local now = tonumber(ARGV[1])
  local window_size = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])
  local cost = tonumber(ARGV[4])

  local clear_before = now - window_size
  redis.call('zremrangebyscore', zset_key, '-inf', clear_before)

  local members = redis.call('zrange', zset_key, 0, -1, 'WITHSCORES')
  local total_usage = 0
  local oldest_score = nil

  for i = 1, #members, 2 do
    local score = tonumber(members[i+1])
    if oldest_score == nil or score < oldest_score then
      oldest_score = score
    end
    
    local member = members[i]
    local cost_str = string.match(member, ":(%d+)$")
    if cost_str then
      total_usage = total_usage + tonumber(cost_str)
    else
      total_usage = total_usage + 1
    end
  end

  if total_usage + cost > limit then
    local reset_in = 0
    if oldest_score then
      reset_in = math.ceil((oldest_score + window_size - now) / 1000)
      if reset_in < 0 then reset_in = 0 end
    else
      reset_in = math.ceil(window_size / 1000)
    end
    return {0, limit - total_usage, reset_in}
  else
    return {1, limit - total_usage, 0}
  end
`;

const incrementSlidingWindowLua = `
  local zset_key = KEYS[1]
  local now = tonumber(ARGV[1])
  local window_size = tonumber(ARGV[2])
  local limit = tonumber(ARGV[3])
  local cost = tonumber(ARGV[4])
  local request_id = ARGV[5]
  local ttl = tonumber(ARGV[6])

  local clear_before = now - window_size
  redis.call('zremrangebyscore', zset_key, '-inf', clear_before)

  local members = redis.call('zrange', zset_key, 0, -1, 'WITHSCORES')
  local total_usage = 0
  local oldest_score = nil

  for i = 1, #members, 2 do
    local score = tonumber(members[i+1])
    if oldest_score == nil or score < oldest_score then
      oldest_score = score
    end
    
    local member = members[i]
    local cost_str = string.match(member, ":(%d+)$")
    if cost_str then
      total_usage = total_usage + tonumber(cost_str)
    else
      total_usage = total_usage + 1
    end
  end

  if total_usage + cost > limit then
    local reset_in = 0
    if oldest_score then
      reset_in = math.ceil((oldest_score + window_size - now) / 1000)
      if reset_in < 0 then reset_in = 0 end
    else
      reset_in = math.ceil(window_size / 1000)
    end
    return {0, limit - total_usage, reset_in}
  else
    local member_name = request_id .. ":" .. tostring(cost)
    redis.call('zadd', zset_key, now, member_name)
    redis.call('expire', zset_key, ttl)
    return {1, limit - total_usage - cost, 0}
  end
`;

redis.defineCommand('secureIncr', {
  numberOfKeys: 1,
  lua: secureIncrLua,
});

redis.defineCommand('checkSlidingWindow', {
  numberOfKeys: 1,
  lua: checkSlidingWindowLua,
});

redis.defineCommand('incrementSlidingWindow', {
  numberOfKeys: 1,
  lua: incrementSlidingWindowLua,
});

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

