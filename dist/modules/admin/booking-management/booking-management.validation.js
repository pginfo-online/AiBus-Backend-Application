"use strict";
// ---------------------------------------------------------------------------
// Admin Booking Management — Validation Schemas
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCancelBookingBodySchema = exports.updateBookingStatusBodySchema = exports.bookingIdParamsSchema = exports.bookingStatsQuerySchema = exports.listBookingsQuerySchema = void 0;
const zod_1 = require("zod");
const BOOKING_STATUS_VALUES = [
    'INITIATED',
    'HOLD_REQUESTED',
    'HELD',
    'HOLD_FAILED',
    'HOLD_EXPIRED',
    'PAYMENT_PENDING',
    'PAYMENT_SUCCESS',
    'PAYMENT_FAILED',
    'BOOKING_REQUESTED',
    'CONFIRMED',
    'BOOKING_UNKNOWN',
    'BOOKING_FAILED',
    'CANCELLATION_REQUESTED',
    'CANCELLED',
    'CANCELLATION_FAILED',
    'REFUND_PENDING',
    'REFUNDED',
];
exports.listBookingsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().positive().optional().default(1),
    limit: zod_1.z.coerce.number().int().positive().max(100).optional().default(20),
    search: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(BOOKING_STATUS_VALUES).optional(),
    userType: zod_1.z.enum(['CUSTOMER', 'AGENT']).optional(),
    agentId: zod_1.z.string().uuid().optional(),
    providerName: zod_1.z.string().trim().optional(),
    operatorName: zod_1.z.string().trim().optional(),
    fromCityName: zod_1.z.string().trim().optional(),
    toCityName: zod_1.z.string().trim().optional(),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    journeyStartDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    journeyEndDate: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    minAmount: zod_1.z.coerce.number().nonnegative().optional(),
    maxAmount: zod_1.z.coerce.number().nonnegative().optional(),
    sortBy: zod_1.z.enum(['createdAt', 'totalFare', 'journeyDate', 'status']).optional().default('createdAt'),
    sortOrder: zod_1.z.enum(['asc', 'desc']).optional().default('desc'),
}).strict();
exports.bookingStatsQuerySchema = zod_1.z.object({
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    userType: zod_1.z.enum(['CUSTOMER', 'AGENT']).optional(),
}).strict();
exports.bookingIdParamsSchema = zod_1.z.object({
    id: zod_1.z.string().uuid('Invalid booking ID'),
});
exports.updateBookingStatusBodySchema = zod_1.z.object({
    status: zod_1.z.enum(['HOLD_FAILED', 'BOOKING_UNKNOWN']),
    reason: zod_1.z.string().min(5, 'Reason must be at least 5 characters').max(500),
}).strict();
exports.adminCancelBookingBodySchema = zod_1.z.object({
    reason: zod_1.z.string().min(5, 'Reason must be at least 5 characters').max(500),
    initiateRefund: zod_1.z.boolean().optional().default(true),
}).strict();
//# sourceMappingURL=booking-management.validation.js.map