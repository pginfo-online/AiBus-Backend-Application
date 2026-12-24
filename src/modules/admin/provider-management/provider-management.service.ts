// ---------------------------------------------------------------------------
// Admin Provider Management — Service
// Provider health diagnostics, transaction audit trail, and provider balances
// ---------------------------------------------------------------------------

import { PaymentOrchestrator } from '../../../infrastructure/payments';
import { getPrismaClient } from '../../../infrastructure/database';
import { logger } from '../../../infrastructure/logger';
import { NotFoundError } from '../../../shared/errors';
import {
  buildPagination,
  buildPaginationMeta,
  buildDateFilter,
  PaginatedResult,
} from '../admin.utils';
import { ListProviderTransactionsQuery } from './provider-management.validation';
import { GdsAdapter } from '../../../providers/gds/gdsAdapter';
import { env } from '../../../config/env';

export class ProviderManagementService {
  private static instance: ProviderManagementService;
  private readonly logger = logger.child({ module: 'admin-provider-management' });

  public static getInstance(): ProviderManagementService {
    if (!ProviderManagementService.instance) {
      ProviderManagementService.instance = new ProviderManagementService();
    }
    return ProviderManagementService.instance;
  }

  /**
   * List all integrated providers with status, live balance (GDS), and aggregate transaction stats
   */
  public async getProviders(): Promise<any[]> {
    const prisma = getPrismaClient();

    const [providerStats, cashfreeTxns, gdsHealth, gdsBalanceResult, cashfreeHealth] =
      await Promise.all([
        prisma.providerTransaction.groupBy({
          by: ['providerName'],
          _count: { id: true },
          _avg: { durationMs: true },
        }),
        prisma.payment.aggregate({
          where: { gateway: 'CASHFREE' },
          _count: { id: true },
          _sum: { amount: true },
        }),
        this.getProviderHealth('GDS').catch((err) => ({
          provider: 'GDS',
          status: 'UNHEALTHY',
          error: err.message,
          checkedAt: new Date().toISOString(),
        })),
        this.getProviderBalance('GDS').catch((err) => ({
          provider: 'GDS',
          currency: 'INR',
          availableBalance: null,
          error: err.message,
          lastUpdated: new Date().toISOString(),
        })),
        this.getProviderHealth('CASHFREE'),
      ]);

    const gdsStat = providerStats.find(
      (s) => s.providerName.toUpperCase() === 'GDS'
    );

    const gdsCircuit = GdsAdapter.getInstance().getCircuitBreakerState();

    return [
      {
        name: 'GDS',
        type: 'BUS_INVENTORY',
        description: 'Mantis GDS Bus Inventory, Seat Layouts & Ticketing API',
        status: gdsHealth.status,
        latencyMs: gdsHealth.latencyMs ?? null,
        message: gdsHealth.message ?? gdsHealth.error ?? null,
        balance: gdsBalanceResult.availableBalance,
        currency: gdsBalanceResult.currency || 'INR',
        balanceUpdatedAt: gdsBalanceResult.lastUpdated,
        balanceError: gdsBalanceResult.error ?? null,
        circuitState: gdsCircuit,
        totalCalls: gdsStat?._count.id ?? 0,
        avgDurationMs: Math.round(gdsStat?._avg.durationMs ?? 0),
        lastChecked: gdsHealth.checkedAt,
      },
      {
        name: 'CASHFREE',
        type: 'PAYMENT_GATEWAY',
        description: 'Cashfree Payment Gateway (Checkout, Webhooks & Instant Refunds)',
        status: cashfreeHealth.status,
        configured: cashfreeHealth.configured,
        mode: cashfreeHealth.mode,
        webhookEndpoint: `/api/${env.API_VERSION}/payments/webhook/cashfree`,
        circuitOpen: cashfreeHealth.circuitOpen,
        consecutiveFailures: cashfreeHealth.consecutiveFailures,
        totalSuccesses: cashfreeHealth.totalSuccesses,
        totalFailures: cashfreeHealth.totalFailures,
        totalCalls: cashfreeTxns._count.id,
        totalVolume: Number(cashfreeTxns._sum.amount ?? 0),
        avgDurationMs: 0,
        lastChecked: cashfreeHealth.checkedAt,
      },
    ];
  }

  /**
   * Health check for a specific provider
   */
  public async getProviderHealth(name: string): Promise<any> {
    const providerUpper = name.toUpperCase();

    if (providerUpper === 'CASHFREE') {
      const gateway = PaymentOrchestrator.getInstance();
      const configured = gateway.getAdapter('CASHFREE').isConfigured();
      const healthy = gateway.isGatewayHealthy('CASHFREE');
      const metrics = gateway.getHealthMetrics()['CASHFREE'];
      const mode = gateway.getCashfreeMode();

      return {
        provider: 'CASHFREE',
        configured,
        mode,
        status: !configured ? 'DISABLED' : healthy ? 'AVAILABLE' : 'CIRCUIT_OPEN',
        circuitOpen: metrics?.isCircuitOpen ?? false,
        consecutiveFailures: metrics?.consecutiveFailures ?? 0,
        totalSuccesses: metrics?.successCount ?? 0,
        totalFailures: metrics?.failureCount ?? 0,
        webhookEndpoint: `/api/${env.API_VERSION}/payments/webhook/cashfree`,
        source: 'Cashfree adapter & circuit breaker telemetry',
        checkedAt: new Date().toISOString(),
      };
    }

    if (providerUpper === 'GDS') {
      try {
        const start = Date.now();
        const gds = GdsAdapter.getInstance();
        const cities = await gds.getCities();
        const latencyMs = Date.now() - start;

        return {
          provider: 'GDS',
          status: 'HEALTHY',
          latencyMs,
          activeCitiesCount: cities.length,
          circuitBreaker: gds.getCircuitBreakerState(),
          message: `GDS responding normally (${cities.length} cities active)`,
          checkedAt: new Date().toISOString(),
        };
      } catch (err: any) {
        return {
          provider: 'GDS',
          status: 'UNHEALTHY',
          error: err.message,
          circuitBreaker: GdsAdapter.getInstance().getCircuitBreakerState(),
          checkedAt: new Date().toISOString(),
        };
      }
    }

    throw new NotFoundError(`Provider '${name}' not recognized`);
  }

  /**
   * List raw GDS / Gateway API transaction logs
   */
  public async listTransactions(
    query: ListProviderTransactionsQuery
  ): Promise<PaginatedResult<any>> {
    const prisma = getPrismaClient();
    const pagination = buildPagination(query);

    const where: any = {};

    if (query.providerName) {
      where.providerName = { contains: query.providerName, mode: 'insensitive' };
    }

    if (query.operation) {
      where.operation = { contains: query.operation, mode: 'insensitive' };
    }

    if (query.bookingId) {
      where.bookingId = query.bookingId;
    }

    if (query.responseStatus !== undefined) {
      where.responseStatus = query.responseStatus;
    } else if (query.statusGroup === 'success') {
      where.AND = [
        ...(where.AND || []),
        { errorMessage: null },
        { responseStatus: { lt: 400 } },
      ];
    } else if (query.statusGroup === 'error') {
      where.OR = [
        { errorMessage: { not: null } },
        { responseStatus: { gte: 400 } },
        { responseStatus: { lt: 0 } },
      ];
    }

    if (query.search) {
      const searchClauses = [
        { operation: { contains: query.search, mode: 'insensitive' } },
        { providerName: { contains: query.search, mode: 'insensitive' } },
        { requestId: { contains: query.search, mode: 'insensitive' } },
        { errorMessage: { contains: query.search, mode: 'insensitive' } },
      ];
      if (where.OR) {
        where.AND = [...(where.AND || []), { OR: where.OR }, { OR: searchClauses }];
        delete where.OR;
      } else {
        where.OR = searchClauses;
      }
    }

    const dateFilter = buildDateFilter(query.startDate, query.endDate, 'createdAt');
    if (dateFilter) {
      Object.assign(where, dateFilter);
    }

    const orderBy: any = {};
    if (query.sortBy) {
      orderBy[query.sortBy] = query.sortOrder || 'desc';
    } else {
      orderBy.createdAt = 'desc';
    }

    const [total, transactions] = await Promise.all([
      prisma.providerTransaction.count({ where }),
      prisma.providerTransaction.findMany({
        where,
        skip: pagination.skip,
        take: pagination.take,
        orderBy,
        select: {
          id: true,
          bookingId: true,
          providerName: true,
          operation: true,
          responseStatus: true,
          durationMs: true,
          errorMessage: true,
          requestId: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      items: transactions,
      pagination: buildPaginationMeta(total, pagination),
    };
  }

  /**
   * Get single transaction log with complete payloads
   */
  public async getTransactionById(id: string): Promise<any> {
    const prisma = getPrismaClient();

    const transaction = await prisma.providerTransaction.findUnique({
      where: { id },
    });

    if (!transaction) {
      throw new NotFoundError(`Provider transaction with ID '${id}' not found`);
    }

    return transaction;
  }

  /**
   * Check operator balance with inventory provider
   */
  public async getProviderBalance(name: string): Promise<any> {
    const providerUpper = name.toUpperCase();

    if (providerUpper === 'GDS') {
      const balance = await GdsAdapter.getInstance().getBalance();
      return {
        provider: 'GDS',
        currency: balance.Currency,
        availableBalance: balance.Balance,
        lastUpdated: new Date().toISOString(),
      };
    }

    throw new NotFoundError(`Balance inquiry not supported for provider '${name}'`);
  }
}
