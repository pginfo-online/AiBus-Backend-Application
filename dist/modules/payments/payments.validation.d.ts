import { z } from 'zod';
export declare const createPaymentIntentSchema: z.ZodObject<{
    bookingId: z.ZodString;
    gateway: z.ZodDefault<z.ZodEnum<{
        CASHFREE: "CASHFREE";
        AUTO: "AUTO";
    }>>;
    redirectUrl: z.ZodOptional<z.ZodString>;
    paymentMode: z.ZodOptional<z.ZodEnum<{
        UPI: "UPI";
        CARD: "CARD";
        NETBANKING: "NETBANKING";
        WALLET: "WALLET";
        PAY_LATER: "PAY_LATER";
        EMI: "EMI";
        ALL: "ALL";
    }>>;
}, z.core.$strip>;
export declare const paymentOptionsQuerySchema: z.ZodObject<{
    amount: z.ZodOptional<z.ZodCoercedNumber<unknown>>;
    bookingId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const verifyPaymentSchema: z.ZodObject<{
    bookingId: z.ZodString;
    merchantTxnId: z.ZodString;
    gatewayOrderId: z.ZodOptional<z.ZodString>;
    gatewayPaymentId: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export declare const createDynamicQrSchema: z.ZodObject<{
    kind: z.ZodDefault<z.ZodEnum<{
        wallet: "wallet";
        booking: "booking";
    }>>;
    bookingId: z.ZodOptional<z.ZodString>;
    merchantTxnId: z.ZodOptional<z.ZodString>;
    gatewayOrderId: z.ZodOptional<z.ZodString>;
    useTerminal: z.ZodOptional<z.ZodBoolean>;
    clientDevice: z.ZodOptional<z.ZodEnum<{
        mobile: "mobile";
        desktop: "desktop";
    }>>;
    clientOs: z.ZodOptional<z.ZodString>;
    clientBrowser: z.ZodOptional<z.ZodString>;
    redirectUrl: z.ZodOptional<z.ZodString>;
}, z.core.$strip>;
export type CreatePaymentIntentInput = z.infer<typeof createPaymentIntentSchema>;
export type PaymentOptionsQueryInput = z.infer<typeof paymentOptionsQuerySchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type CreateDynamicQrInput = z.infer<typeof createDynamicQrSchema>;
//# sourceMappingURL=payments.validation.d.ts.map