import { z } from 'zod';

export const createPaymentIntentSchema = z.object({
  bookingId: z.string().uuid('Valid bookingId is required'),
  gateway: z.enum(['CASHFREE', 'AUTO']).default('AUTO'),
  redirectUrl: z.string().optional(),
  paymentMode: z.enum(['UPI', 'CARD', 'NETBANKING', 'WALLET', 'PAY_LATER', 'EMI', 'ALL']).optional(),
});

export const paymentOptionsQuerySchema = z.object({
  amount: z.coerce.number().positive().max(1_000_000).optional(),
  bookingId: z.string().uuid().optional(),
});

export const verifyPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  merchantTxnId: z.string().min(1).max(80),
  gatewayOrderId: z.string().optional(),
  gatewayPaymentId: z.string().regex(/^\d{1,32}$/).optional(),
});

export const createDynamicQrSchema = z.object({
  kind: z.enum(['booking', 'wallet']).default('booking'),
  bookingId: z.string().uuid('Valid bookingId is required').optional(),
  merchantTxnId: z.string().min(1).max(80).optional(),
  gatewayOrderId: z.string().min(1).max(80).optional(),
  useTerminal: z.boolean().optional(),
  clientDevice: z.enum(['desktop', 'mobile']).optional(),
  clientOs: z.string().trim().min(1).max(40).optional(),
  clientBrowser: z.string().trim().min(1).max(40).optional(),
  redirectUrl: z.string().optional(),
}).superRefine((val, ctx) => {
  if (val.kind === 'booking' && !val.bookingId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['bookingId'],
      message: 'bookingId is required for booking QR payments',
    });
  }
  if (val.kind === 'wallet' && !val.merchantTxnId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['merchantTxnId'],
      message: 'merchantTxnId is required for wallet QR payments',
    });
  }
});

export type CreatePaymentIntentInput = z.infer<typeof createPaymentIntentSchema>;
export type PaymentOptionsQueryInput = z.infer<typeof paymentOptionsQuerySchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type CreateDynamicQrInput = z.infer<typeof createDynamicQrSchema>;
