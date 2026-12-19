import type { ListPaymentsQuery } from './payment-management.validation';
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
                contactEmail: string;
                status: import(".prisma/client").$Enums.BookingStatus;
                id: string;
                bookingNumber: string;
                contactName: string;
            };
        } & {
            metadata: Prisma.JsonValue | null;
            userId: string | null;
            attempts: number;
            status: import(".prisma/client").$Enums.PaymentStatus;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            nextCheckAt: Date;
            amount: Prisma.Decimal;
            currency: string;
            gateway: string;
            paymentMethod: string | null;
            gatewayOrderId: string | null;
            gatewayPaymentId: string | null;
            gatewaySignature: string | null;
            merchantTxnId: string;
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
                status: import(".prisma/client").$Enums.CancellationStatus;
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
                status: import(".prisma/client").$Enums.RefundStatus;
                id: string;
                createdAt: Date;
                updatedAt: Date;
                idempotencyKey: string | null;
                bookingId: string;
                amount: Prisma.Decimal;
                reason: string;
                paymentId: string | null;
                cancellationId: string | null;
                destination: import(".prisma/client").$Enums.RefundDestination;
                gatewayRefundId: string | null;
                providerRefundRef: string | null;
                retryCount: number;
                completedAt: Date | null;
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
            status: import(".prisma/client").$Enums.BookingStatus;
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
        metadata: Prisma.JsonValue | null;
        userId: string | null;
        attempts: number;
        status: import(".prisma/client").$Enums.PaymentStatus;
        id: string;
        createdAt: Date;
        updatedAt: Date;
        idempotencyKey: string | null;
        bookingId: string;
        nextCheckAt: Date;
        amount: Prisma.Decimal;
        currency: string;
        gateway: string;
        paymentMethod: string | null;
        gatewayOrderId: string | null;
        gatewayPaymentId: string | null;
        gatewaySignature: string | null;
        merchantTxnId: string;
        webhookVerified: boolean;
    }>;
    /**
     * Manual payment reconciliation — queues a reconciliation job.
     */
    reconcilePayment(paymentId: string, adminId: string): Promise<{
        message: string;
        paymentId: string;
        currentStatus: import(".prisma/client").$Enums.PaymentStatus;
    }>;
    /**
     * Payment statistics.
     */
    getPaymentStats(): Promise<{
        statusDistribution: {
            status: import(".prisma/client").$Enums.PaymentStatus;
            count: number;
            totalAmount: number | Prisma.Decimal;
        }[];
        totalSuccessful: {
            count: number;
            amount: number | Prisma.Decimal;
        };
        todaySuccessful: {
            count: number;
            amount: number | Prisma.Decimal;
        };
    }>;
}
//# sourceMappingURL=payment-management.service.d.ts.map