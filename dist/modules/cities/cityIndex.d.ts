export type CityResult = {
    id: string;
    providerCityId: number;
    name: string;
    City: string;
    CityId: number;
    State?: string;
};
export declare class CityIndex {
    private readonly cities;
    private readonly entries;
    private readonly popular;
    constructor(cities: CityResult[]);
    search(query?: string, limit?: number, popular?: boolean): CityResult[];
    private unique;
}
//# sourceMappingURL=cityIndex.d.ts.map