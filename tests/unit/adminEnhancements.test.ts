import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDateRangeFilter,
  parseDateBoundary,
} from '../../src/modules/admin/admin.utils';
import { PaymentOrchestrator } from '../../src/infrastructure/payments';

const dbState = vi.hoisted(() => ({
  booking: null as any,
  refund: null as any,
  refundsCreated: [] as any[],
  walletTxns: [] as any[],
  auditLogs: [] as any[],
  userUpdates: [] as any[],
  paymentUpdates: [] as any[],
  bookingUpdates: [] as any[],
}));

const dbMock = vi.hoisted(() => {
  const mock: any = {
    $queryRaw: vi.fn(async () => []),
    booking: {
      findUnique: vi.fn(async () => dbState.booking),
      update: vi.fn(async ({ data }: any) => {
        dbState.bookingUpdates.push(data);
        return { ...dbState.booking, ...data };
      }),
    },
    refund: {
      findUnique: vi.fn(async ({ where }: any) =>
        where?.idempotencyKey ? null : dbState.refund
      ),
      findUniqueOrThrow: vi.fn(async () => dbState.refund),
      create: vi.fn(async ({ data }: any) => {
        const rec = { id: 'refund-new-1', ...data };
        dbState.refundsCreated.push(rec);
        return rec;
      }),
      updateMany: vi.fn(async ({ data }: any) => {
        if (dbState.refund) Object.assign(dbState.refund, data);
        return { count: 1 };
      }),
      aggregate: vi.fn(async () => ({ _sum: { amount: 150 } })),
      count: vi.fn(async () => 0),
    },
    payment: {
      update: vi.fn(async ({ data }: any) => {
        dbState.paymentUpdates.push(data);
        return data;
      }),
    },
    user: {
      update: vi.fn(async ({ data }: any) => {
        dbState.userUpdates.push(data);
        return { walletBalance: 650 };
      }),
    },
    walletTransaction: {
      create: vi.fn(async ({ data }: any) => {
        dbState.walletTxns.push(data);
        return data;
      }),
    },
    adminActivityLog: {
      create: vi.fn(async ({ data }: any) => {
        dbState.auditLogs.push(data);
        return data;
      }),
    },
  };
  mock.$transaction = (cb: any) => cb(mock);
  return mock;
});

vi.mock('../../src/infrastructure/database', () => ({
  getPrismaClient: () => dbMock,
}));
vi.mock('../../src/infrastructure/queues', () => ({
  addJob: vi.fn(async () => null),
}));

let refundService: import('../../src/modules/admin/refund-management/refund-management.service').RefundManagementService;

beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/test');
  vi.stubEnv('JWT_ACCESS_SECRET', 'a'.repeat(32));
  vi.stubEnv('JWT_REFRESH_SECRET', 'b'.repeat(32));
  vi.stubEnv('GDS_CLIENT_ID', '1');
  vi.stubEnv('GDS_CLIENT_SECRET', 'local-test');
  vi.stubEnv('CASHFREE_CLIENT_ID', 'cf_test');
  vi.stubEnv('CASHFREE_CLIENT_SECRET', 'cf_secret');

  refundService = (
    await import('../../src/modules/admin/refund-management/refund-management.service')
  ).RefundManagementService.getInstance();
});

beforeEach(() => {
  vi.clearAllMocks();
  dbState.refundsCreated = [];
  dbState.walletTxns = [];
  dbState.auditLogs = [];
  dbState.userUpdates = [];
  dbState.paymentUpdates = [];
  dbState.bookingUpdates = [];
  dbState.booking = {
    id: 'booking-1',
    bookingNumber: 'AIB-20261224-TEST',
    status: 'CONFIRMED',
    userId: 'user-1',
    agentId: null,
    walletAmount: 0,
    payments: [
      { id: 'pay-1', gateway: 'CASHFREE', status: 'SUCCESS', amount: 250 },
    ],
    refunds: [
      { id: 'ref-old', paymentId: 'pay-1', status: 'COMPLETED', amount: 100 },
    ],
  };
  dbState.refund = {
    id: 'ref-pending-1',
    bookingId: 'booking-1',
    paymentId: 'pay-1',
    amount: 150,
    status: 'FAILED',
    destination: 'ORIGINAL_PAYMENT_METHOD',
    updatedAt: new Date(1000),
    booking: { id: 'booking-1', status: 'REFUND_PENDING' },
    payment: { id: 'pay-1', amount: 250, gateway: 'CASHFREE' },
  };
});

describe('Admin Date Boundary Utilities', () => {
  it('expands YYYY-MM-DD date strings to full UTC start/end day bounds', () => {
    const start = parseDateBoundary('2026-12-24', 'start');
    const end = parseDateBoundary('2026-12-24', 'end');
    expect(start.toISOString()).toBe('2026-12-24T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-24T23:59:59.999Z');
  });

  it('rejects invalid dates and inverted ranges', () => {
    expect(() => parseDateBoundary('not-a-date', 'start')).toThrow(/Invalid/);
    expect(() =>
      buildDateRangeFilter({ startDate: '2026-12-25', endDate: '2026-12-24' })
    ).toThrow(/startDate cannot be later/);
  });
});

describe('Single-Gateway Cashfree Manager', () => {
  it('resolves Cashfree and rejects legacy gateway names', async () => {
    const orchestrator = PaymentOrchestrator.getInstance();
    const adapter = await orchestrator.resolveGateway('CASHFREE');
    expect(adapter.gatewayName).toBe('CASHFREE');
    await expect(orchestrator.resolveGateway('RAZORPAY')).rejects.toThrow(
      /Only Cashfree/
    );
  });
});

describe('Manual Refunds Management', () => {
  it('prevents manual refund exceeding remaining refundable balance', async () => {
    await expect(
      refundService.createManualRefund(
        {
          bookingId: 'booking-1',
          amount: 160,
          destination: 'WALLET',
          settlementMode: 'GATEWAY',
          reason: 'Over-refund attempt',
        },
        'admin-1'
      )
    ).rejects.toThrow(/exceeds remaining refundable balance/);
  });

  it('credits customer wallet immediately for WALLET manual refund', async () => {
    const created = await refundService.createManualRefund(
      {
        bookingId: 'booking-1',
        amount: 150,
        destination: 'WALLET',
        settlementMode: 'GATEWAY',
        reason: 'Goodwill delay compensation',
      },
      'admin-1'
    );
    expect(created.status).toBe('COMPLETED');
    expect(created.destination).toBe('WALLET');
    expect(dbState.userUpdates).toHaveLength(1);
    expect(dbState.walletTxns).toHaveLength(1);
    expect(dbState.auditLogs[0].action).toBe('CREATE_MANUAL_WALLET_REFUND');
  });

  it('marks FAILED refund completed with UTR under MANUAL_SETTLEMENT mode', async () => {
    await refundService.processRefund('ref-pending-1', 'admin-1', {
      mode: 'MANUAL_SETTLEMENT',
      utrNumber: 'IMPS123456789',
      notes: 'Settled via NEFT',
    });
    expect(dbState.refund.status).toBe('COMPLETED');
    expect(dbState.refund.gatewayRefundId).toBe('IMPS123456789');
    expect(dbState.auditLogs[0].action).toBe('MANUAL_REFUND_SETTLEMENT');
  });
});
