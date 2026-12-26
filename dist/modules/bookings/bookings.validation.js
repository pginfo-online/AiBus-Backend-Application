"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bookingStatusSchema = exports.bulkCancelSchema = exports.cancelBookingSchema = exports.createCheckoutSessionSchema = exports.createBookingSchema = void 0;
const zod_1 = require("zod");
const holds_validation_1 = require("../holds/holds.validation");
exports.createBookingSchema = zod_1.z.object({
    holdId: zod_1.z.string().optional().nullable(),
    fromCityId: zod_1.z.coerce.number().int().nonnegative(),
    toCityId: zod_1.z.coerce.number().int().nonnegative(),
    fromCityName: zod_1.z.string().min(1),
    toCityName: zod_1.z.string().min(1),
    journeyDate: zod_1.z
        .string()
        .min(1)
        .transform((val) => (val.includes('T') ? val.split('T')[0] : val))
        .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), 'journeyDate must be YYYY-MM-DD'),
    busId: zod_1.z.coerce.number().int().nonnegative(),
    tripId: zod_1.z.coerce.string().min(1),
    pickupCode: zod_1.z.coerce.string().min(1),
    pickupLocation: zod_1.z.string().min(1),
    pickupTime: zod_1.z.string(),
    dropoffCode: zod_1.z.coerce.string().min(1),
    dropoffLocation: zod_1.z.string().min(1),
    dropoffTime: zod_1.z.string(),
    operatorName: zod_1.z.string().min(1),
    busType: zod_1.z.string().min(1),
    totalFare: zod_1.z.coerce.number().nonnegative(),
    baseFare: zod_1.z.coerce.number().nonnegative(),
    serviceTax: zod_1.z.coerce.number().nonnegative().default(0),
    contactName: zod_1.z.string().trim().min(1).max(100),
    contactEmail: zod_1.z.string().email(),
    contactPhone: zod_1.z.string().regex(/^\+?[1-9]\d{7,14}$/),
    passengers: zod_1.z.array(holds_validation_1.passengerHoldSchema).min(1).max(6),
    cancellationPolicy: zod_1.z.any().optional(),
    pickupSnapshot: zod_1.z.any().optional(),
    dropoffSnapshot: zod_1.z.any().optional(),
    expectedPayable: zod_1.z.number().finite().nonnegative().optional(),
    couponCode: zod_1.z.string().trim().optional().nullable(),
    useWallet: zod_1.z.boolean().optional().default(false),
});
exports.createCheckoutSessionSchema = exports.createBookingSchema.extend({
    gateway: zod_1.z.enum(['CASHFREE', 'AUTO']).default('CASHFREE').optional(),
    paymentMode: zod_1.z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'PAY_LATER', 'EMI', 'ALL']).optional(),
    redirectUrl: zod_1.z.string().optional(),
});
exports.cancelBookingSchema = zod_1.z
    .object({
    reason: zod_1.z.string().trim().max(500).optional(),
    refundToWallet: zod_1.z.boolean().optional(),
})
    .passthrough()
    .superRefine((data, ctx) => {
    for (const key of ['seatNos', 'SeatNos', 'seats']) {
        const val = data[key];
        if (val !== undefined &&
            val !== null &&
            (!Array.isArray(val) || val.length > 0) &&
            String(val).trim() !== '') {
            ctx.addIssue({
                code: zod_1.z.ZodIssueCode.custom,
                path: [key],
                message: 'Partial seat cancellation is not supported. Only full-ticket cancellation is allowed.',
            });
        }
    }
});
exports.bulkCancelSchema = zod_1.z.object({
    items: zod_1.z
        .array(zod_1.z.object({
        bookingId: zod_1.z.string().trim().min(1),
    }))
        .min(1, 'Select at least one booking to cancel')
        .max(20, 'Maximum 20 bookings can be cancelled in one bulk request'),
    reason: zod_1.z.string().trim().max(500).optional(),
    refundToWallet: zod_1.z.boolean().optional().default(false),
});
exports.bookingStatusSchema = zod_1.z.object({
    holdId: zod_1.z.coerce.string().min(1).optional(),
    HoldId: zod_1.z.coerce.string().min(1).optional(),
    bookingId: zod_1.z.coerce.string().min(1).optional(),
    bookingNumber: zod_1.z.coerce.string().min(1).optional(),
});
//# sourceMappingURL=bookings.validation.js.map