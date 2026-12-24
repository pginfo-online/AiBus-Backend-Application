// ---------------------------------------------------------------------------
// Admin Payment Management — Service
// ---------------------------------------------------------------------------

import { getPrismaClient } from '../../../infrastructure/database';
import { logger } from '../../../infrastructure/logger';
import { NotFoundError } from '../../../shared/errors';
import { buildPagination, buildPaginationMeta, buildDateRangeFilter } from '../admin.utils';
import { addJob } from '../../../infrastructure/queues';
import { QueueName } from '../../../shared/constants';
import type { ListPaymentsQuery, PaymentStatsQuery } from './payment-management.validation';
import { Prisma } from '@prisma/client';

const paymentMgmtLogger = logger.child({ module: 'admin-payment-management' });

export class PaymentManagementService {
  private static instance: PaymentManagementService;

  private constructor() {}

  public static getInstance(): PaymentManagementService {
    if (!PaymentManagementService.instance) {
      PaymentManagementService.instance = new PaymentManagementService();
    }
    return PaymentManagementService.instance;
  }

  /**
   * List all payments with filtering.
   */
  public async listPayments(query: ListPaymentsQuery) {
    const prisma = getPrismaClient();
    const pagination = buildPagination({ page: query.page, limit: query.limit });

    const where: Prisma.PaymentWhereInput = {};

    if (query.status) where.status = query.status as any;
    if (query.gateway) where.gateway = { contains: query.gateway, mode: 'insensitive' };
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
      if (query.minAmount !== undefined) (where.amount as any).gte = query.minAmount;
      if (query.maxAmount !== undefined) (where.amount as any).lte = query.maxAmount;
    }

    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) where.createdAt = dateRange;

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

    return { payments, pagination: buildPaginationMeta(total, pagination) };
  }

  /**
   * Get payment details.
   */
  public async getPaymentDetails(paymentId: string) {
    const prisma = getPrismaClient();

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

    if (!payment) throw new NotFoundError('Payment', paymentId);
    return payment;
  }

  /**
   * Manual payment reconciliation — queues a reconciliation job.
   */
  public async reconcilePayment(paymentId: string, adminId: string) {
    const prisma = getPrismaClient();

    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new NotFoundError('Payment', paymentId);

    await addJob(
      QueueName.PAYMENT_RECONCILIATION,
      `admin-payment-reconcile-${paymentId}`,
      {
        paymentId,
        bookingId: payment.bookingId,
        gatewayOrderId: payment.gatewayOrderId,
        merchantTxnId: payment.merchantTxnId,
        initiatedBy: adminId,
        isAdminTriggered: true,
      },
      { attempts: 3, backoff: { type: 'exponential', delay: 5000 } }
    );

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
  public async getPaymentStats(query: PaymentStatsQuery = {}) {
    const prisma = getPrismaClient();

    const baseWhere: Prisma.PaymentWhereInput = {};
    if (query.gateway) baseWhere.gateway = { contains: query.gateway, mode: 'insensitive' };
    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) baseWhere.createdAt = dateRange;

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
      } else if (s.status === 'FAILED' || s.status === 'TIMED_OUT') {
        failedCount += cnt;
      } else if (s.status === 'PENDING' || s.status === 'PROCESSING') {
        pendingCount += cnt;
      } else if (s.status === 'REFUNDED' || s.status === 'PARTIALLY_REFUNDED') {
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
