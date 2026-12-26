"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.bookingsRouter = void 0;
const zod_1 = require("zod");
const express_1 = require("express");
const bookings_controller_1 = require("./bookings.controller");
const middleware_1 = require("../../app/middleware");
const bookings_validation_1 = require("./bookings.validation");
const bookingsRouter = (0, express_1.Router)();
exports.bookingsRouter = bookingsRouter;
const controller = new bookings_controller_1.BookingsController();
// Create booking — allows both guest and authenticated users
bookingsRouter.post('/', middleware_1.optionalAuth, (0, middleware_1.idempotencyMiddleware)(), (0, middleware_1.validate)({ body: bookings_validation_1.createBookingSchema }), controller.createBooking);
// Consolidated checkout session (booking + payment intent in one atomic call)
bookingsRouter.post('/checkout-session', middleware_1.optionalAuth, (0, middleware_1.idempotencyMiddleware)(24, { replayBody: false }), (0, middleware_1.validate)({ body: bookings_validation_1.createCheckoutSessionSchema }), controller.createCheckoutSession);
// Get current user's bookings (authenticated)
bookingsRouter.get('/my-bookings', middleware_1.authenticate, (0, middleware_1.validate)({
    query: zod_1.z.object({
        limit: zod_1.z.coerce.number().int().min(1).max(100).optional(),
        cursor: zod_1.z.string().uuid().optional(),
        filter: zod_1.z.enum(['UPCOMING', 'PAST_TRIPS', 'COMPLETED', 'CANCELLED', 'FAILED']).optional(),
        q: zod_1.z.string().trim().max(80).optional(),
    }),
}), controller.getUserBookings);
// Self-service booking lookup by Booking Number / Ticket No / PNR + Phone or Email
bookingsRouter.post('/lookup', (0, middleware_1.validate)({ body: zod_1.z.object({ identifier: zod_1.z.string().trim().min(3).max(80), contact: zod_1.z.string().trim().min(5).max(254) }) }), controller.lookupBooking);
// Check booking status against Hold ID or Booking ID (Mantis GDS /ota/bookingstatusv2)
bookingsRouter.post('/status', middleware_1.optionalAuth, controller.checkBookingStatus);
bookingsRouter.get('/status/:holdId', middleware_1.optionalAuth, controller.checkBookingStatus);
bookingsRouter.get('/:id/status', middleware_1.optionalAuth, controller.checkBookingStatus);
// Get single booking by ID
bookingsRouter.get('/:id/events', middleware_1.optionalAuth, controller.streamBookingEvents);
bookingsRouter.get('/:id', middleware_1.optionalAuth, controller.getBooking);
exports.default = bookingsRouter;
//# sourceMappingURL=bookings.routes.js.map