export declare class CancellationsService {
    private static instance;
    static getInstance(): CancellationsService;
    private provider;
    private owned;
    private selected;
    checkCancellability(identifier: string, seats?: string[], userId?: string): Promise<{
        RefundAmount: number;
        CancellationCharge: number | undefined;
        bookingId: string;
        bookingNumber: string;
        seatNos: string;
        ticketNo: string;
        pnrNo: string;
        IsCancellable: boolean;
        ChargePct?: number;
        ChargeAmt?: number;
        TotalFare?: number;
        CancSeatsTotalFare?: number;
        RefundPercentage?: number;
        Message?: string;
    }>;
    cancelSeats(identifier: string, seats: string[], reason?: string, userId?: string, refundToWallet?: boolean): Promise<{
        cancellation: {
            refunds: {
                userId: string | null;
                id: string;
                status: import(".prisma/client").$Enums.RefundStatus;
                createdAt: Date;
                updatedAt: Date;
                idempotencyKey: string | null;
                bookingId: string;
                amount: import("@prisma/client/runtime/library").Decimal;
                reason: string;
                paymentId: string | null;
                cancellationId: string | null;
                destination: import(".prisma/client").$Enums.RefundDestination;
                gatewayRefundId: string | null;
                providerRefundRef: string | null;
                retryCount: number;
                completedAt: Date | null;
            }[];
        } & {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.CancellationStatus;
            createdAt: Date;
            updatedAt: Date;
            totalFare: import("@prisma/client/runtime/library").Decimal;
            idempotencyKey: string | null;
            bookingId: string;
            requestSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            providerResponse: import("@prisma/client/runtime/library").JsonValue | null;
            refundToWallet: boolean;
            lastError: string | null;
            seatNos: string[];
            providerNewHoldId: string | null;
            providerNewTicketNo: string | null;
            providerNewPnrNo: string | null;
            chargePct: import("@prisma/client/runtime/library").Decimal;
            chargeAmt: import("@prisma/client/runtime/library").Decimal;
            refundAmount: import("@prisma/client/runtime/library").Decimal;
            reason: string | null;
        };
        refund: {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.RefundStatus;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            amount: import("@prisma/client/runtime/library").Decimal;
            reason: string;
            paymentId: string | null;
            cancellationId: string | null;
            destination: import(".prisma/client").$Enums.RefundDestination;
            gatewayRefundId: string | null;
            providerRefundRef: string | null;
            retryCount: number;
            completedAt: Date | null;
        };
        refunds: {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.RefundStatus;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            amount: import("@prisma/client/runtime/library").Decimal;
            reason: string;
            paymentId: string | null;
            cancellationId: string | null;
            destination: import(".prisma/client").$Enums.RefundDestination;
            gatewayRefundId: string | null;
            providerRefundRef: string | null;
            retryCount: number;
            completedAt: Date | null;
        }[];
        walletCredited: boolean;
    }>;
    result(id: string): Promise<{
        cancellation: {
            refunds: {
                userId: string | null;
                id: string;
                status: import(".prisma/client").$Enums.RefundStatus;
                createdAt: Date;
                updatedAt: Date;
                idempotencyKey: string | null;
                bookingId: string;
                amount: import("@prisma/client/runtime/library").Decimal;
                reason: string;
                paymentId: string | null;
                cancellationId: string | null;
                destination: import(".prisma/client").$Enums.RefundDestination;
                gatewayRefundId: string | null;
                providerRefundRef: string | null;
                retryCount: number;
                completedAt: Date | null;
            }[];
        } & {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.CancellationStatus;
            createdAt: Date;
            updatedAt: Date;
            totalFare: import("@prisma/client/runtime/library").Decimal;
            idempotencyKey: string | null;
            bookingId: string;
            requestSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            providerResponse: import("@prisma/client/runtime/library").JsonValue | null;
            refundToWallet: boolean;
            lastError: string | null;
            seatNos: string[];
            providerNewHoldId: string | null;
            providerNewTicketNo: string | null;
            providerNewPnrNo: string | null;
            chargePct: import("@prisma/client/runtime/library").Decimal;
            chargeAmt: import("@prisma/client/runtime/library").Decimal;
            refundAmount: import("@prisma/client/runtime/library").Decimal;
            reason: string | null;
        };
        refund: {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.RefundStatus;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            amount: import("@prisma/client/runtime/library").Decimal;
            reason: string;
            paymentId: string | null;
            cancellationId: string | null;
            destination: import(".prisma/client").$Enums.RefundDestination;
            gatewayRefundId: string | null;
            providerRefundRef: string | null;
            retryCount: number;
            completedAt: Date | null;
        };
        refunds: {
            userId: string | null;
            id: string;
            status: import(".prisma/client").$Enums.RefundStatus;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            amount: import("@prisma/client/runtime/library").Decimal;
            reason: string;
            paymentId: string | null;
            cancellationId: string | null;
            destination: import(".prisma/client").$Enums.RefundDestination;
            gatewayRefundId: string | null;
            providerRefundRef: string | null;
            retryCount: number;
            completedAt: Date | null;
        }[];
        walletCredited: boolean;
    }>;
    settle(id: string): Promise<void>;
    bulkCheckCancellability(items: Array<{
        bookingId: string;
        seatNos?: string[];
    }>, userId: string): Promise<{
        totalRequested: number;
        eligibleCount: number;
        totalRefundAmount: number;
        totalCancellationCharge: number;
        items: ({
            bookingId: string;
            bookingNumber: string;
            seatNos: string;
            eligible: boolean;
            refundAmount: number;
            cancellationCharge: number;
            chargePct: number;
            totalFare: number;
            message: string | null;
            error?: undefined;
        } | {
            bookingId: string;
            eligible: boolean;
            refundAmount: number;
            cancellationCharge: number;
            error: any;
            bookingNumber?: undefined;
            seatNos?: undefined;
            chargePct?: undefined;
            totalFare?: undefined;
            message?: undefined;
        })[];
    }>;
    bulkCancelSeats(items: Array<{
        bookingId: string;
        seatNos?: string[];
    }>, reason: string | undefined, userId: string, refundToWallet?: boolean): Promise<{
        summary: {
            requested: number;
            succeeded: number;
            failed: number;
            pending: number;
            totalRefundAmount: number;
            walletCreditedCount: number;
        };
        results: ({
            bookingId: string;
            success: boolean;
            status: import(".prisma/client").$Enums.CancellationStatus;
            seatNos: string[];
            refundAmount: number;
            chargeAmt: number;
            walletCredited: boolean;
            cancellationId: string;
            error?: undefined;
        } | {
            bookingId: string;
            success: boolean;
            status: string;
            refundAmount: number;
            chargeAmt: number;
            walletCredited: boolean;
            error: any;
            seatNos?: undefined;
            cancellationId?: undefined;
        })[];
    }>;
}
//# sourceMappingURL=cancellations.service.d.ts.map