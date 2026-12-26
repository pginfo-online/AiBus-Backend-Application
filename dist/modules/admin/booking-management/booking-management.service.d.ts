import type { ListBookingsQuery, BookingStatsQuery, UpdateBookingStatusBody, AdminCancelBookingBody } from './booking-management.validation';
import { Prisma } from '@prisma/client';
export declare class BookingManagementService {
    private static instance;
    private constructor();
    static getInstance(): BookingManagementService;
    /**
     * List all bookings with rich filtering.
     */
    listBookings(query: ListBookingsQuery): Promise<{
        bookings: {
            contactPhone: string;
            contactEmail: string;
            userId: string | null;
            id: string;
            status: import("@prisma/client").$Enums.BookingStatus;
            createdAt: Date;
            agentId: string | null;
            userType: string;
            bookingNumber: string;
            providerName: string;
            providerTicketNo: string | null;
            providerPnrNo: string | null;
            fromCityName: string;
            toCityName: string;
            journeyDate: string;
            pickupLocation: string;
            pickupTime: string;
            dropoffLocation: string;
            dropoffTime: string;
            operatorName: string;
            busType: string;
            totalFare: Prisma.Decimal;
            baseFare: Prisma.Decimal;
            serviceTax: Prisma.Decimal;
            convenienceFee: Prisma.Decimal;
            discountAmount: Prisma.Decimal;
            walletAmount: Prisma.Decimal;
            contactName: string;
            confirmedAt: Date | null;
            agent: {
                id: string;
                businessName: string;
            } | null;
            _count: {
                seats: number;
                passengers: number;
            };
        }[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    /**
     * Get full booking details with all relations.
     */
    getBookingDetails(bookingId: string): Promise<{
        user: {
            phone: string | null;
            email: string;
            id: string;
            status: import("@prisma/client").$Enums.UserStatus;
            firstName: string;
            lastName: string;
            role: import("@prisma/client").$Enums.UserRole;
        } | null;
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
        ticket: {
            id: string;
            status: import("@prisma/client").$Enums.TicketStatus;
            createdAt: Date;
            updatedAt: Date;
            bookingId: string;
            storageKey: string | null;
            ticketNumber: string;
            pnrNumber: string;
            pdfUrl: string | null;
            bookingSnapshot: Prisma.JsonValue;
            generatedAt: Date;
        } | null;
        agent: {
            phone: string;
            email: string;
            id: string;
            status: import("@prisma/client").$Enums.AgentStatus;
            businessName: string;
        } | null;
        commissionSnapshot: {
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
        } | null;
        payments: {
            userId: string | null;
            id: string;
            status: import("@prisma/client").$Enums.PaymentStatus;
            merchantTxnId: string;
            gatewayOrderId: string | null;
            amount: Prisma.Decimal;
            currency: string;
            gateway: string;
            gatewayPaymentId: string | null;
            paymentMethod: string | null;
            attempts: number;
            createdAt: Date;
            updatedAt: Date;
            nextCheckAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            webhookVerified: boolean;
        }[];
        cancellations: {
            userId: string | null;
            id: string;
            status: import("@prisma/client").$Enums.CancellationStatus;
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
            id: string;
            status: import("@prisma/client").$Enums.RefundStatus;
            amount: Prisma.Decimal;
            gatewayRefundId: string | null;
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
        holds: {
            userId: string | null;
            id: string;
            status: import("@prisma/client").$Enums.HoldStatus;
            expiresAt: Date;
            createdAt: Date;
            updatedAt: Date;
            providerName: string;
            providerHoldId: string;
            fromCityId: number;
            toCityId: number;
            journeyDate: string;
            busId: number;
            passengerContext: Prisma.JsonValue | null;
            bookingId: string | null;
            seats: Prisma.JsonValue;
            releasedAt: Date | null;
        }[];
        providerTransactions: {
            requestId: string;
            id: string;
            createdAt: Date;
            providerName: string;
            bookingId: string | null;
            operation: string;
            requestPayload: Prisma.JsonValue | null;
            responsePayload: Prisma.JsonValue | null;
            responseStatus: number | null;
            durationMs: number;
            errorMessage: string | null;
        }[];
    } & {
        contactPhone: string;
        contactEmail: string;
        version: number;
        userId: string | null;
        id: string;
        status: import("@prisma/client").$Enums.BookingStatus;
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
    }>;
    /**
     * Admin status override — manually transition booking status with validation.
     */
    updateBookingStatus(bookingId: string, data: UpdateBookingStatusBody, adminId: string): Promise<{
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
        id: string;
        status: import("@prisma/client").$Enums.BookingStatus;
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
    }>;
    /**
     * Admin-initiated cancellation with optional refund.
     */
    adminCancelBooking(bookingId: string, data: AdminCancelBookingBody, adminId: string): Promise<{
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
        id: string;
        status: import("@prisma/client").$Enums.BookingStatus;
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
    }>;
    /**
     * Trigger manual reconciliation for stuck/unknown bookings.
     */
    reconcileBooking(bookingId: string, adminId: string): Promise<{
        message: string;
        bookingId: string;
        currentStatus: import("@prisma/client").$Enums.BookingStatus;
    }>;
    /**
     * Get booking statistics (with optional date range & channel filter).
     */
    getBookingStats(query?: BookingStatsQuery): Promise<{
        statusDistribution: {
            status: import("@prisma/client").$Enums.BookingStatus;
            count: number;
        }[];
        totalBookings: number;
        confirmedBookings: number;
        cancelledBookings: number;
        pendingBookings: number;
        failedBookings: number;
        b2bBookings: number;
        b2cBookings: number;
        todayBookings: number;
        totalConfirmedRevenue: number;
        totalRevenue: number;
        averageFare: number;
    }>;
}
//# sourceMappingURL=booking-management.service.d.ts.map