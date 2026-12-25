import rateLimit, { MemoryStore, ipKeyGenerator, type Options, type RateLimitRequestHandler, type Store, type ClientRateLimitInfo } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { CashfreeAdapter } from '../../infrastructure/payments/adapters/CashfreeAdapter';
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

// A gateway may deliver many unrelated customers' events from one address.
// Only authenticated deliveries bypass the public per-client quota. The service
// independently verifies the original bytes and deduplicates the payment.
export function signedCashfreeDelivery(method: string, path: string, raw: unknown, headers: import('http').IncomingHttpHeaders) {
  if (method !== 'POST' || typeof raw !== 'string' ||
      path.toLowerCase().replace(/\/$/, '') !== `/${env.API_VERSION}/payments/webhook/cashfree`) return false;
  return CashfreeAdapter.isValidSignature(raw, headers);
}

/**
 * Keys authenticated API traffic per verified JWT subject so users behind
 * shared proxies, CGNAT, or Next.js BFF do not exhaust each other's quota.
 */
function extractApiRateLimitKey(req: import('express').Request): string {
  const authHeader = req.headers.authorization;
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : undefined;
  const cookieToken = (req as { cookies?: Record<string, unknown> }).cookies?.accessToken;
  const token = bearer || (typeof cookieToken === 'string' ? cookieToken : undefined);
  if (token) {
    try {
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub?: string; userId?: string };
      const subject = payload.sub || payload.userId;
      if (subject) {
        return `user:${subject}`;
      }
    } catch {
      // Expired or invalid tokens safely fall back to normalized IP keying
    }
  }
  return ipKeyGenerator(req.ip || '127.0.0.1');
}

export const apiRateLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: extractApiRateLimitKey,
  store: new HybridRedisStore('rl:api'),
  skip: req => signedCashfreeDelivery(req.method, req.path, (req as any).rawBody, req.headers),
  handler: (_req, _res, next) => {
    next(new RateLimitError('Too many requests, please try again later.'));
  },
});

function extractAuthRateLimitKey(req: import('express').Request): string {
  const body = req.body as Record<string, unknown> | undefined;
  const rawPhone = typeof body?.phone === 'string' ? body.phone.replace(/\D/g, '').slice(-10) : '';
  const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const ip = ipKeyGenerator(req.ip || '127.0.0.1');
  if (rawPhone) return `${ip}:phone:${rawPhone}`;
  if (rawEmail) return `${ip}:email:${rawEmail}`;
  return ip;
}

export const authRateLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: extractAuthRateLimitKey,
  store: new HybridRedisStore('rl:auth'),
  handler: (_req, _res, next) => {
    next(new RateLimitError('Too many authentication attempts, please try again later.'));
  },
});
