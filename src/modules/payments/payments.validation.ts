import { z } from 'zod';

export const createPaymentIntentSchema = z.object({
  bookingId: z.string().uuid('Valid bookingId is required'),
  gateway: z.enum(['CASHFREE', 'AUTO']).default('AUTO'),
  redirectUrl: z.string().optional(),
  paymentMode: z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'PAY_LATER', 'EMI', 'ALL']).optional(),
});

export const paymentOptionsQuerySchema = z.object({
  amount: z.coerce.number().positive().max(1_000_000).optional(),
  paymentSessionId: z.string().min(8).max(512).optional(),
  bookingId: z.string().uuid().optional(),
});

export const verifyPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  merchantTxnId: z.string().min(1).max(80),
  gatewayOrderId: z.string().optional(),
  gatewayPaymentId: z.string().regex(/^\d{1,32}$/).optional(),
});

export type CreatePaymentIntentInput = z.infer<typeof createPaymentIntentSchema>;
export type PaymentOptionsQueryInput = z.infer<typeof paymentOptionsQuerySchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
