import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { CouponStatus, CouponType } from '@prisma/client';

const mockPrisma: any = {
  coupon: {
    fields: { usageLimit: Symbol('usageLimit') },
    count: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  couponUsage: {
    groupBy: vi.fn(),
    count: vi.fn(),
    findMany: vi.fn(),
  },
  user: {
    findUnique: vi.fn(),
  },
  booking: {
    aggregate: vi.fn(),
    findMany: vi.fn(),
  },
};

vi.mock('../../src/infrastructure/database', () => ({
  getPrismaClient: () => mockPrisma,
}));

import { CouponsService } from '../../src/modules/coupons/coupons.service';
import { BookingsService } from '../../src/modules/bookings/bookings.service';
import couponsRouter from '../../src/modules/coupons/coupons.routes';
import { errorHandler } from '../../src/app/middleware/errorHandler';

describe('Offers & My Bookings services and routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('filters out non-Bus categories cleanly in listActiveCoupons', async () => {
    const service = CouponsService.getInstance();
    const res = await service.listActiveCoupons({ category: 'Train', page: 1, limit: 20 });
    expect(res).toEqual({ items: [], total: 0 });
    expect(mockPrisma.coupon.findMany).not.toHaveBeenCalled();
  });

  it('formats active coupons with ₹ currency, route metadata, and per-user remaining uses', async () => {
    const now = new Date();
    const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    mockPrisma.coupon.count.mockResolvedValue(1);
    mockPrisma.coupon.findMany.mockResolvedValue([
      {
        id: 'c1',
        code: 'ride10',
        type: CouponType.PERCENTAGE,
        value: 10,
        maxDiscount: 150,
        minOrderValue: 200,
        status: CouponStatus.ACTIVE,
        description: null,
        termsAndConditions: null,
        usageLimit: 100,
        usageLimitPerUser: 2,
        usedCount: 10,
        applicableRoutes: [{ fromCityId: 1, toCityId: 2 }],
        applicableOperators: ['Pampa'],
        validFrom: new Date(now.getTime() - 10000),
        validUntil: soon,
      },
    ]);
    mockPrisma.couponUsage.groupBy.mockResolvedValue([{ couponId: 'c1', _count: { _all: 1 } }]);

    const service = CouponsService.getInstance();
    const res = await service.listActiveCoupons({ category: 'Bus', page: 1, limit: 20 }, 'user-1');

    expect(res.total).toBe(1);
    expect(res.items[0]).toMatchObject({
      code: 'RIDE10',
      category: 'Bus',
      discountBadge: 'UPTO ₹150 OFF',
      isExpiringSoon: true,
      userUsedCount: 1,
      userRemainingUses: 1,
      applicableRoutes: [{ fromCityId: 1, toCityId: 2 }],
      applicableOperators: ['Pampa'],
    });
    expect(res.items[0].termsAndConditions[0]).toContain('up to ₹150');
    expect(res.items[0].termsAndConditions[1]).toContain('₹200');
  });

  it('serves /my-savings before /:code and returns guest zero summary when unauthenticated', async () => {
    const app = express();
    app.use('/api/v1/offers', couponsRouter);
    app.use(errorHandler);

    const res = await request(app).get('/api/v1/offers/my-savings');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      totalCouponSavings: 0,
      totalTripsWithSavings: 0,
      walletBalance: 0,
      usedCouponCodes: [],
    });
    expect(mockPrisma.coupon.findUnique).not.toHaveBeenCalled();
  });

  it('computes real user coupon savings summary from DB', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ walletBalance: 350.5 });
    mockPrisma.booking.aggregate.mockResolvedValue({
      _sum: { discountAmount: 175 },
      _count: { _all: 3 },
    });
    mockPrisma.couponUsage.findMany.mockResolvedValue([
      { coupon: { code: 'test25' } },
      { coupon: { code: 'ride10' } },
      { coupon: { code: 'TEST25' } },
    ]);

    const summary = await CouponsService.getInstance().getUserSavingsSummary('user-42');
    expect(summary).toEqual({
      totalCouponSavings: 175,
      totalTripsWithSavings: 3,
      walletBalance: 350.5,
      usedCouponCodes: ['TEST25', 'RIDE10'],
    });
  });

  it('sanitizes dropoffSnapshot into couponCode and honors COMPLETED/FAILED/search filters in getUserBookings', async () => {
    mockPrisma.booking.findMany.mockResolvedValue([
      {
        id: 'bk-1',
        bookingNumber: 'AIB-20261226-1',
        status: 'CONFIRMED',
        dropoffSnapshot: { couponMetadata: { code: 'ride10', discount: 25 } },
        pickupSnapshot: { address: 'Gate 2', landmark: 'Metro' },
      },
      {
        id: 'bk-2',
        bookingNumber: 'AIB-20261226-2',
        status: 'PAYMENT_FAILED',
        dropoffSnapshot: null,
        pickupSnapshot: null,
      },
    ]);

    const service = BookingsService.getInstance();
    const res = (await service.getUserBookings('user-1', {
      limit: 1,
      filter: 'FAILED',
      q: 'AIB',
    })) as { items: any[]; nextCursor: string | null };

    expect(res.items).toHaveLength(1);
    expect(res.items[0].couponCode).toBe('RIDE10');
    expect(res.items[0].dropoffSnapshot).toBeUndefined();
    expect(res.items[0].pickupSnapshot).toEqual({ address: 'Gate 2', landmark: 'Metro' });
    expect(res.nextCursor).toBe('bk-1');

    const callArg = mockPrisma.booking.findMany.mock.calls[0][0];
    expect(callArg.where.userId).toBe('user-1');
    expect(callArg.where.status).toEqual({
      in: ['PAYMENT_FAILED', 'BOOKING_FAILED', 'HOLD_EXPIRED', 'REFUNDED'],
    });
    expect(callArg.where.OR).toHaveLength(6);
  });
});
