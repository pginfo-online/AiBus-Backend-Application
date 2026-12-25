import { type RateLimitRequestHandler } from 'express-rate-limit';
export declare function signedCashfreeDelivery(method: string, path: string, raw: unknown, headers: import('http').IncomingHttpHeaders): boolean;
export declare const apiRateLimiter: RateLimitRequestHandler;
export declare const authRateLimiter: RateLimitRequestHandler;
//# sourceMappingURL=rateLimiter.d.ts.map