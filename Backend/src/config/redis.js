// src/config/redis.js
const IORedis = require("ioredis");

function createRedisConnection() {
  const redisUrl = process.env.REDIS_URL || process.env.REDIS_TLS_URL;
  
  if (redisUrl) {
    console.log('[Redis Config] Connecting using REDIS_URL...');
    return new IORedis(redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined
    });
  }

  const host = process.env.REDIS_HOST || process.env.REDISHOST;
  if (host) {
    console.log(`[Redis Config] Connecting to ${host}:${process.env.REDIS_PORT || 6379}...`);
    return new IORedis({
      host,
      port: parseInt(process.env.REDIS_PORT || process.env.REDISPORT || 6379),
      password: process.env.REDIS_PASSWORD || process.env.REDISPASSWORD || undefined,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      tls: process.env.REDIS_TLS === 'true' ? { rejectUnauthorized: false } : undefined
    });
  }

  // Local fallback with graceful retry limit to prevent log spam in production
  return new IORedis({
    host: "127.0.0.1",
    port: 6379,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    retryStrategy(times) {
      if (times > 2 && process.env.NODE_ENV === 'production') {
        console.warn('[Redis] Production environment detected without a remote Redis connection. Pausing retries.');
        return null;
      }
      return Math.min(times * 300, 3000);
    }
  });
}

const connection = createRedisConnection();

connection.on('error', (err) => {
  if (process.env.NODE_ENV !== 'production' || err.code !== 'ECONNREFUSED') {
    console.warn('[Redis Connection Warning]', err.message);
  }
});

module.exports = { connection };