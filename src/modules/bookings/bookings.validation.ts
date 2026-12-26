import { z } from 'zod';
import { passengerHoldSchema } from '../holds/holds.validation';

export const createBookingSchema = z.object({
  holdId: z.string().optional().nullable(),
  fromCityId: z.coerce.number().int().nonnegative(),
  toCityId: z.coerce.number().int().nonnegative(),
  fromCityName: z.string().min(1),
  toCityName: z.string().min(1),
  journeyDate: z
    .string()
    .min(1)
    .transform((val) => (val.includes('T') ? val.split('T')[0] : val))
    .refine((val) => /^\d{4}-\d{2}-\d{2}$/.test(val), 'journeyDate must be YYYY-MM-DD'),
  busId: z.coerce.number().int().nonnegative(),
  tripId: z.coerce.string().min(1),
  pickupCode: z.coerce.string().min(1),
  pickupLocation: z.string().min(1),
  pickupTime: z.string(),
  dropoffCode: z.coerce.string().min(1),
  dropoffLocation: z.string().min(1),
  dropoffTime: z.string(),
  operatorName: z.string().min(1),
  busType: z.string().min(1),
  totalFare: z.coerce.number().nonnegative(),
  baseFare: z.coerce.number().nonnegative(),
  serviceTax: z.coerce.number().nonnegative().default(0),
  contactName: z.string().trim().min(1).max(100),
  contactEmail: z.string().email(),
  contactPhone: z.string().regex(/^\+?[1-9]\d{7,14}$/),
  passengers: z.array(passengerHoldSchema).min(1).max(6),
  cancellationPolicy: z.any().optional(),
  pickupSnapshot: z.any().optional(),
  dropoffSnapshot: z.any().optional(),
  expectedPayable: z.number().finite().nonnegative().optional(),
  couponCode: z.string().trim().optional().nullable(),
  useWallet: z.boolean().optional().default(false),
});

export const createCheckoutSessionSchema = createBookingSchema.extend({
  gateway: z.enum(['CASHFREE', 'AUTO']).default('CASHFREE').optional(),
  paymentMode: z.enum(['UPI','CARD','NETBANKING','WALLET','PAY_LATER','EMI','ALL']).optional(),
  redirectUrl: z.string().optional(),
});

export const cancelBookingSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
    refundToWallet: z.boolean().optional(),
  })
  .passthrough()
  .superRefine((data: Record<string, unknown>, ctx) => {
    for (const key of ['seatNos', 'SeatNos', 'seats']) {
      const val = data[key];
      if (
        val !== undefined &&
        val !== null &&
        (!Array.isArray(val) || val.length > 0) &&
        String(val).trim() !== ''
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: 'Partial seat cancellation is not supported. Only full-ticket cancellation is allowed.',
        });
      }
    }
  });

export const bulkCancelSchema = z.object({
  items: z
    .array(
      z.object({
        bookingId: z.string().trim().min(1),
      })
    )
    .min(1, 'Select at least one booking to cancel')
    .max(20, 'Maximum 20 bookings can be cancelled in one bulk request'),
  reason: z.string().trim().max(500).optional(),
  refundToWallet: z.boolean().optional().default(false),
});

export const bookingStatusSchema = z.object({
  holdId: z.coerce.string().min(1).optional(),
  HoldId: z.coerce.string().min(1).optional(),
  bookingId: z.coerce.string().min(1).optional(),
  bookingNumber: z.coerce.string().min(1).optional(),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionSchema>;
export type CancelBookingInput = z.infer<typeof cancelBookingSchema>;
export type BookingStatusInput = z.infer<typeof bookingStatusSchema>;
