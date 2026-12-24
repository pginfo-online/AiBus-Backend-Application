// ---------------------------------------------------------------------------
// Admin Refund Management — Validation Schemas
// ---------------------------------------------------------------------------

import { z } from 'zod';

export const listRefundsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().optional(),
  status: z.enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED']).optional(),
  destination: z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']).optional(),
  minAmount: z.coerce.number().nonnegative().optional(),
  maxAmount: z.coerce.number().nonnegative().optional(),
  dateField: z.enum(['createdAt', 'completedAt']).optional().default('createdAt'),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.enum(['createdAt', 'completedAt', 'amount', 'status']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
}).strict();

export const refundStatsQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  destination: z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']).optional(),
}).strict();

export const refundLookupQuerySchema = z.object({
  query: z.string().trim().min(2, 'Booking number or UUID is required'),
}).strict();

export const refundIdParamsSchema = z.object({
  id: z.string().uuid('Invalid refund ID'),
});

export const processRefundBodySchema = z.object({
  mode: z.enum(['GATEWAY', 'MANUAL_SETTLEMENT']).optional().default('GATEWAY'),
  utrNumber: z.string().trim().min(3).max(100).optional(),
  notes: z.string().trim().max(500).optional(),
}).strict().refine(
  (data) => data.mode !== 'MANUAL_SETTLEMENT' || Boolean(data.utrNumber && data.utrNumber.length >= 3),
  { message: 'UTR / Bank reference number is required for manual settlement', path: ['utrNumber'] }
);

export const manualRefundBodySchema = z.object({
  bookingId: z.string().uuid('Valid booking ID is required'),
  paymentId: z.string().uuid().optional(),
  amount: z.coerce.number().positive('Refund amount must be greater than zero').max(500000),
  destination: z.enum(['ORIGINAL_PAYMENT_METHOD', 'WALLET']),
  settlementMode: z.enum(['GATEWAY', 'MANUAL_SETTLEMENT']).optional().default('GATEWAY'),
  utrNumber: z.string().trim().min(3).max(100).optional(),
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(500),
  notes: z.string().trim().max(500).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
}).strict().refine(
  (data) =>
    !(
      data.destination === 'ORIGINAL_PAYMENT_METHOD' &&
      data.settlementMode === 'MANUAL_SETTLEMENT' &&
      (!data.utrNumber || data.utrNumber.length < 3)
    ),
  { message: 'UTR reference is required for manual bank settlement', path: ['utrNumber'] }
);

export const reverseRefundBodySchema = z.object({
  reason: z.string().trim().min(5, 'Reversal reason must be at least 5 characters').max(500),
}).strict();

export type ListRefundsQuery = z.infer<typeof listRefundsQuerySchema>;
export type RefundStatsQuery = z.infer<typeof refundStatsQuerySchema>;
export type ProcessRefundBody = z.infer<typeof processRefundBodySchema>;
export type ManualRefundBody = z.infer<typeof manualRefundBodySchema>;
export type ReverseRefundBody = z.infer<typeof reverseRefundBodySchema>;
