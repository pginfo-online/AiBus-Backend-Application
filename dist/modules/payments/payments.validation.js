"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyPaymentSchema = exports.paymentOptionsQuerySchema = exports.createPaymentIntentSchema = void 0;
const zod_1 = require("zod");
exports.createPaymentIntentSchema = zod_1.z.object({
    bookingId: zod_1.z.string().uuid('Valid bookingId is required'),
    gateway: zod_1.z.enum(['CASHFREE', 'AUTO']).default('AUTO'),
    redirectUrl: zod_1.z.string().optional(),
    paymentMode: zod_1.z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'PAY_LATER', 'EMI', 'ALL']).optional(),
});
exports.paymentOptionsQuerySchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive().max(1_000_000).optional(),
    paymentSessionId: zod_1.z.string().min(8).max(512).optional(),
    bookingId: zod_1.z.string().uuid().optional(),
});
exports.verifyPaymentSchema = zod_1.z.object({
    bookingId: zod_1.z.string().uuid(),
    merchantTxnId: zod_1.z.string().min(1).max(80),
    gatewayOrderId: zod_1.z.string().optional(),
    gatewayPaymentId: zod_1.z.string().regex(/^\d{1,32}$/).optional(),
});
//# sourceMappingURL=payments.validation.js.map