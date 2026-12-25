"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CitiesService = void 0;
const cityIndex_1 = require("./cityIndex");
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const database_1 = require("../../infrastructure/database");
const redis_1 = require("../../infrastructure/redis");
const constants_1 = require("../../shared/constants");
const logger_1 = require("../../infrastructure/logger");
const errors_1 = require("../../shared/errors");
class CitiesService {
    static instance;
    cityCache;
    loadingCities;
    gdsAdapter;
    citiesLogger = logger_1.logger.child({ module: 'cities-service' });
    constructor() {
        this.gdsAdapter = gdsAdapter_1.GdsAdapter.getInstance();
    }
    static getInstance() {
        if (!CitiesService.instance) {
            CitiesService.instance = new CitiesService();
        }
        return CitiesService.instance;
    }
    async loadCities() {
        const cacheKey = `${constants_1.RedisPrefix.CACHE_CITIES}gds:v2`;
        if ((0, redis_1.isRedisAvailable)()) {
            try {
                const cached = await (0, redis_1.getRedisClient)().get(cacheKey);
                if (cached) {
                    const rows = JSON.parse(cached);
                    if (Array.isArray(rows) && rows.length)
                        return rows;
                }
            }
            catch (err) {
                this.citiesLogger.warn({ err }, 'Redis city cache read failed');
            }
        }
        try {
            const cities = await this.gdsAdapter.getCities();
            const seen = new Set();
            const rows = cities.flatMap(({ CityId, CityName, State }) => {
                const key = `${CityId}:${CityName.toLowerCase()}`;
                if (seen.has(key))
                    return [];
                seen.add(key);
                return [{ id: String(CityId), providerCityId: CityId, name: CityName, City: CityName, CityId, State }];
            });
            if ((0, redis_1.isRedisAvailable)()) {
                try {
                    await (0, redis_1.getRedisClient)().set(cacheKey, JSON.stringify(rows), 'EX', 86400);
                }
                catch (err) {
                    this.citiesLogger.warn({ err }, 'Redis city cache write failed');
                }
            }
            return rows;
        }
        catch {
            if (this.cityCache?.rows.length)
                return this.cityCache.rows;
            const rows = await (0, database_1.getPrismaClient)().city.findMany({
                where: { active: true, providerName: 'GDS', providerCityId: { not: null } },
            });
            if (!rows.length)
                throw new errors_1.ProviderError('GDS', 'City catalog unavailable');
            return rows.flatMap((city) => city.providerCityId === null ? [] : [{
                    id: String(city.providerCityId), providerCityId: city.providerCityId,
                    name: city.name, City: city.name, CityId: city.providerCityId, State: city.state ?? '',
                }]);
        }
    }
    async getCities(query, limit, popular) {
        const now = Date.now();
        if (!this.cityCache) {
            this.loadingCities ??= this.loadCities().then((rows) => {
                const byId = new Map();
                for (const row of rows)
                    if (!byId.has(row.CityId))
                        byId.set(row.CityId, row);
                this.cityCache = { rows, byId, index: new cityIndex_1.CityIndex(rows), expiresAt: Date.now() + 30 * 60_000 };
                return rows;
            }).finally(() => { this.loadingCities = undefined; });
            await this.loadingCities;
        }
        else if (this.cityCache.expiresAt <= now && !this.loadingCities) {
            // Stale-while-revalidate refresh so 29k-city parsing never blocks active search requests.
            this.loadingCities = this.loadCities()
                .then((rows) => {
                const byId = new Map();
                for (const row of rows)
                    if (!byId.has(row.CityId))
                        byId.set(row.CityId, row);
                this.cityCache = { rows, byId, index: new cityIndex_1.CityIndex(rows), expiresAt: Date.now() + 30 * 60_000 };
                return rows;
            })
                .catch(() => this.cityCache?.rows ?? [])
                .finally(() => { this.loadingCities = undefined; });
        }
        return this.cityCache.index.search(query, limit, popular);
    }
    async getCityPair(from, to) {
        await this.getCities();
        const index = this.cityCache.byId;
        return [index.get(from), index.get(to)];
    }
    async syncCities() {
        this.citiesLogger.info('Syncing cities from GDS provider...');
        const gdsCities = await this.gdsAdapter.getCities();
        if (!Array.isArray(gdsCities) || gdsCities.length === 0) {
            return 0;
        }
        let count = 0;
        try {
            const prisma = (0, database_1.getPrismaClient)();
            const synced = new Set();
            for (const item of gdsCities) {
                if (!item.CityId || !item.CityName || synced.has(item.CityId))
                    continue;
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
        }
        catch (err) {
            this.citiesLogger.warn({ err: err.message }, 'syncCities database upsert failed');
        }
        this.cityCache = undefined;
        // Invalidate cache
        try {
            const redis = (0, redis_1.getRedisClient)();
            await redis.del(`${constants_1.RedisPrefix.CACHE_CITIES}gds:v2`);
        }
        catch {
            // Ignore
        }
        this.citiesLogger.info({ count }, 'Successfully synced cities from GDS');
        return count;
    }
}
exports.CitiesService = CitiesService;
//# sourceMappingURL=cities.service.js.map