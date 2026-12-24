import { z } from 'zod';
export declare const listPaymentsQuerySchema: z.ZodObject<{
    page: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    limit: z.ZodDefault<z.ZodOptional<z.ZodCoercedNumber<unknown>>>;
    search: z.ZodOptional<z.ZodString>;
    status: z.ZodOptional<z.ZodEnum<{
        REFUNDED: "REFUNDED";
        PENDING: "PENDING";
        PROCESSING: "PROCESSING";
        SUCCESS: "SUCCESS";
        FAILED: "FAILED";
        PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED";
        TIMED_OUT: "TIMED_OUT";
    }>>;
    gateway: z.ZodOptional<z.ZodString>;
    paymentMethod: z.ZodOptional<z.ZodString>;
    userType: z.ZodOptional<z.ZodEnum<{
        CUSTOMER: "CUSTOMER";
        AGENT: "AGENT";
    }>>;
    webhookVerified: z.ZodPipe<z.ZodOptional<z.ZodEnum<{
        true: "true";
        false: "false";
    }>>, z.ZodTransform<boolean | undefined, "true" | "false" | undefined>>;
    minAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    maxAmount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    sortBy: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        status: "status";
        createdAt: "createdAt";
        amount: "amount";
    }>>>;
    sortOrder: z.ZodDefault<z.ZodOptional<z.ZodEnum<{
        asc: "asc";
        desc: "desc";
    }>>>;
}, z.core.$strict>;
export declare const paymentStatsQuerySchema: z.ZodObject<{
    startDate: z.ZodOptional<z.ZodString>;
    endDate: z.ZodOptional<z.ZodString>;
    gateway: z.ZodOptional<z.ZodString>;
}, z.core.$strict>;
export declare const paymentIdParamsSchema: z.ZodObject<{
    id: z.ZodString;
}, z.core.$strip>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type PaymentStatsQuery = z.infer<typeof paymentStatsQuerySchema>;
//# sourceMappingURL=payment-management.validation.d.ts.map