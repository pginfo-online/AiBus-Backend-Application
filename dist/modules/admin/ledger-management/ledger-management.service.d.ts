import { Prisma } from '@prisma/client';
import { ListLedgerQuery, ManualAdjustmentBody } from './ledger-management.validation';
export declare class LedgerManagementService {
    private static instance;
    private constructor();
    static getInstance(): LedgerManagementService;
    private buildWhere;
    listLedgerEntries(query: ListLedgerQuery): Promise<{
        entries: ({
            booking: {
                id: string;
                status: import("@prisma/client").$Enums.BookingStatus;
                bookingNumber: string;
            } | null;
            agent: {
                email: string;
                id: string;
                businessName: string;
            } | null;
        } & {
            type: import("@prisma/client").$Enums.LedgerEntryType;
            id: string;
            currency: string;
            agentId: string | null;
            idempotencyKey: string | null;
            bookingId: string | null;
            cancellationId: string | null;
            referenceId: string | null;
            description: string;
            batchId: string;
            refundId: string | null;
            topupId: string | null;
            debitAmount: Prisma.Decimal;
            creditAmount: Prisma.Decimal;
            postedAt: Date;
            createdBy: string | null;
        })[];
        summary: {
            totalDebit: number;
            totalCredit: number;
        };
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    exportLedgerEntries(query: ListLedgerQuery): Promise<{
        id: string;
        batchId: string;
        type: import("@prisma/client").$Enums.LedgerEntryType;
        agentName: string;
        bookingNumber: string;
        description: string;
        referenceId: string;
        debitAmount: number;
        creditAmount: number;
        currency: string;
        postedAt: string;
    }[]>;
    getReconciliationReport(): Promise<{
        totalAgentsAudited: number;
        matchedAgents: number;
        discrepantAgents: number;
        auditTimestamp: Date;
        agents: {
            agentId: string;
            businessName: string;
            status: import("@prisma/client").$Enums.AgentStatus;
            currentBalance: number;
            calculatedBalance: number;
            totalCredits: number;
            totalDebits: number;
            discrepancy: number;
            reconciliationStatus: string;
        }[];
    }>;
    createManualAdjustment(adminId: string, body: ManualAdjustmentBody): Promise<{
        success: boolean;
        agentId: string;
        direction: "CREDIT_AGENT" | "DEBIT_AGENT";
        amount: number;
        updatedWallet: {
            version: number;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string;
            cashBalance: Prisma.Decimal;
            creditLimit: Prisma.Decimal;
            creditUsed: Prisma.Decimal;
            isFrozen: boolean;
            frozenReason: string | null;
            frozenAt: Date | null;
            frozenBy: string | null;
            totalTopups: Prisma.Decimal;
            totalSpent: Prisma.Decimal;
            totalCommission: Prisma.Decimal;
            totalRefunds: Prisma.Decimal;
        } | null;
    }>;
}
//# sourceMappingURL=ledger-management.service.d.ts.map