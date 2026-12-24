"use strict";
// ---------------------------------------------------------------------------
// Admin Refund Management — Validation Schemas
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.reverseRefundBodySchema = exports.manualRefundBodySchema = exports.processRefundBodySchema = exports.refundIdParamsSchema = exports.refundLookupQuerySchema = exports.refundStatsQuerySchema = exports.listRefundsQuerySchema = void 0;
const zod_1 = require("zod");
exports.listRefundsQuerySchema = zod_1.z.object({
    page: zod_1.z.coerce.number().int().positive().optional().default(1),
    limit: zod_1.z.coerce.number().int().positive().max(100).optional().default(20),
    search: zod_1.z.string().trim().optional(),
    status: zod_1.z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']).optional(),
    destination: zod_1.z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']).optional(),
    minAmount: zod_1.z.coerce.number().nonnegative().optional(),
    maxAmount: zod_1.z.coerce.number().nonnegative().optional(),
    dateField: zod_1.z.enum(['createdAt', 'completedAt']).optional().default('createdAt'),
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    sortBy: zod_1.z.enum(['createdAt', 'completedAt', 'amount', 'status']).optional().default('createdAt'),
    sortOrder: zod_1.z.enum(['asc', 'desc']).optional().default('desc'),
}).strict();
exports.refundStatsQuerySchema = zod_1.z.object({
    startDate: zod_1.z.string().optional(),
    endDate: zod_1.z.string().optional(),
    destination: zod_1.z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']).optional(),
}).strict();
exports.refundLookupQuerySchema = zod_1.z.object({
    query: zod_1.z.string().trim().min(2, 'Booking number or UUID is required'),
}).strict();
exports.refundIdParamsSchema = zod_1.z.object({
    id: zod_1.z.string().uuid('Invalid refund ID'),
});
exports.processRefundBodySchema = zod_1.z.object({
    mode: zod_1.z.enum(['GATEWAY', 'MANUAL_SETTLEMENT']).optional().default('GATEWAY'),
    utrNumber: zod_1.z.string().trim().min(3).max(100).optional(),
    notes: zod_1.z.string().trim().max(500).optional(),
}).strict().refine((data) => data.mode !== 'MANUAL_SETTLEMENT' || Boolean(data.utrNumber && data.utrNumber.length >= 3), { message: 'UTR / Bank reference number is required for manual settlement', path: ['utrNumber'] });
exports.manualRefundBodySchema = zod_1.z.object({
    bookingId: zod_1.z.string().uuid('Valid booking ID is required'),
    paymentId: zod_1.z.string().uuid().optional(),
    amount: zod_1.z.coerce.number().positive('Refund amount must be greater than zero').max(500000),
    destination: zod_1.z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']),
    settlementMode: zod_1.z.enum(['GATEWAY', 'MANUAL_SETTLEMENT']).optional().default('GATEWAY'),
    utrNumber: zod_1.z.string().trim().min(3).max(100).optional(),
    reason: zod_1.z.string().trim().min(5, 'Reason must be at least 5 characters').max(500),
    notes: zod_1.z.string().trim().max(500).optional(),
    idempotencyKey: zod_1.z.string().trim().min(4).max(120).optional(),
}).strict().refine((data) => !(data.destination === 'ORIGINAL_PAYMENT_METHOD' &&
    data.settlementMode === 'MANUAL_SETTLEMENT' &&
    (!data.utrNumber || data.utrNumber.length < 3)), { message: 'UTR reference is required for manual bank settlement', path: ['utrNumber'] });
exports.reverseRefundBodySchema = zod_1.z.object({
    reason: zod_1.z.string().trim().min(5, 'Reversal reason must be at least 5 characters').max(500),
}).strict();
//# sourceMappingURL=refund-management.validation.js.map