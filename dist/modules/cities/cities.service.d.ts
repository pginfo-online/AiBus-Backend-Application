import { type CityResult } from './cityIndex';
export declare class CitiesService {
    private static instance;
    private cityCache?;
    private loadingCities?;
    private gdsAdapter;
    private citiesLogger;
    private constructor();
    static getInstance(): CitiesService;
    private loadCities;
    getCities(query?: string, limit?: number, popular?: boolean): Promise<CityResult[]>;
    getCityPair(from: number, to: number): Promise<readonly [CityResult | undefined, CityResult | undefined]>;
    syncCities(): Promise<number>;
}
//# sourceMappingURL=cities.service.d.ts.map