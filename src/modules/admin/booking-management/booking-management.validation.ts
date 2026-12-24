// ---------------------------------------------------------------------------
// Admin Booking Management — Validation Schemas
// ---------------------------------------------------------------------------

import { z } from 'zod';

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
] as const;

export const listBookingsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().optional(),
  status: z.enum(BOOKING_STATUS_VALUES).optional(),
  userType: z.enum(['CUSTOMER', 'AGENT']).optional(),
  agentId: z.string().uuid().optional(),
  providerName: z.string().trim().optional(),
  operatorName: z.string().trim().optional(),
  fromCityName: z.string().trim().optional(),
  toCityName: z.string().trim().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  journeyStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  journeyEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  minAmount: z.coerce.number().nonnegative().optional(),
  maxAmount: z.coerce.number().nonnegative().optional(),
  sortBy: z.enum(['createdAt', 'totalFare', 'journeyDate', 'status']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
}).strict();

export const bookingStatsQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  userType: z.enum(['CUSTOMER', 'AGENT']).optional(),
}).strict();

export const bookingIdParamsSchema = z.object({
  id: z.string().uuid('Invalid booking ID'),
});

export const updateBookingStatusBodySchema = z.object({
  status: z.enum(['HOLD_FAILED', 'BOOKING_UNKNOWN']),
  reason: z.string().min(5, 'Reason must be at least 5 characters').max(500),
}).strict();

export const adminCancelBookingBodySchema = z.object({
  reason: z.string().min(5, 'Reason must be at least 5 characters').max(500),
  initiateRefund: z.boolean().optional().default(true),
}).strict();

export type ListBookingsQuery = z.infer<typeof listBookingsQuerySchema>;
export type BookingStatsQuery = z.infer<typeof bookingStatsQuerySchema>;
export type UpdateBookingStatusBody = z.infer<typeof updateBookingStatusBodySchema>;
export type AdminCancelBookingBody = z.infer<typeof adminCancelBookingBodySchema>;
