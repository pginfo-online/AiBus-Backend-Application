"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SeatsService = void 0;
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const redis_1 = require("../../infrastructure/redis");
const constants_1 = require("../../shared/constants");
const logger_1 = require("../../infrastructure/logger");
class SeatsService {
    static instance;
    gdsAdapter;
    seatsLogger = logger_1.logger.child({ module: 'seats-service' });
    inflight = new Map();
    memoryCache = new Map();
    constructor() {
        this.gdsAdapter = gdsAdapter_1.GdsAdapter.getInstance();
    }
    static getInstance() {
        if (!SeatsService.instance) {
            SeatsService.instance = new SeatsService();
        }
        return SeatsService.instance;
    }
    readMemoryCache(key) {
        const entry = this.memoryCache.get(key);
        if (!entry)
            return null;
        if (entry.expiresAt <= Date.now()) {
            this.memoryCache.delete(key);
            return null;
        }
        return entry.data;
    }
    writeMemoryCache(key, data, ttlMs = 15_000) {
        if (this.memoryCache.size >= 400) {
            const oldestKey = this.memoryCache.keys().next().value;
            if (oldestKey)
                this.memoryCache.delete(oldestKey);
        }
        this.memoryCache.set(key, { data, expiresAt: Date.now() + ttlMs });
    }
    async getSeatChart(busId, params) {
        const cacheKey = `${constants_1.RedisPrefix.CACHE_CHART}gds:v3:${busId}:${params?.fromCityId || ''}:${params?.toCityId || ''}:${params?.journeyDate || ''}`;
        const memHit = this.readMemoryCache(cacheKey);
        if (memHit)
            return memHit;
        // 1. Try Redis cache (2 min TTL) — already stored in normalized GdsChartResponse format
        if ((0, redis_1.isRedisAvailable)()) {
            try {
                const redis = (0, redis_1.getRedisClient)();
                const cached = await redis.get(cacheKey);
                if (cached) {
                    const parsed = JSON.parse(cached);
                    if (parsed && parsed.ChartLayout && Array.isArray(parsed.Layout)) {
                        this.writeMemoryCache(cacheKey, parsed);
                        return parsed;
                    }
                }
            }
            catch (err) {
                this.seatsLogger.warn({ err }, 'Redis error reading seat chart cache');
            }
        }
        // 2. Coalesce concurrent upstream fetches for the same bus chart
        const existing = this.inflight.get(cacheKey);
        if (existing) {
            return existing;
        }
        const fetchPromise = (async () => {
            const chart = await this.gdsAdapter.getSeatChart(busId, params);
            this.writeMemoryCache(cacheKey, chart);
            if ((0, redis_1.isRedisAvailable)()) {
                try {
                    const redis = (0, redis_1.getRedisClient)();
                    await redis.set(cacheKey, JSON.stringify(chart), 'EX', 120);
                }
                catch (cacheErr) {
                    this.seatsLogger.warn({ cacheErr }, 'Failed to cache seat chart in Redis');
                }
            }
            return chart;
        })().finally(() => {
            this.inflight.delete(cacheKey);
        });
        this.inflight.set(cacheKey, fetchPromise);
        return fetchPromise;
    }
}
exports.SeatsService = SeatsService;
//# sourceMappingURL=seats.service.js.map