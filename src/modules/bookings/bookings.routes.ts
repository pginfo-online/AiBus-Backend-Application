import { z } from 'zod';
import { Router } from 'express';
import { BookingsController } from './bookings.controller';
import { validate, optionalAuth, authenticate, idempotencyMiddleware } from '../../app/middleware';
import { createBookingSchema, createCheckoutSessionSchema } from './bookings.validation';

const bookingsRouter = Router();
const controller = new BookingsController();

// Create booking — allows both guest and authenticated users
bookingsRouter.post('/', optionalAuth, idempotencyMiddleware(), validate({ body: createBookingSchema }), controller.createBooking);

// Consolidated checkout session (booking + payment intent in one atomic call)
bookingsRouter.post('/checkout-session', optionalAuth, idempotencyMiddleware(24, { replayBody: false }), validate({ body: createCheckoutSessionSchema }), controller.createCheckoutSession);

// Get current user's bookings (authenticated)
bookingsRouter.get(
  '/my-bookings',
  authenticate,
  validate({
    query: z.object({
      limit: z.coerce.number().int().min(1).max(100).optional(),
      cursor: z.string().uuid().optional(),
      filter: z.enum(['UPCOMING', 'PAST_TRIPS', 'COMPLETED', 'CANCELLED', 'FAILED']).optional(),
      q: z.string().trim().max(80).optional(),
    }),
  }),
  controller.getUserBookings,
);

// Self-service booking lookup by Booking Number / Ticket No / PNR + Phone or Email
bookingsRouter.post('/lookup', validate({ body: z.object({ identifier: z.string().trim().min(3).max(80), contact: z.string().trim().min(5).max(254) }) }), controller.lookupBooking);

// Check booking status against Hold ID or Booking ID (Mantis GDS /ota/bookingstatusv2)
bookingsRouter.post('/status', optionalAuth, controller.checkBookingStatus);
bookingsRouter.get('/status/:holdId', optionalAuth, controller.checkBookingStatus);
bookingsRouter.get('/:id/status', optionalAuth, controller.checkBookingStatus);

// Get single booking by ID
bookingsRouter.get('/:id/events', optionalAuth, controller.streamBookingEvents);
bookingsRouter.get('/:id', optionalAuth, controller.getBooking);

export { bookingsRouter };
export default bookingsRouter;
