"use strict";
// ---------------------------------------------------------------------------
// Admin Payment Management — Service
// ---------------------------------------------------------------------------
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentManagementService = void 0;
const database_1 = require("../../../infrastructure/database");
const logger_1 = require("../../../infrastructure/logger");
const errors_1 = require("../../../shared/errors");
const admin_utils_1 = require("../admin.utils");
const queues_1 = require("../../../infrastructure/queues");
const constants_1 = require("../../../shared/constants");
const paymentMgmtLogger = logger_1.logger.child({ module: 'admin-payment-management' });
class PaymentManagementService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!PaymentManagementService.instance) {
            PaymentManagementService.instance = new PaymentManagementService();
        }
        return PaymentManagementService.instance;
    }
    /**
     * List all payments with filtering.
     */
    async listPayments(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = {};
        if (query.status)
            where.status = query.status;
        if (query.gateway)
            where.gateway = { contains: query.gateway, mode: 'insensitive' };
        if (query.paymentMethod) {
            where.paymentMethod = { contains: query.paymentMethod, mode: 'insensitive' };
        }
        if (query.webhookVerified !== undefined) {
            where.webhookVerified = query.webhookVerified;
        }
        if (query.userType) {
            where.booking = { userType: query.userType };
        }
        if (query.minAmount !== undefined || query.maxAmount !== undefined) {
            where.amount = {};
            if (query.minAmount !== undefined)
                where.amount.gte = query.minAmount;
            if (query.maxAmount !== undefined)
                where.amount.lte = query.maxAmount;
        }
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
        if (query.search) {
            where.OR = [
                { merchantTxnId: { contains: query.search, mode: 'insensitive' } },
                { gatewayOrderId: { contains: query.search, mode: 'insensitive' } },
                { gatewayPaymentId: { contains: query.search, mode: 'insensitive' } },
                { booking: { bookingNumber: { contains: query.search, mode: 'insensitive' } } },
                { booking: { contactName: { contains: query.search, mode: 'insensitive' } } },
                { booking: { contactPhone: { contains: query.search } } },
                { booking: { contactEmail: { contains: query.search, mode: 'insensitive' } } },
            ];
        }
        const [payments, total] = await Promise.all([
            prisma.payment.findMany({
                where,
                omit: { metadata: true, gatewaySignature: true },
                include: {
                    booking: {
                        select: {
                            id: true,
                            bookingNumber: true,
                            contactName: true,
                            contactEmail: true,
                            contactPhone: true,
                            operatorName: true,
                            fromCityName: true,
                            toCityName: true,
                            totalFare: true,
                            userType: true,
                            status: true,
                        },
                    },
                },
                orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
                skip: pagination.skip,
                take: pagination.take,
            }),
            prisma.payment.count({ where }),
        ]);
        return { payments, pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination) };
    }
    /**
     * Get payment details.
     */
    async getPaymentDetails(paymentId) {
        const prisma = (0, database_1.getPrismaClient)();
        const payment = await prisma.payment.findUnique({
            where: { id: paymentId },
            omit: { metadata: true, gatewaySignature: true },
            include: {
                booking: {
                    include: {
                        seats: true,
                        passengers: true,
                        cancellations: true,
                        refunds: true,
                    },
                },
            },
        });
        if (!payment)
            throw new errors_1.NotFoundError('Payment', paymentId);
        return payment;
    }
    /**
     * Manual payment reconciliation — queues a reconciliation job.
     */
    async reconcilePayment(paymentId, adminId) {
        const prisma = (0, database_1.getPrismaClient)();
        const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
        if (!payment)
            throw new errors_1.NotFoundError('Payment', paymentId);
        await (0, queues_1.addJob)(constants_1.QueueName.PAYMENT_RECONCILIATION, `admin-payment-reconcile-${paymentId}`, {
            paymentId,
            bookingId: payment.bookingId,
            gatewayOrderId: payment.gatewayOrderId,
            merchantTxnId: payment.merchantTxnId,
            initiatedBy: adminId,
            isAdminTriggered: true,
        }, { attempts: 3, backoff: { type: 'exponential', delay: 5000 } });
        await prisma.adminActivityLog.create({
            data: {
                adminId,
                action: 'PAYMENT_RECONCILIATION_TRIGGERED',
                module: 'payment-management',
                resourceType: 'payment',
                resourceId: paymentId,
                details: { currentStatus: payment.status, bookingId: payment.bookingId },
            },
        }).catch((err) => {
            paymentMgmtLogger.error({ err: err.message }, 'Failed to record reconciliation audit');
        });
        paymentMgmtLogger.info({ paymentId, adminId }, 'Payment reconciliation triggered by admin');
        return {
            message: 'Payment reconciliation job queued',
            paymentId,
            currentStatus: payment.status,
        };
    }
    /**
     * Payment statistics (with optional date range & gateway filter).
     */
    async getPaymentStats(query = {}) {
        const prisma = (0, database_1.getPrismaClient)();
        const baseWhere = {};
        if (query.gateway)
            baseWhere.gateway = { contains: query.gateway, mode: 'insensitive' };
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            baseWhere.createdAt = dateRange;
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const [statusCounts, totalSuccess, todaySuccess] = await Promise.all([
            prisma.payment.groupBy({
                by: ['status'],
                _count: { id: true },
                _sum: { amount: true },
                where: baseWhere,
            }),
            prisma.payment.aggregate({
                _sum: { amount: true },
                _count: { id: true },
                where: { ...baseWhere, status: 'SUCCESS' },
            }),
            prisma.payment.aggregate({
                _sum: { amount: true },
                _count: { id: true },
                where: {
                    ...(query.gateway ? { gateway: { contains: query.gateway, mode: 'insensitive' } } : {}),
                    status: 'SUCCESS',
                    createdAt: { gte: todayStart },
                },
            }),
        ]);
        let totalPayments = 0;
        let totalVolume = 0;
        let successCount = 0;
        let successVolume = 0;
        let failedCount = 0;
        let pendingCount = 0;
        let refundedCount = 0;
        for (const s of statusCounts) {
            const cnt = s._count.id;
            const amt = Number(s._sum.amount || 0);
            totalPayments += cnt;
            totalVolume += amt;
            if (s.status === 'SUCCESS') {
                successCount += cnt;
                successVolume += amt;
            }
            else if (s.status === 'FAILED' || s.status === 'TIMED_OUT') {
                failedCount += cnt;
            }
            else if (s.status === 'PENDING' || s.status === 'PROCESSING') {
                pendingCount += cnt;
            }
            else if (s.status === 'REFUNDED' || s.status === 'PARTIALLY_REFUNDED') {
                refundedCount += cnt;
            }
        }
        return {
            statusDistribution: statusCounts.map((s) => ({
                status: s.status,
                count: s._count.id,
                totalAmount: Number(s._sum.amount || 0),
            })),
            totalPayments,
            totalVolume: Math.round(totalVolume * 100) / 100,
            successCount,
            successVolume: Math.round(successVolume * 100) / 100,
            failedCount,
            pendingCount,
            refundedCount,
            totalSuccessful: {
                count: totalSuccess._count.id,
                amount: Number(totalSuccess._sum.amount || 0),
            },
            todaySuccessful: {
                count: todaySuccess._count.id,
                amount: Number(todaySuccess._sum.amount || 0),
            },
        };
    }
}
exports.PaymentManagementService = PaymentManagementService;
//# sourceMappingURL=payment-management.service.js.map