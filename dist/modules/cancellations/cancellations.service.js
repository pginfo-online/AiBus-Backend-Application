"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CancellationsService = void 0;
const node_crypto_1 = require("node:crypto");
const database_1 = require("../../infrastructure/database");
const gdsAdapter_1 = require("../../providers/gds/gdsAdapter");
const queues_1 = require("../../infrastructure/queues");
const constants_1 = require("../../shared/constants");
const errors_1 = require("../../shared/errors");
const logger_1 = require("../../infrastructure/logger");
const refundMath_1 = require("./refundMath");
const ledger_1 = require("../../infrastructure/ledger");
class CancellationsService {
    static instance;
    static getInstance() {
        return (this.instance ??= new CancellationsService());
    }
    provider = gdsAdapter_1.GdsAdapter.getInstance();
    async owned(identifier, userId) {
        const isUuid = /^[0-9a-f-]{36}$/i.test(identifier);
        const booking = await (0, database_1.getPrismaClient)().booking.findFirst({
            where: isUuid ? { id: identifier } : { bookingNumber: identifier },
            include: {
                seats: true,
                payments: true,
                ticket: true,
                cancellations: true,
                refunds: true,
                commissionSnapshot: true,
            },
        });
        if (!booking) {
            throw new errors_1.NotFoundError("Booking");
        }
        if (booking.userId) {
            if (!userId || booking.userId !== userId) {
                throw new errors_1.NotFoundError("Booking");
            }
        }
        else if (!isUuid) {
            throw new errors_1.NotFoundError("Booking");
        }
        return booking;
    }
    activeSeats(booking) {
        const active = booking.seats
            .filter((s) => !s.cancelledAt)
            .map((s) => s.seatNo)
            .sort();
        if (!active.length) {
            throw new errors_1.ValidationError("No active seats remain on this booking for cancellation");
        }
        return active;
    }
    async checkCancellability(identifier, userId) {
        const booking = await this.owned(identifier, userId);
        const ticketNo = booking.providerTicketNo || booking.ticket?.ticketNumber;
        const pnrNo = booking.providerPnrNo || booking.ticket?.pnrNumber;
        if (booking.status !== "CONFIRMED" ||
            !ticketNo ||
            !pnrNo)
            throw new errors_1.ValidationError("This booking is not eligible for cancellation");
        const seats = this.activeSeats(booking);
        const quote = await this.provider.isCancellable(ticketNo, seats.join(","), pnrNo);
        const grossTotal = booking.seats.reduce((sum, s) => sum + Number(s.fareTotal), 0);
        const selectedGross = booking.seats
            .filter((s) => seats.includes(s.seatNo))
            .reduce((sum, s) => sum + Number(s.fareTotal), 0);
        const refundAmount = (0, refundMath_1.cancellationRefund)({
            grossTotal,
            selectedGross,
            paidTotal: Number(booking.totalFare),
            operatorRefund: quote.RefundAmount,
            refunded: booking.refunds.filter((r) => r.cancellationId).reduce((sum, r) => sum + Number(r.amount), 0),
        });
        return {
            ...quote,
            RefundAmount: refundAmount,
            CancellationCharge: quote.ChargeAmt ?? quote.CancellationCharge,
            bookingId: booking.id,
            bookingNumber: booking.bookingNumber,
            seatNos: seats.join(","),
            ticketNo,
            pnrNo,
        };
    }
    async cancelSeats(identifier, reason, userId, refundToWallet = false) {
        const prisma = (0, database_1.getPrismaClient)();
        const booking = await this.owned(identifier, userId);
        if (refundToWallet && (booking.agentId || !booking.userId))
            throw new errors_1.ValidationError("Wallet refunds require an account");
        // A retry during uncertain cancellation reads the saved operation; it never reissues CancelSeats.
        const outstanding = booking.cancellations.find((c) => c.status === "REQUESTED");
        if (outstanding)
            return this.result(outstanding.id);
        const previous = booking.cancellations.find((c) => c.status === "COMPLETED");
        if (previous && booking.status === "CANCELLED") {
            return this.result(previous.id);
        }
        const ticketNo = booking.providerTicketNo || booking.ticket?.ticketNumber;
        const pnrNo = booking.providerPnrNo || booking.ticket?.pnrNumber;
        if (booking.status !== "CONFIRMED" ||
            !ticketNo ||
            !pnrNo)
            throw new errors_1.ValidationError("This booking is not eligible for cancellation");
        const seats = this.activeSeats(booking);
        const quote = await this.provider.isCancellable(ticketNo, seats.join(","), pnrNo);
        if (!quote.IsCancellable)
            throw new errors_1.ValidationError(quote.Message || "The operator declined cancellation");
        const key = (0, node_crypto_1.createHash)("sha256")
            .update(`${booking.id}:${ticketNo}:${seats.join(",")}`)
            .digest("hex");
        const operation = await prisma.$transaction(async (tx) => {
            const claimed = await tx.booking.updateMany({
                where: {
                    id: booking.id,
                    status: "CONFIRMED",
                    version: booking.version,
                },
                data: { status: "CANCELLATION_REQUESTED", version: { increment: 1 } },
            });
            if (!claimed.count)
                throw new errors_1.ConflictError("Cancellation is already in progress. Refresh booking status.");
            return tx.cancellation.create({
                data: {
                    bookingId: booking.id,
                    userId,
                    status: "REQUESTED",
                    seatNos: seats,
                    reason,
                    refundToWallet,
                    idempotencyKey: key,
                    chargePct: quote.ChargePct ?? 0,
                    chargeAmt: quote.ChargeAmt ?? 0,
                    refundAmount: 0,
                    totalFare: Number(booking.totalFare),
                    requestSnapshot: {
                        ticketNo,
                        pnrNo,
                        quote: JSON.parse(JSON.stringify(quote)),
                    },
                },
            });
        });
        try {
            const response = await this.provider.cancelSeats({
                TicketNo: ticketNo,
                PNR: pnrNo,
                SeatNos: seats.join(","),
            });
            await prisma.cancellation.update({
                where: { id: operation.id },
                data: { providerResponse: response },
            });
            await this.settle(operation.id);
        }
        catch (error) {
            logger_1.logger.error({
                cancellationId: operation.id,
                bookingId: booking.id,
                err: error instanceof Error ? error.message : "unknown",
            }, "Cancellation outcome requires reconciliation; no duplicate provider request will be made");
            await prisma.cancellation.updateMany({
                where: { id: operation.id, status: "REQUESTED" },
                data: { lastError: "OPERATOR_CONFIRMATION_PENDING" },
            });
        }
        return this.result(operation.id);
    }
    async result(id) {
        const cancellation = await (0, database_1.getPrismaClient)().cancellation.findUniqueOrThrow({ where: { id }, include: { refunds: true } });
        return {
            cancellation,
            refund: cancellation.refunds[0] ?? null,
            refunds: cancellation.refunds,
            walletCredited: cancellation.refunds.some((r) => r.destination === "WALLET" && r.status === "COMPLETED"),
        };
    }
    async settle(id) {
        const prisma = (0, database_1.getPrismaClient)();
        const pending = await prisma.cancellation.findUniqueOrThrow({
            where: { id },
        });
        if (pending.status !== "REQUESTED" || !pending.providerResponse)
            return;
        const response = pending.providerResponse;
        if (response.Status !== 1 ||
            !Number.isFinite(response.RefundAmount) ||
            response.RefundAmount < 0)
            throw new errors_1.ValidationError("Operator cancellation response is invalid");
        const refunds = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${pending.bookingId}::uuid FOR UPDATE`;
            const current = await tx.cancellation.findUniqueOrThrow({
                where: { id },
            });
            if (current.status !== "REQUESTED")
                return [];
            const booking = await tx.booking.findUniqueOrThrow({
                where: { id: pending.bookingId },
                include: {
                    seats: true,
                    payments: true,
                    refunds: true,
                    ticket: true,
                    commissionSnapshot: true,
                },
            });
            const grossTotal = booking.seats.reduce((sum, s) => sum + Number(s.fareTotal), 0);
            const selectedGross = booking.seats
                .filter((s) => pending.seatNos.includes(s.seatNo))
                .reduce((sum, s) => sum + Number(s.fareTotal), 0);
            const previousRefunds = booking.refunds.filter((r) => Boolean(r.cancellationId) && r.status !== "REVERSED");
            const refundAmount = (0, refundMath_1.cancellationRefund)({
                grossTotal,
                selectedGross,
                paidTotal: Number(booking.totalFare),
                operatorRefund: response.RefundAmount,
                refunded: previousRefunds.reduce((sum, r) => sum + Number(r.amount), 0),
            });
            await tx.cancellation.update({
                where: { id },
                data: {
                    status: "COMPLETED",
                    refundAmount,
                    chargeAmt: response.ChargeAmt ?? response.CancellationCharge,
                    chargePct: response.ChargePct ?? 0,
                    providerNewHoldId: response.NewHoldId
                        ? String(response.NewHoldId)
                        : null,
                    providerNewTicketNo: response.NewTicketNo,
                    providerNewPnrNo: response.NewPNRNo,
                    lastError: null,
                },
            });
            await tx.bookingSeat.updateMany({
                where: {
                    bookingId: booking.id,
                    cancelledAt: null,
                },
                data: { cancelledAt: new Date() },
            });
            await tx.booking.update({
                where: { id: booking.id },
                data: {
                    status: "CANCELLED",
                    cancelledAt: new Date(),
                    version: { increment: 1 },
                },
            });
            if (booking.ticket)
                await tx.ticket.update({
                    where: { bookingId: booking.id },
                    data: { status: "CANCELLED" },
                });
            const payment = (booking.paidPaymentId ? booking.payments.find((p) => p.id === booking.paidPaymentId) : undefined)
                || booking.payments.find((p) => ['SUCCESS', 'PARTIALLY_REFUNDED'].includes(p.status));
            if (!payment)
                throw new errors_1.ValidationError("Settled payment is missing");
            const priorRefunded = previousRefunds.reduce((sum, r) => sum + Number(r.amount), 0);
            const walletFunded = Number(booking.walletAmount);
            let walletRemaining = Math.max(0, walletFunded - priorRefunded);
            let gatewayRemaining = Math.max(0, Number(payment.amount) - Math.max(0, priorRefunded - walletFunded));
            let amount = refundAmount;
            if (booking.agentId && payment.gateway === "WALLET") {
                const commission = Number(booking.commissionSnapshot?.commissionAmt ?? 0);
                const reversed = Math.max(0, Math.min(commission - Number(booking.commissionSnapshot?.reversalAmt ?? 0), Math.round(((commission * refundAmount) / grossTotal) * 100) / 100));
                amount = Math.max(0, Math.min(refundAmount - reversed, Number(payment.amount) - priorRefunded));
                await tx.$queryRaw `SELECT id FROM agent_wallets WHERE agent_id = ${booking.agentId}::uuid FOR UPDATE`;
                const agentWallet = await tx.agentWallet.findUniqueOrThrow({ where: { agentId: booking.agentId } });
                const metadata = payment.metadata;
                const creditRepayment = Math.max(0, Math.min(amount, Number(agentWallet.creditUsed), (metadata?.creditDebited ?? 0) - priorRefunded));
                await tx.agentWallet.update({
                    where: { agentId: booking.agentId },
                    data: {
                        cashBalance: { increment: amount - creditRepayment },
                        creditUsed: { decrement: creditRepayment },
                        totalRefunds: { increment: amount },
                        version: { increment: 1 },
                    },
                });
                const lines = (0, ledger_1.buildRefundLines)({
                    bookingId: booking.id,
                    cancellationId: id,
                    agentId: booking.agentId,
                    refundAmount: amount + reversed,
                    commissionReversal: reversed,
                    idempotencyPrefix: `CANCEL-${id}`,
                });
                await tx.ledgerEntry.createMany({
                    data: (0, ledger_1.buildLedgerPostingData)({
                        agentId: booking.agentId,
                        bookingId: booking.id,
                        cancellationId: id,
                        lines,
                    }),
                    skipDuplicates: true,
                });
                if (booking.commissionSnapshot)
                    await tx.commissionSnapshot.update({
                        where: { bookingId: booking.id },
                        data: {
                            reversedAt: new Date(),
                            // The initial value is nullable. SQL NULL + amount stays NULL.
                            reversalAmt: Number(booking.commissionSnapshot.reversalAmt ?? 0) + reversed,
                        },
                    });
                walletRemaining = amount;
                gatewayRemaining = 0;
            }
            else if (booking.agentId && booking.commissionSnapshot && grossTotal > 0) {
                // Cashfree captured the full fare. Reverse the commission entitlement
                // independently, without reducing the customer's refund.
                const commission = Number(booking.commissionSnapshot.commissionAmt);
                const reversalAmt = Math.min(commission, Math.round(commission * refundAmount / grossTotal * 100) / 100);
                await tx.commissionSnapshot.update({
                    where: { bookingId: booking.id },
                    data: { reversalAmt, reversedAt: new Date() },
                });
            }
            const split = (0, refundMath_1.splitRefund)(amount, walletRemaining, gatewayRemaining);
            const created = [];
            for (const [funding, value] of [
                ["WALLET", split.wallet],
                ["GATEWAY", split.gateway],
            ]) {
                const source = funding === "WALLET" || pending.refundToWallet
                    ? "WALLET"
                    : "ORIGINAL_PAYMENT_METHOD";
                const paymentId = funding === "WALLET" && payment.gateway !== "WALLET"
                    ? null
                    : payment.id;
                if (value <= 0)
                    continue;
                if (source === "WALLET" && booking.userId && !booking.agentId) {
                    const user = await tx.user.update({
                        where: { id: booking.userId },
                        data: { walletBalance: { increment: value } },
                    });
                    await tx.walletTransaction.create({
                        data: {
                            userId: booking.userId,
                            type: "REFUND",
                            amount: value,
                            balanceAfter: user.walletBalance,
                            referenceType: "CANCELLATION",
                            referenceId: id,
                            description: `Cancellation refund for ${booking.bookingNumber}`,
                        },
                    });
                }
                created.push(await tx.refund.create({
                    data: {
                        bookingId: booking.id,
                        paymentId,
                        cancellationId: id,
                        userId: booking.userId,
                        amount: value,
                        destination: source,
                        status: source === "WALLET" ? "COMPLETED" : "PENDING",
                        completedAt: source === "WALLET" ? new Date() : null,
                        idempotencyKey: `cancellation-${id}-${funding}`,
                        reason: pending.reason || "Seat cancellation",
                    },
                }));
            }
            const completed = await tx.refund.aggregate({
                where: { paymentId: payment.id, status: "COMPLETED" },
                _sum: { amount: true },
            });
            if (Number(completed._sum.amount ?? 0) > 0)
                await tx.payment.update({
                    where: { id: payment.id },
                    data: {
                        status: Number(completed._sum.amount) >= Number(payment.amount)
                            ? "REFUNDED"
                            : "PARTIALLY_REFUNDED",
                    },
                });
            return created;
        });
        for (const refund of refunds)
            if (refund.status !== "COMPLETED")
                await (0, queues_1.addJob)(constants_1.QueueName.REFUND_PROCESSING, "process-refund", { refundId: refund.id }, {
                    jobId: `refund-${refund.id}`,
                    attempts: 8,
                    backoff: { type: "exponential", delay: 30000 },
                });
    }
    async bulkCheckCancellability(items, userId) {
        const results = [];
        let totalRefundAmount = 0;
        let totalChargeAmount = 0;
        let eligibleCount = 0;
        for (const item of items) {
            try {
                const quote = await this.checkCancellability(item.bookingId, userId);
                const refundAmount = Number(quote.RefundAmount || 0);
                const chargeAmt = Number(quote.CancellationCharge || quote.ChargeAmt || 0);
                if (quote.IsCancellable) {
                    eligibleCount += 1;
                    totalRefundAmount += refundAmount;
                    totalChargeAmount += chargeAmt;
                }
                results.push({
                    bookingId: quote.bookingId,
                    bookingNumber: quote.bookingNumber,
                    seatNos: quote.seatNos,
                    eligible: Boolean(quote.IsCancellable),
                    refundAmount,
                    cancellationCharge: chargeAmt,
                    chargePct: Number(quote.ChargePct || 0),
                    totalFare: Number(quote.TotalFare || 0),
                    message: quote.Message || null,
                });
            }
            catch (err) {
                results.push({
                    bookingId: item.bookingId,
                    eligible: false,
                    refundAmount: 0,
                    cancellationCharge: 0,
                    error: err?.message || "Not eligible for cancellation",
                });
            }
        }
        return {
            totalRequested: items.length,
            eligibleCount,
            totalRefundAmount: Math.round(totalRefundAmount * 100) / 100,
            totalCancellationCharge: Math.round(totalChargeAmount * 100) / 100,
            items: results,
        };
    }
    async bulkCancelSeats(items, reason, userId, refundToWallet = false) {
        const results = [];
        let succeeded = 0;
        let failed = 0;
        let totalRefundAmount = 0;
        let walletCreditedCount = 0;
        for (const item of items) {
            try {
                const res = await this.cancelSeats(item.bookingId, reason || "Bulk cancellation requested by customer", userId, refundToWallet);
                const refundAmt = Number(res.cancellation.refundAmount || 0);
                if (res.cancellation.status === "COMPLETED") {
                    succeeded += 1;
                    totalRefundAmount += refundAmt;
                    if (res.walletCredited)
                        walletCreditedCount += 1;
                }
                results.push({
                    bookingId: item.bookingId,
                    success: true,
                    status: res.cancellation.status,
                    seatNos: res.cancellation.seatNos,
                    refundAmount: refundAmt,
                    chargeAmt: Number(res.cancellation.chargeAmt || 0),
                    walletCredited: res.walletCredited,
                    cancellationId: res.cancellation.id,
                });
            }
            catch (err) {
                failed += 1;
                results.push({
                    bookingId: item.bookingId,
                    success: false,
                    status: "FAILED",
                    refundAmount: 0,
                    chargeAmt: 0,
                    walletCredited: false,
                    error: err?.message || "Cancellation failed",
                });
            }
        }
        return {
            summary: {
                requested: items.length,
                succeeded,
                failed,
                pending: items.length - succeeded - failed,
                totalRefundAmount: Math.round(totalRefundAmount * 100) / 100,
                walletCreditedCount,
            },
            results,
        };
    }
}
exports.CancellationsService = CancellationsService;
//# sourceMappingURL=cancellations.service.js.map