import { z } from 'zod';
export declare const listBookingsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    limit: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    search: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        BOOKING_FAILED: "BOOKING_FAILED";
        BOOKING_UNKNOWN: "BOOKING_UNKNOWN";
        PAYMENT_FAILED: "PAYMENT_FAILED";
        PAYMENT_PENDING: "PAYMENT_PENDING";
        CANCELLATION_FAILED: "CANCELLATION_FAILED";
        INITIATED: "INITIATED";
        HOLD_REQUESTED: "HOLD_REQUESTED";
        HELD: "HELD";
        PAYMENT_SUCCESS: "PAYMENT_SUCCESS";
        BOOKING_REQUESTED: "BOOKING_REQUESTED";
        CONFIRMED: "CONFIRMED";
        CANCELLATION_REQUESTED: "CANCELLATION_REQUESTED";
        CANCELLED: "CANCELLED";
        REFUND_PENDING: "REFUND_PENDING";
        REFUNDED: "REFUNDED";
        HOLD_FAILED: "HOLD_FAILED";
        HOLD_EXPIRED: "HOLD_EXPIRED";
    }>>;
    userType: z.ZodOptional<z.ZodEnum<{
        CUSTOMER: "CUSTOMER";
        AGENT: "AGENT";
    }>>;
    agentId: z.ZodOptional<z.ZodString>;
    providerName: z.ZodOptional<z.ZodString>;
    operatorName: z.ZodOptional<z.ZodString>;
    fromCityName: z.ZodOptional<z.ZodString>;
    toCityName: z.ZodOptional<z.ZodString>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    journeyStartDate: z.ZodOptional<z.ZodString>;
    journeyEndDate: z.ZodOptional<z.ZodString>;
    minAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    maxAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    sortBy: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        status: "status";
        createdAt: "createdAt";
        journeyDate: "journeyDate";
        totalFare: "totalFare";
    }>>>;
    sortOrder: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>>>;
}, z.core.$strict>;
export declare const bookingStatsQuerySchema: z.ZodObject<{
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    userType: z.ZodOptional<z.ZodEnum<{
        CUSTOMER: "CUSTOMER";
        AGENT: "AGENT";
    }>>;
}, z.core.$strict>;
export declare const bookingIdParamsSchema: z.ZodObject<{
    id: z.ZodString;
}, z.core.$strip>;
export declare const updateBookingStatusBodySchema: z.ZodObject<{
    status: z.ZodEnum<{
        BOOKING_UNKNOWN: "BOOKING_UNKNOWN";
        HOLD_FAILED: "HOLD_FAILED";
    }>;
    reason: z.ZodString;
}, z.core.$strict>;
export declare const adminCancelBookingBodySchema: z.ZodObject<{
    reason: z.ZodString;
    initiateRefund: z.ZodDefault<z.ZodOptional<z.ZodBoolean>>;
}, z.core.$strict>;
export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
export type BookingStatsQuery = z.infer<typeof bookingStatsQuerySchema>;
export type UpdateBookingStatusBody = z.infer<typeof updateBookingStatusBodySchema>;
export type AdminCancelBookingBody = z.infer<typeof adminCancelBookingBodySchema>;
//# sourceMappingURL=booking-management.validation.d.ts.map