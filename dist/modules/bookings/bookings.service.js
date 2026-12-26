"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BookingsService = void 0;
const access_1 = require("../holds/access");
const holds_service_1 = require("../holds/holds.service");
const node_crypto_1 = __importDefault(require("node:crypto"));
const database_1 = require("../../infrastructure/database");
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const queues_1 = require("../../infrastructure/queues");
const constants_1 = require("../../shared/constants");
const errors_1 = require("../../shared/errors");
const logger_1 = require("../../infrastructure/logger");
const client_1 = require("@prisma/client");
const commission_1 = require("../../infrastructure/commission");
const coupons_service_1 = require("../coupons/coupons.service");
const bookingEvents_1 = require("./bookingEvents");
const expireCheckout_1 = require("./expireCheckout");
class BookingsService {
    static instance;
    gdsAdapter;
    bookingLogger = logger_1.logger.child({ module: 'bookings-service' });
    constructor() {
        this.gdsAdapter = gdsAdapter_1.GdsAdapter.getInstance();
    }
    static getInstance() {
        if (!BookingsService.instance) {
            BookingsService.instance = new BookingsService();
        }
        return BookingsService.instance;
    }
    async createBooking(input, userId, explicitAgentId) {
        const prisma = (0, database_1.getPrismaClient)();
        // Only the authenticated agency route supplies this context. Retail stays retail.
        const agentId = explicitAgentId ?? null;
        if (agentId && (!userId || input.useWallet || input.couponCode)) {
            throw new errors_1.ValidationError('Agency bookings require a staff account and separate payment');
        }
        if (!input.holdId)
            throw new errors_1.ValidationError('An active seat hold is required');
        if (input.useWallet && !userId)
            throw new errors_1.ValidationError('Customer wallet requires a retail account');
        const checkCheckoutPreferences = (existing) => {
            if (existing.agentId !== agentId)
                throw new errors_1.ConflictError('Hold already used in a different checkout');
            const snapshot = existing.dropoffSnapshot;
            const requestedWallet = snapshot?.checkoutMetadata?.useWallet ?? (Number(existing.walletAmount) > 0);
            if ((snapshot?.couponMetadata?.code || '').toUpperCase() !== (input.couponCode || '').toUpperCase()
                || requestedWallet !== Boolean(input.useWallet)) {
                throw new errors_1.ConflictError('Checkout already exists with different wallet or offer preferences. Resume the existing payment.');
            }
        };
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.holdId);
        const hold = isUuid
            ? await prisma.seatHold.findUnique({ where: { id: input.holdId } })
            : await prisma.seatHold.findUnique({
                where: { providerName_providerHoldId: { providerName: 'GDS', providerHoldId: input.holdId } },
            });
        if (!hold || !(0, access_1.mayCheckout)(hold.userId, userId, isUuid)) {
            throw new errors_1.NotFoundError('Seat hold not found');
        }
        if (!hold.userId && userId) {
            const claimed = await prisma.seatHold.updateMany({
                where: { id: hold.id, userId: null, bookingId: null, status: client_1.HoldStatus.ACTIVE, expiresAt: { gt: new Date() } },
                data: { userId },
            });
            if (!claimed.count)
                throw new errors_1.ConflictError('Hold already claimed or no longer active');
            hold.userId = userId;
        }
        if (hold.status !== client_1.HoldStatus.ACTIVE || hold.expiresAt <= new Date()) {
            throw new errors_1.ValidationError('Seat hold expired or unavailable');
        }
        if (hold.fromCityId !== input.fromCityId || hold.toCityId !== input.toCityId
            || hold.journeyDate !== input.journeyDate) {
            throw new errors_1.ValidationError('Booking does not match the held trip');
        }
        if (hold.busId !== input.busId) {
            this.bookingLogger.warn({ inputBusId: input.busId, holdBusId: hold.busId }, 'Booking busId mismatched held busId; adopting held busId from active seat hold');
            input.busId = hold.busId;
        }
        if (hold.bookingId) {
            const existing = await prisma.booking.findUnique({
                where: { id: hold.bookingId }, include: { seats: true, passengers: true },
            });
            if (existing && (existing.status === client_1.BookingStatus.HELD || existing.status === client_1.BookingStatus.PAYMENT_PENDING || existing.status === client_1.BookingStatus.PAYMENT_SUCCESS || existing.status === client_1.BookingStatus.CONFIRMED)) {
                checkCheckoutPreferences(existing);
                return existing;
            }
            throw new errors_1.ConflictError('Seat hold is already linked to a booking');
        }
        const passengers = hold.seats;
        if (!Array.isArray(passengers) || !passengers.length
            || passengers.some((p) => !Number.isFinite(p.fare) || !Number.isFinite(p.baseFare))) {
            throw new errors_1.ValidationError('Seat pricing is unavailable. Please hold your seats again.');
        }
        const totalFare = passengers.reduce((sum, p) => sum + Math.round(p.fare * 100), 0) / 100;
        const baseFare = passengers.reduce((sum, p) => sum + Math.round(p.baseFare * 100), 0) / 100;
        const serviceTax = Math.round((totalFare - baseFare) * 100) / 100;
        const providerHoldId = hold.providerHoldId;
        const context = hold.passengerContext;
        if (context?.pickupId && context.pickupId !== input.pickupCode) {
            input.pickupCode = context.pickupId;
        }
        if (context?.dropoffId && context.dropoffId !== input.dropoffCode) {
            input.dropoffCode = context.dropoffId;
        }
        const verified = context?.journey;
        let operatorName = verified?.operatorName || input.operatorName;
        let busType = verified?.busType || input.busType;
        if (!verified?.operatorName || !verified?.busType) {
            const buses = await this.gdsAdapter.searchBus({
                busId: hold.busId, fromCityId: hold.fromCityId, toCityId: hold.toCityId, journeyDate: hold.journeyDate,
            });
            const bus = buses.find((bus) => bus.RouteBusId === hold.busId);
            if (!bus)
                throw new errors_1.ValidationError('Operator could not be verified for the selected trip');
            operatorName = bus.CompanyName;
            busType = bus.BusTypeName;
        }
        // Resolve B2B commission if agent booking
        let commissionResult = null;
        if (agentId) {
            commissionResult = await (0, commission_1.resolveCommission)({
                agentId,
                grossFare: totalFare,
                baseFare: baseFare,
                fromCityId: input.fromCityId,
                toCityId: input.toCityId,
                operatorName,
                journeyDate: input.journeyDate,
            });
        }
        // 2. Authoritative Coupon Validation & Discount Calculation
        let couponDiscount = 0;
        let appliedCoupon = null;
        let effectivePayableFare = totalFare;
        if (agentId && input.couponCode)
            throw new errors_1.ValidationError('Offers apply to retail checkout');
        if (input.couponCode) {
            const couponsService = coupons_service_1.CouponsService.getInstance();
            const validation = await couponsService.validateCoupon({
                code: input.couponCode,
                totalFare: totalFare,
                operatorName,
                fromCityId: input.fromCityId,
                toCityId: input.toCityId,
                busId: input.busId,
                userId: userId ?? undefined,
            });
            couponDiscount = validation.discountAmount;
            effectivePayableFare = validation.finalPayableAmount;
            appliedCoupon = validation.coupon;
        }
        // A changed price requires new consent before any wallet debit or gateway order.
        if (input.expectedPayable !== undefined && Math.round(input.expectedPayable * 100) !== Math.round(effectivePayableFare * 100)) {
            throw new errors_1.ConflictError('Payable fare changed. Review the fare and offer again.');
        }
        if (!agentId && effectivePayableFare < 1) {
            throw new errors_1.ValidationError('Cashfree checkout requires a payable fare of at least INR 1');
        }
        // 4. Generate unique booking number
        const bookingNumber = this.generateBookingNumber();
        // 5. Persist Booking, Seats, Passengers, and CommissionSnapshot in atomic transaction
        const booking = await prisma.$transaction(async (tx) => {
            const dropoffSnapshotWithCoupon = {
                ...(verified?.dropoffSnapshot || input.dropoffSnapshot || {}),
                checkoutMetadata: { useWallet: Boolean(input.useWallet) },
                couponMetadata: appliedCoupon
                    ? {
                        id: appliedCoupon.id,
                        code: appliedCoupon.code,
                        discount: couponDiscount,
                    }
                    : null,
            };
            // Serializing the hold prevents duplicate bookings and duplicate wallet debits.
            await tx.$queryRaw `SELECT id FROM seat_holds WHERE id = ${hold.id}::uuid FOR UPDATE`;
            const currentHold = await tx.seatHold.findUniqueOrThrow({ where: { id: hold.id } });
            if (currentHold.status !== client_1.HoldStatus.ACTIVE || currentHold.expiresAt <= new Date() || currentHold.userId !== hold.userId)
                throw new errors_1.ConflictError('Seat hold changed during checkout');
            if (currentHold.bookingId) {
                const existing = await tx.booking.findUniqueOrThrow({ where: { id: currentHold.bookingId }, include: { seats: true, passengers: true } });
                checkCheckoutPreferences(existing);
                return existing;
            }
            let walletAmount = 0;
            if (input.useWallet && userId) {
                await tx.$queryRaw `SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
                const customer = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { walletBalance: true } });
                walletAmount = Math.min(Number(customer.walletBalance), effectivePayableFare);
                // Cashfree's minimum order is INR 1; keep any fractional remainder in the wallet.
                if (effectivePayableFare - walletAmount > 0 && effectivePayableFare - walletAmount < 1)
                    walletAmount = Math.max(0, effectivePayableFare - 1);
                walletAmount = Math.round(walletAmount * 100) / 100;
            }
            const createdBooking = await tx.booking.create({
                data: {
                    userId: userId ?? null,
                    agentId,
                    userType: agentId ? 'AGENT' : 'CUSTOMER',
                    bookingNumber,
                    status: client_1.BookingStatus.HELD,
                    providerName: 'GDS',
                    providerHoldId,
                    fromCityId: input.fromCityId,
                    toCityId: input.toCityId,
                    fromCityName: input.fromCityName,
                    toCityName: input.toCityName,
                    journeyDate: input.journeyDate,
                    busId: input.busId,
                    tripId: input.tripId,
                    pickupCode: input.pickupCode,
                    pickupLocation: verified?.pickupSnapshot?.name || input.pickupLocation,
                    pickupTime: verified?.pickupSnapshot?.time || input.pickupTime,
                    dropoffCode: input.dropoffCode,
                    dropoffLocation: verified?.dropoffSnapshot?.name || input.dropoffLocation,
                    dropoffTime: verified?.dropoffSnapshot?.time || input.dropoffTime,
                    operatorName,
                    busType,
                    totalFare: effectivePayableFare,
                    walletAmount,
                    baseFare: baseFare,
                    serviceTax: serviceTax,
                    discountAmount: couponDiscount,
                    passengerContext: hold.passengerContext ?? undefined,
                    contactName: input.contactName,
                    contactEmail: input.contactEmail,
                    contactPhone: input.contactPhone,
                    cancellationPolicy: (verified?.cancellationPolicy ?? input.cancellationPolicy ?? null),
                    pickupSnapshot: verified?.pickupSnapshot || input.pickupSnapshot || null,
                    dropoffSnapshot: dropoffSnapshotWithCoupon,
                    seats: {
                        create: passengers.map((p) => ({
                            seatNo: p.seatNo,
                            seatTypeId: p.seatTypeId,
                            fareTotal: p.fare,
                            fareBase: p.baseFare,
                            fareTax: p.serviceTax,
                        })),
                    },
                    passengers: {
                        create: passengers.map((p) => ({
                            name: p.name,
                            age: p.age,
                            gender: p.gender,
                            seatNo: p.seatNo,
                            fare: p.fare,
                            seatTypeId: p.seatTypeId,
                            isAcSeat: p.isAcSeat,
                        })),
                    },
                },
                include: {
                    seats: true,
                    passengers: true,
                },
            });
            if (walletAmount > 0 && userId) {
                const customer = await tx.user.update({ where: { id: userId }, data: { walletBalance: { decrement: walletAmount } } });
                if (Number(customer.walletBalance) < 0) {
                    throw new errors_1.ConflictError('Insufficient wallet balance');
                }
                await tx.walletTransaction.create({ data: { userId, type: 'DEBIT', amount: walletAmount, balanceAfter: customer.walletBalance, referenceType: 'BOOKING', referenceId: createdBooking.id, description: `Wallet payment for ${createdBooking.bookingNumber}` } });
                if (walletAmount === effectivePayableFare) {
                    const walletPayment = await tx.payment.create({ data: { bookingId: createdBooking.id, userId, merchantTxnId: `WALLET-${createdBooking.id}`, amount: walletAmount, gateway: 'WALLET', status: 'SUCCESS', paymentMethod: 'WALLET' } });
                    await tx.booking.update({ where: { id: createdBooking.id }, data: { status: client_1.BookingStatus.PAYMENT_SUCCESS, paidPaymentId: walletPayment.id } });
                    createdBooking.status = client_1.BookingStatus.PAYMENT_SUCCESS;
                }
            }
            // Reserve coupon usage atomically with checkout so concurrent checkouts cannot reuse a limited offer.
            if (appliedCoupon && userId)
                await coupons_service_1.CouponsService.getInstance().recordCouponUsage(appliedCoupon.id, userId, createdBooking.id, couponDiscount, tx);
            // Save immutable CommissionSnapshot for B2B booking
            if (agentId && commissionResult) {
                await tx.commissionSnapshot.create({
                    data: {
                        bookingId: createdBooking.id,
                        agentId,
                        ruleId: commissionResult.ruleId,
                        ruleSnapshot: commissionResult.ruleSnapshot ? commissionResult.ruleSnapshot : {},
                        grossFare: totalFare,
                        baseFareForCommission: baseFare,
                        commissionRate: commissionResult.commissionRate,
                        commissionAmt: commissionResult.commissionAmt,
                        netFare: commissionResult.netFare,
                    },
                });
            }
            const linked = await tx.seatHold.updateMany({
                where: { id: hold.id, bookingId: null, status: client_1.HoldStatus.ACTIVE, expiresAt: { gt: new Date() } },
                data: { bookingId: createdBooking.id },
            });
            if (!linked.count)
                throw new errors_1.ConflictError('Seat hold expired or was already used');
            return createdBooking;
        });
        this.bookingLogger.info({ bookingId: booking.id, bookingNumber: booking.bookingNumber }, 'Booking created in HELD status — awaiting payment verification before GDS BookSeats');
        if (booking.status === client_1.BookingStatus.PAYMENT_SUCCESS && booking.providerHoldId) {
            await (0, queues_1.addJob)(constants_1.QueueName.BOOKING_RECONCILIATION, 'complete-paid-booking', { bookingId: booking.id, providerHoldId: booking.providerHoldId }, { jobId: `reconcile-${booking.id}` }).catch((err) => {
                this.bookingLogger.warn({ err, bookingId: booking.id }, 'Failed to enqueue booking confirmation after 100% wallet payment');
            });
        }
        // NOTE: GDS BookSeats (confirmBooking) must ONLY be called after payment verification.
        // The payment lifecycle is: HELD → PAYMENT_PENDING → PAYMENT_SUCCESS → CONFIRMED.
        // Confirmation runs in a background worker after durable payment persistence.
        return booking;
    }
    /**
     * Unified Checkout Session Creation:
     * Persists the booking before contacting the external gateway.
     * Eliminates 3 separate mobile network hops and ensures instant checkout launch.
     */
    async createCheckoutSession(input, userId, explicitAgentId) {
        // 1. Create or retrieve existing booking for active hold
        const booking = await this.createBooking(input, userId, explicitAgentId);
        if (Number(booking.totalFare) === Number(booking.walletAmount)) {
            try {
                const confirmed = await this.confirmBooking(booking.id);
                return { booking: confirmed, paymentIntent: null, confirmed: confirmed.status === client_1.BookingStatus.CONFIRMED };
            }
            catch (err) {
                this.bookingLogger.warn({ err: err instanceof Error ? err.message : err, bookingId: booking.id }, 'Synchronous 100% wallet confirmation deferred to reconciliation');
                const latest = await this.getBooking(booking.id, userId);
                return { booking: latest, paymentIntent: null, confirmed: latest.status === client_1.BookingStatus.CONFIRMED };
            }
        }
        // 2. Generate payment intent via PaymentsService
        const { PaymentsService } = await Promise.resolve().then(() => __importStar(require('../payments/payments.service')));
        const paymentsService = PaymentsService.getInstance();
        let paymentIntent;
        try {
            paymentIntent = await paymentsService.createPaymentIntent({
                bookingId: booking.id,
                gateway: input.gateway || 'CASHFREE',
                paymentMode: input.paymentMode,
                redirectUrl: input.redirectUrl,
            }, userId);
        }
        catch (err) {
            if (err instanceof errors_1.ValidationError &&
                /hold.*expir|expiring in less than|active seat hold/i.test(err.message)) {
                await (0, expireCheckout_1.releaseCutoffCheckout)(booking.id).catch(() => { });
            }
            throw err;
        }
        return {
            booking: await this.getBooking(booking.id, userId),
            paymentIntent,
        };
    }
    /**
     * Complete booking against upstream provider once payment is verified
     */
    async confirmBooking(bookingId) {
        const prisma = (0, database_1.getPrismaClient)();
        const booking = await prisma.booking.findUnique({
            where: { id: bookingId },
            include: { seats: true, passengers: true, ticket: true },
        });
        if (!booking) {
            throw new errors_1.NotFoundError('Booking not found');
        }
        if (booking.status === client_1.BookingStatus.CONFIRMED) {
            return booking; // Already confirmed (idempotent)
        }
        if (!booking.providerHoldId) {
            throw new errors_1.ValidationError('Booking is missing provider hold ID');
        }
        // Claim once; a concurrent worker must not submit BookSeats again.
        const claim = await prisma.booking.updateMany({
            where: { id: bookingId, version: booking.version, status: client_1.BookingStatus.PAYMENT_SUCCESS },
            data: {
                status: client_1.BookingStatus.BOOKING_REQUESTED,
                version: { increment: 1 },
            },
        });
        if (!claim.count)
            return prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { seats: true, passengers: true, ticket: true } });
        (0, bookingEvents_1.emitBookingStatus)({ bookingId, status: client_1.BookingStatus.BOOKING_REQUESTED });
        try {
            // Call GDS BookSeats
            const bookRes = await this.gdsAdapter.bookSeats(booking.providerHoldId, booking.seats.reduce((sum, seat) => sum + Number(seat.fareTotal), 0));
            if (bookRes.Status !== 1 || !bookRes.TicketNo || !bookRes.PNRNo) {
                throw new errors_1.ProviderError('GDS', bookRes.Message || 'Booking failed at provider');
            }
            // Confirmed at provider!
            const confirmedBooking = await prisma.$transaction(async (tx) => {
                const updated = await tx.booking.update({
                    where: { id: bookingId },
                    data: {
                        status: client_1.BookingStatus.CONFIRMED,
                        providerTicketNo: bookRes.TicketNo,
                        providerPnrNo: bookRes.PNRNo,
                        confirmedAt: new Date(),
                        version: { increment: 1 },
                    },
                    include: { seats: true, passengers: true },
                });
                // Mark Hold as CONVERTED
                if (booking.providerHoldId) {
                    await tx.seatHold.updateMany({
                        where: { bookingId: booking.id, providerHoldId: booking.providerHoldId },
                        data: { status: client_1.HoldStatus.CONVERTED },
                    });
                }
                // Generate Ticket record using actual 3rd party provider TicketNo (per Transactionapi.md)
                const ticketNumber = String(bookRes.TicketNo);
                const createdTicket = await tx.ticket.upsert({
                    where: { bookingId: updated.id }, update: { ticketNumber, pnrNumber: bookRes.PNRNo, status: client_1.TicketStatus.ISSUED },
                    create: {
                        bookingId: updated.id,
                        ticketNumber,
                        pnrNumber: bookRes.PNRNo,
                        status: client_1.TicketStatus.ISSUED,
                        bookingSnapshot: updated,
                    },
                });
                return { ...updated, ticket: createdTicket };
            });
            const ticketJob = await (0, queues_1.addJob)(constants_1.QueueName.TICKET_GENERATION, 'enrich-ticket', { bookingId: confirmedBooking.id }, { jobId: `ticket-${confirmedBooking.id}` }).catch(() => null);
            if (!ticketJob) {
                void (async () => {
                    try {
                        const { TicketsService } = await Promise.resolve().then(() => __importStar(require('../tickets/tickets.service')));
                        await TicketsService.getInstance().refreshProviderDetails(confirmedBooking.id);
                    }
                    catch (enrichErr) {
                        this.bookingLogger.warn({ enrichErr, bookingId: confirmedBooking.id }, 'In-process ticket enrichment failed');
                    }
                })();
            }
            // Queue confirmation notifications (with direct Resend fallback when Redis/BullMQ is unavailable)
            try {
                const emailJob = await (0, queues_1.addJob)(constants_1.QueueName.NOTIFICATION_EMAIL, 'booking-confirmation-email', {
                    bookingId: confirmedBooking.id,
                    recipient: confirmedBooking.contactEmail,
                    bookingNumber: confirmedBooking.bookingNumber,
                });
                if (!emailJob) {
                    const { ResendEmailService } = await Promise.resolve().then(() => __importStar(require('../../infrastructure/email/resendEmailService')));
                    void ResendEmailService.getInstance()
                        .sendBookingConfirmationEmail(confirmedBooking.id, confirmedBooking.contactEmail)
                        .catch((emailErr) => this.bookingLogger.warn({ emailErr, bookingId: confirmedBooking.id }, 'In-process confirmation email failed'));
                }
                await (0, queues_1.addJob)(constants_1.QueueName.NOTIFICATION_SMS, 'booking-confirmation-sms', {
                    bookingId: confirmedBooking.id,
                    recipient: confirmedBooking.contactPhone,
                    bookingNumber: confirmedBooking.bookingNumber,
                });
            }
            catch (queueErr) {
                this.bookingLogger.warn({ queueErr }, 'Failed to queue booking notifications; attempting direct email');
                const { ResendEmailService } = await Promise.resolve().then(() => __importStar(require('../../infrastructure/email/resendEmailService')));
                void ResendEmailService.getInstance()
                    .sendBookingConfirmationEmail(confirmedBooking.id, confirmedBooking.contactEmail)
                    .catch(() => { });
            }
            this.bookingLogger.info({ bookingId: confirmedBooking.id, pnr: bookRes.PNRNo, ticketNo: bookRes.TicketNo }, 'Booking confirmed successfully');
            (0, bookingEvents_1.emitBookingStatus)({
                bookingId: confirmedBooking.id,
                status: client_1.BookingStatus.CONFIRMED,
                paymentStatus: 'SUCCESS',
                ticketNumber: String(bookRes.TicketNo),
                pnrNumber: String(bookRes.PNRNo),
            });
            return confirmedBooking;
        }
        catch (err) {
            this.bookingLogger.error({ err: err.message, bookingId }, 'Error during upstream BookSeats call');
            // A failed call or local commit can leave a valid ticket at the operator.
            const unknown = await prisma.booking.updateMany({
                where: { id: bookingId, status: client_1.BookingStatus.BOOKING_REQUESTED },
                data: { status: client_1.BookingStatus.BOOKING_UNKNOWN, version: { increment: 1 } },
            });
            if (unknown.count) {
                (0, bookingEvents_1.emitBookingStatus)({ bookingId, status: client_1.BookingStatus.BOOKING_UNKNOWN });
                await (0, queues_1.addJob)(constants_1.QueueName.BOOKING_RECONCILIATION, 'reconcile-unknown-booking', { bookingId, providerHoldId: booking.providerHoldId }, { delay: 10000, attempts: 5, backoff: { type: 'exponential', delay: 5000 } });
            }
            throw err;
        }
    }
    bookingKey(id) {
        const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
        return uuid ? { id } : { bookingNumber: id };
    }
    authorizeBooking(booking, byId, userId) {
        if (!booking || (booking.userId ? booking.userId !== userId : !byId)) {
            throw new errors_1.NotFoundError('Booking not found');
        }
        return booking;
    }
    // Stream reconnects need an authorized snapshot, never the passenger manifest.
    async getStreamSnapshot(id, userId) {
        const where = this.bookingKey(id);
        const booking = await (0, database_1.getPrismaClient)().booking.findUnique({
            where,
            select: {
                id: true, userId: true, status: true, updatedAt: true,
                providerTicketNo: true, providerPnrNo: true,
                ticket: { select: { ticketNumber: true, pnrNumber: true } },
                payments: { select: { status: true }, orderBy: { createdAt: 'desc' }, take: 1 },
            },
        });
        return this.authorizeBooking(booking, !!where.id, userId);
    }
    sanitizeBookingOutput(booking) {
        const rawDropoff = booking.dropoffSnapshot;
        const couponCode = rawDropoff?.couponMetadata?.code?.trim()?.toUpperCase() || null;
        const { dropoffSnapshot: _dropoffSnapshot, ...rest } = booking;
        return {
            ...rest,
            couponCode,
        };
    }
    async getBooking(id, userId) {
        const where = this.bookingKey(id);
        const booking = await (0, database_1.getPrismaClient)().booking.findUnique({
            where,
            include: {
                seats: true,
                passengers: true,
                payments: {
                    select: {
                        id: true,
                        bookingId: true,
                        merchantTxnId: true,
                        gateway: true,
                        gatewayOrderId: true,
                        gatewayPaymentId: true,
                        paymentMethod: true,
                        amount: true,
                        currency: true,
                        status: true,
                        webhookVerified: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                    orderBy: { createdAt: 'desc' },
                },
                ticket: true,
                cancellations: true,
                refunds: true,
            },
        });
        const authorized = this.authorizeBooking(booking, !!where.id, userId);
        const rawDropoff = authorized.dropoffSnapshot;
        return {
            ...authorized,
            couponCode: rawDropoff?.couponMetadata?.code?.trim()?.toUpperCase() || null,
        };
    }
    async getUserBookings(userId, options) {
        const prisma = (0, database_1.getPrismaClient)();
        const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        const active = [client_1.BookingStatus.HELD, client_1.BookingStatus.PAYMENT_PENDING, client_1.BookingStatus.PAYMENT_SUCCESS, client_1.BookingStatus.BOOKING_REQUESTED, client_1.BookingStatus.BOOKING_UNKNOWN, client_1.BookingStatus.CONFIRMED, client_1.BookingStatus.CANCELLATION_REQUESTED];
        const failedStatuses = [client_1.BookingStatus.PAYMENT_FAILED, client_1.BookingStatus.BOOKING_FAILED, client_1.BookingStatus.HOLD_EXPIRED, client_1.BookingStatus.REFUNDED];
        const filters = options?.filter === 'CANCELLED' ? { OR: [{ cancelledAt: { not: null } }, { status: client_1.BookingStatus.CANCELLED }] }
            : options?.filter === 'UPCOMING' ? { cancelledAt: null, journeyDate: { gte: today }, status: { in: active } }
                : options?.filter === 'COMPLETED' ? { cancelledAt: null, status: client_1.BookingStatus.CONFIRMED, journeyDate: { lt: today } }
                    : options?.filter === 'FAILED' ? { cancelledAt: null, status: { in: failedStatuses } }
                        : options?.filter === 'PAST_TRIPS' ? { cancelledAt: null, status: { not: client_1.BookingStatus.CANCELLED }, OR: [{ journeyDate: { lt: today } }, { status: { notIn: active } }] } : {};
        const searchTerm = options?.q?.trim();
        const searchFilter = searchTerm
            ? {
                OR: [
                    { bookingNumber: { contains: searchTerm, mode: 'insensitive' } },
                    { fromCityName: { contains: searchTerm, mode: 'insensitive' } },
                    { toCityName: { contains: searchTerm, mode: 'insensitive' } },
                    { operatorName: { contains: searchTerm, mode: 'insensitive' } },
                    { providerTicketNo: { contains: searchTerm, mode: 'insensitive' } },
                    { providerPnrNo: { contains: searchTerm, mode: 'insensitive' } },
                ],
            }
            : {};
        const limit = options?.limit ?? 100;
        const rows = await prisma.booking.findMany({
            where: { userId, ...filters, ...searchFilter },
            omit: { passengerContext: true, idempotencyKey: true },
            include: {
                seats: true,
                passengers: true,
                payments: {
                    select: {
                        id: true,
                        merchantTxnId: true,
                        gateway: true,
                        gatewayOrderId: true,
                        gatewayPaymentId: true,
                        paymentMethod: true,
                        amount: true,
                        status: true,
                        webhookVerified: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                    orderBy: { createdAt: 'desc' },
                    take: 5,
                },
                ticket: { select: { ticketNumber: true, pnrNumber: true, status: true } },
                cancellations: { select: { id: true, status: true, seatNos: true, refundAmount: true, chargeAmt: true, createdAt: true } },
                refunds: { select: { id: true, amount: true, status: true, destination: true, gatewayRefundId: true, createdAt: true, completedAt: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + (options ? 1 : 0),
            ...(options?.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
        });
        const sanitized = rows.map((row) => this.sanitizeBookingOutput(row));
        if (!options)
            return sanitized;
        return { items: sanitized.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1].id : null };
    }
    async checkBookingStatus(input, userId) {
        const bookingId = input.bookingId || input.bookingNumber;
        const holdId = input.holdId || input.HoldId;
        const booking = bookingId ? await this.getBooking(bookingId, userId) : null;
        if (booking?.status === client_1.BookingStatus.CONFIRMED && booking.providerTicketNo && booking.providerPnrNo) {
            return { Status: 1, Message: 'Booking is confirmed', TicketNo: booking.providerTicketNo, PNRNo: booking.providerPnrNo };
        }
        if (booking && [client_1.BookingStatus.CANCELLED, client_1.BookingStatus.REFUNDED].some((status) => status === booking.status)) {
            return { Status: -1, Message: 'Booking is cancelled or refunded' };
        }
        if (booking?.providerHoldId)
            return this.gdsAdapter.checkBookingStatus(booking.providerHoldId);
        if (!holdId)
            throw new errors_1.ValidationError('HoldId or BookingId is required');
        return holds_service_1.HoldsService.getInstance().checkHoldStatus(holdId, userId);
    }
    async lookupBooking(identifier, contact) {
        const prisma = (0, database_1.getPrismaClient)();
        const cleanId = identifier.trim();
        const cleanContact = contact.trim();
        const phoneDigits = cleanContact.replace(/\D/g, '').slice(-10);
        const emailLower = cleanContact.toLowerCase();
        const booking = await prisma.booking.findFirst({
            where: {
                OR: [
                    { bookingNumber: { equals: cleanId, mode: 'insensitive' } },
                    { providerTicketNo: { equals: cleanId, mode: 'insensitive' } },
                    { providerPnrNo: { equals: cleanId, mode: 'insensitive' } },
                ],
            },
            orderBy: { createdAt: 'desc' },
            include: {
                seats: true,
                passengers: true,
                ticket: { select: { ticketNumber: true, pnrNumber: true, status: true } },
                cancellations: true,
                refunds: true,
            },
        });
        if (!booking) {
            throw new errors_1.NotFoundError('No booking matched those details');
        }
        const bookingPhoneDigits = (booking.contactPhone || '').replace(/\D/g, '').slice(-10);
        const phoneMatch = phoneDigits.length === 10 && bookingPhoneDigits === phoneDigits;
        const emailMatch = cleanContact.includes('@') && (booking.contactEmail || '').toLowerCase() === emailLower;
        if (!phoneMatch && !emailMatch) {
            throw new errors_1.NotFoundError('No booking matched those details');
        }
        const rawDropoff = booking.dropoffSnapshot;
        return {
            ...booking,
            couponCode: rawDropoff?.couponMetadata?.code?.trim()?.toUpperCase() || null,
        };
    }
    generateBookingNumber() {
        const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const randomPart = node_crypto_1.default.randomBytes(4).toString('hex').toUpperCase();
        return `AIB-${datePart}-${randomPart}`;
    }
}
exports.BookingsService = BookingsService;
//# sourceMappingURL=bookings.service.js.map