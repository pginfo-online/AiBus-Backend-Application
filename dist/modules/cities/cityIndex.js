"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CityIndex = void 0;
const POPULAR_KEYS = [
    'hyderabad',
    'bengaluru',
    'bangalore',
    'chennai',
    'madras',
    'goa',
    'vijayawada',
    'nellore',
    'pune',
    'mumbai',
    'bombay',
    'delhi',
    'latur',
    'coimbatore',
    'visakhapatnam',
    'ahmedabad',
    'jaipur',
    'indore',
    'nagpur',
];
// Normalize the catalog once per refresh. An alias may share an ID with another
// city name, so deduplicate only after choosing the strongest match.
class CityIndex {
    cities;
    entries;
    popular;
    constructor(cities) {
        this.cities = cities;
        this.entries = cities.map(city => ({
            city,
            name: (city.name || city.City || '').trim().toLowerCase(),
            state: (city.State || '').trim().toLowerCase(),
        }));
        const byName = new Map(this.entries.map(({ name, city }) => [name, city]));
        const ranked = new Map();
        for (const key of POPULAR_KEYS) {
            const city = byName.get(key);
            if (city && !ranked.has(city.CityId))
                ranked.set(city.CityId, city);
        }
        this.popular = [...ranked.values()];
    }
    search(query, limit, popular) {
        const q = query?.trim().toLowerCase();
        if (popular)
            return this.popular.slice(0, limit);
        if (!q && !limit)
            return this.cities;
        if (!q && limit && this.popular.length >= limit)
            return this.popular.slice(0, limit);
        if (!q)
            return this.unique([this.popular, this.cities], limit);
        const groups = [[], [], [], []];
        for (const { city, name, state } of this.entries) {
            if (name === q)
                groups[0].push(city);
            else if (name.startsWith(q))
                groups[1].push(city);
            else if (name.includes(q))
                groups[2].push(city);
            else if (state.includes(q))
                groups[3].push(city);
        }
        return this.unique(groups, limit);
    }
    unique(groups, limit) {
        const ranked = new Map();
        for (const group of groups) {
            for (const city of group) {
                if (!ranked.has(city.CityId))
                    ranked.set(city.CityId, city);
                if (limit && ranked.size >= limit)
                    return [...ranked.values()];
            }
        }
        return [...ranked.values()];
    }
}
exports.CityIndex = CityIndex;
//# sourceMappingURL=cityIndex.js.map