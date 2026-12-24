import bcrypt from 'bcryptjs';
import { getPrismaClient } from '../../../infrastructure/database';
import { ConflictError, NotFoundError, ValidationError } from '../../../shared/errors';
import { AgentStatus, AgentStaffRole, UserRole, UserStatus } from '@prisma/client';
import { env } from '../../../config/env';
import { buildDateRangeFilter, buildPagination, buildPaginationMeta } from '../admin.utils';
import {
  ListAgentsQuery,
  KycReviewBody,
  SuspendAgentBody,
  UpdateCreditLimitBody,
  OnboardAgentBody,
  ListAgentTopupsQuery,
  ListAgentBookingsQuery,
} from './agent-management.validation';

export class AgentManagementService {
  private static instance: AgentManagementService;

  private constructor() {}

  public static getInstance(): AgentManagementService {
    if (!AgentManagementService.instance) {
      AgentManagementService.instance = new AgentManagementService();
    }
    return AgentManagementService.instance;
  }

  public async getAgentStats() {
    const prisma = getPrismaClient();

    const [statusCounts, walletAgg, bookingAgg, topupAgg] = await Promise.all([
      prisma.agent.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
      prisma.agentWallet.aggregate({
        _sum: {
          cashBalance: true,
          creditLimit: true,
          creditUsed: true,
          totalTopups: true,
          totalSpent: true,
          totalCommission: true,
          totalRefunds: true,
        },
        _count: { id: true },
      }),
      prisma.booking.aggregate({
        where: { OR: [{ userType: 'AGENT' }, { agentId: { not: null } }] },
        _count: { id: true },
        _sum: { totalFare: true },
      }),
      prisma.walletTopup.aggregate({
        where: { status: 'COMPLETED' },
        _count: { id: true },
        _sum: { amount: true },
      }),
    ]);

    const counts: Record<string, number> = {};
    let totalAgents = 0;
    for (const row of statusCounts) {
      counts[row.status] = row._count.id;
      totalAgents += row._count.id;
    }

    const frozenWallets = await prisma.agentWallet.count({ where: { isFrozen: true } });

    return {
      totalAgents,
      approvedCount: counts.APPROVED ?? 0,
      pendingKycCount:
        (counts.PENDING_KYC ?? 0) + (counts.KYC_SUBMITTED ?? 0) + (counts.UNDER_REVIEW ?? 0),
      rejectedCount: counts.REJECTED ?? 0,
      suspendedCount: counts.SUSPENDED ?? 0,
      frozenWallets,
      totalCashBalance: Number(walletAgg._sum.cashBalance ?? 0),
      totalCreditLimit: Number(walletAgg._sum.creditLimit ?? 0),
      totalCreditUsed: Number(walletAgg._sum.creditUsed ?? 0),
      totalSpent: Number(walletAgg._sum.totalSpent ?? 0),
      totalCommission: Number(walletAgg._sum.totalCommission ?? 0),
      totalB2bBookings: bookingAgg._count.id,
      totalB2bBookingVolume: Number(bookingAgg._sum.totalFare ?? 0),
      completedTopupsCount: topupAgg._count.id,
      completedTopupsAmount: Number(topupAgg._sum.amount ?? 0),
      byStatus: counts,
    };
  }

  public async listAgents(query: ListAgentsQuery) {
    const prisma = getPrismaClient();
    const pagination = buildPagination({ page: query.page, limit: query.limit });

    const where: any = {};
    if (query.status) {
      where.status = query.status as AgentStatus;
    }
    if (query.city) {
      where.city = { contains: query.city, mode: 'insensitive' };
    }
    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) {
      where.createdAt = dateRange;
    }
    if (query.search) {
      where.OR = [
        { businessName: { contains: query.search, mode: 'insensitive' } },
        { contactPersonName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
        { gstNumber: { contains: query.search, mode: 'insensitive' } },
        { panNumber: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const [agents, total] = await Promise.all([
      prisma.agent.findMany({
        where,
        include: {
          wallet: {
            select: {
              cashBalance: true,
              creditLimit: true,
              creditUsed: true,
              totalSpent: true,
              totalCommission: true,
              isFrozen: true,
            },
          },
          _count: {
            select: {
              bookings: true,
              staff: true,
              kycDocuments: true,
            },
          },
        },
        orderBy: { [query.sortBy || 'createdAt']: query.sortOrder || 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.agent.count({ where }),
    ]);

    return {
      agents,
      pagination: buildPaginationMeta(total, pagination),
    };
  }

  public async onboardAgent(adminId: string, input: OnboardAgentBody) {
    const prisma = getPrismaClient();

    const existing = await prisma.agent.findUnique({ where: { email: input.email } });
    if (existing) throw new ConflictError('An agent account with this email already exists');

    const existingUser = await prisma.user.findUnique({ where: { email: input.email } });
    if (existingUser) throw new ConflictError('An account with this email already exists');

    const passwordHash = await bcrypt.hash(input.password, env.BCRYPT_ROUNDS);
    const initialStatus = input.autoApproveKyc ? AgentStatus.APPROVED : AgentStatus.PENDING_KYC;

    const result = await prisma.$transaction(async (tx) => {
      const agent = await tx.agent.create({
        data: {
          businessName: input.businessName,
          contactPersonName: input.contactPersonName,
          email: input.email,
          phone: input.phone,
          businessAddress: input.businessAddress,
          city: input.city,
          state: input.state,
          pincode: input.pincode ?? null,
          gstNumber: input.gstNumber ?? null,
          panNumber: input.panNumber ?? null,
          status: initialStatus,
          ...(input.autoApproveKyc
            ? { approvedAt: new Date(), approvedBy: adminId }
            : {}),
        },
      });

      const nameParts = input.contactPersonName.trim().split(/\s+/);
      const user = await tx.user.create({
        data: {
          email: input.email,
          passwordHash,
          firstName: nameParts[0] || input.contactPersonName,
          lastName: nameParts.slice(1).join(' ') || '',
          phone: input.phone,
          role: UserRole.OPERATOR_AGENT,
          status: UserStatus.ACTIVE,
        },
      });

      await tx.agentStaff.create({
        data: {
          agentId: agent.id,
          userId: user.id,
          role: AgentStaffRole.OWNER,
          isActive: true,
          joinedAt: new Date(),
        },
      });

      const wallet = await tx.agentWallet.create({
        data: {
          agentId: agent.id,
          cashBalance: 0,
          creditLimit: input.initialCreditLimit || 0,
        },
      });

      return { agent, wallet };
    });

    return {
      ...result.agent,
      wallet: result.wallet,
    };
  }

  public async getAgentDetails(agentId: string) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      include: {
        wallet: true,
        kycDocuments: { orderBy: { createdAt: 'desc' } },
        bankAccounts: { orderBy: { createdAt: 'desc' } },
        staff: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                role: true,
                status: true,
              },
            },
          },
        },
        _count: {
          select: {
            bookings: true,
          },
        },
      },
    });

    if (!agent) {
      throw new NotFoundError('Agent not found');
    }

    return agent;
  }

  public async getAgentBookings(agentId: string, query: ListAgentBookingsQuery) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } });
    if (!agent) throw new NotFoundError('Agent not found');

    const pagination = buildPagination({ page: query.page, limit: query.limit });
    const where: any = { agentId };
    if (query.status) where.status = query.status;
    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) where.createdAt = dateRange;

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
        where,
        include: {
          commissionSnapshot: true,
        },
        orderBy: { createdAt: 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.booking.count({ where }),
    ]);

    return {
      bookings,
      pagination: buildPaginationMeta(total, pagination),
    };
  }

  public async listWalletTopups(query: ListAgentTopupsQuery) {
    const prisma = getPrismaClient();
    const pagination = buildPagination({ page: query.page, limit: query.limit });

    const where: any = {};
    if (query.agentId) where.agentId = query.agentId;
    if (query.status) where.status = query.status;
    const dateRange = buildDateRangeFilter({ startDate: query.startDate, endDate: query.endDate });
    if (dateRange) where.createdAt = dateRange;
    if (query.search) {
      where.OR = [
        { merchantTxnId: { contains: query.search, mode: 'insensitive' } },
        { gatewayOrderId: { contains: query.search, mode: 'insensitive' } },
        { gatewayPaymentId: { contains: query.search, mode: 'insensitive' } },
        { agent: { businessName: { contains: query.search, mode: 'insensitive' } } },
        { agent: { email: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    const [topups, total] = await Promise.all([
      prisma.walletTopup.findMany({
        where,
        include: {
          agent: {
            select: { id: true, businessName: true, email: true, phone: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: pagination.skip,
        take: pagination.take,
      }),
      prisma.walletTopup.count({ where }),
    ]);

    return {
      topups,
      pagination: buildPaginationMeta(total, pagination),
    };
  }

  public async reviewKyc(agentId: string, adminId: string, body: KycReviewBody) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) throw new NotFoundError('Agent not found');

    if (body.action === 'APPROVE') {
      return prisma.$transaction(async (tx) => {
        const updatedAgent = await tx.agent.update({
          where: { id: agentId },
          data: {
            status: AgentStatus.APPROVED,
            approvedAt: new Date(),
            approvedBy: adminId,
            rejectionReason: null,
          },
        });

        await tx.agentKycDocument.updateMany({
          where: { agentId },
          data: {
            verifiedAt: new Date(),
            verifiedBy: adminId,
            rejectedAt: null,
            rejectReason: null,
          },
        });

        return updatedAgent;
      });
    } else {
      if (!body.rejectionReason) {
        throw new ValidationError('A rejection reason is required when rejecting KYC');
      }

      return prisma.agent.update({
        where: { id: agentId },
        data: {
          status: AgentStatus.REJECTED,
          rejectionReason: body.rejectionReason,
        },
      });
    }
  }

  public async reviewKycDocument(
    agentId: string,
    docId: string,
    adminId: string,
    body: KycReviewBody
  ) {
    const prisma = getPrismaClient();
    const doc = await prisma.agentKycDocument.findFirst({
      where: { id: docId, agentId },
    });
    if (!doc) throw new NotFoundError('KYC document not found');

    if (body.action === 'REJECT' && !body.rejectionReason) {
      throw new ValidationError('A rejection reason is required when rejecting a document');
    }

    return prisma.agentKycDocument.update({
      where: { id: docId },
      data:
        body.action === 'APPROVE'
          ? { verifiedAt: new Date(), verifiedBy: adminId, rejectedAt: null, rejectReason: null }
          : { rejectedAt: new Date(), rejectReason: body.rejectionReason, verifiedAt: null, verifiedBy: null },
    });
  }

  public async suspendAgent(agentId: string, adminId: string, body: SuspendAgentBody) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) throw new NotFoundError('Agent not found');

    return prisma.$transaction(async (tx) => {
      const updatedAgent = await tx.agent.update({
        where: { id: agentId },
        data: {
          status: AgentStatus.SUSPENDED,
          suspendedAt: new Date(),
          suspendedReason: body.reason,
        },
      });

      await tx.agentWallet.upsert({
        where: { agentId },
        update: {
          isFrozen: true,
          frozenReason: body.reason,
          frozenAt: new Date(),
          frozenBy: adminId,
        },
        create: {
          agentId,
          isFrozen: true,
          frozenReason: body.reason,
          frozenAt: new Date(),
          frozenBy: adminId,
        },
      });

      return updatedAgent;
    });
  }

  public async reactivateAgent(agentId: string) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) throw new NotFoundError('Agent not found');

    return prisma.$transaction(async (tx) => {
      const updatedAgent = await tx.agent.update({
        where: { id: agentId },
        data: {
          status: AgentStatus.APPROVED,
          suspendedAt: null,
          suspendedReason: null,
        },
      });

      await tx.agentWallet.upsert({
        where: { agentId },
        update: {
          isFrozen: false,
          frozenReason: null,
          frozenAt: null,
          frozenBy: null,
        },
        create: {
          agentId,
          isFrozen: false,
        },
      });

      return updatedAgent;
    });
  }

  public async updateCreditLimit(agentId: string, body: UpdateCreditLimitBody) {
    const prisma = getPrismaClient();
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) throw new NotFoundError('Agent not found');

    const updatedWallet = await prisma.agentWallet.upsert({
      where: { agentId },
      update: { creditLimit: body.creditLimit },
      create: { agentId, creditLimit: body.creditLimit },
    });

    return updatedWallet;
  }
}
