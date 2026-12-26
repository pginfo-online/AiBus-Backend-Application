"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BookingsController = void 0;
const env_1 = require("../../config/env");
const errors_1 = require("../../shared/errors");
const bookings_service_1 = require("./bookings.service");
const response_1 = require("../../shared/utils/response");
const bookingEvents_1 = require("./bookingEvents");
class BookingsController {
    bookingsService;
    constructor() {
        this.bookingsService = bookings_service_1.BookingsService.getInstance();
    }
    createBooking = async (req, res, next) => {
        try {
            const userId = req.user?.sub;
            const agentId = req.agentId;
            const booking = await this.bookingsService.createBooking(req.body, userId, agentId);
            response_1.ApiResponse.created(res, booking, 'Booking initiated successfully');
        }
        catch (error) {
            next(error);
        }
    };
    createCheckoutSession = async (req, res, next) => {
        try {
            const userId = req.user?.sub;
            const agentId = req.agentId;
            res.setHeader('Cache-Control', 'no-store');
            const expected = req.get('X-Cashfree-Environment');
            const actual = env_1.env.CASHFREE_URL === 'https://api.cashfree.com' ? 'production' : 'sandbox';
            if (expected && expected !== actual)
                throw new errors_1.ConflictError('Payment environment mismatch. Use the sandbox server for test builds or install the store release.');
            const session = await this.bookingsService.createCheckoutSession(req.body, userId, agentId);
            response_1.ApiResponse.created(res, session, 'Checkout session created successfully');
        }
        catch (error) {
            next(error);
        }
    };
    getBooking = async (req, res, next) => {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
            const booking = await this.bookingsService.getBooking(id, req.user?.sub);
            response_1.ApiResponse.success(res, booking);
        }
        catch (error) {
            next(error);
        }
    };
    streamBookingEvents = async (req, res, next) => {
        try {
            const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
            const booking = await this.bookingsService.getStreamSnapshot(id, req.user?.sub);
            if (res.destroyed)
                return;
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            if (typeof res.flushHeaders === 'function')
                res.flushHeaders();
            const send = (payload) => {
                if (res.writableEnded)
                    return;
                res.write(`event: status\ndata: ${JSON.stringify(payload)}\n\n`);
            };
            const latestPayment = Array.isArray(booking.payments) ? booking.payments[0] : undefined;
            send({
                bookingId: booking.id,
                status: booking.status,
                paymentStatus: latestPayment?.status,
                ticketNumber: booking.providerTicketNo || booking.ticket?.ticketNumber || null,
                pnrNumber: booking.providerPnrNo || booking.ticket?.pnrNumber || null,
                updatedAt: new Date(booking.updatedAt).toISOString(),
            });
            if (bookingEvents_1.TERMINAL_BOOKING_STATUSES.has(booking.status)) {
                res.end();
                return;
            }
            let closed = false;
            const cleanup = () => {
                if (closed)
                    return;
                closed = true;
                clearInterval(keepalive);
                clearTimeout(maxLife);
                unsubscribe();
                if (!res.writableEnded)
                    res.end();
            };
            const unsubscribe = (0, bookingEvents_1.subscribeBookingStatus)(booking.id, (event) => {
                send(event);
                if (bookingEvents_1.TERMINAL_BOOKING_STATUSES.has(event.status)) {
                    cleanup();
                }
            });
            const keepalive = setInterval(() => {
                if (!res.writableEnded)
                    res.write(': keepalive\n\n');
            }, 15_000);
            // Cap SSE stream lifetime to avoid dangling sockets behind proxies.
            const maxLife = setTimeout(cleanup, 5 * 60_000);
            req.on('close', cleanup);
            res.on('close', cleanup);
        }
        catch (error) {
            next(error);
        }
    };
    getUserBookings = async (req, res, next) => {
        try {
            const userId = req.user.sub;
            const bookings = await this.bookingsService.getUserBookings(userId, req.query.limit || req.query.cursor || req.query.filter || req.query.q
                ? {
                    limit: Number(req.query.limit || 20),
                    cursor: req.query.cursor,
                    filter: req.query.filter,
                    q: req.query.q ? String(req.query.q) : undefined,
                }
                : undefined);
            response_1.ApiResponse.success(res, bookings);
        }
        catch (error) {
            next(error);
        }
    };
    checkBookingStatus = async (req, res, next) => {
        try {
            const holdId = req.params.holdId || req.body?.holdId || req.body?.HoldId || req.query?.holdId;
            const bookingId = req.params.id || req.body?.bookingId || req.query?.bookingId;
            const bookingNumber = req.body?.bookingNumber || req.query?.bookingNumber;
            const status = await this.bookingsService.checkBookingStatus({
                holdId,
                bookingId,
                bookingNumber,
            }, req.user?.sub);
            response_1.ApiResponse.success(res, status, status.Message || 'Booking status retrieved');
        }
        catch (error) {
            next(error);
        }
    };
    lookupBooking = async (req, res, next) => {
        try {
            const { identifier, contact } = req.body;
            const booking = await this.bookingsService.lookupBooking(identifier, contact);
            response_1.ApiResponse.success(res, booking);
        }
        catch (error) {
            next(error);
        }
    };
}
exports.BookingsController = BookingsController;
//# sourceMappingURL=bookings.controller.js.map