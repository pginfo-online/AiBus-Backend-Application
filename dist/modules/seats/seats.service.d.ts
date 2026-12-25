import { GdsChartResponse } from '../../providers/types';
export declare class SeatsService {
    private static instance;
    private gdsAdapter;
    private seatsLogger;
    private inflight;
    private memoryCache;
    private constructor();
    static getInstance(): SeatsService;
    private readMemoryCache;
    private writeMemoryCache;
    getSeatChart(busId: number, params?: {
        fromCityId?: number;
        toCityId?: number;
        journeyDate?: string;
    }): Promise<GdsChartResponse>;
}
//# sourceMappingURL=seats.service.d.ts.map