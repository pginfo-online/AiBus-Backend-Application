import { HoldSeatsInput } from './holds.validation';
export declare class HoldsService {
    private static instance;
    private gdsAdapter;
    private holdsLogger;
    private constructor();
    static getInstance(): HoldsService;
    holdSeats(input: HoldSeatsInput, userId?: string): Promise<{
        id: string;
        holdId: string;
        providerHoldId: string;
        expiresAt: Date;
        ttlSeconds: number;
        totalFare: any;
        seats?: undefined;
    } | {
        id: string;
        holdId: string;
        providerHoldId: string;
        expiresAt: Date;
        ttlSeconds: number;
        totalFare: number;
        seats: {
            seatNo: string;
            seatTypeId: number;
            fare: number;
            baseFare: number;
            serviceTax: number;
            gender: "M" | "F";
            age: number;
            name: string;
            isAcSeat: boolean;
        }[];
    }>;
    getHold(holdId: string, userId?: string): Promise<{
        userId: string | null;
        status: import("@prisma/client").$Enums.HoldStatus;
        expiresAt: Date;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        providerName: string;
        providerHoldId: string;
        fromCityId: number;
        toCityId: number;
        journeyDate: string;
        busId: number;
        passengerContext: import("@prisma/client/runtime/library").JsonValue | null;
        bookingId: string | null;
        seats: import("@prisma/client/runtime/library").JsonValue;
        releasedAt: Date | null;
    }>;
    checkHoldStatus(holdId: string, userId?: string): Promise<import("../../providers/types").GdsBookingStatusResponse>;
}
//# sourceMappingURL=holds.service.d.ts.map