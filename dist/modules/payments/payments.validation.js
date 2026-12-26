"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDynamicQrSchema = exports.verifyPaymentSchema = exports.paymentOptionsQuerySchema = exports.createPaymentIntentSchema = void 0;
const zod_1 = require("zod");
exports.createPaymentIntentSchema = zod_1.z.object({
    bookingId: zod_1.z.string().uuid('Valid bookingId is required'),
    gateway: zod_1.z.enum(['CASHFREE', 'AUTO']).default('AUTO'),
    redirectUrl: zod_1.z.string().optional(),
    paymentMode: zod_1.z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'PAY_LATER', 'EMI', 'ALL']).optional(),
});
exports.paymentOptionsQuerySchema = zod_1.z.object({
    amount: zod_1.z.coerce.number().positive().max(1_000_000).optional(),
    bookingId: zod_1.z.string().uuid().optional(),
});
exports.verifyPaymentSchema = zod_1.z.object({
    bookingId: zod_1.z.string().uuid(),
    merchantTxnId: zod_1.z.string().min(1).max(80),
    gatewayOrderId: zod_1.z.string().optional(),
    gatewayPaymentId: zod_1.z.string().regex(/^\d{1,32}$/).optional(),
});
exports.createDynamicQrSchema = zod_1.z.object({
    kind: zod_1.z.enum(['booking', 'wallet']).default('booking'),
    bookingId: zod_1.z.string().uuid('Valid bookingId is required').optional(),
    merchantTxnId: zod_1.z.string().min(1).max(80).optional(),
    gatewayOrderId: zod_1.z.string().min(1).max(80).optional(),
    useTerminal: zod_1.z.boolean().optional(),
    clientDevice: zod_1.z.enum(['desktop', 'mobile']).optional(),
    clientOs: zod_1.z.string().trim().min(1).max(40).optional(),
    clientBrowser: zod_1.z.string().trim().min(1).max(40).optional(),
    redirectUrl: zod_1.z.string().optional(),
}).superRefine((val, ctx) => {
    if (val.kind === 'booking' && !val.bookingId) {
        ctx.addIssue({
            code: zod_1.z.ZodIssueCode.custom,
            path: ['bookingId'],
            message: 'bookingId is required for booking QR payments',
        });
    }
    if (val.kind === 'wallet' && !val.merchantTxnId) {
        ctx.addIssue({
            code: zod_1.z.ZodIssueCode.custom,
            path: ['merchantTxnId'],
            message: 'merchantTxnId is required for wallet QR payments',
        });
    }
});
//# sourceMappingURL=payments.validation.js.map