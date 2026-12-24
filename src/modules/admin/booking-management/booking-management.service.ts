// ---------------------------------------------------------------------------
// Admin Booking Management — Service
// ---------------------------------------------------------------------------

import { getPrismaClient } from '../../../infrastructure/database';
import { logger } from '../../../infrastructure/logger';
import { NotFoundError, ValidationError } from '../../../shared/errors';
import { buildPagination, buildPaginationMeta, buildDateRangeFilter } from '../admin.utils';
import { VALID_BOOKING_TRANSITIONS, QueueName } from '../../../shared/constants';
import { addJob } from '../../../infrastructure/queues';
import type {
  ListBookingsQuery,
  BookingStatsQuery,
  UpdateBookingStatusBody,
  AdminCancelBookingBody,
} from './booking-management.validation';
import { Prisma, BookingStatus } from '@prisma/client';

const bookingMgmtLogger = logger.child({ module: 'admin-booking-management' });

export class BookingManagementService {
  private static instance: BookingManagementService;

  private constructor() {}

  public static getInstance(): BookingManagementService {
    if (!BookingManagementService.instance) {
      BookingManagementService.instance = new BookingManagementService();
    }
    return BookingManagementService.instance;
  }

  /**
   * List all bookings with rich filtering.
   */
  public async listBookings(query: ListBookingsQuery) {
    const prisma = getPrismaClient();
    const pagination = buildPagination({ page: query.page, limit: query.limit });

    const where: Prisma.BookingWhereInput = {};

    if (query.status) where.status = query.status as BookingStatus;
    if (query.userType === 'AGENT') {
      where.OR = [
        ...(where.OR || []),
        { userType: 'AGENT' },
        { agentId: { not: null } },
      ];
    } else if (query.userType === 'CUSTOMER') {
      where.userType = 'CUSTOMER';
      where.agentId = null;
    }
    if (query.agentId) where.agentId = query.agentId;
    if (query.providerName) {
      where.providerName = { contains: query.providerName, mode: 'insensitive' };
    }
    if (query.operatorName) {
      where.operatorName = { contains: query.operatorName, mode: 'insensitive' };
    }
    if (query.fromCityName) {
      where.fromCityName = { contains: query.fromCityName, mode: 'insensitive' };
    }
    if (query.toCityName) {
      where.toCityName = { contains: query.toCityName, mode: 'insensitive' };
    }

    if (query.minAmount !== undefined || query.maxAmount !== undefined) {
      where.totalFare = {};
      if (query.minAmount !== undefined) (where.totalFare as any).gte = query.minAmount;
      if (query.maxAmount !== undefined) (where.totalFare as any).lte = query.maxAmount;
    }

    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) where.createdAt = dateRange;

    if (query.journeyStartDate || query.journeyEndDate) {
      where.journeyDate = {};
      if (query.journeyStartDate) where.journeyDate.gte = query.journeyStartDate;
      if (query.journeyEndDate) where.journeyDate.lte = query.journeyEndDate;
    }

    if (query.search) {
      where.OR = [
        { bookingNumber: { contains: query.search, mode: 'insensitive' } },
        { contactName: { contains: query.search, mode: 'insensitive' } },
        { contactEmail: { contains: query.search, mode: 'insensitive' } },
        { contactPhone: { contains: query.search } },
        { providerTicketNo: { contains: query.search, mode: 'insensitive' } },
        { providerPnrNo: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          userType: true,
          agentId: true,
          providerName: true,
          totalFare: true,
          baseFare: true,
          serviceTax: true,
          convenienceFee: true,
          discountAmount: true,
          walletAmount: true,
          fromCityName: true,
          toCityName: true,
          journeyDate: true,
          pickupLocation: true,
          pickupTime: true,
          dropoffLocation: true,
          dropoffTime: true,
          operatorName: true,
          busType: true,
          contactName: true,
          contactEmail: true,
          contactPhone: true,
          providerTicketNo: true,
          providerPnrNo: true,
          confirmedAt: true,
          createdAt: true,
          userId: true,
          agent: {
            select: { id: true, businessName: true },
          },
          _count: {
            select: { seats: true, passengers: true },
          },
        },
        orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.booking.count({ where }),
    ]);

    return { bookings, pagination: buildPaginationMeta(total, pagination) };
  }

  /**
   * Get full booking details with all relations.
   */
  public async getBookingDetails(bookingId: string) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        seats: true,
        passengers: true,
        payments: { omit: { metadata: true, gatewaySignature: true } },
        ticket: true,
        cancellations: true,
        refunds: true,
        holds: true,
        providerTransactions: true,
        agent: {
          select: {
            id: true,
            businessName: true,
            email: true,
            phone: true,
            status: true,
          },
        },
        commissionSnapshot: true,
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phone: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (!booking) throw new NotFoundError('Booking', bookingId);
    return booking;
  }

  /**
   * Admin status override — manually transition booking status with validation.
   */
  public async updateBookingStatus(
    bookingId: string,
    data: UpdateBookingStatusBody,
    adminId: string
  ) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundError('Booking', bookingId);

    const newStatus = data.status as BookingStatus;
    const currentStatus = booking.status;

    const allowed = VALID_BOOKING_TRANSITIONS[currentStatus as keyof typeof VALID_BOOKING_TRANSITIONS];
    if (!allowed?.some((status) => status === newStatus) || !['HOLD_FAILED', 'BOOKING_UNKNOWN'].includes(newStatus)) {
      throw new ValidationError('Use the payment, cancellation or reconciliation workflow for this transition');
    }

    const updatedBooking = await prisma.booking.update({
      where: { id: bookingId, status: currentStatus, version: booking.version },
      data: {
        status: newStatus,
        version: { increment: 1 },
      },
      include: {
        seats: true,
        passengers: true,
      },
    });

    await prisma.adminActivityLog.create({
      data: {
        adminId,
        action: 'BOOKING_STATUS_OVERRIDE',
        module: 'booking-management',
        resourceType: 'booking',
        resourceId: bookingId,
        details: {
          from: currentStatus,
          to: newStatus,
          reason: data.reason,
          bookingNumber: booking.bookingNumber,
        },
      },
    }).catch((err) => {
      bookingMgmtLogger.error({ err: err.message }, 'Failed to record status override audit log');
    });

    bookingMgmtLogger.info(
      { bookingId, from: currentStatus, to: newStatus, adminId },
      'Booking status overridden by admin'
    );

    return updatedBooking;
  }

  /**
   * Admin-initiated cancellation with optional refund.
   */
  public async adminCancelBooking(
    bookingId: string,
    data: AdminCancelBookingBody,
    adminId: string
  ) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { id: true, userId: true, status: true, bookingNumber: true },
    });
    if (!booking) throw new NotFoundError('Booking', bookingId);

    if (['CONFIRMED', 'CANCELLATION_REQUESTED', 'CANCELLED'].includes(booking.status)) {
      if (!data.initiateRefund) throw new ValidationError('Ticket cancellation must honor the operator refund');
      const { CancellationsService } = await import('../../cancellations/cancellations.service');
      await CancellationsService.getInstance().cancelSeats(bookingId, data.reason, booking.userId ?? undefined);
    } else if (['HELD', 'PAYMENT_PENDING', 'PAYMENT_FAILED'].includes(booking.status)) {
      const { releaseExpiredReservation } = await import('../../bookings/expireCheckout');
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
        await tx.seatHold.updateMany({
          where: { bookingId, status: 'ACTIVE' },
          data: { status: 'RELEASED', expiresAt: new Date() },
        });
        await releaseExpiredReservation(tx, bookingId, 0);
        const changed = await tx.booking.updateMany({
          where: { id: bookingId, status: 'HOLD_EXPIRED' },
          data: { status: 'CANCELLED', cancelledAt: new Date(), version: { increment: 1 } },
        });
        if (!changed.count) throw new ValidationError('Booking changed during cancellation');
      });
    } else {
      throw new ValidationError('Resolve the payment and operator outcome before cancellation');
    }

    const cancelledBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: { seats: true, passengers: true },
    });

    await prisma.adminActivityLog.create({
      data: {
        adminId,
        action: 'BOOKING_ADMIN_CANCELLED',
        module: 'booking-management',
        resourceType: 'booking',
        resourceId: bookingId,
        details: {
          reason: data.reason,
          initiateRefund: data.initiateRefund,
          status: cancelledBooking.status,
          bookingNumber: booking.bookingNumber,
        },
      },
    }).catch((err) => {
      bookingMgmtLogger.error({ err: err.message }, 'Failed to record cancel audit log');
    });

    bookingMgmtLogger.info(
      { bookingId, adminId, reason: data.reason },
      'Admin cancellation requested'
    );

    return cancelledBooking;
  }

  /**
   * Trigger manual reconciliation for stuck/unknown bookings.
   */
  public async reconcileBooking(bookingId: string, adminId: string) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) throw new NotFoundError('Booking', bookingId);

    await addJob(
      QueueName.BOOKING_RECONCILIATION,
      `admin-reconcile-${bookingId}`,
      {
        bookingId,
        providerHoldId: booking.providerHoldId,
        initiatedBy: adminId,
        isAdminTriggered: true,
      },
      { attempts: 3, backoff: { type: 'exponential', delay: 5000 } }
    );

    await prisma.adminActivityLog.create({
      data: {
        adminId,
        action: 'BOOKING_RECONCILIATION_TRIGGERED',
        module: 'booking-management',
        resourceType: 'booking',
        resourceId: bookingId,
        details: {
          currentStatus: booking.status,
          bookingNumber: booking.bookingNumber,
        },
      },
    }).catch((err) => {
      bookingMgmtLogger.error({ err: err.message }, 'Failed to record reconciliation audit log');
    });

    bookingMgmtLogger.info(
      { bookingId, adminId },
      'Booking reconciliation triggered by admin'
    );

    return {
      message: 'Reconciliation job queued',
      bookingId,
      currentStatus: booking.status,
    };
  }

  /**
   * Get booking statistics (with optional date range & channel filter).
   */
  public async getBookingStats(query: BookingStatsQuery = {}) {
    const prisma = getPrismaClient();

    const baseWhere: Prisma.BookingWhereInput = {};
    if (query.userType) baseWhere.userType = query.userType;
    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) baseWhere.createdAt = dateRange;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [statusCounts, todayCount, confirmedAgg, b2bCount, b2cCount] = await Promise.all([
      prisma.booking.groupBy({
        by: ['status'],
        _count: { id: true },
        where: baseWhere,
      }),
      prisma.booking.count({
        where: {
          ...(query.userType ? { userType: query.userType } : {}),
          createdAt: { gte: todayStart },
        },
      }),
      prisma.booking.aggregate({
        _sum: { totalFare: true },
        _count: { id: true },
        where: { ...baseWhere, status: 'CONFIRMED' },
      }),
      prisma.booking.count({ where: { ...baseWhere, userType: 'AGENT' } }),
      prisma.booking.count({ where: { ...baseWhere, userType: 'CUSTOMER' } }),
    ]);

    const statusMap: Record<string, number> = {};
    let totalBookings = 0;
    for (const s of statusCounts) {
      statusMap[s.status] = s._count.id;
      totalBookings += s._count.id;
    }

    const confirmedBookings = statusMap.CONFIRMED || 0;
    const cancelledBookings = statusMap.CANCELLED || 0;
    const pendingBookings =
      (statusMap.INITIATED || 0) +
      (statusMap.HOLD_REQUESTED || 0) +
      (statusMap.HELD || 0) +
      (statusMap.PAYMENT_PENDING || 0) +
      (statusMap.PAYMENT_SUCCESS || 0) +
      (statusMap.BOOKING_REQUESTED || 0) +
      (statusMap.BOOKING_UNKNOWN || 0) +
      (statusMap.CANCELLATION_REQUESTED || 0) +
      (statusMap.REFUND_PENDING || 0);
    const failedBookings =
      (statusMap.HOLD_FAILED || 0) +
      (statusMap.HOLD_EXPIRED || 0) +
      (statusMap.PAYMENT_FAILED || 0) +
      (statusMap.BOOKING_FAILED || 0) +
      (statusMap.CANCELLATION_FAILED || 0);

    const totalConfirmedRevenue = Number(confirmedAgg._sum.totalFare || 0);
    const averageFare =
      confirmedBookings > 0 ? Math.round((totalConfirmedRevenue / confirmedBookings) * 100) / 100 : 0;

    return {
      statusDistribution: statusCounts.map((s) => ({
        status: s.status,
        count: s._count.id,
      })),
      totalBookings,
      confirmedBookings,
      cancelledBookings,
      pendingBookings,
      failedBookings,
      b2bBookings: b2bCount,
      b2cBookings: b2cCount,
      todayBookings: todayCount,
      totalConfirmedRevenue,
      totalRevenue: totalConfirmedRevenue,
      averageFare,
    };
  }
}
