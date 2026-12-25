"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authRateLimiter = exports.apiRateLimiter = void 0;
exports.signedCashfreeDelivery = signedCashfreeDelivery;
const express_rate_limit_1 = __importStar(require("express-rate-limit"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const CashfreeAdapter_1 = require("../../infrastructure/payments/adapters/CashfreeAdapter");
const env_1 = require("../../config/env");
const errors_1 = require("../../shared/errors");
const redis_1 = require("../../infrastructure/redis");
/**
 * Cluster-safe Redis rate limit store with graceful fallback to MemoryStore
 * when Redis is unavailable (e.g., local unit tests).
 */
class HybridRedisStore {
    prefix;
    windowMs = 60_000;
    fallback = new express_rate_limit_1.MemoryStore();
    constructor(prefix) {
        this.prefix = prefix;
    }
    init(options) {
        this.windowMs = options.windowMs;
        this.fallback.init(options);
    }
    async increment(key) {
        if (!(0, redis_1.isRedisAvailable)()) {
            return this.fallback.increment(key);
        }
        try {
            const redis = (0, redis_1.getRedisClient)();
            const fullKey = `${this.prefix}:${key}`;
            const ttlSeconds = Math.max(1, Math.ceil(this.windowMs / 1000));
            const res = (await redis.eval(`local c = redis.call("INCR", KEYS[1]); if c == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]) end; local t = redis.call("PTTL", KEYS[1]); return {c, t}`, 1, fullKey, String(ttlSeconds)));
            const totalHits = Number(res[0]);
            const pttl = Number(res[1]);
            return {
                totalHits,
                resetTime: new Date(Date.now() + (pttl > 0 ? pttl : this.windowMs)),
            };
        }
        catch {
            return this.fallback.increment(key);
        }
    }
    async decrement(key) {
        if (!(0, redis_1.isRedisAvailable)()) {
            return this.fallback.decrement(key);
        }
        try {
            await (0, redis_1.getRedisClient)().decr(`${this.prefix}:${key}`);
        }
        catch {
            await this.fallback.decrement(key);
        }
    }
    async resetKey(key) {
        if (!(0, redis_1.isRedisAvailable)()) {
            return this.fallback.resetKey(key);
        }
        try {
            await (0, redis_1.getRedisClient)().del(`${this.prefix}:${key}`);
        }
        catch {
            await this.fallback.resetKey(key);
        }
    }
}
// A gateway may deliver many unrelated customers' events from one address.
// Only authenticated deliveries bypass the public per-client quota. The service
// independently verifies the original bytes and deduplicates the payment.
function signedCashfreeDelivery(method, path, raw, headers) {
    if (method !== 'POST' || typeof raw !== 'string' ||
        path.toLowerCase().replace(/\/$/, '') !== `/${env_1.env.API_VERSION}/payments/webhook/cashfree`)
        return false;
    return CashfreeAdapter_1.CashfreeAdapter.isValidSignature(raw, headers);
}
/**
 * Keys authenticated API traffic per verified JWT subject so users behind
 * shared proxies, CGNAT, or Next.js BFF do not exhaust each other's quota.
 */
function extractApiRateLimitKey(req) {
    const authHeader = req.headers.authorization;
    const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const cookieToken = req.cookies?.accessToken;
    const token = bearer || (typeof cookieToken === 'string' ? cookieToken : undefined);
    if (token) {
        try {
            const payload = jsonwebtoken_1.default.verify(token, env_1.env.JWT_ACCESS_SECRET);
            const subject = payload.sub || payload.userId;
            if (subject) {
                return `user:${subject}`;
            }
        }
        catch {
            // Expired or invalid tokens safely fall back to normalized IP keying
        }
    }
    return (0, express_rate_limit_1.ipKeyGenerator)(req.ip || '127.0.0.1');
}
exports.apiRateLimiter = (0, express_rate_limit_1.default)({
    windowMs: env_1.env.RATE_LIMIT_WINDOW_MS,
    max: env_1.env.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: extractApiRateLimitKey,
    store: new HybridRedisStore('rl:api'),
    skip: req => signedCashfreeDelivery(req.method, req.path, req.rawBody, req.headers),
    handler: (_req, _res, next) => {
        next(new errors_1.RateLimitError('Too many requests, please try again later.'));
    },
});
function extractAuthRateLimitKey(req) {
    const body = req.body;
    const rawPhone = typeof body?.phone === 'string' ? body.phone.replace(/\D/g, '').slice(-10) : '';
    const rawEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const ip = (0, express_rate_limit_1.ipKeyGenerator)(req.ip || '127.0.0.1');
    if (rawPhone)
        return `${ip}:phone:${rawPhone}`;
    if (rawEmail)
        return `${ip}:email:${rawEmail}`;
    return ip;
}
exports.authRateLimiter = (0, express_rate_limit_1.default)({
    windowMs: env_1.env.AUTH_RATE_LIMIT_WINDOW_MS,
    max: env_1.env.AUTH_RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: extractAuthRateLimitKey,
    store: new HybridRedisStore('rl:auth'),
    handler: (_req, _res, next) => {
        next(new errors_1.RateLimitError('Too many authentication attempts, please try again later.'));
    },
});
//# sourceMappingURL=rateLimiter.js.map