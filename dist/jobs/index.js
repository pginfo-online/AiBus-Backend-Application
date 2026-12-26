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
exports.startBookingReconciliationWorker = startBookingReconciliationWorker;
exports.reconcileBooking = reconcileBooking;
exports.startHoldExpiryWorker = startHoldExpiryWorker;
exports.startRefundWorker = startRefundWorker;
exports.processRefund = processRefund;
exports.startNotificationWorkers = startNotificationWorkers;
exports.startTicketGenerationWorker = startTicketGenerationWorker;
exports.startLedgerReconciliationWorker = startLedgerReconciliationWorker;
exports.scheduleDailyReconciliationJob = scheduleDailyReconciliationJob;
exports.startPaymentReconciliationWorker = startPaymentReconciliationWorker;
exports.initializeWorkers = initializeWorkers;
const coupons_service_1 = require("../modules/coupons/coupons.service");
const queues_1 = require("../infrastructure/queues");
const constants_1 = require("../shared/constants");
const database_1 = require("../infrastructure/database");
const gdsAdapter_1 = require("../providers/gds/gdsAdapter");
const logger_1 = require("../infrastructure/logger");
const client_1 = require("@prisma/client");
const env_1 = require("../config/env");
const ledger_management_service_1 = require("../modules/admin/ledger-management/ledger-management.service");
const ledger_1 = require("../infrastructure/ledger");
const bookings_service_1 = require("../modules/bookings/bookings.service");
const bookingEvents_1 = require("../modules/bookings/bookingEvents");
const bookingOutcome_1 = require("../modules/bookings/bookingOutcome");
const payments_1 = require("../infrastructure/payments");
const workerLogger = logger_1.logger.child({ module: "background-workers" });
/**
 * 1. Booking Reconciliation Worker
 * Resolves BOOKING_UNKNOWN states caused by network timeouts during BookSeats call
 */
function startBookingReconciliationWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.BOOKING_RECONCILIATION, async (job) => reconcileBooking(job.data));
}
async function reconcileBooking(data) {
    const gdsAdapter = gdsAdapter_1.GdsAdapter.getInstance();
    const { bookingId, providerHoldId } = data;
    const prisma = (0, database_1.getPrismaClient)();
    workerLogger.info({ bookingId, providerHoldId }, "Reconciling unknown booking with GDS...");
    const booking = await prisma.booking.findUnique({
        where: { id: bookingId },
    });
    if (!booking ||
        (booking.status !== client_1.BookingStatus.PAYMENT_SUCCESS &&
            booking.status !== client_1.BookingStatus.BOOKING_UNKNOWN &&
            booking.status !== client_1.BookingStatus.BOOKING_REQUESTED &&
            booking.status !== client_1.BookingStatus.BOOKING_FAILED)) {
        workerLogger.info({ bookingId }, "Booking is not in UNKNOWN status, skipping reconciliation");
        return;
    }
    if (booking.status === client_1.BookingStatus.PAYMENT_SUCCESS) {
        await bookings_service_1.BookingsService.getInstance().confirmBooking(bookingId);
        return;
    }
    if (booking.status === client_1.BookingStatus.BOOKING_REQUESTED &&
        Date.now() - booking.updatedAt.getTime() < 90000)
        throw new Error("Provider request is still in flight");
    const statusResponse = booking.status === client_1.BookingStatus.BOOKING_FAILED
        ? { Status: -1, TicketNo: undefined, PNRNo: undefined }
        : await gdsAdapter.checkBookingStatus(providerHoldId);
    if (statusResponse.Status === 1 &&
        statusResponse.TicketNo &&
        statusResponse.PNRNo) {
        // Booking was confirmed at provider! Atomically update booking + create ticket
        await prisma.$transaction(async (tx) => {
            const claim = await tx.booking.updateMany({
                where: {
                    id: bookingId,
                    status: {
                        in: [
                            client_1.BookingStatus.BOOKING_UNKNOWN,
                            client_1.BookingStatus.BOOKING_REQUESTED,
                        ],
                    },
                },
                data: {
                    status: client_1.BookingStatus.CONFIRMED,
                    providerTicketNo: statusResponse.TicketNo,
                    providerPnrNo: statusResponse.PNRNo,
                    confirmedAt: new Date(),
                },
            });
            if (!claim.count)
                return;
            await tx.seatHold.updateMany({
                where: { bookingId },
                data: { status: client_1.HoldStatus.CONVERTED },
            });
            // Create Ticket record idempotently using actual 3rd party provider TicketNo
            const existingTicket = await tx.ticket.findUnique({
                where: { bookingId },
            });
            const ticketNumber = String(statusResponse.TicketNo);
            if (!existingTicket) {
                await tx.ticket.create({
                    data: {
                        bookingId,
                        ticketNumber,
                        pnrNumber: String(statusResponse.PNRNo),
                        status: client_1.TicketStatus.ISSUED,
                        bookingSnapshot: booking,
                    },
                });
            }
            else {
                await tx.ticket.update({
                    where: { id: existingTicket.id },
                    data: { ticketNumber, pnrNumber: String(statusResponse.PNRNo), status: client_1.TicketStatus.ISSUED },
                });
            }
        });
        await (await Promise.resolve().then(() => __importStar(require("../infrastructure/queues")))).addJob(constants_1.QueueName.TICKET_GENERATION, "enrich-ticket", { bookingId }, { jobId: `ticket-${bookingId}` });
        // Queue confirmation notifications
        try {
            const { addJob } = await Promise.resolve().then(() => __importStar(require("../infrastructure/queues")));
            await addJob(constants_1.QueueName.NOTIFICATION_EMAIL, "booking-confirmation-email", {
                bookingId,
                recipient: booking.contactEmail,
                bookingNumber: booking.bookingNumber,
            });
            await addJob(constants_1.QueueName.NOTIFICATION_SMS, "booking-confirmation-sms", {
                bookingId,
                recipient: booking.contactPhone,
                bookingNumber: booking.bookingNumber,
            });
        }
        catch (queueErr) {
            workerLogger.warn({ queueErr }, "Failed to queue notifications after reconciliation confirm");
        }
        workerLogger.info({ bookingId }, "Reconciliation SUCCESS: Booking marked CONFIRMED and ticket issued");
        (0, bookingEvents_1.emitBookingStatus)({
            bookingId,
            status: client_1.BookingStatus.CONFIRMED,
            paymentStatus: client_1.PaymentStatus.SUCCESS,
            ticketNumber: String(statusResponse.TicketNo),
            pnrNumber: String(statusResponse.PNRNo),
        });
    }
    else if (statusResponse.Status === -1 || statusResponse.Status === -2) {
        if (statusResponse.Status === -2 &&
            Date.now() - booking.createdAt.getTime() < 15 * 60 * 1000)
            throw new Error("Provider hold not found yet; waiting for a definitive outcome");
        const refund = await prisma.$transaction(async (tx) => {
            const key = `booking-failure:${bookingId}`;
            const transitioned = await tx.booking.updateMany({
                where: {
                    id: bookingId,
                    status: {
                        in: [
                            client_1.BookingStatus.BOOKING_UNKNOWN,
                            client_1.BookingStatus.BOOKING_REQUESTED,
                        ],
                    },
                },
                data: {
                    status: client_1.BookingStatus.BOOKING_FAILED,
                    version: { increment: 1 },
                },
            });
            if (!transitioned.count) {
                return tx.refund.findUnique({ where: { idempotencyKey: key } });
            }
            await coupons_service_1.CouponsService.getInstance().releaseCheckoutCoupon(bookingId, tx);
            const payment = await tx.payment.findFirst({
                where: { bookingId, ...(booking.paidPaymentId ? { id: booking.paidPaymentId } : { status: client_1.PaymentStatus.SUCCESS }) },
                orderBy: { createdAt: 'asc' },
            });
            if (!payment)
                return null;
            const walletRefund = payment.gateway === "WALLET";
            const refund = await tx.refund.create({
                data: {
                    bookingId,
                    paymentId: payment.id,
                    userId: booking.userId,
                    amount: payment.amount,
                    idempotencyKey: key,
                    status: walletRefund ? client_1.RefundStatus.COMPLETED : client_1.RefundStatus.PENDING,
                    destination: walletRefund ? "WALLET" : "ORIGINAL_PAYMENT_METHOD",
                    completedAt: walletRefund ? new Date() : null,
                    reason: "Booking failed at provider after reconciliation",
                },
            });
            if (booking.userId &&
                !booking.agentId &&
                Number(booking.walletAmount) > 0) {
                const amount = Number(booking.walletAmount);
                const user = await tx.user.update({
                    where: { id: booking.userId },
                    data: { walletBalance: { increment: amount } },
                });
                await tx.walletTransaction.create({
                    data: {
                        userId: booking.userId,
                        type: "REFUND",
                        amount,
                        balanceAfter: user.walletBalance,
                        referenceType: "BOOKING_FAILURE",
                        referenceId: booking.id,
                        description: "Wallet funds returned after booking failure",
                    },
                });
                if (payment.gateway !== "WALLET")
                    await tx.refund.create({
                        data: {
                            bookingId,
                            userId: booking.userId,
                            amount,
                            status: client_1.RefundStatus.COMPLETED,
                            destination: "WALLET",
                            completedAt: new Date(),
                            reason: "Wallet portion of failed booking",
                            idempotencyKey: `booking-wallet-failure:${bookingId}`,
                        },
                    });
                else
                    await tx.payment.update({
                        where: { id: payment.id },
                        data: { status: client_1.PaymentStatus.REFUNDED },
                    });
            }
            if (walletRefund && booking.agentId) {
                const agentId = booking.agentId;
                const snapshot = await tx.commissionSnapshot.findUnique({
                    where: { bookingId },
                });
                const wallet = await tx.agentWallet.findUniqueOrThrow({
                    where: { agentId },
                });
                const amount = Number(payment.amount);
                const commissionReversal = Number(snapshot?.commissionAmt ?? 0);
                const metadata = payment.metadata;
                const creditRepayment = Math.min(Number(wallet.creditUsed), metadata?.creditDebited ?? 0, amount);
                await tx.agentWallet.update({
                    where: { agentId, version: wallet.version },
                    data: {
                        cashBalance: { increment: amount - creditRepayment },
                        creditUsed: { decrement: creditRepayment },
                        totalRefunds: { increment: amount },
                        version: { increment: 1 },
                    },
                });
                const lines = (0, ledger_1.buildRefundLines)({
                    bookingId,
                    cancellationId: refund.id,
                    agentId,
                    refundAmount: amount + commissionReversal,
                    commissionReversal,
                    idempotencyPrefix: key,
                });
                await tx.ledgerEntry.createMany({
                    data: (0, ledger_1.buildLedgerPostingData)({
                        agentId,
                        bookingId,
                        createdBy: "SYSTEM",
                        lines,
                    }),
                });
                if (snapshot) {
                    await tx.commissionSnapshot.update({
                        where: { bookingId },
                        data: { reversalAmt: commissionReversal, reversedAt: new Date() },
                    });
                }
                await tx.payment.update({
                    where: { id: payment.id },
                    data: { status: client_1.PaymentStatus.REFUNDED },
                });
            }
            return refund;
        });
        if (refund && refund.status !== client_1.RefundStatus.COMPLETED) {
            const { addJob } = await Promise.resolve().then(() => __importStar(require("../infrastructure/queues")));
            const job = await addJob(constants_1.QueueName.REFUND_PROCESSING, "process-refund", { refundId: refund.id }, {
                jobId: `refund-${refund.id}`,
                attempts: 8,
                backoff: { type: "exponential", delay: 30_000 },
            });
            if (!job)
                throw new Error("Could not enqueue refund");
        }
        (0, bookingEvents_1.emitBookingStatus)({
            bookingId,
            status: client_1.BookingStatus.BOOKING_FAILED,
            reason: "Booking failed at operator; refund initiated",
        });
    }
    else {
        // Status 0 or unknown = still in progress at provider; retry via BullMQ exponential backoff
        throw new Error(`Booking ${bookingId} is still in progress at provider (Status: ${statusResponse.Status})`);
    }
}
/**
 * 2. Hold Expiry Cleanup Worker
 * Releases seats and marks SeatHold expired after 10-minute TTL
 */
function startHoldExpiryWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.HOLD_EXPIRY_CLEANUP, async (job) => {
        const { holdId } = job.data;
        const prisma = (0, database_1.getPrismaClient)();
        const hold = await prisma.seatHold.findUnique({ where: { id: holdId } });
        if (hold &&
            hold.status === client_1.HoldStatus.ACTIVE &&
            new Date() >= hold.expiresAt) {
            await prisma.seatHold.update({
                where: { id: holdId },
                data: { status: client_1.HoldStatus.EXPIRED, releasedAt: new Date() },
            });
            workerLogger.info({ holdId }, "Expired seat hold released");
        }
    });
}
/**
 * 3. Refund Processing Worker
 * Dispatches refunds to payment gateway (Cashfree) and updates database records
 */
function startRefundWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.REFUND_PROCESSING, async (job) => processRefund(job.data));
}
async function processRefund(data) {
    const { refundId } = data;
    const prisma = (0, database_1.getPrismaClient)();
    workerLogger.info({ refundId }, "Processing refund");
    const refund = await prisma.refund.findUnique({
        where: { id: refundId },
        include: { payment: true, booking: true },
    });
    if (!refund) {
        workerLogger.warn({ refundId }, "Refund not found, skipping");
        return;
    }
    if (refund.destination === 'WALLET' || refund.status === client_1.RefundStatus.REVERSED)
        return;
    // A signed status notification may arrive inside the normal polling interval.
    // Only bypass that delay for a matching provider ID, which forces a read-only lookup.
    if (data.expectedGatewayRefundId && data.expectedGatewayRefundId !== refund.gatewayRefundId)
        return;
    if (refund.status === client_1.RefundStatus.COMPLETED) {
        workerLogger.info({ refundId }, "Refund already completed (idempotent)");
        return;
    }
    if (refund.status === client_1.RefundStatus.PROCESSING &&
        !data.expectedGatewayRefundId &&
        Date.now() - refund.updatedAt.getTime() < 120000)
        return;
    const claim = await prisma.refund.updateMany({
        where: {
            id: refundId,
            updatedAt: refund.updatedAt,
            status: { in: [client_1.RefundStatus.PENDING, client_1.RefundStatus.FAILED, client_1.RefundStatus.PROCESSING] },
            destination: 'ORIGINAL_PAYMENT_METHOD',
        },
        data: { status: client_1.RefundStatus.PROCESSING, retryCount: { increment: 1 } },
    });
    if (!claim.count)
        return;
    const originalTxnId = refund.payment?.merchantTxnId;
    const originalPaymentId = refund.payment?.gatewayPaymentId;
    const targetGateway = refund.payment?.gateway;
    if (targetGateway === "CASHFREE" && originalTxnId && originalPaymentId) {
        const merchantRefundId = refundId;
        const orchestrator = payments_1.PaymentOrchestrator.getInstance();
        const refundResult = await orchestrator.processRefund(targetGateway, {
            merchantRefundId,
            originalMerchantTxnId: originalTxnId,
            gatewayPaymentId: originalPaymentId,
            gatewayRefundId: refund.gatewayRefundId ?? undefined,
            amount: Number(refund.amount),
            reason: "AiBus booking cancellation/refund",
        });
        if (refundResult.success) {
            await prisma.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${refund.bookingId}::uuid FOR UPDATE`;
                if (refund.paymentId)
                    await tx.$queryRaw `SELECT id FROM payments WHERE id = ${refund.paymentId}::uuid FOR UPDATE`;
                await tx.refund.update({
                    where: { id: refundId },
                    data: {
                        status: client_1.RefundStatus.COMPLETED,
                        gatewayRefundId: refundResult.gatewayRefundId || merchantRefundId,
                        completedAt: new Date(),
                    },
                });
                // Update payment status to REFUNDED if full refund
                if (refund.payment) {
                    const completed = await tx.refund.aggregate({
                        where: {
                            paymentId: refund.payment.id,
                            status: client_1.RefundStatus.COMPLETED,
                        },
                        _sum: { amount: true },
                    });
                    const totalRefunded = Number(completed._sum.amount ?? 0);
                    const totalPaid = Number(refund.payment.amount);
                    const newPaymentStatus = (0, bookingOutcome_1.remainingPaymentStatus)(totalPaid, totalRefunded);
                    await tx.payment.update({
                        where: { id: refund.payment.id },
                        data: { status: newPaymentStatus },
                    });
                }
                // Update booking status to REFUNDED if applicable
                if (refund.booking &&
                    (await tx.refund.count({
                        where: {
                            bookingId: refund.bookingId,
                            status: { not: client_1.RefundStatus.COMPLETED },
                        },
                    })) === 0) {
                    await tx.booking.updateMany({
                        where: {
                            id: refund.bookingId,
                            status: {
                                in: [
                                    client_1.BookingStatus.BOOKING_FAILED,
                                    client_1.BookingStatus.REFUND_PENDING,
                                ],
                            },
                        },
                        data: { status: client_1.BookingStatus.REFUNDED },
                    });
                }
            });
            workerLogger.info({
                refundId,
                amount: Number(refund.amount),
                gateway: refundResult.gateway,
                gatewayRefundId: refundResult.gatewayRefundId,
            }, "Refund successfully processed via gateway");
        }
        else {
            const pending = refundResult.code === "REFUND_PENDING";
            await prisma.refund.updateMany({
                where: { id: refundId, status: { not: client_1.RefundStatus.COMPLETED } },
                data: {
                    status: pending ? client_1.RefundStatus.PROCESSING : client_1.RefundStatus.FAILED,
                    gatewayRefundId: refundResult.gatewayRefundId,
                },
            });
            if (pending) {
                // The durable recovery scanner rechecks this refund by its original gateway ID.
                workerLogger.info({ refundId, gateway: targetGateway }, "Gateway accepted refund, awaiting settlement");
                return;
            }
            workerLogger.error({
                refundId,
                gateway: targetGateway,
                code: refundResult.code,
                message: refundResult.message,
            }, "Gateway refund API returned failure — will retry");
            throw new Error(`${targetGateway} refund failed with code: ${refundResult.code}`);
        }
    }
    else {
        // No payment transaction ID to refund against — mark as FAILED for manual review
        await prisma.refund.update({
            where: { id: refundId },
            data: { status: client_1.RefundStatus.FAILED },
        });
        workerLogger.error({ refundId }, "Cannot process refund automatically: original Cashfree payment required");
    }
}
/**
 * 4. Notification Workers (Email & SMS)
 */
function startNotificationWorkers() {
    const emailWorker = (0, queues_1.createWorker)(constants_1.QueueName.NOTIFICATION_EMAIL, async (job) => {
        const { bookingId, recipient, bookingNumber } = job.data;
        workerLogger.info({ bookingId, recipient, bookingNumber }, "Sending booking confirmation email via Resend");
        if (bookingId) {
            const { ResendEmailService } = await Promise.resolve().then(() => __importStar(require("../infrastructure/email/resendEmailService")));
            await ResendEmailService.getInstance().sendBookingConfirmationEmail(bookingId, recipient);
        }
    });
    const smsWorker = (0, queues_1.createWorker)(constants_1.QueueName.NOTIFICATION_SMS, async (job) => {
        const { recipient, bookingNumber } = job.data;
        workerLogger.info({ recipient, bookingNumber }, "Sending booking confirmation SMS");
        // TODO: Integrate with SMS service (Twilio, MSG91, etc.)
    });
    return [emailWorker, smsWorker];
}
/**
 * 5. Ticket Generation Worker
 * Generates branded PDF ticket and persists access URL
 */
function startTicketGenerationWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.TICKET_GENERATION, async (job) => {
        const { bookingId } = job.data;
        const prisma = (0, database_1.getPrismaClient)();
        await (await Promise.resolve().then(() => __importStar(require("../modules/tickets/tickets.service")))).TicketsService.getInstance().refreshProviderDetails(bookingId);
        workerLogger.info({ bookingId }, "Generating ticket PDF in background worker...");
        const booking = await prisma.booking.findUnique({
            where: { id: bookingId },
            include: {
                passengers: true,
                seats: true,
                ticket: true,
            },
        });
        if (!booking || !booking.ticket) {
            workerLogger.warn({ bookingId }, "Booking or ticket record not found for PDF generation");
            return;
        }
        if (booking.ticket.pdfUrl &&
            booking.ticket.status === client_1.TicketStatus.ISSUED) {
            workerLogger.info({ bookingId }, "Ticket PDF already issued (idempotent)");
            return;
        }
        const ticketPdfUrl = `/api/${env_1.env.API_VERSION}/tickets/booking/${booking.id}/pdf`;
        await prisma.ticket.updateMany({
            where: { id: booking.ticket.id, status: client_1.TicketStatus.ISSUED, booking: { status: client_1.BookingStatus.CONFIRMED } },
            data: {
                pdfUrl: ticketPdfUrl,
                generatedAt: new Date(),
            },
        });
        workerLogger.info({ bookingId, ticketPdfUrl }, "Ticket PDF generation complete");
    });
}
/**
 * 6. Daily Ledger Reconciliation Worker
 * Audits all agent wallet cash balances against the sum of double-entry ledger journal postings
 * Emits alert logs whenever an un-reconciled discrepancy is detected
 */
function startLedgerReconciliationWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.LEDGER_RECONCILIATION, async (job) => {
        workerLogger.info({ jobId: job.id }, "Starting scheduled agent ledger reconciliation audit...");
        const ledgerManagementService = ledger_management_service_1.LedgerManagementService.getInstance();
        const report = await ledgerManagementService.getReconciliationReport();
        if (report.discrepantAgents > 0) {
            const discrepancies = report.agents
                .filter((a) => a.reconciliationStatus === "DISCREPANCY_DETECTED")
                .map((a) => ({
                agentId: a.agentId,
                businessName: a.businessName,
                walletBalance: a.currentBalance,
                ledgerSum: a.calculatedBalance,
                discrepancy: a.discrepancy,
            }));
            workerLogger.error({
                totalAudited: report.totalAgentsAudited,
                discrepantCount: report.discrepantAgents,
                discrepancies,
            }, "CRITICAL FINANCIAL AUDIT ALERT: Discrepancy detected between AgentWallet balance and double-entry LedgerEntries!");
        }
        else {
            workerLogger.info({
                totalAudited: report.totalAgentsAudited,
                matchedAgents: report.matchedAgents,
            }, "Agent ledger reconciliation audit SUCCESS: 100% of agent wallets match double-entry ledger journal.");
        }
    });
}
async function scheduleDailyReconciliationJob() {
    try {
        const { scheduleRecurringJob } = await Promise.resolve().then(() => __importStar(require("../infrastructure/queues")));
        await scheduleRecurringJob(constants_1.QueueName.LEDGER_RECONCILIATION, "daily-ledger-reconciliation", { pattern: "0 2 * * *" }, // Daily at 02:00 AM UTC
        { name: "daily-ledger-reconciliation", data: {} });
        workerLogger.info("Daily ledger reconciliation job scheduled (02:00 UTC)");
    }
    catch (err) {
        workerLogger.warn({ err: err.message }, "Failed to schedule daily ledger reconciliation cron job");
    }
}
/**
 * 7. Payment Reconciliation Worker
 * Verifies pending/disputed payment transactions with Cashfree and triggers confirmation.
 */
function startPaymentReconciliationWorker() {
    return (0, queues_1.createWorker)(constants_1.QueueName.PAYMENT_RECONCILIATION, async (job) => {
        const data = job.data;
        const prisma = (0, database_1.getPrismaClient)();
        const payment = data.merchantTxnId
            ? await prisma.payment.findUnique({ where: { merchantTxnId: data.merchantTxnId } })
            : data.paymentId
                ? await prisma.payment.findUnique({ where: { id: data.paymentId } })
                : null;
        if (!payment) {
            workerLogger.warn({ jobId: job.id, data }, "Payment record not found for reconciliation");
            return;
        }
        const { PaymentsService } = await Promise.resolve().then(() => __importStar(require("../modules/payments/payments.service")));
        await PaymentsService.getInstance().verifyPayment({ bookingId: payment.bookingId, merchantTxnId: payment.merchantTxnId }, undefined, true, { source: "recovery" });
    });
}
/**
 * Initialize all application background workers
 */
function initializeWorkers() {
    try {
        startBookingReconciliationWorker();
        startPaymentReconciliationWorker();
        startHoldExpiryWorker();
        startRefundWorker();
        startNotificationWorkers();
        startTicketGenerationWorker();
        startLedgerReconciliationWorker();
        scheduleDailyReconciliationJob();
        workerLogger.info("All BullMQ background workers initialized");
    }
    catch (err) {
        workerLogger.warn({ err }, "Could not initialize workers (Redis may be in disconnected mode)");
    }
}
//# sourceMappingURL=index.js.map