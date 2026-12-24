"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentManagementService = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const database_1 = require("../../../infrastructure/database");
const errors_1 = require("../../../shared/errors");
const client_1 = require("@prisma/client");
const env_1 = require("../../../config/env");
const admin_utils_1 = require("../admin.utils");
class AgentManagementService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!AgentManagementService.instance) {
            AgentManagementService.instance = new AgentManagementService();
        }
        return AgentManagementService.instance;
    }
    async getAgentStats() {
        const prisma = (0, database_1.getPrismaClient)();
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
        const counts = {};
        let totalAgents = 0;
        for (const row of statusCounts) {
            counts[row.status] = row._count.id;
            totalAgents += row._count.id;
        }
        const frozenWallets = await prisma.agentWallet.count({ where: { isFrozen: true } });
        return {
            totalAgents,
            approvedCount: counts.APPROVED ?? 0,
            pendingKycCount: (counts.PENDING_KYC ?? 0) + (counts.KYC_SUBMITTED ?? 0) + (counts.UNDER_REVIEW ?? 0),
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
    async listAgents(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = {};
        if (query.status) {
            where.status = query.status;
        }
        if (query.city) {
            where.city = { contains: query.city, mode: 'insensitive' };
        }
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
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
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async onboardAgent(adminId, input) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.agent.findUnique({ where: { email: input.email } });
        if (existing)
            throw new errors_1.ConflictError('An agent account with this email already exists');
        const existingUser = await prisma.user.findUnique({ where: { email: input.email } });
        if (existingUser)
            throw new errors_1.ConflictError('An account with this email already exists');
        const passwordHash = await bcryptjs_1.default.hash(input.password, env_1.env.BCRYPT_ROUNDS);
        const initialStatus = input.autoApproveKyc ? client_1.AgentStatus.APPROVED : client_1.AgentStatus.PENDING_KYC;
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
                    role: client_1.UserRole.OPERATOR_AGENT,
                    status: client_1.UserStatus.ACTIVE,
                },
            });
            await tx.agentStaff.create({
                data: {
                    agentId: agent.id,
                    userId: user.id,
                    role: client_1.AgentStaffRole.OWNER,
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
    async getAgentDetails(agentId) {
        const prisma = (0, database_1.getPrismaClient)();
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
            throw new errors_1.NotFoundError('Agent not found');
        }
        return agent;
    }
    async getAgentBookings(agentId, query) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = { agentId };
        if (query.status)
            where.status = query.status;
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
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
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async listWalletTopups(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = {};
        if (query.agentId)
            where.agentId = query.agentId;
        if (query.status)
            where.status = query.status;
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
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
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async reviewKyc(agentId, adminId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({ where: { id: agentId } });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        if (body.action === 'APPROVE') {
            return prisma.$transaction(async (tx) => {
                const updatedAgent = await tx.agent.update({
                    where: { id: agentId },
                    data: {
                        status: client_1.AgentStatus.APPROVED,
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
        }
        else {
            if (!body.rejectionReason) {
                throw new errors_1.ValidationError('A rejection reason is required when rejecting KYC');
            }
            return prisma.agent.update({
                where: { id: agentId },
                data: {
                    status: client_1.AgentStatus.REJECTED,
                    rejectionReason: body.rejectionReason,
                },
            });
        }
    }
    async reviewKycDocument(agentId, docId, adminId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const doc = await prisma.agentKycDocument.findFirst({
            where: { id: docId, agentId },
        });
        if (!doc)
            throw new errors_1.NotFoundError('KYC document not found');
        if (body.action === 'REJECT' && !body.rejectionReason) {
            throw new errors_1.ValidationError('A rejection reason is required when rejecting a document');
        }
        return prisma.agentKycDocument.update({
            where: { id: docId },
            data: body.action === 'APPROVE'
                ? { verifiedAt: new Date(), verifiedBy: adminId, rejectedAt: null, rejectReason: null }
                : { rejectedAt: new Date(), rejectReason: body.rejectionReason, verifiedAt: null, verifiedBy: null },
        });
    }
    async suspendAgent(agentId, adminId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({ where: { id: agentId } });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        return prisma.$transaction(async (tx) => {
            const updatedAgent = await tx.agent.update({
                where: { id: agentId },
                data: {
                    status: client_1.AgentStatus.SUSPENDED,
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
    async reactivateAgent(agentId) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({ where: { id: agentId } });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        return prisma.$transaction(async (tx) => {
            const updatedAgent = await tx.agent.update({
                where: { id: agentId },
                data: {
                    status: client_1.AgentStatus.APPROVED,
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
    async updateCreditLimit(agentId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({ where: { id: agentId } });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        const updatedWallet = await prisma.agentWallet.upsert({
            where: { agentId },
            update: { creditLimit: body.creditLimit },
            create: { agentId, creditLimit: body.creditLimit },
        });
        return updatedWallet;
    }
}
exports.AgentManagementService = AgentManagementService;
//# sourceMappingURL=agent-management.service.js.map