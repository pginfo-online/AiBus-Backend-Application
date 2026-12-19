import { CreatePaymentIntentInput, VerifyPaymentInput } from "./payments.validation";
export declare class PaymentsService {
    private static instance;
    private bookingsService;
    private ticketsService;
    private constructor();
    static getInstance(): PaymentsService;
    createPaymentIntent(input: CreatePaymentIntentInput, userId?: string, resume?: {
        merchantTxnId: string;
        gatewayOrderId: string;
    }): Promise<{
        paymentId: string;
        merchantTxnId: string;
        amount: number;
        currency: string;
        gateway: string;
        paymentUrl: any;
        upiIntentUrl: any;
        gatewayOrderId: string | null;
        sdkPayload: any;
    }>;
    private createRazorpayIntent;
    private recordFailure;
    verifyPayment(input: VerifyPaymentInput, userId?: string, fromWebhook?: boolean, options?: {
        source?: "client" | "webhook" | "recovery";
    }): Promise<{
        status: "PENDING";
        payment: {
            id: string;
            status: import(".prisma/client").$Enums.PaymentStatus;
            gateway: string;
            amount: number;
            gatewayPaymentId: string | null;
        };
        booking: {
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
            totalFare: import("@prisma/client/runtime/library").Decimal;
            baseFare: import("@prisma/client/runtime/library").Decimal;
            serviceTax: import("@prisma/client/runtime/library").Decimal;
            operatorGst: import("@prisma/client/runtime/library").Decimal;
            convenienceFee: import("@prisma/client/runtime/library").Decimal;
            discountAmount: import("@prisma/client/runtime/library").Decimal;
            paidPaymentId: string | null;
            ticketEnrichedAt: Date | null;
            walletAmount: import("@prisma/client/runtime/library").Decimal;
            contactName: string;
            passengerContext: import("@prisma/client/runtime/library").JsonValue | null;
            cancellationPolicy: import("@prisma/client/runtime/library").JsonValue | null;
            pickupSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            dropoffSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            idempotencyKey: string | null;
            confirmedAt: Date | null;
            cancelledAt: Date | null;
        };
    } | {
        status: "BOOKING_FAILED" | "BOOKING_UNKNOWN" | "PENDING" | "SUCCESS" | "FAILED";
        payment: {
            id: string;
            status: import(".prisma/client").$Enums.PaymentStatus;
            gateway: string;
            amount: number;
            gatewayPaymentId: string | null;
        };
        booking: {
            seats: {
                id: string;
                cancelledAt: Date | null;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fareTotal: import("@prisma/client/runtime/library").Decimal;
                fareBase: import("@prisma/client/runtime/library").Decimal;
                fareTax: import("@prisma/client/runtime/library").Decimal;
                deck: number;
                row: number;
                column: number;
            }[];
            ticket: {
                status: import(".prisma/client").$Enums.TicketStatus;
                id: string;
                createdAt: Date;
                updatedAt: Date;
                bookingId: string;
                storageKey: string | null;
                ticketNumber: string;
                pnrNumber: string;
                pdfUrl: string | null;
                bookingSnapshot: import("@prisma/client/runtime/library").JsonValue;
                generatedAt: Date;
            } | null;
            refunds: {
                userId: string | null;
                status: import(".prisma/client").$Enums.RefundStatus;
                id: string;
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
            passengers: {
                name: string;
                id: string;
                gender: string;
                age: number;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fare: import("@prisma/client/runtime/library").Decimal;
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
            totalFare: import("@prisma/client/runtime/library").Decimal;
            baseFare: import("@prisma/client/runtime/library").Decimal;
            serviceTax: import("@prisma/client/runtime/library").Decimal;
            operatorGst: import("@prisma/client/runtime/library").Decimal;
            convenienceFee: import("@prisma/client/runtime/library").Decimal;
            discountAmount: import("@prisma/client/runtime/library").Decimal;
            paidPaymentId: string | null;
            ticketEnrichedAt: Date | null;
            walletAmount: import("@prisma/client/runtime/library").Decimal;
            contactName: string;
            passengerContext: import("@prisma/client/runtime/library").JsonValue | null;
            cancellationPolicy: import("@prisma/client/runtime/library").JsonValue | null;
            pickupSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            dropoffSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            idempotencyKey: string | null;
            confirmedAt: Date | null;
            cancelledAt: Date | null;
        };
    }>;
    /**
     * Razorpay Webhook Ingestion & Processing
     * Verifies cryptographic HMAC SHA256 signature and processes captured/failed events
     */
    handleRazorpayWebhook(rawBody: string, headers: Record<string, string | string[] | undefined>): Promise<{
        status: string;
    }>;
    /**
     * B2B Agent Wallet Debit Payment
     * Deducts net fare (grossFare - commissionAmt) from agent wallet with optimistic concurrency,
     * posts balanced double-entry ledger entries, and confirms booking.
     */
    payWithWallet(bookingId: string, agentId: string, userId?: string): Promise<{
        success: boolean;
        booking: {
            commissionSnapshot: {
                id: string;
                createdAt: Date;
                agentId: string;
                bookingId: string;
                ruleId: string | null;
                ruleSnapshot: import("@prisma/client/runtime/library").JsonValue;
                grossFare: import("@prisma/client/runtime/library").Decimal;
                baseFareForCommission: import("@prisma/client/runtime/library").Decimal;
                commissionRate: import("@prisma/client/runtime/library").Decimal;
                commissionAmt: import("@prisma/client/runtime/library").Decimal;
                netFare: import("@prisma/client/runtime/library").Decimal;
                reversedAt: Date | null;
                reversalAmt: import("@prisma/client/runtime/library").Decimal | null;
            } | null;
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
            totalFare: import("@prisma/client/runtime/library").Decimal;
            baseFare: import("@prisma/client/runtime/library").Decimal;
            serviceTax: import("@prisma/client/runtime/library").Decimal;
            operatorGst: import("@prisma/client/runtime/library").Decimal;
            convenienceFee: import("@prisma/client/runtime/library").Decimal;
            discountAmount: import("@prisma/client/runtime/library").Decimal;
            paidPaymentId: string | null;
            ticketEnrichedAt: Date | null;
            walletAmount: import("@prisma/client/runtime/library").Decimal;
            contactName: string;
            passengerContext: import("@prisma/client/runtime/library").JsonValue | null;
            cancellationPolicy: import("@prisma/client/runtime/library").JsonValue | null;
            pickupSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            dropoffSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            idempotencyKey: string | null;
            confirmedAt: Date | null;
            cancelledAt: Date | null;
        };
        message: string;
        payment?: undefined;
        netFarePaid?: undefined;
        commissionEarned?: undefined;
    } | {
        success: boolean;
        booking: {
            seats: {
                id: string;
                cancelledAt: Date | null;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fareTotal: import("@prisma/client/runtime/library").Decimal;
                fareBase: import("@prisma/client/runtime/library").Decimal;
                fareTax: import("@prisma/client/runtime/library").Decimal;
                deck: number;
                row: number;
                column: number;
            }[];
            ticket: {
                status: import(".prisma/client").$Enums.TicketStatus;
                id: string;
                createdAt: Date;
                updatedAt: Date;
                bookingId: string;
                storageKey: string | null;
                ticketNumber: string;
                pnrNumber: string;
                pdfUrl: string | null;
                bookingSnapshot: import("@prisma/client/runtime/library").JsonValue;
                generatedAt: Date;
            } | null;
            passengers: {
                name: string;
                id: string;
                gender: string;
                age: number;
                bookingId: string;
                seatNo: string;
                seatTypeId: number;
                fare: import("@prisma/client/runtime/library").Decimal;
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
            totalFare: import("@prisma/client/runtime/library").Decimal;
            baseFare: import("@prisma/client/runtime/library").Decimal;
            serviceTax: import("@prisma/client/runtime/library").Decimal;
            operatorGst: import("@prisma/client/runtime/library").Decimal;
            convenienceFee: import("@prisma/client/runtime/library").Decimal;
            discountAmount: import("@prisma/client/runtime/library").Decimal;
            paidPaymentId: string | null;
            ticketEnrichedAt: Date | null;
            walletAmount: import("@prisma/client/runtime/library").Decimal;
            contactName: string;
            passengerContext: import("@prisma/client/runtime/library").JsonValue | null;
            cancellationPolicy: import("@prisma/client/runtime/library").JsonValue | null;
            pickupSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            dropoffSnapshot: import("@prisma/client/runtime/library").JsonValue | null;
            idempotencyKey: string | null;
            confirmedAt: Date | null;
            cancelledAt: Date | null;
        };
        payment: {
            metadata: import("@prisma/client/runtime/library").JsonValue | null;
            userId: string | null;
            attempts: number;
            status: import(".prisma/client").$Enums.PaymentStatus;
            id: string;
            createdAt: Date;
            updatedAt: Date;
            idempotencyKey: string | null;
            bookingId: string;
            nextCheckAt: Date;
            amount: import("@prisma/client/runtime/library").Decimal;
            currency: string;
            gateway: string;
            paymentMethod: string | null;
            gatewayOrderId: string | null;
            gatewayPaymentId: string | null;
            gatewaySignature: string | null;
            merchantTxnId: string;
            webhookVerified: boolean;
        };
        netFarePaid: number;
        commissionEarned: number;
        message?: undefined;
    }>;
    /**
     * Generates a mobile-responsive, secure Razorpay Checkout HTML page
     * Used by mobile apps and web checkouts to render the official Razorpay payment sheet
     */
    generateCheckoutHtml(merchantTxnId: string, customRedirectUrl?: string): Promise<string>;
}
//# sourceMappingURL=payments.service.d.ts.map