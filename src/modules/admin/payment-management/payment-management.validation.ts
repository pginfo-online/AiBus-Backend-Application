// ---------------------------------------------------------------------------
// Admin Payment Management — Validation Schemas
// ---------------------------------------------------------------------------

import { z } from 'zod';

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20),
  search: z.string().trim().optional(),
  status: z
    .enum([
      'PENDING',
      'PROCESSING',
      'SUCCESS',
      'FAILED',
      'TIMED_OUT',
      'REFUNDED',
      'PARTIALLY_REFUNDED',
    ])
    .optional(),
  gateway: z.string().trim().optional(),
  paymentMethod: z.string().trim().optional(),
  userType: z.enum(['CUSTOMER', 'AGENT']).optional(),
  webhookVerified: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === 'true')),
  minAmount: z.coerce.number().nonnegative().optional(),
  maxAmount: z.coerce.number().nonnegative().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  sortBy: z.enum(['createdAt', 'amount', 'status']).optional().default('createdAt'),
  sortOrder: z.enum(['asc', 'desc']).optional().default('desc'),
}).strict();

export const paymentStatsQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  gateway: z.string().trim().optional(),
}).strict();

export const paymentIdParamsSchema = z.object({
  id: z.string().uuid('Invalid payment ID'),
});

export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
export type PaymentStatsQuery = z.infer<typeof paymentStatsQuerySchema>;
