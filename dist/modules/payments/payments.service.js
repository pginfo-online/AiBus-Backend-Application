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
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentsService = void 0;
const expireCheckout_1 = require("../bookings/expireCheckout");
const bookingOutcome_1 = require("../bookings/bookingOutcome");
const queues_1 = require("../../infrastructure/queues");
const constants_1 = require("../../shared/constants");
const redis_1 = require("../../infrastructure/redis");
const agents_service_1 = require("../agents/agents.service");
const uuid_1 = require("uuid");
const env_1 = require("../../config/env");
const database_1 = require("../../infrastructure/database");
const bookings_service_1 = require("../bookings/bookings.service");
const bookingEvents_1 = require("../bookings/bookingEvents");
const errors_1 = require("../../shared/errors");
const logger_1 = require("../../infrastructure/logger");
const client_1 = require("@prisma/client");
const ledger_1 = require("../../infrastructure/ledger");
const payments_1 = require("../../infrastructure/payments");
const paymentLogger = logger_1.logger.child({ module: "payments-service" });
class PaymentsService {
    static instance;
    bookingsService;
    constructor() {
        this.bookingsService = bookings_service_1.BookingsService.getInstance();
    }
    static getInstance() {
        if (!PaymentsService.instance) {
            PaymentsService.instance = new PaymentsService();
        }
        return PaymentsService.instance;
    }
    async getPaymentOptions(input, userId) {
        let amount = input.amount;
        let customerId = userId;
        let customerPhone;
        if (input.bookingId) {
            const prisma = (0, database_1.getPrismaClient)();
            const booking = await prisma.booking.findUnique({
                where: { id: input.bookingId },
            });
            if (!booking || (booking.userId && booking.userId !== userId)) {
                throw new errors_1.NotFoundError("Booking not found");
            }
            customerId = booking.userId ?? booking.id;
            customerPhone = booking.contactPhone;
            if (!amount) {
                amount = Math.max(1, Number(booking.totalFare) - Number(booking.walletAmount || 0));
            }
        }
        return payments_1.PaymentOrchestrator.getInstance().getPaymentOptions({
            amount,
            currency: "INR",
            customerId,
            customerPhone,
        });
    }
    async getStaticTerminalQrCodes() {
        if (!env_1.env.CASHFREE_TERMINAL_ID && !env_1.env.CASHFREE_TERMINAL_PHONE) {
            return { configured: false, qrCodes: [] };
        }
        const qrCodes = await payments_1.PaymentOrchestrator.getInstance().fetchTerminalQrCodes();
        return { configured: true, qrCodes };
    }
    async createDynamicQr(input, userId) {
        const orchestrator = payments_1.PaymentOrchestrator.getInstance();
        if (input.kind === "wallet") {
            if (!userId) {
                throw new errors_1.AuthenticationError("Authentication required for wallet QR payment");
            }
            const prisma = (0, database_1.getPrismaClient)();
            const topup = await prisma.customerTopup.findUnique({
                where: { merchantTxnId: input.merchantTxnId },
            });
            if (!topup || topup.userId !== userId) {
                throw new errors_1.NotFoundError("Wallet order not found");
            }
            if (topup.completedAt) {
                throw new errors_1.ConflictError("Wallet top-up is already completed");
            }
            const amount = Number(topup.amount);
            const qr = await orchestrator.createOrderQrCode({
                orderId: topup.merchantTxnId,
                expectedCustomerId: userId,
                expectedAmount: amount,
                useTerminal: input.useTerminal,
                clientDevice: input.clientDevice,
                clientOs: input.clientOs,
                clientBrowser: input.clientBrowser,
            });
            return {
                kind: "wallet",
                gateway: qr.gateway,
                merchantTxnId: topup.merchantTxnId,
                gatewayOrderId: topup.merchantTxnId,
                cfPaymentId: qr.cfPaymentId,
                qrCode: qr.qrCode,
                channel: qr.channel,
                paymentUrl: qr.paymentUrl,
                amount,
                currency: "INR",
            };
        }
        const bookingId = input.bookingId;
        const key = `lock:payment-intent:${bookingId}`;
        const owner = (0, uuid_1.v4)();
        if (!(await (0, redis_1.acquireLock)(key, owner, 30))) {
            throw new errors_1.ConflictError("Payment initiation is in progress");
        }
        try {
            const prisma = (0, database_1.getPrismaClient)();
            const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
            if (!booking || (booking.userId && booking.userId !== userId)) {
                throw new errors_1.NotFoundError("Booking not found");
            }
            if (booking.status === client_1.BookingStatus.CONFIRMED) {
                throw new errors_1.ValidationError("Booking is already confirmed and completed");
            }
            if (booking.status === client_1.BookingStatus.CANCELLED) {
                throw new errors_1.ValidationError("Cannot initiate payment for a cancelled booking");
            }
            const latestHold = await prisma.seatHold.findFirst({
                where: { bookingId: booking.id },
                orderBy: { createdAt: "desc" },
            });
            const cutoffMs = (env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS || 90) * 1000;
            if (!latestHold ||
                latestHold.status !== client_1.HoldStatus.ACTIVE ||
                new Date(latestHold.expiresAt).getTime() - Date.now() < cutoffMs) {
                throw new errors_1.ValidationError(`Seat hold is unavailable or expiring in less than ${env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS || 90} seconds.`);
            }
            const amount = Math.round((Number(booking.totalFare) - Number(booking.walletAmount)) * 100) / 100;
            const existingPayment = await prisma.payment.findFirst({
                where: {
                    bookingId: booking.id,
                    gateway: "CASHFREE",
                    status: {
                        in: [
                            client_1.PaymentStatus.PENDING,
                            client_1.PaymentStatus.PROCESSING,
                            client_1.PaymentStatus.SUCCESS,
                            client_1.PaymentStatus.TIMED_OUT,
                        ],
                    },
                },
                orderBy: { createdAt: "desc" },
            });
            let paymentId;
            let merchantTxnId;
            let gatewayOrderId;
            let paymentUrl;
            let sdkPayload;
            let baseMeta = {};
            if (existingPayment || booking.status === client_1.BookingStatus.PAYMENT_PENDING) {
                const previous = existingPayment;
                if (!previous ||
                    booking.status !== client_1.BookingStatus.PAYMENT_PENDING ||
                    previous.status !== client_1.PaymentStatus.PENDING ||
                    previous.gateway !== "CASHFREE" ||
                    previous.gatewayOrderId !== previous.merchantTxnId ||
                    Number(previous.amount) !== amount) {
                    throw new errors_1.ConflictError("This order is no longer available. Check booking status.");
                }
                if (!booking.userId && input.gatewayOrderId !== previous.gatewayOrderId) {
                    throw new errors_1.NotFoundError("Payment transaction not found");
                }
                if ((input.merchantTxnId && input.merchantTxnId !== previous.merchantTxnId) ||
                    (input.gatewayOrderId && input.gatewayOrderId !== previous.gatewayOrderId)) {
                    throw new errors_1.ConflictError("This order is no longer available. Check booking status.");
                }
                paymentId = previous.id;
                merchantTxnId = previous.merchantTxnId;
                gatewayOrderId = previous.gatewayOrderId;
                paymentUrl = `/api/${env_1.env.API_VERSION}/payments/checkout/${previous.merchantTxnId}`;
                baseMeta =
                    previous.metadata && typeof previous.metadata === "object"
                        ? { ...previous.metadata }
                        : {};
                const cachedQr = baseMeta.upiQr;
                if (cachedQr?.qrCode) {
                    const check = await orchestrator.verifyPayment("CASHFREE", {
                        bookingId: booking.id,
                        merchantTxnId,
                        gatewayOrderId,
                    });
                    if (check.success) {
                        await this.verifyPayment({ bookingId: booking.id, merchantTxnId, gatewayOrderId }, userId);
                        throw new errors_1.ConflictError("Payment already captured. Refreshing booking status.");
                    }
                    // Reuse active pending QR if an attempt is still in flight; otherwise issue fresh QR.
                    let canIssueFresh = false;
                    try {
                        sdkPayload = await this.reopenOrder(merchantTxnId, booking.id, amount);
                        canIssueFresh = true;
                    }
                    catch (err) {
                        if (err instanceof errors_1.ConflictError) {
                            return {
                                kind: "booking",
                                gateway: "CASHFREE",
                                bookingId: booking.id,
                                paymentId,
                                merchantTxnId,
                                gatewayOrderId,
                                cfPaymentId: cachedQr.cfPaymentId,
                                qrCode: cachedQr.qrCode,
                                channel: cachedQr.channel ?? "qrcode",
                                paymentUrl: cachedQr.paymentUrl ?? paymentUrl,
                                amount,
                                currency: "INR",
                                expiresAt: latestHold.expiresAt,
                            };
                        }
                        throw err;
                    }
                    if (!canIssueFresh) {
                        sdkPayload = undefined;
                    }
                }
            }
            else {
                const intent = await this.createCashfreeIntent({
                    bookingId: booking.id,
                    gateway: "CASHFREE",
                    paymentMode: "UPI",
                    redirectUrl: input.redirectUrl,
                }, userId);
                paymentId = intent.paymentId;
                merchantTxnId = intent.merchantTxnId;
                gatewayOrderId = intent.gatewayOrderId;
                paymentUrl = intent.paymentUrl;
                sdkPayload = intent.sdkPayload;
                baseMeta = { paymentUrl: intent.paymentUrl };
            }
            const qr = await orchestrator.createOrderQrCode({
                orderId: merchantTxnId,
                paymentSessionId: typeof sdkPayload?.paymentSessionId === "string"
                    ? sdkPayload.paymentSessionId
                    : undefined,
                expectedCustomerId: booking.id,
                expectedAmount: amount,
                useTerminal: input.useTerminal,
                clientDevice: input.clientDevice,
                clientOs: input.clientOs,
                clientBrowser: input.clientBrowser,
            });
            await prisma.payment.update({
                where: { id: paymentId },
                data: {
                    paymentMethod: "UPI_QR",
                    metadata: {
                        ...baseMeta,
                        upiQr: {
                            cfPaymentId: qr.cfPaymentId,
                            channel: qr.channel,
                            qrCode: qr.qrCode,
                            paymentUrl: qr.paymentUrl,
                            generatedAt: new Date().toISOString(),
                        },
                    },
                },
            });
            paymentLogger.info({
                bookingId: booking.id,
                paymentId,
                merchantTxnId,
                channel: qr.channel,
                cfPaymentId: qr.cfPaymentId,
            }, "Dynamic Cashfree UPI QR generated");
            return {
                kind: "booking",
                gateway: qr.gateway,
                bookingId: booking.id,
                paymentId,
                merchantTxnId,
                gatewayOrderId,
                cfPaymentId: qr.cfPaymentId,
                qrCode: qr.qrCode,
                channel: qr.channel,
                paymentUrl: qr.paymentUrl ?? paymentUrl,
                sdkPayload,
                amount,
                currency: "INR",
                expiresAt: latestHold.expiresAt,
            };
        }
        finally {
            await (0, redis_1.releaseLock)(key, owner).catch(() => paymentLogger.warn("Could not release payment intent lock"));
        }
    }
    async createPaymentIntent(input, userId, resume) {
        const key = `lock:payment-intent:${input.bookingId}`;
        const owner = (0, uuid_1.v4)();
        if (!(await (0, redis_1.acquireLock)(key, owner, 30)))
            throw new errors_1.ConflictError("Payment initiation is in progress");
        try {
            return await this.createCashfreeIntent(input, userId, resume);
        }
        finally {
            await (0, redis_1.releaseLock)(key, owner).catch(() => paymentLogger.warn("Could not release payment intent lock"));
        }
    }
    async reopenOrder(orderId, bookingId, amount) {
        const session = await payments_1.PaymentOrchestrator.getInstance().getAdapter("CASHFREE")
            .resumeSession(orderId, bookingId, amount);
        // The hold or payment may have changed while the gateway was responding.
        const current = await (0, database_1.getPrismaClient)().payment.findFirst({
            where: {
                bookingId, merchantTxnId: orderId, gatewayOrderId: orderId, gateway: "CASHFREE",
                status: client_1.PaymentStatus.PENDING, amount,
                booking: { status: client_1.BookingStatus.PAYMENT_PENDING, holds: { some: {
                            status: client_1.HoldStatus.ACTIVE,
                            expiresAt: { gt: new Date(Date.now() + env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS * 1000) },
                        } } },
            },
            select: { id: true },
        });
        if (!current)
            throw new errors_1.ConflictError("Checkout has changed. Check booking status.");
        return session;
    }
    async createCashfreeIntent(input, userId, resume) {
        const prisma = (0, database_1.getPrismaClient)();
        const booking = await prisma.booking.findUnique({
            where: { id: input.bookingId },
        });
        if (!booking || (booking.userId && booking.userId !== userId)) {
            throw new errors_1.NotFoundError("Booking not found");
        }
        if (booking.status === client_1.BookingStatus.CONFIRMED) {
            throw new errors_1.ValidationError("Booking is already confirmed and completed");
        }
        if (booking.status === client_1.BookingStatus.CANCELLED) {
            throw new errors_1.ValidationError("Cannot initiate payment for a cancelled booking");
        }
        const eligibleStatuses = [
            client_1.BookingStatus.HELD,
            client_1.BookingStatus.INITIATED,
            client_1.BookingStatus.PAYMENT_PENDING,
            client_1.BookingStatus.PAYMENT_FAILED,
        ];
        if (!eligibleStatuses.includes(booking.status)) {
            throw new errors_1.ValidationError(`Cannot initiate payment for booking in status ${booking.status}`);
        }
        // Reject checkout when the remaining hold cannot cover confirmation.
        const latestHold = await prisma.seatHold.findFirst({
            where: { bookingId: booking.id },
            orderBy: { createdAt: "desc" },
        });
        if (!latestHold || latestHold.status !== client_1.HoldStatus.ACTIVE) {
            throw new errors_1.ValidationError("An active seat hold is required");
        }
        {
            const now = Date.now();
            const expiresAt = new Date(latestHold.expiresAt).getTime();
            if (expiresAt < now) {
                throw new errors_1.ValidationError("Seat hold has expired. Please reselect your seats.");
            }
            const cutoffMs = (env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS || 90) * 1000;
            if (expiresAt - now < cutoffMs) {
                throw new errors_1.ValidationError(`Seat hold is expiring in less than ${env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS || 90} seconds. Please reselect your seats to ensure successful confirmation.`);
            }
        }
        const amount = Math.round((Number(booking.totalFare) - Number(booking.walletAmount)) * 100) / 100;
        // A local timer cannot prove that a previously issued order is unpayable.
        const existingPayment = await prisma.payment.findFirst({
            where: { bookingId: booking.id, gateway: "CASHFREE", status: { in: [client_1.PaymentStatus.PENDING, client_1.PaymentStatus.PROCESSING, client_1.PaymentStatus.SUCCESS, client_1.PaymentStatus.TIMED_OUT] } },
            orderBy: { createdAt: "desc" },
        });
        if (existingPayment || resume || booking.status === client_1.BookingStatus.PAYMENT_PENDING) {
            const previous = existingPayment;
            if (!previous || booking.status !== client_1.BookingStatus.PAYMENT_PENDING ||
                previous.status !== client_1.PaymentStatus.PENDING || previous.gateway !== "CASHFREE" ||
                previous.gatewayOrderId !== previous.merchantTxnId || Number(previous.amount) !== amount ||
                (resume && (previous.merchantTxnId !== resume.merchantTxnId ||
                    previous.gatewayOrderId !== resume.gatewayOrderId))) {
                throw new errors_1.ConflictError("This order is no longer available. Check booking status.");
            }
            const sdkPayload = await this.reopenOrder(previous.merchantTxnId, booking.id, amount);
            return {
                paymentId: previous.id,
                merchantTxnId: previous.merchantTxnId,
                amount,
                currency: "INR",
                gateway: previous.gateway,
                expiresAt: latestHold.expiresAt,
                paymentUrl: `/api/${env_1.env.API_VERSION}/payments/checkout/${previous.merchantTxnId}`,
                gatewayOrderId: previous.gatewayOrderId,
                sdkPayload,
            };
        }
        // Create the Cashfree order
        const orchestrator = payments_1.PaymentOrchestrator.getInstance();
        const intentResult = await orchestrator.createPaymentIntent({
            bookingId: booking.id,
            bookingNumber: booking.bookingNumber,
            // The version advances atomically with persistence. A lost HTTP response or
            // rolled back DB write must replay the same gateway mutation.
            merchantTxnId: (0, uuid_1.v5)(`aibus:checkout:${booking.id}:${booking.version}`, uuid_1.v5.URL),
            amount,
            currency: "INR",
            customerName: booking.contactName,
            customerEmail: booking.contactEmail,
            customerPhone: booking.contactPhone,
            expiresAt: latestHold.expiresAt,
            paymentMode: input.paymentMode,
            redirectUrl: input.redirectUrl,
        }, input.gateway);
        const payment = await prisma.$transaction(async (tx) => {
            const changed = await tx.booking.updateMany({
                where: { id: booking.id, version: booking.version, status: { in: eligibleStatuses },
                    holds: { some: { id: latestHold.id, status: client_1.HoldStatus.ACTIVE, expiresAt: { gt: new Date(Date.now() + env_1.env.PAYMENT_HOLD_CUTOFF_SECONDS * 1000) } } } },
                data: { status: client_1.BookingStatus.PAYMENT_PENDING, version: { increment: 1 } },
            });
            if (!changed.count)
                throw new errors_1.ConflictError("Booking state changed during payment initiation");
            return tx.payment.create({
                data: {
                    bookingId: booking.id,
                    userId: userId ?? booking.userId ?? null,
                    amount,
                    currency: "INR",
                    status: client_1.PaymentStatus.PENDING,
                    gateway: intentResult.gateway,
                    paymentMethod: input.paymentMode,
                    merchantTxnId: intentResult.merchantTxnId,
                    gatewayOrderId: intentResult.gatewayOrderId,
                    metadata: {
                        paymentUrl: intentResult.paymentUrl,
                        upiIntentUrl: intentResult.upiIntentUrl,
                    },
                },
            });
        });
        paymentLogger.info({
            bookingId: booking.id,
            paymentId: payment.id,
            gateway: intentResult.gateway,
            merchantTxnId: intentResult.merchantTxnId,
            amount,
        }, "Payment intent created successfully via orchestrator");
        return {
            paymentId: payment.id,
            expiresAt: latestHold.expiresAt,
            merchantTxnId: intentResult.merchantTxnId,
            amount,
            currency: "INR",
            gateway: intentResult.gateway,
            paymentUrl: intentResult.paymentUrl,
            upiIntentUrl: intentResult.upiIntentUrl,
            gatewayOrderId: intentResult.gatewayOrderId,
            sdkPayload: intentResult.sdkPayload,
        };
    }
    // A late failed attempt must not fail a replacement order or a captured booking.
    async recordFailure(payment, webhook = false) {
        return (0, database_1.getPrismaClient)().$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR UPDATE`;
            const changed = await tx.payment.updateMany({
                where: { id: payment.id, status: { in: [client_1.PaymentStatus.PENDING, client_1.PaymentStatus.PROCESSING] } },
                data: { status: client_1.PaymentStatus.FAILED, ...(webhook && { webhookVerified: true }) },
            });
            if (!changed.count)
                return false;
            const booking = await tx.booking.updateMany({
                where: {
                    id: payment.bookingId, status: client_1.BookingStatus.PAYMENT_PENDING,
                    payments: { none: { id: { not: payment.id }, status: { in: [
                                    client_1.PaymentStatus.PENDING, client_1.PaymentStatus.PROCESSING, client_1.PaymentStatus.SUCCESS,
                                ] } } },
                },
                data: { status: client_1.BookingStatus.PAYMENT_FAILED },
            });
            return booking.count > 0;
        });
    }
    async verifyPayment(input, userId, fromWebhook = false, options) {
        const isWebhookSource = options?.source ? options.source === "webhook" : fromWebhook;
        const prisma = (0, database_1.getPrismaClient)();
        const payment = await prisma.payment.findUnique({
            where: { merchantTxnId: input.merchantTxnId },
            include: { booking: true },
        });
        if (!payment ||
            payment.bookingId !== input.bookingId ||
            (input.gatewayOrderId !== undefined && input.gatewayOrderId !== payment.gatewayOrderId) ||
            (!fromWebhook &&
                (payment.booking.userId
                    ? payment.booking.userId !== userId
                    : input.gatewayOrderId !== payment.gatewayOrderId))) {
            throw new errors_1.NotFoundError("Payment transaction not found");
        }
        let currentPayment = payment;
        if (!bookingOutcome_1.settledPaymentStatuses.includes(payment.status) &&
            payment.gateway === "CASHFREE") {
            let verified;
            try {
                verified = await payments_1.PaymentOrchestrator.getInstance().verifyPayment("CASHFREE", {
                    bookingId: payment.bookingId,
                    merchantTxnId: payment.merchantTxnId,
                    gatewayOrderId: payment.gatewayOrderId ?? undefined,
                    gatewayPaymentId: input.gatewayPaymentId ||
                        (payment.status === client_1.PaymentStatus.FAILED ? undefined : payment.gatewayPaymentId || undefined),
                });
            }
            catch {
                paymentLogger.warn({ paymentId: payment.id }, "Cashfree verification deferred to recovery");
                return {
                    status: "PENDING",
                    payment: { id: payment.id, status: payment.status, gateway: payment.gateway, amount: Number(payment.amount), gatewayPaymentId: payment.gatewayPaymentId },
                    booking: payment.booking,
                };
            }
            if (verified.success &&
                Math.round(Number(verified.amount) * 100) ===
                    Math.round(Number(payment.amount) * 100) &&
                verified.gatewayPaymentId) {
                const createdRefundKeys = [];
                await prisma.$transaction(async (tx) => {
                    await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR UPDATE`;
                    await (0, expireCheckout_1.releaseExpiredReservation)(tx, payment.bookingId, 0);
                    // Persist capture even if a hold has expired. A captured payment must never disappear.
                    const captured = await tx.payment.updateMany({
                        where: {
                            id: payment.id,
                            status: {
                                notIn: [
                                    client_1.PaymentStatus.SUCCESS,
                                    client_1.PaymentStatus.REFUNDED,
                                    client_1.PaymentStatus.PARTIALLY_REFUNDED,
                                ],
                            },
                        },
                        data: {
                            status: client_1.PaymentStatus.SUCCESS,
                            gatewayPaymentId: verified.gatewayPaymentId,
                            webhookVerified: isWebhookSource || payment.webhookVerified,
                        },
                    });
                    if (!captured.count)
                        return;
                    const currentBooking = await tx.booking.findUniqueOrThrow({
                        where: { id: payment.bookingId },
                    });
                    if (currentBooking.status === client_1.BookingStatus.HOLD_EXPIRED ||
                        currentBooking.status === client_1.BookingStatus.CANCELLED ||
                        currentBooking.status === client_1.BookingStatus.BOOKING_FAILED) {
                        const key = `late-capture:${payment.id}`;
                        await tx.refund.createMany({
                            data: [
                                {
                                    bookingId: payment.bookingId,
                                    paymentId: payment.id,
                                    userId: payment.userId,
                                    amount: payment.amount,
                                    status: "PENDING",
                                    destination: "ORIGINAL_PAYMENT_METHOD",
                                    idempotencyKey: key,
                                    reason: "Payment captured after checkout expired or closed",
                                },
                            ],
                            skipDuplicates: true,
                        });
                        createdRefundKeys.push(key);
                        if (currentBooking.status === client_1.BookingStatus.HOLD_EXPIRED) {
                            await tx.booking.update({
                                where: { id: payment.bookingId },
                                data: { status: client_1.BookingStatus.BOOKING_FAILED },
                            });
                        }
                    }
                    const otherCapture = currentBooking.paidPaymentId ? currentBooking.paidPaymentId !== payment.id : await tx.payment.findFirst({
                        where: {
                            bookingId: payment.bookingId,
                            id: { not: payment.id },
                            gateway: "CASHFREE",
                            status: {
                                in: [
                                    client_1.PaymentStatus.SUCCESS,
                                    client_1.PaymentStatus.REFUNDED,
                                    client_1.PaymentStatus.PARTIALLY_REFUNDED,
                                ],
                            },
                        },
                    });
                    if (otherCapture &&
                        currentBooking.status !== client_1.BookingStatus.HOLD_EXPIRED &&
                        currentBooking.status !== client_1.BookingStatus.CANCELLED &&
                        currentBooking.status !== client_1.BookingStatus.BOOKING_FAILED) {
                        const key = `duplicate-capture:${payment.id}`;
                        await tx.refund.createMany({
                            data: [
                                {
                                    bookingId: payment.bookingId,
                                    paymentId: payment.id,
                                    userId: payment.userId,
                                    amount: payment.amount,
                                    status: "PENDING",
                                    destination: "ORIGINAL_PAYMENT_METHOD",
                                    idempotencyKey: key,
                                    reason: "Duplicate captured payment",
                                },
                            ],
                            skipDuplicates: true,
                        });
                        createdRefundKeys.push(key);
                        return;
                    }
                    await tx.booking.updateMany({
                        where: {
                            id: payment.bookingId,
                            status: {
                                in: [
                                    client_1.BookingStatus.HELD,
                                    client_1.BookingStatus.PAYMENT_PENDING,
                                    client_1.BookingStatus.PAYMENT_FAILED,
                                ],
                            },
                        },
                        data: {
                            status: client_1.BookingStatus.PAYMENT_SUCCESS,
                            paidPaymentId: payment.id,
                            version: { increment: 1 },
                        },
                    });
                });
                if (createdRefundKeys.length > 0 && typeof prisma.refund?.findMany === "function") {
                    const pendingRefunds = await prisma.refund.findMany({
                        where: { idempotencyKey: { in: createdRefundKeys }, status: "PENDING" },
                        select: { id: true },
                    });
                    for (const r of pendingRefunds) {
                        await (0, queues_1.addJob)(constants_1.QueueName.REFUND_PROCESSING, "process-refund", { refundId: r.id }, {
                            jobId: `refund-${r.id}`,
                            attempts: 8,
                            backoff: { type: "exponential", delay: 30000 },
                        }).catch(() => { });
                    }
                }
            }
            else if (verified.status === "FAILED") {
                await this.recordFailure(payment);
            }
            currentPayment = await prisma.payment.findUniqueOrThrow({
                where: { id: payment.id },
                include: { booking: true },
            });
        }
        const booking = await prisma.booking.findUniqueOrThrow({
            where: { id: payment.bookingId },
            include: { seats: true, passengers: true, ticket: true, refunds: true },
        });
        if (bookingOutcome_1.settledPaymentStatuses.includes(currentPayment.status) &&
            ["PAYMENT_SUCCESS", "BOOKING_REQUESTED", "BOOKING_UNKNOWN"].includes(booking.status)) {
            (0, bookingEvents_1.emitBookingStatus)({
                bookingId: booking.id,
                status: booking.status,
                paymentStatus: currentPayment.status,
            });
            // Database state is the durable work source. The recovery scanner repairs a lost enqueue.
            const queued = await (0, queues_1.addJob)(constants_1.QueueName.BOOKING_RECONCILIATION, "complete-paid-booking", { bookingId: booking.id, providerHoldId: booking.providerHoldId }, {
                jobId: `booking-${booking.id}`,
                attempts: 8,
                backoff: { type: "exponential", delay: 5000 },
            });
            if (!queued && booking.status === "PAYMENT_SUCCESS" && booking.providerHoldId && process.env.NODE_ENV !== "test") {
                // Fast-path async confirmation when Redis/BullMQ is unavailable so users don't wait for recovery loop.
                setImmediate(() => {
                    void this.bookingsService.confirmBooking(booking.id).catch((err) => {
                        paymentLogger.warn({ err, bookingId: booking.id }, "Fast-path async booking confirmation deferred to recovery scanner");
                    });
                });
            }
        }
        else if (currentPayment.status === client_1.PaymentStatus.FAILED || booking.status === client_1.BookingStatus.PAYMENT_FAILED) {
            (0, bookingEvents_1.emitBookingStatus)({
                bookingId: booking.id,
                status: booking.status,
                paymentStatus: currentPayment.status,
            });
        }
        else if (booking.status === client_1.BookingStatus.BOOKING_FAILED) {
            (0, bookingEvents_1.emitBookingStatus)({
                bookingId: booking.id,
                status: booking.status,
                paymentStatus: currentPayment.status,
            });
        }
        return {
            status: (0, bookingOutcome_1.paymentOutcome)(booking.status, currentPayment.status),
            payment: {
                id: currentPayment.id,
                status: currentPayment.status,
                gateway: currentPayment.gateway,
                amount: Number(currentPayment.amount),
                gatewayPaymentId: currentPayment.gatewayPaymentId,
            },
            booking,
        };
    }
    /**
     * Cashfree Webhook Ingestion & Processing
     * Authenticates the original body and reconciles successful attempts.
     */
    async handleCashfreeWebhook(rawBody, headers) {
        const prisma = (0, database_1.getPrismaClient)();
        const cashfreeAdapter = payments_1.PaymentOrchestrator.getInstance().getAdapter("CASHFREE");
        if (typeof rawBody !== "string" ||
            !cashfreeAdapter.verifyWebhookSignature(rawBody, headers)) {
            throw new errors_1.AuthorizationError("Invalid Cashfree webhook signature");
        }
        const event = cashfreeAdapter.parseWebhookPayload(rawBody);
        const { eventId, eventType, gatewayOrderId: orderId, gatewayPaymentId: paymentId, gatewayRefundId, amount } = event;
        if (!eventId || !orderId || !amount || event.status === "IGNORED")
            return { status: "IGNORED" };
        // Acknowledge only after a durable write. No provider calls on the delivery path.
        const inserted = await prisma.webhookEvent.createMany({
            data: [{
                    eventId, gateway: "CASHFREE", eventType, verified: true,
                    payload: { orderId, paymentId, gatewayRefundId, amount, status: event.status },
                }],
            skipDuplicates: true,
        });
        const receipt = await prisma.webhookEvent.findUniqueOrThrow({ where: { eventId } });
        const stored = receipt.payload;
        if (!receipt.verified || receipt.eventType !== eventType || stored?.orderId !== orderId ||
            stored.paymentId !== paymentId || (stored.amount !== undefined && stored.amount !== amount))
            throw new errors_1.ValidationError("Webhook receipt does not match the original order");
        if (!receipt.processed && stored.amount === undefined) {
            // Older receipts omitted the signed amount. Upgrade only on validated redelivery.
            await prisma.webhookEvent.updateMany({
                where: { id: receipt.id, processed: false },
                data: { payload: { orderId, paymentId, gatewayRefundId, amount, status: event.status } },
            });
        }
        if (inserted.count || (!receipt.processed && stored.amount === undefined)) {
            setImmediate(() => {
                void this.processCashfreeReceipt(receipt.id).catch(() => paymentLogger.warn({ eventId }, "Cashfree receipt deferred to recovery"));
            });
        }
        return { status: "OK" };
    }
    async processCashfreeReceipt(id) {
        const prisma = (0, database_1.getPrismaClient)();
        const receipt = await prisma.webhookEvent.findUniqueOrThrow({ where: { id } });
        if (receipt.processed || !receipt.verified || receipt.gateway !== "CASHFREE")
            return;
        const { orderId, paymentId, amount, gatewayRefundId, status } = receipt.payload;
        if (!orderId || !amount)
            throw new Error("Incomplete Cashfree receipt");
        if (receipt.eventType === "REFUND_STATUS_WEBHOOK") {
            const { processRefund } = await Promise.resolve().then(() => __importStar(require("../../jobs")));
            // A refund event can only trigger a status lookup on its own accepted refund.
            // It must never initiate a new refund or retry a different partial refund.
            if (!gatewayRefundId)
                throw new Error("Incomplete Cashfree refund receipt");
            const refund = await prisma.refund.findFirst({
                where: {
                    gatewayRefundId, amount,
                    payment: { gateway: "CASHFREE", gatewayOrderId: orderId, gatewayPaymentId: paymentId },
                    destination: "ORIGINAL_PAYMENT_METHOD",
                },
                select: { id: true, status: true },
            });
            if (!refund)
                throw new Error("Cashfree refund is not recorded locally");
            if (refund.status !== "COMPLETED" && refund.status !== "REVERSED") {
                await processRefund({ refundId: refund.id, expectedGatewayRefundId: gatewayRefundId });
                if (status === "SUCCESS" && !(await prisma.refund.findFirst({
                    where: { id: refund.id, status: "COMPLETED" }, select: { id: true },
                })))
                    throw new Error("Cashfree refund reconciliation is pending");
            }
        }
        else if (receipt.eventType === "PAYMENT_SUCCESS_WEBHOOK" && paymentId) {
            await this.reconcileCashfreeCapture(orderId, paymentId, amount);
        }
        else {
            throw new Error("Unsupported Cashfree receipt");
        }
        await prisma.webhookEvent.update({
            where: { id }, data: { processed: true, processedAt: new Date() },
        });
    }
    async reconcileCashfreeCapture(orderId, paymentId, amount) {
        const prisma = (0, database_1.getPrismaClient)();
        const payment = await prisma.payment.findFirst({
            where: { gateway: "CASHFREE", gatewayOrderId: orderId },
        });
        if (payment) {
            if (Math.round(Number(payment.amount) * 100) !==
                Math.round(amount * 100))
                throw new errors_1.ValidationError("Webhook amount or payment identifier mismatch");
            const result = await this.verifyPayment({
                bookingId: payment.bookingId,
                merchantTxnId: payment.merchantTxnId,
                gatewayPaymentId: paymentId,
            }, undefined, true, { source: "webhook" });
            if (!bookingOutcome_1.settledPaymentStatuses.includes(result.payment.status))
                throw new Error("Captured payment reconciliation is pending");
            if (result.payment.gatewayPaymentId !== paymentId)
                throw new errors_1.ValidationError("Webhook does not match the settled payment");
            // Client verification may already have captured this order before delivery.
            if (!payment.webhookVerified)
                await prisma.payment.updateMany({
                    where: { id: payment.id, gatewayPaymentId: paymentId, webhookVerified: false },
                    data: { webhookVerified: true },
                });
        }
        else {
            const topup = await prisma.walletTopup.findFirst({
                where: { gateway: "CASHFREE", gatewayOrderId: orderId },
            });
            if (topup) {
                if (Number(topup.amount) !== amount)
                    throw new errors_1.ValidationError("Top-up amount mismatch");
                await agents_service_1.AgentsService.getInstance().confirmTopup(topup.merchantTxnId, paymentId, topup.agentId, "webhook");
            }
            else {
                if (orderId.startsWith("WTOPUP-")) {
                    const customer = await prisma.customerTopup.findUnique({ where: { merchantTxnId: orderId } });
                    if (!customer || Number(customer.amount) !== amount)
                        throw new errors_1.ValidationError("Top-up amount mismatch");
                    const { UsersService } = await Promise.resolve().then(() => __importStar(require("../users/users.service")));
                    await UsersService.getInstance().settleWalletTopup(orderId, paymentId);
                }
                else {
                    throw new Error("Cashfree order is not recorded locally");
                }
            }
        }
    }
    /**
     * B2B Agent Wallet Debit Payment
     * Deducts net fare (grossFare - commissionAmt) from agent wallet with optimistic concurrency,
     * posts balanced double-entry ledger entries, and confirms booking.
     */
    async payWithWallet(bookingId, agentId, userId) {
        const prisma = (0, database_1.getPrismaClient)();
        const booking = await prisma.booking.findUnique({
            where: { id: bookingId },
            include: {
                commissionSnapshot: true,
            },
        });
        if (!booking) {
            throw new errors_1.NotFoundError("Booking not found");
        }
        if (booking.agentId !== agentId) {
            throw new errors_1.AuthorizationError("Booking does not belong to this agent organization");
        }
        if (booking.status === client_1.BookingStatus.CONFIRMED) {
            return {
                success: true,
                booking,
                message: "Booking is already confirmed",
            };
        }
        if (booking.status !== client_1.BookingStatus.HELD) {
            throw new errors_1.ValidationError(`Cannot pay for booking in status ${booking.status}`);
        }
        // Verify hold validity if hold exists
        const latestHold = await prisma.seatHold.findFirst({
            where: { bookingId: booking.id },
            orderBy: { createdAt: "desc" },
        });
        if (!latestHold ||
            latestHold.status !== client_1.HoldStatus.ACTIVE ||
            latestHold.expiresAt.getTime() <= Date.now()) {
            throw new errors_1.ValidationError("Seat hold has expired. Please reselect your seats.");
        }
        // Fetch and validate agent wallet
        const wallet = await prisma.agentWallet.findUnique({
            where: { agentId },
        });
        if (!wallet) {
            throw new errors_1.NotFoundError("Agent wallet not found");
        }
        if (wallet.isFrozen) {
            throw new errors_1.AuthorizationError(`Agent wallet is frozen: ${wallet.frozenReason || "Contact platform administration"}`);
        }
        const grossFare = Number(booking.totalFare);
        const commissionAmt = booking.commissionSnapshot
            ? Number(booking.commissionSnapshot.commissionAmt)
            : 0;
        const netFare = Math.max(0, grossFare - commissionAmt);
        const cashBal = Number(wallet.cashBalance);
        const creditLimit = Number(wallet.creditLimit);
        const creditUsed = Number(wallet.creditUsed);
        const availableCredit = Math.max(0, creditLimit - creditUsed);
        const totalAvailable = cashBal + availableCredit;
        if (totalAvailable < netFare) {
            throw new errors_1.ValidationError(`Insufficient funds. Required: ₹${netFare.toFixed(2)}, Available: ₹${totalAvailable.toFixed(2)} (Cash: ₹${cashBal.toFixed(2)}, Credit: ₹${availableCredit.toFixed(2)})`);
        }
        // Execute atomic wallet debit + double-entry ledger posting + payment creation
        const txResult = await prisma.$transaction(async (tx) => {
            const claim = await tx.booking.updateMany({
                where: { id: booking.id, status: client_1.BookingStatus.HELD },
                data: {
                    status: client_1.BookingStatus.PAYMENT_SUCCESS,
                    version: { increment: 1 },
                },
            });
            if (!claim.count)
                throw new errors_1.ConflictError("Booking has already been claimed for payment");
            let newCash = cashBal;
            let newCreditUsed = creditUsed;
            if (cashBal >= netFare) {
                newCash = cashBal - netFare;
            }
            else {
                const shortfall = netFare - cashBal;
                newCash = 0;
                newCreditUsed = creditUsed + shortfall;
            }
            // Optimistic locking update
            const updateResult = await tx.agentWallet.updateMany({
                where: { id: wallet.id, version: wallet.version, isFrozen: false },
                data: {
                    cashBalance: newCash,
                    creditUsed: newCreditUsed,
                    totalSpent: { increment: netFare },
                    totalCommission: { increment: commissionAmt },
                    version: { increment: 1 },
                },
            });
            if (updateResult.count === 0) {
                throw new errors_1.ConflictError("Concurrent wallet modification detected. Please try again.");
            }
            // Post double-entry balanced ledger batch
            const idempotencyPrefix = `BOOKING-${booking.id}`;
            const ledgerLines = (0, ledger_1.buildBookingPaymentLines)({
                bookingId: booking.id,
                agentId,
                netFare,
                commissionAmt,
                grossFare,
                idempotencyPrefix,
            });
            const ledgerData = (0, ledger_1.buildLedgerPostingData)({
                agentId,
                bookingId: booking.id,
                referenceId: booking.bookingNumber,
                createdBy: userId || "AGENT",
                lines: ledgerLines,
            });
            await tx.ledgerEntry.createMany({
                data: ledgerData,
                skipDuplicates: true,
            });
            // Create Payment record
            const merchantTxnId = `WALLET-${booking.bookingNumber}-${Date.now()}`;
            const payment = await tx.payment.create({
                data: {
                    bookingId: booking.id,
                    userId: userId ?? booking.userId ?? null,
                    merchantTxnId,
                    amount: netFare,
                    status: client_1.PaymentStatus.SUCCESS,
                    gateway: "WALLET",
                    paymentMethod: "WALLET",
                    metadata: {
                        cashDebited: cashBal - newCash,
                        creditDebited: newCreditUsed - creditUsed,
                    },
                },
            });
            await tx.booking.update({ where: { id: booking.id }, data: { paidPaymentId: payment.id } });
            return { payment, netFare, commissionAmt };
        });
        paymentLogger.info({ bookingId: booking.id, agentId, netFare: txResult.netFare }, "Agent wallet debited and ledger posted — confirming booking");
        // Confirm booking with upstream provider
        const confirmedBooking = await this.bookingsService.confirmBooking(booking.id);
        return {
            success: true,
            booking: confirmedBooking,
            payment: txResult.payment,
            netFarePaid: txResult.netFare,
            commissionEarned: txResult.commissionAmt,
        };
    }
    async generateCheckoutHtml(merchantTxnId, nonce) {
        const payment = await (0, database_1.getPrismaClient)().payment.findUnique({
            where: { merchantTxnId },
            include: { booking: { select: { status: true, holds: { orderBy: { createdAt: 'desc' }, take: 1 } } } },
        });
        const hold = payment?.booking.holds[0];
        if (payment?.gateway !== 'CASHFREE' || payment.status !== 'PENDING' ||
            payment.booking.status !== 'PAYMENT_PENDING' || hold?.status !== 'ACTIVE' ||
            hold.expiresAt.getTime() <= Date.now() || payment.gatewayOrderId !== merchantTxnId)
            throw new errors_1.NotFoundError('Checkout is unavailable');
        const sdk = await this.reopenOrder(merchantTxnId, payment.bookingId, Number(payment.amount));
        const environment = sdk.environment;
        const payload = JSON.stringify({
            environment,
            paymentSessionId: sdk.paymentSessionId,
            bookingId: payment.bookingId,
            merchantTxnId,
            returnUrl: env_1.env.CASHFREE_RETURN_URL || "",
        }).replace(/</g, '\\u003c');
        return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>AiBus checkout</title>
<style>
body{font:16px/1.5 system-ui,-apple-system,sans-serif;margin:0;background:#f6f7fb;color:#20283e}
main{max-width:26rem;margin:10vh auto;padding:24px;background:#fff;border-radius:20px;box-shadow:0 12px 32px rgba(20,24,40,.08)}
h1{font-size:1.35rem;margin:.5rem 0}button{border:0;border-radius:14px;color:#fff;background:#d63941;
font:inherit;font-weight:700;min-height:50px;width:100%;cursor:pointer}button:disabled{opacity:.65;cursor:not-allowed}
.status{color:#4b5563;font-size:.95rem}.err{color:#b91c1c;font-weight:600}
.alt{display:inline-block;margin-top:12px;color:#3b49df;font-weight:600;text-decoration:none}
</style></head>
<body><main><strong>AiBus</strong><h1>Pay ₹${Number(payment.amount).toFixed(2)} with Cashfree</h1>
<p id="status" class="status" role="status">Loading Cashfree secure checkout…</p>
<button id="pay" disabled>Continue to Cashfree</button>
<p class="status">After payment, you will be redirected back to AiBus. If debited, check booking status before trying again.</p>
<a id="fallback-link" class="alt" hidden>Check booking status</a></main>
<script nonce="${nonce}">
const session = ${payload};
const statusEl = document.getElementById('status');
const button = document.getElementById('pay');
const fallbackLink = document.getElementById('fallback-link');
let cfInstance = null;
let launching = false;
if (session.returnUrl) {
  fallbackLink.href = session.returnUrl.replace('{order_id}', encodeURIComponent(session.merchantTxnId));
  fallbackLink.hidden = false;
}
function getCashfreeInstance() {
  if (cfInstance) return cfInstance;
  if (typeof window.Cashfree !== 'function') {
    throw new Error('Cashfree SDK did not initialize.');
  }
  cfInstance = window.Cashfree({ mode: session.environment });
  return cfInstance;
}
async function launchCheckout(isAuto) {
  if (launching) return;
  launching = true;
  button.disabled = true;
  statusEl.className = 'status';
  statusEl.textContent = 'Opening Cashfree secure payment page…';
  try {
    const cf = getCashfreeInstance();
    const isMobileWebView =
      typeof window.Android !== 'undefined' ||
      /Android|wv/i.test(navigator.userAgent || '') ||
      window.innerWidth < 768;
    const target = isMobileWebView ? '_self' : '_modal';
    const result = await cf.checkout({
      paymentSessionId: session.paymentSessionId,
      redirectTarget: target,
    });
    if (result && result.redirect) {
      statusEl.textContent = 'Redirecting to Cashfree…';
      return;
    }
    if (result && result.paymentDetails) {
      statusEl.textContent = 'Payment finished. Verifying status…';
      if (fallbackLink.href) window.location.assign(fallbackLink.href);
      return;
    }
    if (result && result.error) {
      const msg = result.error.message || 'Cashfree checkout closed before payment completed.';
      if (target === '_modal' && result.error.type === 'atom_load_error') {
        const retry = await cf.checkout({
          paymentSessionId: session.paymentSessionId,
          redirectTarget: '_self',
        });
        if (retry && retry.redirect) return;
      }
      statusEl.className = 'status err';
      statusEl.textContent = msg;
    } else if (!isAuto) {
      statusEl.textContent = 'Checkout closed. Tap Continue to Cashfree to retry.';
    }
  } catch (err) {
    statusEl.className = 'status err';
    statusEl.textContent = (err && err.message) ? err.message : 'Could not open checkout. Check your connection and tap Continue to Cashfree.';
  } finally {
    launching = false;
    button.disabled = false;
  }
}
button.onclick = () => launchCheckout(false);
const script = document.createElement('script');
script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
script.onload = () => {
  button.disabled = false;
  statusEl.textContent = 'Tap Continue to Cashfree or wait a moment…';
  setTimeout(() => {
    try { getCashfreeInstance(); } catch {}
    launchCheckout(true);
  }, 180);
};
script.onerror = () => {
  statusEl.className = 'status err';
  statusEl.textContent = 'Could not load Cashfree. Check your network and tap Retry.';
  button.textContent = 'Retry Cashfree';
  button.disabled = false;
  button.onclick = () => location.reload();
};
document.head.appendChild(script);
</script></body></html>`;
    }
}
exports.PaymentsService = PaymentsService;
//# sourceMappingURL=payments.service.js.map