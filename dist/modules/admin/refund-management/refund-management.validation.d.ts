import { z } from 'zod';
export declare const listRefundsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    limit: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    search: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        PENDING: "PENDING";
        PROCESSING: "PROCESSING";
        FAILED: "FAILED";
        COMPLETED: "COMPLETED";
        REVERSED: "REVERSED";
    }>>;
    destination: z.ZodOptional<z.ZodEnum<{
        WALLET: "WALLET";
        ORIGINAL_PAYMENT_METHOD: "ORIGINAL_PAYMENT_METHOD";
    }>>;
    minAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    maxAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    dateField: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        createdAt: "createdAt";
        completedAt: "completedAt";
    }>>>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    sortBy: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        status: "status";
        amount: "amount";
        createdAt: "createdAt";
        completedAt: "completedAt";
    }>>>;
    sortOrder: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>>>;
}, z.core.$strict>;
export declare const refundStatsQuerySchema: z.ZodObject<{
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    destination: z.ZodOptional<z.ZodEnum<{
        WALLET: "WALLET";
        ORIGINAL_PAYMENT_METHOD: "ORIGINAL_PAYMENT_METHOD";
    }>>;
}, z.core.$strict>;
export declare const refundLookupQuerySchema: z.ZodObject<{
    query: z.ZodString;
}, z.core.$strict>;
export declare const refundIdParamsSchema: z.ZodObject<{
    id: z.ZodString;
}, z.core.$strip>;
export declare const processRefundBodySchema: z.ZodObject<{
    mode: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        GATEWAY: "GATEWAY";
        MANUAL_SETTLEMENT: "MANUAL_SETTLEMENT";
    }>>>;
    utrNumber: z.ZodOptional<z.ZodString>;
    notes: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare const manualRefundBodySchema: z.ZodObject<{
    bookingId: z.ZodString;
    paymentId: z.ZodOptional<z.ZodString>;
    amount: z.ZodCoercedNumber<unknown>;
    destination: z.ZodEnum<{
        WALLET: "WALLET";
        ORIGINAL_PAYMENT_METHOD: "ORIGINAL_PAYMENT_METHOD";
    }>;
    settlementMode: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        GATEWAY: "GATEWAY";
        MANUAL_SETTLEMENT: "MANUAL_SETTLEMENT";
    }>>>;
    utrNumber: z.ZodOptional<z.ZodString>;
    reason: z.ZodString;
    notes: z.ZodOptional<z.ZodString>;
    idempotencyKey: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare const reverseRefundBodySchema: z.ZodObject<{
    reason: z.ZodString;
}, z.core.$strict>;
export type ListRefundsQuery = z.infer<typeof listRefundsQuerySchema>;
export type RefundStatsQuery = z.infer<typeof refundStatsQuerySchema>;
export type ProcessRefundBody = z.infer<typeof processRefundBodySchema>;
export type ManualRefundBody = z.infer<typeof manualRefundBodySchema>;
export type ReverseRefundBody = z.infer<typeof reverseRefundBodySchema>;
//# sourceMappingURL=refund-management.validation.d.ts.map