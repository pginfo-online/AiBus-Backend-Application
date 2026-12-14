import { GdsAdapter } from '../../providers/gds/gdsAdapter';
import { getRedisClient } from '../../infrastructure/redis';
import { RedisPrefix } from '../../shared/constants';
import { logger } from '../../infrastructure/logger';
import { GdsChartResponse } from '../../providers/types';

export class SeatsService {
  private static instance: SeatsService;
  private gdsAdapter: GdsAdapter;
  private seatsLogger = logger.child({ module: 'seats-service' });
  private inflight = new Map<string, Promise<GdsChartResponse>>();

  private constructor() {
    this.gdsAdapter = GdsAdapter.getInstance();
  }

  public static getInstance(): SeatsService {
    if (!SeatsService.instance) {
      SeatsService.instance = new SeatsService();
    }
    return SeatsService.instance;
  }

  public async getSeatChart(
    busId: number,
    params?: { fromCityId?: number; toCityId?: number; journeyDate?: string }
  ): Promise<GdsChartResponse> {
    const cacheKey = `${RedisPrefix.CACHE_CHART}gds:v3:${busId}:${params?.fromCityId || ''}:${params?.toCityId || ''}:${params?.journeyDate || ''}`;

    // 1. Try Redis cache (2 min TTL) — already stored in normalized GdsChartResponse format
    try {
      const redis = getRedisClient();
      const cached = await redis.get(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached) as GdsChartResponse;
        if (parsed && parsed.ChartLayout && Array.isArray(parsed.Layout)) {
          return parsed;
        }
      }
    } catch (err) {
      this.seatsLogger.warn({ err }, 'Redis error reading seat chart cache');
    }

    // 2. Coalesce concurrent upstream fetches for the same bus chart
    const existing = this.inflight.get(cacheKey);
    if (existing) {
      return existing;
    }

    const fetchPromise = (async () => {
      const chart = await this.gdsAdapter.getSeatChart(busId, params);

      try {
        const redis = getRedisClient();
        await redis.set(cacheKey, JSON.stringify(chart), 'EX', 120);
      } catch (cacheErr) {
        this.seatsLogger.warn({ cacheErr }, 'Failed to cache seat chart in Redis');
      }

      return chart;
    })().finally(() => {
      this.inflight.delete(cacheKey);
    });

    this.inflight.set(cacheKey, fetchPromise);
    return fetchPromise;
  }
}
