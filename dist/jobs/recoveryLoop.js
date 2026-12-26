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
exports.recoverTransactions = recoverTransactions;
exports.startRecoveryLoop = startRecoveryLoop;
const expireCheckout_1 = require("../modules/bookings/expireCheckout");
const tickets_service_1 = require("../modules/tickets/tickets.service");
const database_1 = require("../infrastructure/database");
const redis_1 = require("../infrastructure/redis");
const logger_1 = require("../infrastructure/logger");
const payments_service_1 = require("../modules/payments/payments.service");
const cancellations_service_1 = require("../modules/cancellations/cancellations.service");
const index_1 = require("./index");
// Database rows are durable work records. This bounded scanner also works without Redis.
async function recoverTransactions() {
    const db = (0, database_1.getPrismaClient)();
    const cutoff = new Date(Date.now() - 120000);
    // Fast cutoff for newly captured payments so confirmation completes quickly even if Redis/BullMQ is down.
    const fastConfirmCutoff = new Date(Date.now() - 10000);
    // Avoid opening several pooler connections concurrently for independent
    // bounded scans. The recovery work itself can fan out afterward.
    const payments = await db.payment.findMany({
        where: {
            gateway: "CASHFREE",
            status: { in: ["PENDING", "PROCESSING", "FAILED", "TIMED_OUT"] },
            nextCheckAt: { lt: new Date() },
            createdAt: { gt: new Date(Date.now() - 86400000) },
            updatedAt: { lt: cutoff },
        },
        orderBy: { updatedAt: "asc" },
        take: 20,
    });
    const bookings = await db.booking.findMany({
        where: {
            OR: [
                { status: "PAYMENT_SUCCESS", updatedAt: { lt: fastConfirmCutoff } },
                { status: { in: ["BOOKING_REQUESTED", "BOOKING_UNKNOWN"] }, updatedAt: { lt: cutoff } },
            ],
        },
        orderBy: { updatedAt: "asc" },
        take: 20,
    });
    const refunds = await db.refund.findMany({
        where: {
            destination: "ORIGINAL_PAYMENT_METHOD",
            status: { in: ["PENDING", "PROCESSING", "FAILED"] },
            OR: [{ retryCount: { lt: 10 } }, { status: 'PROCESSING', gatewayRefundId: { not: null } }],
            payment: { gateway: "CASHFREE" },
            updatedAt: { lt: cutoff },
        },
        orderBy: { updatedAt: "asc" },
        take: 20,
    });
    const expired = await db.seatHold.findMany({
        where: {
            status: { in: ["ACTIVE", "EXPIRED"] },
            expiresAt: { lt: new Date(Date.now() - 90000) },
            booking: {
                status: { in: ["HELD", "PAYMENT_PENDING", "PAYMENT_FAILED"] },
            },
        },
        select: { bookingId: true },
        orderBy: { expiresAt: "asc" },
        take: 20,
    });
    const cancellations = await db.cancellation.findMany({
        where: { status: "REQUESTED", updatedAt: { lt: cutoff } },
        orderBy: { updatedAt: "asc" },
        take: 20,
    });
    const tickets = await db.booking.findMany({
        where: {
            status: "CONFIRMED",
            ticketEnrichedAt: null,
            createdAt: { gt: new Date(Date.now() - 7 * 86400000) },
            updatedAt: { lt: cutoff },
        },
        orderBy: { updatedAt: "asc" },
        take: 10,
        select: { id: true },
    });
    const recent = { gt: new Date(Date.now() - 86_400_000), lt: cutoff };
    const customers = await db.customerTopup.findMany({
        where: { completedAt: null, createdAt: recent, nextCheckAt: { lt: new Date() } },
        orderBy: { nextCheckAt: 'asc' }, take: 20,
    });
    const agents = await db.walletTopup.findMany({
        where: { gateway: 'CASHFREE', status: { in: ['INITIATED', 'PAYMENT_PENDING'] }, createdAt: recent, updatedAt: { lt: cutoff } },
        orderBy: { updatedAt: 'asc' }, take: 20,
    });
    // A process may exit between the durable webhook receipt and its immediate handler.
    const receipts = await db.webhookEvent.findMany({
        where: {
            gateway: "CASHFREE", verified: true, processed: false,
            eventType: { in: ["PAYMENT_SUCCESS_WEBHOOK", "REFUND_STATUS_WEBHOOK"] },
            updatedAt: { lt: cutoff },
        },
        select: { id: true, updatedAt: true },
        orderBy: { updatedAt: "asc" }, take: 20,
    });
    const tasks = [
        ...receipts.map(receipt => async () => {
            const claim = await db.webhookEvent.updateMany({
                where: { id: receipt.id, updatedAt: receipt.updatedAt, processed: false },
                data: { updatedAt: new Date() },
            });
            if (claim.count)
                await payments_service_1.PaymentsService.getInstance().processCashfreeReceipt(receipt.id);
        }),
        ...customers.map(order => async () => {
            const claimed = await db.customerTopup.updateMany({
                where: { merchantTxnId: order.merchantTxnId, nextCheckAt: order.nextCheckAt, completedAt: null },
                data: { nextCheckAt: new Date(Date.now() + Math.min(3600000, Date.now() - order.createdAt.getTime())) },
            });
            if (!claimed.count)
                return;
            const { UsersService } = await Promise.resolve().then(() => __importStar(require('../modules/users/users.service')));
            await UsersService.getInstance().settleWalletTopup(order.merchantTxnId, undefined, undefined, true);
        }),
        ...agents.map(order => async () => {
            const claimed = await db.walletTopup.updateMany({
                where: { id: order.id, updatedAt: order.updatedAt, status: order.status },
                data: { updatedAt: new Date() },
            });
            if (!claimed.count)
                return;
            const { AgentsService } = await Promise.resolve().then(() => __importStar(require('../modules/agents/agents.service')));
            await AgentsService.getInstance().confirmTopup(order.merchantTxnId, undefined, order.agentId, 'recovery');
        }),
        ...tickets.map((ticket) => async () => {
            try {
                await tickets_service_1.TicketsService.getInstance().refreshProviderDetails(ticket.id);
            }
            catch (err) {
                await db.booking.updateMany({
                    where: { id: ticket.id, ticketEnrichedAt: null },
                    data: { updatedAt: new Date() },
                });
                throw err;
            }
        }),
        ...expired.map((hold) => async () => {
            if (hold.bookingId)
                await (0, expireCheckout_1.expireUnpaidCheckout)(hold.bookingId);
        }),
        ...payments.map((p) => async () => {
            const claimed = await db.payment.updateMany({ where: { id: p.id, nextCheckAt: p.nextCheckAt, status: { in: ['PENDING', 'PROCESSING', 'FAILED', 'TIMED_OUT'] } }, data: { nextCheckAt: new Date(Date.now() + Math.min(21600000, 30000 * 2 ** Math.min(p.attempts, 10))), attempts: { increment: 1 } } });
            if (!claimed.count)
                return;
            try {
                await payments_service_1.PaymentsService.getInstance().verifyPayment({ bookingId: p.bookingId, merchantTxnId: p.merchantTxnId }, undefined, true, { source: "recovery" });
            }
            finally {
                await db.payment.updateMany({
                    where: { id: p.id, status: { in: ["PENDING", "PROCESSING"] } },
                    data: { updatedAt: new Date() },
                });
            }
        }),
        ...bookings.map((b) => async () => {
            try {
                if (b.providerHoldId)
                    await (0, index_1.reconcileBooking)({
                        bookingId: b.id,
                        providerHoldId: b.providerHoldId,
                    });
            }
            finally {
                await db.booking.updateMany({
                    where: { id: b.id, status: { in: ["PAYMENT_SUCCESS", "BOOKING_REQUESTED", "BOOKING_UNKNOWN"] } },
                    data: { updatedAt: new Date() },
                });
            }
        }),
        ...refunds.map((r) => () => (0, index_1.processRefund)({ refundId: r.id })),
        ...cancellations.map((c) => async () => {
            if (c.providerResponse)
                await cancellations_service_1.CancellationsService.getInstance().settle(c.id);
            else {
                // The provider has no cancellation-status endpoint in its supplied contract.
                // A timed-out write must be reviewed, never blindly repeated or refunded from an estimate.
                await db.cancellation.updateMany({
                    where: { id: c.id, status: "REQUESTED" },
                    data: {
                        lastError: "OPERATOR_REVIEW_REQUIRED",
                        updatedAt: new Date(),
                    },
                });
                logger_1.logger.error({ cancellationId: c.id, bookingId: c.bookingId }, "Operator cancellation confirmation requires review");
            }
        }),
    ];
    let index = 0;
    await Promise.all([0, 1, 2].map(async () => {
        while (index < tasks.length) {
            const task = tasks[index++];
            try {
                await task();
            }
            catch (err) {
                logger_1.logger.warn({ err }, "Transaction recovery will retry");
            }
        }
    }));
}
function startRecoveryLoop() {
    let running = false;
    let stopped = false;
    const tick = async () => {
        if (running || stopped)
            return;
        running = true;
        const lockKey = "lock:recovery_loop";
        const lockOwner = crypto.randomUUID();
        let hasLock = true;
        try {
            if ((0, redis_1.isRedisAvailable)()) {
                hasLock = await (0, redis_1.acquireLock)(lockKey, lockOwner, 25);
                if (!hasLock)
                    return;
            }
            await recoverTransactions();
        }
        catch (err) {
            logger_1.logger.error({ err }, "Transaction recovery scan failed");
        }
        finally {
            if (hasLock && (0, redis_1.isRedisAvailable)()) {
                await (0, redis_1.releaseLock)(lockKey, lockOwner).catch(() => { });
            }
            running = false;
        }
    };
    const timer = setInterval(() => {
        void tick();
    }, 30000);
    timer.unref();
    void tick();
    return () => {
        stopped = true;
        clearInterval(timer);
    };
}
//# sourceMappingURL=recoveryLoop.js.map