"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CommissionManagementService = void 0;
const database_1 = require("../../../infrastructure/database");
const errors_1 = require("../../../shared/errors");
const client_1 = require("@prisma/client");
const admin_utils_1 = require("../admin.utils");
class CommissionManagementService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!CommissionManagementService.instance) {
            CommissionManagementService.instance = new CommissionManagementService();
        }
        return CommissionManagementService.instance;
    }
    async listRules(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = {};
        if (query.agentId)
            where.agentId = query.agentId;
        if (query.ruleType)
            where.ruleType = query.ruleType;
        if (query.operatorName) {
            where.operatorName = { contains: query.operatorName, mode: 'insensitive' };
        }
        if (typeof query.isActive === 'boolean') {
            where.isActive = query.isActive;
        }
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
        if (query.search) {
            where.OR = [
                { name: { contains: query.search, mode: 'insensitive' } },
                { operatorName: { contains: query.search, mode: 'insensitive' } },
                { agent: { businessName: { contains: query.search, mode: 'insensitive' } } },
            ];
        }
        const [rules, total] = await Promise.all([
            prisma.commissionRule.findMany({
                where,
                include: {
                    agent: {
                        select: { id: true, businessName: true, email: true },
                    },
                },
                orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
                skip: pagination.skip,
                take: pagination.take,
            }),
            prisma.commissionRule.count({ where }),
        ]);
        return {
            rules,
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async listSnapshots(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = {};
        if (query.agentId)
            where.agentId = query.agentId;
        if (query.reversedOnly === true)
            where.reversedAt = { not: null };
        if (query.reversedOnly === false)
            where.reversedAt = null;
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate: query.startDate, endDate: query.endDate });
        if (dateRange)
            where.createdAt = dateRange;
        if (query.search) {
            where.OR = [
                { agent: { businessName: { contains: query.search, mode: 'insensitive' } } },
                { booking: { bookingNumber: { contains: query.search, mode: 'insensitive' } } },
                { booking: { operatorName: { contains: query.search, mode: 'insensitive' } } },
            ];
        }
        const [snapshots, total, aggregates] = await Promise.all([
            prisma.commissionSnapshot.findMany({
                where,
                include: {
                    agent: { select: { id: true, businessName: true, email: true } },
                    booking: {
                        select: {
                            id: true,
                            bookingNumber: true,
                            status: true,
                            operatorName: true,
                            fromCityName: true,
                            toCityName: true,
                            journeyDate: true,
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
                skip: pagination.skip,
                take: pagination.take,
            }),
            prisma.commissionSnapshot.count({ where }),
            prisma.commissionSnapshot.aggregate({
                where,
                _sum: {
                    grossFare: true,
                    commissionAmt: true,
                    reversalAmt: true,
                    netFare: true,
                },
            }),
        ]);
        return {
            snapshots,
            summary: {
                totalGrossFare: Number(aggregates._sum.grossFare ?? 0),
                totalCommissionAmt: Number(aggregates._sum.commissionAmt ?? 0),
                totalReversalAmt: Number(aggregates._sum.reversalAmt ?? 0),
                totalNetFare: Number(aggregates._sum.netFare ?? 0),
            },
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async createRule(adminId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        return prisma.commissionRule.create({
            data: {
                name: body.name,
                ruleType: body.ruleType,
                agentId: body.agentId ?? null,
                operatorName: body.operatorName ?? null,
                fromCityId: body.fromCityId ?? null,
                toCityId: body.toCityId ?? null,
                percentage: body.percentage !== undefined && body.percentage !== null
                    ? new client_1.Prisma.Decimal(body.percentage)
                    : null,
                flatAmount: body.flatAmount !== undefined && body.flatAmount !== null
                    ? new client_1.Prisma.Decimal(body.flatAmount)
                    : null,
                minFare: body.minFare !== undefined && body.minFare !== null
                    ? new client_1.Prisma.Decimal(body.minFare)
                    : null,
                maxCommission: body.maxCommission !== undefined && body.maxCommission !== null
                    ? new client_1.Prisma.Decimal(body.maxCommission)
                    : null,
                priority: body.priority ?? 0,
                effectiveFrom: body.effectiveFrom ?? new Date(),
                effectiveUntil: body.effectiveUntil ?? null,
                isActive: true,
                createdBy: adminId,
            },
        });
    }
    async updateRule(ruleId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.commissionRule.findUnique({ where: { id: ruleId } });
        if (!existing)
            throw new errors_1.NotFoundError('Commission rule not found');
        const data = {};
        if (body.name !== undefined)
            data.name = body.name;
        if (body.ruleType !== undefined)
            data.ruleType = body.ruleType;
        if (body.agentId !== undefined)
            data.agentId = body.agentId;
        if (body.operatorName !== undefined)
            data.operatorName = body.operatorName;
        if (body.fromCityId !== undefined)
            data.fromCityId = body.fromCityId;
        if (body.toCityId !== undefined)
            data.toCityId = body.toCityId;
        if (body.percentage !== undefined) {
            data.percentage = body.percentage !== null ? new client_1.Prisma.Decimal(body.percentage) : null;
        }
        if (body.flatAmount !== undefined) {
            data.flatAmount = body.flatAmount !== null ? new client_1.Prisma.Decimal(body.flatAmount) : null;
        }
        if (body.minFare !== undefined) {
            data.minFare = body.minFare !== null ? new client_1.Prisma.Decimal(body.minFare) : null;
        }
        if (body.maxCommission !== undefined) {
            data.maxCommission =
                body.maxCommission !== null ? new client_1.Prisma.Decimal(body.maxCommission) : null;
        }
        if (body.priority !== undefined)
            data.priority = body.priority;
        if (body.effectiveFrom !== undefined)
            data.effectiveFrom = body.effectiveFrom;
        if (body.effectiveUntil !== undefined)
            data.effectiveUntil = body.effectiveUntil;
        return prisma.commissionRule.update({
            where: { id: ruleId },
            data,
        });
    }
    async toggleRuleStatus(ruleId) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.commissionRule.findUnique({ where: { id: ruleId } });
        if (!existing)
            throw new errors_1.NotFoundError('Commission rule not found');
        return prisma.commissionRule.update({
            where: { id: ruleId },
            data: { isActive: !existing.isActive },
        });
    }
    async deleteRule(ruleId) {
        const prisma = (0, database_1.getPrismaClient)();
        const existing = await prisma.commissionRule.findUnique({ where: { id: ruleId } });
        if (!existing)
            throw new errors_1.NotFoundError('Commission rule not found');
        return prisma.commissionRule.delete({ where: { id: ruleId } });
    }
}
exports.CommissionManagementService = CommissionManagementService;
//# sourceMappingURL=commission-management.service.js.map