"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SearchService = void 0;
const crypto_1 = __importDefault(require("crypto"));
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const cities_service_1 = require("../cities/cities.service");
const seats_service_1 = require("../seats/seats.service");
const redis_1 = require("../../infrastructure/redis");
const constants_1 = require("../../shared/constants");
const logger_1 = require("../../infrastructure/logger");
const gdsChartResponse_1 = require("../../providers/gds/gdsChartResponse");
const dateTime_1 = require("../../shared/utils/dateTime");
class SearchService {
    static instance;
    gdsAdapter;
    searchLogger = logger_1.logger.child({ module: 'search-service' });
    inflightSearches = new Map();
    constructor() {
        this.gdsAdapter = gdsAdapter_1.GdsAdapter.getInstance();
    }
    static getInstance() {
        if (!SearchService.instance) {
            SearchService.instance = new SearchService();
        }
        return SearchService.instance;
    }
    async resolveCityNames(fromCityId, toCityId) {
        const commonCityMap = {
            4292: 'Bengaluru',
            4562: 'Chennai',
            6772: 'Pune',
            4492: 'Pune',
            19: 'Pune',
            4300: 'Mumbai',
            18: 'Mumbai',
            4120: 'Hyderabad',
            23: 'Hyderabad',
            1: 'Delhi',
            2: 'Jaipur',
            3: 'Agra',
            4: 'Dehradun',
            5: 'Chandigarh',
            6: 'Manali',
            7: 'Shimla',
            8: 'Haridwar',
            9: 'Rishikesh',
            10: 'Lucknow',
            11: 'Varanasi',
            12: 'Kanpur',
            13: 'Prayagraj',
            14: 'Ahmedabad',
            15: 'Surat',
            16: 'Vadodara',
            17: 'Rajkot',
            20: 'Nagpur',
            21: 'Nashik',
            22: 'Goa',
            24: 'Vijayawada',
            25: 'Visakhapatnam',
            26: 'Kochi',
            27: 'Trivandrum',
            28: 'Coimbatore',
            29: 'Madurai',
            30: 'Mysuru',
            31: 'Tirupati',
            32: 'Mangalore',
        };
        let fromCityName = commonCityMap[Number(fromCityId)] || 'Origin';
        let toCityName = commonCityMap[Number(toCityId)] || 'Destination';
        try {
            const cities = await cities_service_1.CitiesService.getInstance().getCities();
            const fromMatch = cities.find((c) => Number(c.CityId || c.providerCityId) === Number(fromCityId));
            if (fromMatch)
                fromCityName = fromMatch.name || fromMatch.City;
            const toMatch = cities.find((c) => Number(c.CityId || c.providerCityId) === Number(toCityId));
            if (toMatch)
                toCityName = toMatch.name || toMatch.City;
        }
        catch (err) {
            this.searchLogger.warn({ err: err.message }, 'Failed to resolve city names from CitiesService, using fallback');
        }
        return { fromCityName, toCityName };
    }
    /**
     * Enriches bus search results with authoritative BaseFare, ServiceTax (total_fare - base_fare),
     * and TotalFare from the 3rd-party Chart API (/ota/Chart -> SeatsStatus.Fares).
     */
    async enrichBusesFromChart(buses, fromCityId, toCityId, journeyDate) {
        if (!buses.length)
            return buses;
        const seatsService = seats_service_1.SeatsService.getInstance();
        const enriched = [...buses];
        const batchSize = 5;
        for (let i = 0; i < buses.length; i += batchSize) {
            const batch = buses.slice(i, i + batchSize);
            const settled = await Promise.allSettled(batch.map((bus) => seatsService.getSeatChart(bus.RouteBusId, {
                fromCityId,
                toCityId,
                journeyDate,
            })));
            settled.forEach((result, offset) => {
                const idx = i + offset;
                const bus = buses[idx];
                if (result.status !== 'fulfilled' || !result.value)
                    return;
                const chart = result.value;
                const chartFare = (0, gdsChartResponse_1.computeStartingFareFromChartLayout)(chart.Layout || []);
                enriched[idx] = {
                    ...bus,
                    ...(chartFare
                        ? {
                            BaseFare: chartFare.baseFare,
                            ServiceTax: chartFare.serviceTax,
                            TotalFare: chartFare.totalFare,
                            FareSource: 'CHART',
                        }
                        : {}),
                    UniqFares: chart.UniqFares ?? bus.UniqFares,
                    MaxAllowedSeats: chart.MaxAllowedSeats ?? 6,
                    AvailableSeats: Number.isFinite(chart.AvailableSeats) ? chart.AvailableSeats : bus.AvailableSeats,
                    TotalSeats: Number.isFinite(chart.TotalSeats) && chart.TotalSeats > 0 ? chart.TotalSeats : bus.TotalSeats,
                    SuretyScore: chart.SuretyScore ?? bus.SuretyScore,
                    NonRefundable: chart.NonRefundable ?? bus.NonRefundable,
                    BoardingPoints: chart.BoardingPoints?.length ? chart.BoardingPoints : bus.BoardingPoints,
                    DroppingPoints: chart.DroppingPoints?.length ? chart.DroppingPoints : bus.DroppingPoints,
                    CancellationPolicy: chart.CancellationPolicy?.length ? chart.CancellationPolicy : bus.CancellationPolicy,
                };
            });
        }
        return enriched;
    }
    async searchBuses(query) {
        const rawCacheKey = `v3:${query.fromCityId}:${query.toCityId}:${query.journeyDate}`;
        const hash = crypto_1.default.createHash('md5').update(rawCacheKey).digest('hex');
        const cacheKey = `${constants_1.RedisPrefix.CACHE_SEARCH}gds:${hash}`;
        let buses = [];
        let cacheHit = false;
        // 1. Try cache
        try {
            const redis = (0, redis_1.getRedisClient)();
            const cached = await redis.get(cacheKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed)) {
                    buses = parsed;
                    cacheHit = true;
                }
                else {
                    this.searchLogger.warn({ cacheKey }, 'Invalid bus search cache value; refreshing from provider');
                }
            }
        }
        catch (err) {
            this.searchLogger.warn({ err }, 'Redis error reading bus search cache');
        }
        // 2. Fetch from upstream GDS provider if cache miss (with request coalescing)
        if (!cacheHit) {
            let inflight = this.inflightSearches.get(cacheKey);
            if (!inflight) {
                inflight = (async () => {
                    const rawBuses = await this.gdsAdapter.searchBuses({
                        fromCityId: query.fromCityId,
                        toCityId: query.toCityId,
                        journeyDate: query.journeyDate,
                    });
                    const chartEnriched = await this.enrichBusesFromChart(rawBuses, query.fromCityId, query.toCityId, query.journeyDate);
                    try {
                        const redis = (0, redis_1.getRedisClient)();
                        await redis.set(cacheKey, JSON.stringify(chartEnriched), 'EX', 120);
                    }
                    catch (cacheErr) {
                        this.searchLogger.warn({ cacheErr }, 'Failed to cache bus search in Redis');
                    }
                    return chartEnriched;
                })().finally(() => {
                    this.inflightSearches.delete(cacheKey);
                });
                this.inflightSearches.set(cacheKey, inflight);
            }
            buses = await inflight;
        }
        // 3. Apply filters
        let filtered = [...buses];
        if (query.isAC !== undefined) {
            filtered = filtered.filter((b) => b.IsAC === query.isAC);
        }
        if (query.isSleeper !== undefined) {
            filtered = filtered.filter((b) => b.IsSleeper === query.isSleeper);
        }
        if (query.operator) {
            const op = query.operator.toLowerCase();
            filtered = filtered.filter((b) => b.CompanyName.toLowerCase().includes(op));
        }
        if (query.minFare !== undefined) {
            filtered = filtered.filter((b) => b.TotalFare >= query.minFare);
        }
        if (query.maxFare !== undefined) {
            filtered = filtered.filter((b) => b.TotalFare <= query.maxFare);
        }
        // 4. Apply sorting
        if (query.sortBy) {
            switch (query.sortBy) {
                case 'fare_asc':
                    filtered.sort((a, b) => a.TotalFare - b.TotalFare);
                    break;
                case 'fare_desc':
                    filtered.sort((a, b) => b.TotalFare - a.TotalFare);
                    break;
                case 'departure_asc':
                    filtered.sort((a, b) => a.DepartureTime.localeCompare(b.DepartureTime));
                    break;
                case 'departure_desc':
                    filtered.sort((a, b) => b.DepartureTime.localeCompare(a.DepartureTime));
                    break;
                case 'duration_asc': {
                    const toMinutes = (bus) => {
                        const label = (0, dateTime_1.computeDurationLabel)(bus.DepartureTime, bus.ArrivalTime, bus.Duration) || '';
                        const match = label.match(/(\d+)\s*h(?:\s*(\d+)\s*m)?/i);
                        if (match)
                            return Number(match[1]) * 60 + Number(match[2] || 0);
                        return Number.MAX_SAFE_INTEGER;
                    };
                    filtered.sort((a, b) => toMinutes(a) - toMinutes(b));
                    break;
                }
            }
        }
        const { fromCityName, toCityName } = await this.resolveCityNames(query.fromCityId, query.toCityId);
        const enrichedResults = filtered.map((b) => {
            const baseFare = Number(b.BaseFare ?? b.TotalFare ?? 0);
            const totalFare = Number(b.TotalFare ?? b.BaseFare ?? 0);
            const serviceTax = Math.round(Math.max(0, b.ServiceTax ?? totalFare - baseFare) * 100) / 100;
            const bookingValidTill = b.BookingValidTill;
            return {
                ...b,
                BaseFare: baseFare,
                TotalFare: totalFare,
                ServiceTax: serviceTax,
                Duration: (0, dateTime_1.computeDurationLabel)(b.DepartureTime, b.ArrivalTime, b.Duration),
                BookingValidTill: bookingValidTill,
                IsBookingOpen: bookingValidTill ? !(0, dateTime_1.isShowTillExpired)(bookingValidTill) : true,
                price: totalFare,
                fare: totalFare,
                FromCityId: query.fromCityId,
                ToCityId: query.toCityId,
                FromCityName: fromCityName,
                ToCityName: toCityName,
                FromName: fromCityName,
                ToName: toCityName,
                from: fromCityName,
                to: toCityName,
            };
        });
        return {
            fromCityId: query.fromCityId,
            toCityId: query.toCityId,
            fromCityName,
            toCityName,
            from: fromCityName,
            to: toCityName,
            results: enrichedResults,
            total: enrichedResults.length,
        };
    }
    async searchSingleBus(query) {
        const rawCacheKey = `v3:single:${query.busId}:${query.fromCityId}:${query.toCityId}:${query.journeyDate}`;
        const hash = crypto_1.default.createHash('md5').update(rawCacheKey).digest('hex');
        const cacheKey = `${constants_1.RedisPrefix.CACHE_SEARCH}gds:${hash}`;
        let buses = [];
        // 1. Try cache
        try {
            const redis = (0, redis_1.getRedisClient)();
            const cached = await redis.get(cacheKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    buses = parsed;
                }
            }
        }
        catch (err) {
            this.searchLogger.warn({ err }, 'Redis error reading single bus search cache');
        }
        // 2. Fetch from upstream GDS provider if cache miss
        if (buses.length === 0) {
            try {
                const rawBuses = await this.gdsAdapter.searchBus({
                    busId: query.busId,
                    fromCityId: query.fromCityId,
                    toCityId: query.toCityId,
                    journeyDate: query.journeyDate,
                });
                buses = await this.enrichBusesFromChart(rawBuses, query.fromCityId, query.toCityId, query.journeyDate);
                if (Array.isArray(buses) && buses.length > 0) {
                    try {
                        const redis = (0, redis_1.getRedisClient)();
                        await redis.set(cacheKey, JSON.stringify(buses), 'EX', 120);
                    }
                    catch (cacheErr) {
                        this.searchLogger.warn({ cacheErr }, 'Failed to cache single bus search in Redis');
                    }
                }
            }
            catch (err) {
                this.searchLogger.warn({ err: err.message, query }, 'GDS SearchBus failed, trying full search fallback');
                const fullSearch = await this.searchBuses({
                    fromCityId: query.fromCityId,
                    toCityId: query.toCityId,
                    journeyDate: query.journeyDate,
                });
                const match = fullSearch.results.find((b) => b.RouteBusId === query.busId || String(b.TripId) === String(query.busId));
                if (match) {
                    buses = [match];
                }
            }
        }
        const { fromCityName, toCityName } = await this.resolveCityNames(query.fromCityId, query.toCityId);
        const enrichedBuses = buses.map((b) => {
            const baseFare = Number(b.BaseFare ?? b.TotalFare ?? 0);
            const totalFare = Number(b.TotalFare ?? b.BaseFare ?? 0);
            const serviceTax = Math.round(Math.max(0, b.ServiceTax ?? totalFare - baseFare) * 100) / 100;
            const bookingValidTill = b.BookingValidTill;
            return {
                ...b,
                BaseFare: baseFare,
                TotalFare: totalFare,
                ServiceTax: serviceTax,
                Duration: (0, dateTime_1.computeDurationLabel)(b.DepartureTime, b.ArrivalTime, b.Duration),
                BookingValidTill: bookingValidTill,
                IsBookingOpen: bookingValidTill ? !(0, dateTime_1.isShowTillExpired)(bookingValidTill) : true,
                price: totalFare,
                fare: totalFare,
                FromCityId: query.fromCityId,
                ToCityId: query.toCityId,
                FromCityName: fromCityName,
                ToCityName: toCityName,
                FromName: fromCityName,
                ToName: toCityName,
                from: fromCityName,
                to: toCityName,
            };
        });
        return {
            fromCityId: query.fromCityId,
            toCityId: query.toCityId,
            fromCityName,
            toCityName,
            from: fromCityName,
            to: toCityName,
            results: enrichedBuses,
            total: enrichedBuses.length,
        };
    }
}
exports.SearchService = SearchService;
//# sourceMappingURL=search.service.js.map