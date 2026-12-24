"use strict";
// ---------------------------------------------------------------------------
// Admin Refund Management — Service
// Listing, details, gateway dispatch, manual refund creation & settlement
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.RefundManagementService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../infrastructure/database");
const logger_1 = require("../../../infrastructure/logger");
const errors_1 = require("../../../shared/errors");
const admin_utils_1 = require("../admin.utils");
const queues_1 = require("../../../infrastructure/queues");
const constants_1 = require("../../../shared/constants");
const bookingOutcome_1 = require("../../bookings/bookingOutcome");
const ledger_1 = require("../../../infrastructure/ledger");
class RefundManagementService {
    static instance;
    logger = logger_1.logger.child({ module: 'admin-refund-management' });
    static getInstance() {
        if (!RefundManagementService.instance) {
            RefundManagementService.instance = new RefundManagementService();
        }
        return RefundManagementService.instance;
    }
    /**
     * List refunds with pagination, search, status/destination, amount, and date range filters
     */
    async listRefunds(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)(query);
        const where = {};
        if (query.status) {
            where.status = query.status;
        }
        if (query.destination) {
            where.destination = query.destination;
        }
        if (query.minAmount !== undefined || query.maxAmount !== undefined) {
            where.amount = {};
            if (query.minAmount !== undefined)
                where.amount.gte = query.minAmount;
            if (query.maxAmount !== undefined)
                where.amount.lte = query.maxAmount;
        }
        if (query.search) {
            const term = query.search.trim();
            const orClauses = [
                { gatewayRefundId: { contains: term, mode: 'insensitive' } },
                { providerRefundRef: { contains: term, mode: 'insensitive' } },
                { reason: { contains: term, mode: 'insensitive' } },
                { booking: { bookingNumber: { contains: term, mode: 'insensitive' } } },
                { booking: { contactName: { contains: term, mode: 'insensitive' } } },
                { booking: { contactPhone: { contains: term } } },
                { user: { email: { contains: term, mode: 'insensitive' } } },
            ];
            if (/^[0-9a-f-]{36}$/i.test(term)) {
                orClauses.unshift({ id: term }, { bookingId: term });
            }
            where.OR = orClauses;
        }
        const dateFilter = (0, admin_utils_1.buildDateFilter)(query.startDate, query.endDate, query.dateField || 'createdAt');
        if (dateFilter) {
            Object.assign(where, dateFilter);
        }
        const orderBy = {};
        if (query.sortBy === 'amount') {
            orderBy.amount = query.sortOrder;
        }
        else if (query.sortBy === 'status') {
            orderBy.status = query.sortOrder;
        }
        else if (query.sortBy === 'completedAt') {
            orderBy.completedAt = query.sortOrder;
        }
        else {
            orderBy.createdAt = query.sortOrder || 'desc';
        }
        const [total, refunds] = await Promise.all([
            prisma.refund.count({ where }),
            prisma.refund.findMany({
                where,
                skip: pagination.skip,
                take: pagination.take,
                orderBy,
                include: {
                    booking: {
                        select: {
                            id: true,
                            bookingNumber: true,
                            totalFare: true,
                            contactName: true,
                            contactPhone: true,
                            operatorName: true,
                            fromCityName: true,
                            toCityName: true,
                            status: true,
                            userType: true,
                            journeyDate: true,
                        },
                    },
                    payment: {
                        select: {
                            id: true,
                            merchantTxnId: true,
                            gatewayOrderId: true,
                            gatewayPaymentId: true,
                            gateway: true,
                            amount: true,
                            status: true,
                        },
                    },
                    user: {
                        select: {
                            id: true,
                            firstName: true,
                            lastName: true,
                            email: true,
                            phone: true,
                        },
                    },
                    cancellation: {
                        select: {
                            id: true,
                            seatNos: true,
                            chargeAmt: true,
                            refundAmount: true,
                            status: true,
                        },
                    },
                },
            }),
        ]);
        return {
            items: refunds,
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    /**
     * Lookup a booking and its refundable balances for Manual Refund creation
     */
    async lookupBookingForRefund(queryText) {
        const prisma = (0, database_1.getPrismaClient)();
        const trimmed = queryText.trim();
        const isUuid = /^[0-9a-f-]{36}$/i.test(trimmed);
        const booking = await prisma.booking.findFirst({
            where: isUuid
                ? { id: trimmed }
                : {
                    OR: [
                        { bookingNumber: { equals: trimmed, mode: 'insensitive' } },
                        { providerPnrNo: { equals: trimmed, mode: 'insensitive' } },
                        { providerTicketNo: { equals: trimmed, mode: 'insensitive' } },
                    ],
                },
            include: {
                payments: {
                    omit: { metadata: true, gatewaySignature: true },
                    orderBy: { createdAt: 'desc' },
                },
                refunds: {
                    orderBy: { createdAt: 'desc' },
                },
                user: {
                    select: {
                        id: true,
                        email: true,
                        firstName: true,
                        lastName: true,
                        phone: true,
                        walletBalance: true,
                    },
                },
                agent: {
                    select: {
                        id: true,
                        businessName: true,
                        email: true,
                        wallet: {
                            select: {
                                cashBalance: true,
                                creditLimit: true,
                                creditUsed: true,
                                isFrozen: true,
                            },
                        },
                    },
                },
            },
        });
        if (!booking) {
            throw new errors_1.NotFoundError(`No booking found matching '${trimmed}'`);
        }
        const settledPayments = booking.payments.filter((p) => ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status));
        const activeRefunds = booking.refunds.filter((r) => ['PENDING', 'PROCESSING', 'COMPLETED'].includes(r.status));
        const totalGatewayPaid = settledPayments
            .filter((p) => p.gateway === 'CASHFREE')
            .reduce((sum, p) => sum + Number(p.amount), 0);
        const totalWalletPaid = Number(booking.walletAmount || 0) +
            settledPayments
                .filter((p) => p.gateway === 'WALLET')
                .reduce((sum, p) => sum + Number(p.amount), 0);
        const totalPaid = Math.round((totalGatewayPaid + totalWalletPaid) * 100) / 100;
        const totalAlreadyRefunded = Math.round(activeRefunds.reduce((sum, r) => sum + Number(r.amount), 0) * 100) / 100;
        const remainingRefundable = Math.max(0, Math.round((totalPaid - totalAlreadyRefunded) * 100) / 100);
        return {
            booking: {
                id: booking.id,
                bookingNumber: booking.bookingNumber,
                status: booking.status,
                userType: booking.userType,
                fromCityName: booking.fromCityName,
                toCityName: booking.toCityName,
                journeyDate: booking.journeyDate,
                operatorName: booking.operatorName,
                contactName: booking.contactName,
                contactEmail: booking.contactEmail,
                contactPhone: booking.contactPhone,
                totalFare: Number(booking.totalFare),
                walletAmount: Number(booking.walletAmount),
            },
            user: booking.user,
            agent: booking.agent,
            payments: settledPayments,
            existingRefunds: booking.refunds,
            summary: {
                totalGatewayPaid,
                totalWalletPaid,
                totalPaid,
                totalAlreadyRefunded,
                remainingRefundable,
                canRefundToWallet: Boolean(booking.userId || booking.agentId),
                canRefundToGateway: settledPayments.some((p) => p.gateway === 'CASHFREE' && p.status !== 'REFUNDED'),
            },
        };
    }
    /**
     * Get refund details by ID with complete relations
     */
    async getRefundById(id) {
        const prisma = (0, database_1.getPrismaClient)();
        const refund = await prisma.refund.findUnique({
            where: { id },
            include: {
                booking: {
                    include: {
                        seats: true,
                        passengers: true,
                        ticket: true,
                    },
                },
                payment: { omit: { metadata: true, gatewaySignature: true } },
                cancellation: true,
                user: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        email: true,
                        phone: true,
                        status: true,
                    },
                },
            },
        });
        if (!refund) {
            throw new errors_1.NotFoundError(`Refund with ID '${id}' not found`);
        }
        return refund;
    }
    /**
     * Process a pending/failed refund via Cashfree gateway OR settle manually with bank UTR
     */
    async processRefund(id, adminId, bodyOrNotes) {
        const prisma = (0, database_1.getPrismaClient)();
        const opts = typeof bodyOrNotes === 'string'
            ? { mode: 'GATEWAY', notes: bodyOrNotes }
            : { mode: bodyOrNotes?.mode || 'GATEWAY', ...bodyOrNotes };
        const refund = await prisma.refund.findUnique({
            where: { id },
            include: { booking: true, payment: true },
        });
        if (!refund) {
            throw new errors_1.NotFoundError(`Refund with ID '${id}' not found`);
        }
        if (refund.status === client_1.RefundStatus.COMPLETED) {
            throw new errors_1.BadRequestError('Refund has already been completed');
        }
        if (refund.status === client_1.RefundStatus.REVERSED) {
            throw new errors_1.BadRequestError('Reversed refunds cannot be processed');
        }
        if (opts.mode === 'MANUAL_SETTLEMENT') {
            if (!opts.utrNumber?.trim()) {
                throw new errors_1.BadRequestError('UTR / Bank reference number is required for manual settlement');
            }
            const updatedRefund = await prisma.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${refund.bookingId}::uuid FOR UPDATE`;
                const claimed = await tx.refund.updateMany({
                    where: {
                        id,
                        status: { in: [client_1.RefundStatus.PENDING, client_1.RefundStatus.FAILED] },
                        updatedAt: refund.updatedAt,
                    },
                    data: {
                        status: client_1.RefundStatus.COMPLETED,
                        gatewayRefundId: opts.utrNumber.trim(),
                        providerRefundRef: opts.notes?.trim() || 'MANUAL_ADMIN_SETTLEMENT',
                        completedAt: new Date(),
                    },
                });
                if (!claimed.count) {
                    throw new errors_1.ConflictError('Refund status changed concurrently. Please refresh.');
                }
                if (refund.paymentId && refund.payment) {
                    const completedAgg = await tx.refund.aggregate({
                        where: { paymentId: refund.paymentId, status: client_1.RefundStatus.COMPLETED },
                        _sum: { amount: true },
                    });
                    const totalRefunded = Number(completedAgg._sum.amount ?? 0);
                    const totalPaid = Number(refund.payment.amount);
                    await tx.payment.update({
                        where: { id: refund.paymentId },
                        data: { status: (0, bookingOutcome_1.remainingPaymentStatus)(totalPaid, totalRefunded) },
                    });
                }
                const unfinishedRefunds = await tx.refund.count({
                    where: {
                        bookingId: refund.bookingId,
                        status: { in: [client_1.RefundStatus.PENDING, client_1.RefundStatus.PROCESSING, client_1.RefundStatus.FAILED] },
                    },
                });
                if (unfinishedRefunds === 0 &&
                    ['BOOKING_FAILED', 'REFUND_PENDING'].includes(refund.booking.status)) {
                    await tx.booking.update({
                        where: { id: refund.bookingId },
                        data: { status: client_1.BookingStatus.REFUNDED },
                    });
                }
                await tx.adminActivityLog.create({
                    data: {
                        adminId,
                        action: 'MANUAL_REFUND_SETTLEMENT',
                        module: 'refund-management',
                        resourceType: 'refund',
                        resourceId: id,
                        details: {
                            previousStatus: refund.status,
                            amount: refund.amount.toString(),
                            utrNumber: opts.utrNumber,
                            notes: opts.notes,
                        },
                    },
                });
                return tx.refund.findUniqueOrThrow({ where: { id } });
            });
            this.logger.info({ refundId: id, adminId, utrNumber: opts.utrNumber }, 'Refund settled manually by admin');
            return updatedRefund;
        }
        // Gateway dispatch mode (Cashfree ORIGINAL_PAYMENT_METHOD)
        if (refund.destination !== 'ORIGINAL_PAYMENT_METHOD' ||
            !refund.paymentId ||
            refund.payment?.gateway !== 'CASHFREE' ||
            !['PENDING', 'FAILED'].includes(refund.status)) {
            throw new errors_1.BadRequestError('Gateway dispatch requires a PENDING or FAILED Cashfree original-method refund');
        }
        const updatedRefund = await prisma.$transaction(async (tx) => {
            const updated = await tx.refund.update({
                where: {
                    id,
                    status: refund.status,
                    updatedAt: refund.updatedAt,
                    payment: { gateway: 'CASHFREE' },
                },
                data: {
                    status: client_1.RefundStatus.PENDING,
                    retryCount: 0,
                    ...(opts.notes ? { providerRefundRef: opts.notes } : {}),
                },
            });
            await tx.adminActivityLog.create({
                data: {
                    adminId,
                    action: 'PROCESS_REFUND',
                    module: 'refund-management',
                    resourceType: 'refund',
                    resourceId: id,
                    details: {
                        previousStatus: refund.status,
                        amount: refund.amount.toString(),
                        notes: opts.notes,
                    },
                },
            });
            return updated;
        });
        await (0, queues_1.addJob)(constants_1.QueueName.REFUND_PROCESSING, 'process-refund', { refundId: id }).catch(() => this.logger.warn({ refundId: id }, 'Refund dispatch deferred to recovery'));
        return updatedRefund;
    }
    /**
     * Create a manual refund for a booking (Wallet instant credit OR Cashfree/Manual Bank settlement)
     */
    async createManualRefund(input, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        if (input.idempotencyKey) {
            const existing = await prisma.refund.findUnique({
                where: { idempotencyKey: input.idempotencyKey },
            });
            if (existing) {
                throw new errors_1.ConflictError('A manual refund with this idempotency key already exists');
            }
        }
        const booking = await prisma.booking.findUnique({
            where: { id: input.bookingId },
            include: {
                payments: true,
                refunds: true,
            },
        });
        if (!booking) {
            throw new errors_1.NotFoundError('Booking', input.bookingId);
        }
        const settledPayments = booking.payments.filter((p) => ['SUCCESS', 'PARTIALLY_REFUNDED'].includes(p.status));
        const totalGatewayPaid = booking.payments
            .filter((p) => ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status) && p.gateway === 'CASHFREE')
            .reduce((sum, p) => sum + Number(p.amount), 0);
        const totalWalletPaid = Number(booking.walletAmount || 0) +
            booking.payments
                .filter((p) => ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status) && p.gateway === 'WALLET')
                .reduce((sum, p) => sum + Number(p.amount), 0);
        const totalPaid = totalGatewayPaid + totalWalletPaid;
        const totalCommittedRefunds = booking.refunds
            .filter((r) => ['PENDING', 'PROCESSING', 'COMPLETED'].includes(r.status))
            .reduce((sum, r) => sum + Number(r.amount), 0);
        const remainingRefundable = Math.round((totalPaid - totalCommittedRefunds) * 100) / 100;
        if (totalPaid <= 0) {
            throw new errors_1.ValidationError('This booking has no settled payment to refund against');
        }
        if (input.amount > remainingRefundable + 0.001) {
            throw new errors_1.ValidationError(`Refund amount ₹${input.amount.toFixed(2)} exceeds remaining refundable balance of ₹${remainingRefundable.toFixed(2)}`);
        }
        const idempotencyKey = input.idempotencyKey || `manual-refund:${booking.id}:${Date.now()}`;
        if (input.destination === 'WALLET') {
            if (!booking.userId && !booking.agentId) {
                throw new errors_1.ValidationError('Wallet refund requires a linked customer or B2B agent account');
            }
            const refund = await prisma.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${booking.id}::uuid FOR UPDATE`;
                const created = await tx.refund.create({
                    data: {
                        bookingId: booking.id,
                        userId: booking.userId,
                        amount: input.amount,
                        status: client_1.RefundStatus.COMPLETED,
                        destination: 'WALLET',
                        reason: input.reason,
                        providerRefundRef: input.notes || 'ADMIN_MANUAL_WALLET_REFUND',
                        idempotencyKey,
                        completedAt: new Date(),
                    },
                });
                if (booking.agentId) {
                    const wallet = await tx.agentWallet.findUnique({ where: { agentId: booking.agentId } });
                    if (!wallet)
                        throw new errors_1.NotFoundError('Agent wallet not found');
                    await tx.agentWallet.update({
                        where: { id: wallet.id, version: wallet.version },
                        data: {
                            cashBalance: { increment: input.amount },
                            totalRefunds: { increment: input.amount },
                            version: { increment: 1 },
                        },
                    });
                    const ledgerLines = [
                        {
                            type: client_1.LedgerEntryType.REFUND_CREDIT,
                            debitAmount: 0,
                            creditAmount: input.amount,
                            description: `Admin manual refund to agent wallet: ${input.reason}`,
                            idempotencyKey: `${idempotencyKey}:agent_refund`,
                        },
                        {
                            type: client_1.LedgerEntryType.PLATFORM_REVENUE_CREDIT,
                            debitAmount: input.amount,
                            creditAmount: 0,
                            description: `Platform manual refund expense for booking ${booking.bookingNumber}`,
                            idempotencyKey: `${idempotencyKey}:platform_debit`,
                        },
                    ];
                    await tx.ledgerEntry.createMany({
                        data: (0, ledger_1.buildLedgerPostingData)({
                            agentId: booking.agentId,
                            bookingId: booking.id,
                            refundId: created.id,
                            referenceId: booking.bookingNumber,
                            createdBy: adminId,
                            lines: ledgerLines,
                        }),
                        skipDuplicates: true,
                    });
                }
                else if (booking.userId) {
                    const updatedUser = await tx.user.update({
                        where: { id: booking.userId },
                        data: { walletBalance: { increment: input.amount } },
                    });
                    await tx.walletTransaction.create({
                        data: {
                            userId: booking.userId,
                            type: 'REFUND',
                            amount: input.amount,
                            balanceAfter: updatedUser.walletBalance,
                            referenceType: 'ADMIN_MANUAL_REFUND',
                            referenceId: created.id,
                            description: `Manual refund for ${booking.bookingNumber}: ${input.reason}`,
                            idempotencyKey: `wallet-manual-refund:${created.id}`,
                        },
                    });
                }
                if (Math.round((totalCommittedRefunds + input.amount) * 100) >= Math.round(totalPaid * 100) &&
                    ['BOOKING_FAILED', 'REFUND_PENDING', 'CANCELLED'].includes(booking.status)) {
                    await tx.booking.update({
                        where: { id: booking.id },
                        data: { status: client_1.BookingStatus.REFUNDED },
                    });
                }
                await tx.adminActivityLog.create({
                    data: {
                        adminId,
                        action: 'CREATE_MANUAL_WALLET_REFUND',
                        module: 'refund-management',
                        resourceType: 'refund',
                        resourceId: created.id,
                        details: {
                            bookingId: booking.id,
                            bookingNumber: booking.bookingNumber,
                            amount: input.amount,
                            reason: input.reason,
                            destination: 'WALLET',
                        },
                    },
                });
                return created;
            });
            return refund;
        }
        // ORIGINAL_PAYMENT_METHOD (Cashfree)
        const targetPayment = input.paymentId
            ? settledPayments.find((p) => p.id === input.paymentId && p.gateway === 'CASHFREE')
            : settledPayments.find((p) => p.gateway === 'CASHFREE');
        if (!targetPayment) {
            throw new errors_1.ValidationError('No refundable Cashfree payment found on this booking for original payment method refund');
        }
        const paymentAlreadyRefunded = booking.refunds
            .filter((r) => r.paymentId === targetPayment.id &&
            ['PENDING', 'PROCESSING', 'COMPLETED'].includes(r.status))
            .reduce((sum, r) => sum + Number(r.amount), 0);
        const paymentRemaining = Math.round((Number(targetPayment.amount) - paymentAlreadyRefunded) * 100) / 100;
        if (input.amount > paymentRemaining + 0.001) {
            throw new errors_1.ValidationError(`Amount ₹${input.amount.toFixed(2)} exceeds remaining refundable Cashfree payment balance ₹${paymentRemaining.toFixed(2)}`);
        }
        const isManualSettlement = input.settlementMode === 'MANUAL_SETTLEMENT';
        const refund = await prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM bookings WHERE id = ${booking.id}::uuid FOR UPDATE`;
            const created = await tx.refund.create({
                data: {
                    bookingId: booking.id,
                    paymentId: targetPayment.id,
                    userId: booking.userId,
                    amount: input.amount,
                    status: isManualSettlement ? client_1.RefundStatus.COMPLETED : client_1.RefundStatus.PENDING,
                    destination: 'ORIGINAL_PAYMENT_METHOD',
                    reason: input.reason,
                    gatewayRefundId: isManualSettlement ? input.utrNumber.trim() : null,
                    providerRefundRef: input.notes || (isManualSettlement ? 'MANUAL_UTR_SETTLEMENT' : 'ADMIN_MANUAL_GATEWAY_REFUND'),
                    completedAt: isManualSettlement ? new Date() : null,
                    idempotencyKey,
                },
            });
            if (isManualSettlement) {
                const completedAgg = await tx.refund.aggregate({
                    where: { paymentId: targetPayment.id, status: client_1.RefundStatus.COMPLETED },
                    _sum: { amount: true },
                });
                const totalRefunded = Number(completedAgg._sum.amount ?? 0);
                await tx.payment.update({
                    where: { id: targetPayment.id },
                    data: { status: (0, bookingOutcome_1.remainingPaymentStatus)(Number(targetPayment.amount), totalRefunded) },
                });
                if (Math.round((totalCommittedRefunds + input.amount) * 100) >= Math.round(totalPaid * 100) &&
                    ['BOOKING_FAILED', 'REFUND_PENDING', 'CANCELLED'].includes(booking.status)) {
                    await tx.booking.update({
                        where: { id: booking.id },
                        data: { status: client_1.BookingStatus.REFUNDED },
                    });
                }
            }
            await tx.adminActivityLog.create({
                data: {
                    adminId,
                    action: isManualSettlement ? 'CREATE_MANUAL_SETTLED_REFUND' : 'CREATE_MANUAL_GATEWAY_REFUND',
                    module: 'refund-management',
                    resourceType: 'refund',
                    resourceId: created.id,
                    details: {
                        bookingId: booking.id,
                        bookingNumber: booking.bookingNumber,
                        paymentId: targetPayment.id,
                        amount: input.amount,
                        settlementMode: input.settlementMode,
                        utrNumber: input.utrNumber,
                        reason: input.reason,
                    },
                },
            });
            return created;
        });
        if (!isManualSettlement) {
            await (0, queues_1.addJob)(constants_1.QueueName.REFUND_PROCESSING, 'process-refund', { refundId: refund.id }).catch(() => this.logger.warn({ refundId: refund.id }, 'Manual gateway refund deferred to recovery'));
        }
        return refund;
    }
    /**
     * Reverse/cancel a PENDING or FAILED refund record with audit reason
     */
    async reverseRefund(id, adminId, reason) {
        const prisma = (0, database_1.getPrismaClient)();
        const refund = await prisma.refund.findUnique({ where: { id } });
        if (!refund) {
            throw new errors_1.NotFoundError(`Refund with ID '${id}' not found`);
        }
        if (!['PENDING', 'FAILED'].includes(refund.status)) {
            throw new errors_1.BadRequestError(`Only PENDING or FAILED refunds can be reversed (current: ${refund.status})`);
        }
        const updated = await prisma.$transaction(async (tx) => {
            const res = await tx.refund.update({
                where: { id, status: refund.status, updatedAt: refund.updatedAt },
                data: {
                    status: client_1.RefundStatus.REVERSED,
                    providerRefundRef: reason,
                },
            });
            await tx.adminActivityLog.create({
                data: {
                    adminId,
                    action: 'REVERSE_REFUND',
                    module: 'refund-management',
                    resourceType: 'refund',
                    resourceId: id,
                    details: { previousStatus: refund.status, reason },
                },
            });
            return res;
        });
        return updated;
    }
    /**
     * Retry a failed refund via the background refund queue
     */
    async retryRefund(id, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        const refund = await prisma.refund.findUnique({ where: { id } });
        if (!refund) {
            throw new errors_1.NotFoundError(`Refund with ID '${id}' not found`);
        }
        if (refund.status !== client_1.RefundStatus.FAILED) {
            throw new errors_1.BadRequestError(`Cannot retry refund with status '${refund.status}'. Only FAILED refunds can be retried.`);
        }
        const updated = await prisma.refund.update({
            where: {
                id,
                status: client_1.RefundStatus.FAILED,
                updatedAt: refund.updatedAt,
                destination: 'ORIGINAL_PAYMENT_METHOD',
                payment: { gateway: 'CASHFREE' },
            },
            data: {
                status: client_1.RefundStatus.PENDING,
                retryCount: 0,
            },
        });
        try {
            await (0, queues_1.addJob)(constants_1.QueueName.REFUND_PROCESSING, 'process-refund', {
                refundId: id,
                retryAttempt: updated.retryCount,
            });
        }
        catch (err) {
            this.logger.warn({ err, refundId: id }, 'Failed to enqueue refund background job, but status reset to PENDING');
        }
        await prisma.adminActivityLog.create({
            data: {
                adminId,
                action: 'RETRY_REFUND',
                module: 'refund-management',
                resourceType: 'refund',
                resourceId: id,
                details: { retryCount: updated.retryCount },
            },
        });
        this.logger.info({ refundId: id, adminId, retryCount: updated.retryCount }, 'Refund re-queued for processing');
        return updated;
    }
    /**
     * Aggregate refund statistics (supports optional date & destination filter)
     */
    async getRefundStats(query = {}) {
        const prisma = (0, database_1.getPrismaClient)();
        const where = {};
        if (query.destination)
            where.destination = query.destination;
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
        const [statusCounts, totals] = await Promise.all([
            prisma.refund.groupBy({
                by: ['status'],
                _count: { id: true },
                _sum: { amount: true },
                where,
            }),
            prisma.refund.aggregate({
                _count: { id: true },
                _sum: { amount: true },
                where,
            }),
        ]);
        const stats = {};
        for (const group of statusCounts) {
            stats[group.status] = {
                count: group._count.id,
                totalAmount: Number(group._sum.amount ?? 0),
            };
        }
        const pendingRefunds = stats[client_1.RefundStatus.PENDING]?.count ?? 0;
        const processingRefunds = stats[client_1.RefundStatus.PROCESSING]?.count ?? 0;
        const completedRefunds = stats[client_1.RefundStatus.COMPLETED]?.count ?? 0;
        const failedRefunds = stats[client_1.RefundStatus.FAILED]?.count ?? 0;
        const reversedRefunds = stats[client_1.RefundStatus.REVERSED]?.count ?? 0;
        return {
            totalRefunds: totals._count.id,
            pendingRefunds,
            processingRefunds,
            completedRefunds,
            failedRefunds,
            reversedRefunds,
            totalRefundedAmount: stats[client_1.RefundStatus.COMPLETED]?.totalAmount ?? 0,
            pendingRefundAmount: (stats[client_1.RefundStatus.PENDING]?.totalAmount ?? 0) +
                (stats[client_1.RefundStatus.PROCESSING]?.totalAmount ?? 0),
            failedRefundAmount: stats[client_1.RefundStatus.FAILED]?.totalAmount ?? 0,
            totalRequestedAmount: Number(totals._sum.amount ?? 0),
            byStatus: stats,
        };
    }
}
exports.RefundManagementService = RefundManagementService;
//# sourceMappingURL=refund-management.service.js.map