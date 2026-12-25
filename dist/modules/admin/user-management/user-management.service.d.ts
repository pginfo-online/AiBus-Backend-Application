import type { ListUsersQuery, UpdateUserBody, SuspendUserBody } from './user-management.validation';
import { Prisma } from '@prisma/client';
export declare class UserManagementService {
    private static instance;
    private constructor();
    static getInstance(): UserManagementService;
    /**
     * List all users with pagination, filtering, search, and sorting.
     */
    listUsers(query: ListUsersQuery): Promise<{
        users: {
            phone: string | null;
            email: string;
            status: import("@prisma/client").$Enums.UserStatus;
            id: string;
            firstName: string;
            lastName: string;
            role: import("@prisma/client").$Enums.UserRole;
            emailVerified: boolean;
            phoneVerified: boolean;
            walletBalance: Prisma.Decimal;
            createdAt: Date;
            updatedAt: Date;
            _count: {
                bookings: number;
            };
        }[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    /**
     * Get full user details including activity summary.
     */
    getUserDetails(userId: string): Promise<{
        _count: {
            notifications: number;
            bookings: number;
            payments: number;
            walletTransactions: number;
        };
        activity: {
            totalBookings: number;
            totalSpent: number | Prisma.Decimal;
            recentBookings: {
                status: import("@prisma/client").$Enums.BookingStatus;
                id: string;
                createdAt: Date;
                bookingNumber: string;
                fromCityName: string;
                toCityName: string;
                journeyDate: string;
                totalFare: Prisma.Decimal;
            }[];
        };
        phone: string | null;
        email: string;
        status: import("@prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import("@prisma/client").$Enums.UserRole;
        emailVerified: boolean;
        phoneVerified: boolean;
        walletBalance: Prisma.Decimal;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string | null;
        state: string | null;
    }>;
    /**
     * Admin update user profile/role/status.
     * SUPER_ADMIN-only for role changes to ADMIN/SUPER_ADMIN.
     */
    updateUser(userId: string, data: UpdateUserBody, adminRole: string): Promise<{
        phone: string | null;
        email: string;
        status: import("@prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import("@prisma/client").$Enums.UserRole;
        emailVerified: boolean;
        phoneVerified: boolean;
        walletBalance: Prisma.Decimal;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string | null;
        state: string | null;
    }>;
    /**
     * Suspend a user account with reason.
     */
    suspendUser(userId: string, data: SuspendUserBody, adminId: string): Promise<{
        email: string;
        status: import("@prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import("@prisma/client").$Enums.UserRole;
        updatedAt: Date;
    }>;
    /**
     * Activate a suspended/deactivated user.
     */
    activateUser(userId: string, adminId: string): Promise<{
        email: string;
        status: import("@prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import("@prisma/client").$Enums.UserRole;
        updatedAt: Date;
    }>;
    /**
     * Get user's booking history (admin view).
     */
    getUserBookings(userId: string, page?: number, limit?: number): Promise<{
        bookings: ({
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
                status: import("@prisma/client").$Enums.TicketStatus;
                id: string;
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
            payments: {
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
        })[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    /**
     * Get user's payment history.
     */
    getUserPayments(userId: string, page?: number, limit?: number): Promise<{
        payments: {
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
        }[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
    /**
     * Get user's wallet transactions.
     */
    getUserWallet(userId: string, page?: number, limit?: number): Promise<{
        transactions: {
            type: import("@prisma/client").$Enums.WalletTransactionType;
            userId: string;
            amount: Prisma.Decimal;
            id: string;
            createdAt: Date;
            idempotencyKey: string | null;
            balanceAfter: Prisma.Decimal;
            referenceType: string;
            referenceId: string | null;
            description: string | null;
        }[];
        pagination: import("../admin.utils").PaginationMeta;
    }>;
}
//# sourceMappingURL=user-management.service.d.ts.map