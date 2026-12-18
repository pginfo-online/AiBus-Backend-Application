"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BookingsController = void 0;
const bookings_service_1 = require("./bookings.service");
const response_1 = require("../../shared/utils/response");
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
    getUserBookings = async (req, res, next) => {
        try {
            const userId = req.user.sub;
            const bookings = await this.bookingsService.getUserBookings(userId, req.query.limit || req.query.cursor || req.query.filter ? {
                limit: Number(req.query.limit || 20), cursor: req.query.cursor, filter: req.query.filter,
            } : undefined);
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