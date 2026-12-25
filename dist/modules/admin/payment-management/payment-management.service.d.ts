import type { ListPaymentsQuery, PaymentStatsQuery } from './payment-management.validation';
import { Prisma } from '@prisma/client';
export declare class PaymentManagementService {
    private static instance;
    private constructor();
    static getInstance(): PaymentManagementService;
    /**
     * List all payments with filtering.
     */
    listPayments(query: ListPaymentsQuery): Promise<{
        payments: ({
            booking: {
                contactPhone: string;
                contactEmail: string;
                status: import("@prisma/client").$Enums.BookingStatus;
                id: string;
                userType: string;
                bookingNumber: string;
                fromCityName: string;
                toCityName: string;
                operatorName: string;
                totalFare: Prisma.Decimal;
                contactName: string;
            };
        } & {
            userId: string | null;
            status: import("@prisma/client").$Enums.PaymentStatus;
            merchantTxnId: string;
            gatewayOrderId: string | null;
            amount: Prisma.Decimal;
            currency: string;
            gateway: string;
            gatewayPaymentId: string | null;
            paymentMethod: string | null;
            attempts: number;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            nextCheckAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            webhookVerified: boolean;
        })[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    /**
     * Get payment details.
     */
    getPaymentDetails(paymentId: string): Promise<{
        booking: {
            seats: {
                id: string;
                cancelledAt: Date | null;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fareTotal: Prisma.Decimal;
                fareBase: Prisma.Decimal;
                fareTax: Prisma.Decimal;
                deck: number;
                row: number;
                column: number;
            }[];
            cancellations: {
                userId: string | null;
                status: import("@prisma/client").$Enums.CancellationStatus;
                id: string;
                createdAt: Date;
                updatedAt: Date;
                totalFare: Prisma.Decimal;
                idempotencyKey: string | null;
                bookingId: string;
                requestSnapshot: Prisma.JsonValue | null;
                providerResponse: Prisma.JsonValue | null;
                refundToWallet: boolean;
                lastError: string | null;
                seatNos: string[];
                providerNewHoldId: string | null;
                providerNewTicketNo: string | null;
                providerNewPnrNo: string | null;
                chargePct: Prisma.Decimal;
                chargeAmt: Prisma.Decimal;
                refundAmount: Prisma.Decimal;
                reason: string | null;
            }[];
            refunds: {
                userId: string | null;
                status: import("@prisma/client").$Enums.RefundStatus;
                amount: Prisma.Decimal;
                gatewayRefundId: string | null;
                id: string;
                createdAt: Date;
                updatedAt: Date;
                completedAt: Date | null;
                idempotencyKey: string | null;
                bookingId: string;
                reason: string;
                paymentId: string | null;
                cancellationId: string | null;
                destination: import("@prisma/client").$Enums.RefundDestination;
                providerRefundRef: string | null;
                retryCount: number;
            }[];
            passengers: {
                name: string;
                id: string;
                gender: string;
                age: number;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fare: Prisma.Decimal;
                isAcSeat: boolean;
            }[];
        } & {
            contactPhone: string;
            contactEmail: string;
            version: number;
            userId: string | null;
            status: import("@prisma/client").$Enums.BookingStatus;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            agentId: string | null;
            userType: string;
            bookingNumber: string;
            providerName: string;
            providerHoldId: string | null;
            providerTicketNo: string | null;
            providerPnrNo: string | null;
            fromCityId: number;
            toCityId: number;
            fromCityName: string;
            toCityName: string;
            journeyDate: string;
            busId: number;
            tripId: string;
            pickupCode: string;
            pickupLocation: string;
            pickupTime: string;
            dropoffCode: string;
            dropoffLocation: string;
            dropoffTime: string;
            operatorName: string;
            busType: string;
            totalFare: Prisma.Decimal;
            baseFare: Prisma.Decimal;
            serviceTax: Prisma.Decimal;
            operatorGst: Prisma.Decimal;
            convenienceFee: Prisma.Decimal;
            discountAmount: Prisma.Decimal;
            paidPaymentId: string | null;
            ticketEnrichedAt: Date | null;
            walletAmount: Prisma.Decimal;
            contactName: string;
            passengerContext: Prisma.JsonValue | null;
            cancellationPolicy: Prisma.JsonValue | null;
            pickupSnapshot: Prisma.JsonValue | null;
            dropoffSnapshot: Prisma.JsonValue | null;
            idempotencyKey: string | null;
            confirmedAt: Date | null;
            cancelledAt: Date | null;
        };
    } & {
        userId: string | null;
        status: import("@prisma/client").$Enums.PaymentStatus;
        merchantTxnId: string;
        gatewayOrderId: string | null;
        amount: Prisma.Decimal;
        currency: string;
        gateway: string;
        gatewayPaymentId: string | null;
        paymentMethod: string | null;
        attempts: number;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        nextCheckAt: Date;
        idempotencyKey: string | null;
        bookingId: string;
        webhookVerified: boolean;
    }>;
    /**
     * Manual payment reconciliation — queues a reconciliation job.
     */
    reconcilePayment(paymentId: string, adminId: string): Promise<{
        message: string;
        paymentId: string;
        currentStatus: import("@prisma/client").$Enums.PaymentStatus;
    }>;
    /**
     * Payment statistics (with optional date range & gateway filter).
     */
    getPaymentStats(query?: PaymentStatsQuery): Promise<{
        statusDistribution: {
            status: import("@prisma/client").$Enums.PaymentStatus;
            count: number;
            totalAmount: number;
        }[];
        totalPayments: number;
        totalVolume: number;
        successCount: number;
        successVolume: number;
        failedCount: number;
        pendingCount: number;
        refundedCount: number;
        totalSuccessful: {
            count: number;
            amount: number;
        };
        todaySuccessful: {
            count: number;
            amount: number;
        };
    }>;
}
//# sourceMappingURL=payment-management.service.d.ts.map