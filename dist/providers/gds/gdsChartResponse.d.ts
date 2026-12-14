import { GdsChartResponse, GdsSeatLayoutItem } from '../types';
/**
 * Computes starting BaseFare, ServiceTax, and TotalFare from Chart layout seats.
 * Uses the lowest total_fare among available seats (status 1/2/3), falling back to any positive seat fare.
 */
export declare function computeStartingFareFromChartLayout(layout: GdsSeatLayoutItem[]): {
    baseFare: number;
    serviceTax: number;
    totalFare: number;
} | null;
export declare function parseGdsChartResponse(response: unknown, busId: number): GdsChartResponse;
//# sourceMappingURL=gdsChartResponse.d.ts.map