import rateLimit, { MemoryStore, type Options, type RateLimitRequestHandler, type Store, type ClientRateLimitInfo } from 'express-rate-limit';
import { env } from '../../config/env';
import { RateLimitError } from '../../shared/errors';
import { getRedisClient, isRedisAvailable } from '../../infrastructure/redis';

/**
 * Cluster-safe Redis rate limit store with graceful fallback to MemoryStore
 * when Redis is unavailable (e.g., local unit tests).
 */
class HybridRedisStore implements Store {
  private windowMs = 60_000;
  private readonly fallback = new MemoryStore();

  constructor(public readonly prefix: string) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
    this.fallback.init(options);
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    if (!isRedisAvailable()) {
      return this.fallback.increment(key);
    }
    try {
      const redis = getRedisClient();
      const fullKey = `${this.prefix}:${key}`;
      const ttlSeconds = Math.max(1, Math.ceil(this.windowMs / 1000));
      const res = (await redis.eval(
        `local c = redis.call("INCR", KEYS[1]); if c == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end; local t = redis.call("PTTL", KEYS[1]); return {c, t}`,
        1,
        fullKey,
        String(ttlSeconds),
      )) as [number, number];
      const totalHits = Number(res[0]);
      const pttl = Number(res[1]);
      return {
        totalHits,
        resetTime: new Date(Date.now() + (pttl > 0 ? pttl : this.windowMs)),
      };
    } catch {
      return this.fallback.increment(key);
    }
  }

  async decrement(key: string): Promise<void> {
    if (!isRedisAvailable()) {
      return this.fallback.decrement(key);
    }
    try {
      await getRedisClient().decr(`${this.prefix}:${key}`);
    } catch {
      await this.fallback.decrement(key);
    }
  }

  async resetKey(key: string): Promise<void> {
    if (!isRedisAvailable()) {
      return this.fallback.resetKey(key);
    }
    try {
      await getRedisClient().del(`${this.prefix}:${key}`);
    } catch {
      await this.fallback.resetKey(key);
    }
  }
}

export const apiRateLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  store: new HybridRedisStore('rl:api'),
  handler: (_req, _res, next) => {
    next(new RateLimitError('Too many requests, please try again later.'));
  },
});

export const authRateLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  store: new HybridRedisStore('rl:auth'),
  handler: (_req, _res, next) => {
    next(new RateLimitError('Too many authentication attempts, please try again later.'));
  },
});
