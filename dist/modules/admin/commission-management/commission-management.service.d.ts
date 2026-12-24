import { Prisma } from '@prisma/client';
import { ListCommissionRulesQuery, ListCommissionSnapshotsQuery, CreateCommissionRuleBody, UpdateCommissionRuleBody } from './commission-management.validation';
export declare class CommissionManagementService {
    private static instance;
    private constructor();
    static getInstance(): CommissionManagementService;
    listRules(query: ListCommissionRulesQuery): Promise<{
        rules: ({
            agent: {
                email: string;
                id: string;
                businessName: string;
            } | null;
        } & {
            name: string;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string | null;
            fromCityId: number | null;
            toCityId: number | null;
            operatorName: string | null;
            isActive: boolean;
            createdBy: string;
            ruleType: import("@prisma/client").$Enums.CommissionRuleType;
            percentage: Prisma.Decimal | null;
            flatAmount: Prisma.Decimal | null;
            minFare: Prisma.Decimal | null;
            maxCommission: Prisma.Decimal | null;
            priority: number;
            effectiveFrom: Date;
            effectiveUntil: Date | null;
        })[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    listSnapshots(query: ListCommissionSnapshotsQuery): Promise<{
        snapshots: ({
            booking: {
                status: import("@prisma/client").$Enums.BookingStatus;
                id: string;
                bookingNumber: string;
                fromCityName: string;
                toCityName: string;
                journeyDate: string;
                operatorName: string;
            };
            agent: {
                email: string;
                id: string;
                businessName: string;
            };
        } & {
            id: string;
            createdAt: Date;
            agentId: string;
            bookingId: string;
            ruleId: string | null;
            ruleSnapshot: Prisma.JsonValue;
            grossFare: Prisma.Decimal;
            baseFareForCommission: Prisma.Decimal;
            commissionRate: Prisma.Decimal;
            commissionAmt: Prisma.Decimal;
            netFare: Prisma.Decimal;
            reversedAt: Date | null;
            reversalAmt: Prisma.Decimal | null;
        })[];
        summary: {
            totalGrossFare: number;
            totalCommissionAmt: number;
            totalReversalAmt: number;
            totalNetFare: number;
        };
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    createRule(adminId: string, body: CreateCommissionRuleBody): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string | null;
        fromCityId: number | null;
        toCityId: number | null;
        operatorName: string | null;
        isActive: boolean;
        createdBy: string;
        ruleType: import("@prisma/client").$Enums.CommissionRuleType;
        percentage: Prisma.Decimal | null;
        flatAmount: Prisma.Decimal | null;
        minFare: Prisma.Decimal | null;
        maxCommission: Prisma.Decimal | null;
        priority: number;
        effectiveFrom: Date;
        effectiveUntil: Date | null;
    }>;
    updateRule(ruleId: string, body: UpdateCommissionRuleBody): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string | null;
        fromCityId: number | null;
        toCityId: number | null;
        operatorName: string | null;
        isActive: boolean;
        createdBy: string;
        ruleType: import("@prisma/client").$Enums.CommissionRuleType;
        percentage: Prisma.Decimal | null;
        flatAmount: Prisma.Decimal | null;
        minFare: Prisma.Decimal | null;
        maxCommission: Prisma.Decimal | null;
        priority: number;
        effectiveFrom: Date;
        effectiveUntil: Date | null;
    }>;
    toggleRuleStatus(ruleId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string | null;
        fromCityId: number | null;
        toCityId: number | null;
        operatorName: string | null;
        isActive: boolean;
        createdBy: string;
        ruleType: import("@prisma/client").$Enums.CommissionRuleType;
        percentage: Prisma.Decimal | null;
        flatAmount: Prisma.Decimal | null;
        minFare: Prisma.Decimal | null;
        maxCommission: Prisma.Decimal | null;
        priority: number;
        effectiveFrom: Date;
        effectiveUntil: Date | null;
    }>;
    deleteRule(ruleId: string): Promise<{
        name: string;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        agentId: string | null;
        fromCityId: number | null;
        toCityId: number | null;
        operatorName: string | null;
        isActive: boolean;
        createdBy: string;
        ruleType: import("@prisma/client").$Enums.CommissionRuleType;
        percentage: Prisma.Decimal | null;
        flatAmount: Prisma.Decimal | null;
        minFare: Prisma.Decimal | null;
        maxCommission: Prisma.Decimal | null;
        priority: number;
        effectiveFrom: Date;
        effectiveUntil: Date | null;
    }>;
}
//# sourceMappingURL=commission-management.service.d.ts.map