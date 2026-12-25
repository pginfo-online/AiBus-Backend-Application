import { CityIndex, type CityResult } from './cityIndex';
import { GdsAdapter } from '../../providers/gds/gdsAdapter';
import { getPrismaClient } from '../../infrastructure/database';
import { getRedisClient, isRedisAvailable } from '../../infrastructure/redis';
import { RedisPrefix } from '../../shared/constants';
import { logger } from '../../infrastructure/logger';
import { ProviderError } from '../../shared/errors';

export class CitiesService {
  private static instance: CitiesService;
  private cityCache?: { rows: CityResult[]; index: CityIndex; byId: Map<number, CityResult>; expiresAt: number };
  private loadingCities?: Promise<CityResult[]>;
  private gdsAdapter: GdsAdapter;
  private citiesLogger = logger.child({ module: 'cities-service' });

  private constructor() {
    this.gdsAdapter = GdsAdapter.getInstance();
  }

  public static getInstance(): CitiesService {
    if (!CitiesService.instance) {
      CitiesService.instance = new CitiesService();
    }
    return CitiesService.instance;
  }

  private async loadCities(): Promise<CityResult[]> {
    const cacheKey = `${RedisPrefix.CACHE_CITIES}gds:v2`;
    if (isRedisAvailable()) {
      try {
        const cached = await getRedisClient().get(cacheKey);
        if (cached) {
          const rows = JSON.parse(cached);
          if (Array.isArray(rows) && rows.length) return rows;
        }
      } catch (err) {
        this.citiesLogger.warn({ err }, 'Redis city cache read failed');
      }
    }

    try {
      const cities = await this.gdsAdapter.getCities();
      const seen = new Set<string>();
      const rows = cities.flatMap(({ CityId, CityName, State }) => {
        const key = `${CityId}:${CityName.toLowerCase()}`;
        if (seen.has(key)) return [];
        seen.add(key);
        return [{ id: String(CityId), providerCityId: CityId, name: CityName, City: CityName, CityId, State }];
      });
      if (isRedisAvailable()) {
        try {
          await getRedisClient().set(cacheKey, JSON.stringify(rows), 'EX', 86400);
        } catch (err) {
          this.citiesLogger.warn({ err }, 'Redis city cache write failed');
        }
      }
      return rows;
    } catch {
      if (this.cityCache?.rows.length) return this.cityCache.rows;
      const rows = await getPrismaClient().city.findMany({
        where: { active: true, providerName: 'GDS', providerCityId: { not: null } },
      });
      if (!rows.length) throw new ProviderError('GDS', 'City catalog unavailable');
      return rows.flatMap((city) => city.providerCityId === null ? [] : [{
        id: String(city.providerCityId), providerCityId: city.providerCityId,
        name: city.name, City: city.name, CityId: city.providerCityId, State: city.state ?? '',
      }]);
    }
  }

  public async getCities(query?: string, limit?: number, popular?: boolean) {
    const now = Date.now();
    if (!this.cityCache) {
      this.loadingCities ??= this.loadCities().then((rows) => {
        const byId = new Map<number, CityResult>();
        for (const row of rows) if (!byId.has(row.CityId)) byId.set(row.CityId, row);
        this.cityCache = { rows, byId, index: new CityIndex(rows), expiresAt: Date.now() + 30 * 60_000 };
        return rows;
      }).finally(() => { this.loadingCities = undefined; });
      await this.loadingCities;
    } else if (this.cityCache.expiresAt <= now && !this.loadingCities) {
      // Stale-while-revalidate refresh so 29k-city parsing never blocks active search requests.
      this.loadingCities = this.loadCities()
        .then((rows) => {
          const byId = new Map<number, CityResult>();
          for (const row of rows) if (!byId.has(row.CityId)) byId.set(row.CityId, row);
          this.cityCache = { rows, byId, index: new CityIndex(rows), expiresAt: Date.now() + 30 * 60_000 };
          return rows;
        })
        .catch(() => this.cityCache?.rows ?? [])
        .finally(() => { this.loadingCities = undefined; });
    }
    return this.cityCache!.index.search(query, limit, popular);
  }

  public async getCityPair(from: number, to: number) {
    await this.getCities();
    const index = this.cityCache!.byId;
    return [index.get(from), index.get(to)] as const;
  }

  public async syncCities(): Promise<number> {
    this.citiesLogger.info('Syncing cities from GDS provider...');
    const gdsCities = await this.gdsAdapter.getCities();
    if (!Array.isArray(gdsCities) || gdsCities.length === 0) {
      return 0;
    }

    let count = 0;
    try {
      const prisma = getPrismaClient();
      const synced = new Set<number>();
      for (const item of gdsCities) {
        if (!item.CityId || !item.CityName || synced.has(item.CityId)) continue;
        synced.add(item.CityId);
        await prisma.city.upsert({
          where: {
            providerName_providerCityId: {
              providerName: 'GDS',
              providerCityId: item.CityId,
            },
          },
          update: {
            name: item.CityName,
            active: true,
          },
          create: {
            name: item.CityName,
            providerCityId: item.CityId,
            providerName: 'GDS',
            active: true,
          },
        });
        count++;
      }
    } catch (err: any) {
      this.citiesLogger.warn({ err: err.message }, 'syncCities database upsert failed');
    }

    this.cityCache = undefined;

    // Invalidate cache
    try {
      const redis = getRedisClient();
      await redis.del(`${RedisPrefix.CACHE_CITIES}gds:v2`);
    } catch {
      // Ignore
    }

    this.citiesLogger.info({ count }, 'Successfully synced cities from GDS');
    return count;
  }
}
