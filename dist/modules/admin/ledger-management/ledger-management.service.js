"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LedgerManagementService = void 0;
const database_1 = require("../../../infrastructure/database");
const errors_1 = require("../../../shared/errors");
const client_1 = require("@prisma/client");
const admin_utils_1 = require("../admin.utils");
const ledger_1 = require("../../../infrastructure/ledger");
class LedgerManagementService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!LedgerManagementService.instance) {
            LedgerManagementService.instance = new LedgerManagementService();
        }
        return LedgerManagementService.instance;
    }
    buildWhere(query) {
        const where = {};
        if (query.agentId)
            where.agentId = query.agentId;
        if (query.bookingId)
            where.bookingId = query.bookingId;
        if (query.type)
            where.type = query.type;
        const startDate = query.startDate || query.fromDate;
        const endDate = query.endDate || query.toDate;
        const dateRange = (0, admin_utils_1.buildDateRangeFilter)({ startDate, endDate });
        if (dateRange) {
            where.postedAt = dateRange;
        }
        if (query.search) {
            const term = query.search.trim();
            where.OR = [
                { description: { contains: term, mode: 'insensitive' } },
                { referenceId: { contains: term, mode: 'insensitive' } },
                { batchId: { contains: term, mode: 'insensitive' } },
                { idempotencyKey: { contains: term, mode: 'insensitive' } },
                { agent: { businessName: { contains: term, mode: 'insensitive' } } },
                { booking: { bookingNumber: { contains: term, mode: 'insensitive' } } },
            ];
        }
        return where;
    }
    async listLedgerEntries(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const pagination = (0, admin_utils_1.buildPagination)({ page: query.page, limit: query.limit });
        const where = this.buildWhere(query);
        const [entries, total, totals] = await Promise.all([
            prisma.ledgerEntry.findMany({
                where,
                include: {
                    agent: {
                        select: { id: true, businessName: true, email: true },
                    },
                    booking: {
                        select: { id: true, bookingNumber: true, status: true },
                    },
                },
                orderBy: { postedAt: 'desc' },
                skip: pagination.skip,
                take: pagination.take,
            }),
            prisma.ledgerEntry.count({ where }),
            prisma.ledgerEntry.aggregate({
                where,
                _sum: { debitAmount: true, creditAmount: true },
            }),
        ]);
        return {
            entries,
            summary: {
                totalDebit: Number(totals._sum.debitAmount ?? 0),
                totalCredit: Number(totals._sum.creditAmount ?? 0),
            },
            pagination: (0, admin_utils_1.buildPaginationMeta)(total, pagination),
        };
    }
    async exportLedgerEntries(query) {
        const prisma = (0, database_1.getPrismaClient)();
        const where = this.buildWhere(query);
        const entries = await prisma.ledgerEntry.findMany({
            where,
            include: {
                agent: { select: { businessName: true, email: true } },
                booking: { select: { bookingNumber: true } },
            },
            orderBy: { postedAt: 'desc' },
            take: 5000,
        });
        return entries.map((e) => ({
            id: e.id,
            batchId: e.batchId,
            type: e.type,
            agentName: e.agent?.businessName || 'Platform',
            bookingNumber: e.booking?.bookingNumber || '',
            description: e.description,
            referenceId: e.referenceId || '',
            debitAmount: Number(e.debitAmount),
            creditAmount: Number(e.creditAmount),
            currency: e.currency,
            postedAt: e.postedAt.toISOString(),
        }));
    }
    async getReconciliationReport() {
        const prisma = (0, database_1.getPrismaClient)();
        const agents = await prisma.agent.findMany({
            include: {
                wallet: true,
            },
            orderBy: { businessName: 'asc' },
        });
        const reportItems = await Promise.all(agents.map(async (agent) => {
            const wallet = agent.wallet;
            const currentBalance = wallet ? Number(wallet.cashBalance) : 0;
            const entries = await prisma.ledgerEntry.findMany({
                where: { agentId: agent.id },
                select: {
                    type: true,
                    debitAmount: true,
                    creditAmount: true,
                },
            });
            let totalCredits = 0;
            let totalDebits = 0;
            for (const entry of entries) {
                const credit = Number(entry.creditAmount);
                const debit = Number(entry.debitAmount);
                if (entry.type === client_1.LedgerEntryType.AGENT_WALLET_TOPUP ||
                    entry.type === client_1.LedgerEntryType.REFUND_CREDIT ||
                    entry.type === client_1.LedgerEntryType.AGENT_WALLET_CREDIT) {
                    totalCredits += credit;
                }
                else if (entry.type === client_1.LedgerEntryType.MANUAL_ADJUSTMENT &&
                    credit > 0) {
                    totalCredits += credit;
                }
                if (entry.type === client_1.LedgerEntryType.AGENT_WALLET_DEBIT ||
                    entry.type === client_1.LedgerEntryType.CONVENIENCE_FEE_DEBIT) {
                    totalDebits += debit;
                }
                else if (entry.type === client_1.LedgerEntryType.MANUAL_ADJUSTMENT &&
                    debit > 0) {
                    totalDebits += debit;
                }
            }
            const calculatedBalance = Math.round((totalCredits - totalDebits) * 100) / 100;
            const discrepancy = Math.round(Math.abs(calculatedBalance - currentBalance) * 100) / 100;
            const isMatched = discrepancy < 0.01;
            return {
                agentId: agent.id,
                businessName: agent.businessName,
                status: agent.status,
                currentBalance,
                calculatedBalance,
                totalCredits,
                totalDebits,
                discrepancy,
                reconciliationStatus: isMatched ? 'MATCHED' : 'DISCREPANCY_DETECTED',
            };
        }));
        const totalDiscrepancies = reportItems.filter((r) => r.reconciliationStatus === 'DISCREPANCY_DETECTED').length;
        return {
            totalAgentsAudited: reportItems.length,
            matchedAgents: reportItems.length - totalDiscrepancies,
            discrepantAgents: totalDiscrepancies,
            auditTimestamp: new Date(),
            agents: reportItems,
        };
    }
    async createManualAdjustment(adminId, body) {
        const prisma = (0, database_1.getPrismaClient)();
        const agent = await prisma.agent.findUnique({
            where: { id: body.agentId },
            include: { wallet: true },
        });
        if (!agent)
            throw new errors_1.NotFoundError('Agent not found');
        if (!agent.wallet)
            throw new errors_1.NotFoundError('Agent wallet record not found');
        const wallet = agent.wallet;
        const isCredit = body.direction === 'CREDIT_AGENT';
        const amount = body.amount;
        if (!isCredit && Number(wallet.cashBalance) < amount) {
            throw new errors_1.ValidationError(`Cannot debit agent wallet: current balance (₹${wallet.cashBalance}) is less than debit amount (₹${amount})`);
        }
        const idempotencyKey = body.idempotencyKey || `ADJ-${body.agentId}-${Date.now()}`;
        const existing = await prisma.ledgerEntry.findFirst({
            where: { idempotencyKey: `${idempotencyKey}:agent` },
        });
        if (existing) {
            throw new errors_1.ConflictError('A manual adjustment with this idempotency key was already posted');
        }
        const lines = isCredit
            ? [
                {
                    type: client_1.LedgerEntryType.MANUAL_ADJUSTMENT,
                    debitAmount: 0,
                    creditAmount: amount,
                    description: `Manual credit adjustment: ${body.reason}`,
                    idempotencyKey: `${idempotencyKey}:agent`,
                },
                {
                    type: client_1.LedgerEntryType.PLATFORM_REVENUE_CREDIT,
                    debitAmount: amount,
                    creditAmount: 0,
                    description: `Platform adjustment expense for agent ${agent.businessName}`,
                    idempotencyKey: `${idempotencyKey}:platform`,
                },
            ]
            : [
                {
                    type: client_1.LedgerEntryType.MANUAL_ADJUSTMENT,
                    debitAmount: amount,
                    creditAmount: 0,
                    description: `Manual debit adjustment: ${body.reason}`,
                    idempotencyKey: `${idempotencyKey}:agent`,
                },
                {
                    type: client_1.LedgerEntryType.PLATFORM_REVENUE_CREDIT,
                    debitAmount: 0,
                    creditAmount: amount,
                    description: `Platform recovery from agent ${agent.businessName}`,
                    idempotencyKey: `${idempotencyKey}:platform`,
                },
            ];
        const result = await prisma.$transaction(async (tx) => {
            const updateData = isCredit
                ? {
                    cashBalance: { increment: amount },
                    version: { increment: 1 },
                }
                : {
                    cashBalance: { decrement: amount },
                    version: { increment: 1 },
                };
            const walletUpdate = await tx.agentWallet.updateMany({
                where: { id: wallet.id, version: wallet.version },
                data: updateData,
            });
            if (walletUpdate.count === 0) {
                throw new errors_1.ConflictError('Concurrent wallet modification detected. Please retry.');
            }
            const ledgerData = (0, ledger_1.buildLedgerPostingData)({
                agentId: agent.id,
                referenceId: `MANUAL-${adminId}`,
                createdBy: adminId,
                lines,
            });
            await tx.ledgerEntry.createMany({ data: ledgerData, skipDuplicates: true });
            return tx.agentWallet.findUnique({ where: { agentId: agent.id } });
        });
        return {
            success: true,
            agentId: agent.id,
            direction: body.direction,
            amount,
            updatedWallet: result,
        };
    }
}
exports.LedgerManagementService = LedgerManagementService;
//# sourceMappingURL=ledger-management.service.js.map