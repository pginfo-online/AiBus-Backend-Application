import { ProfileInput, WalletTopupIntentInput, WalletTopupVerifyInput } from "./users.validation";
export declare class UsersService {
    private static instance;
    private constructor();
    static getInstance(): UsersService;
    getProfile(userId: string): Promise<{
        phone: string | null;
        email: string;
        contactEmail: string | null;
        status: import(".prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import(".prisma/client").$Enums.UserRole;
        emailVerified: boolean;
        phoneVerified: boolean;
        walletBalance: import("@prisma/client/runtime/library").Decimal;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string | null;
        state: string | null;
        personalPhone: string | null;
    }>;
    updateProfile(userId: string, data: ProfileInput): Promise<{
        phone: string | null;
        email: string;
        contactEmail: string | null;
        status: import(".prisma/client").$Enums.UserStatus;
        id: string;
        firstName: string;
        lastName: string;
        role: import(".prisma/client").$Enums.UserRole;
        emailVerified: boolean;
        phoneVerified: boolean;
        walletBalance: import("@prisma/client/runtime/library").Decimal;
        createdAt: Date;
        updatedAt: Date;
        dateOfBirth: Date | null;
        gender: string | null;
        state: string | null;
        personalPhone: string | null;
    }>;
    getWallet(userId: string): Promise<{
        walletBalance: number;
        transactions: {
            id: string;
            type: import(".prisma/client").$Enums.WalletTransactionType;
            amount: number;
            balanceAfter: number;
            referenceType: string;
            referenceId: string | null;
            description: string | null;
            createdAt: Date;
        }[];
    }>;
    createWalletTopupIntent(userId: string, input: WalletTopupIntentInput): Promise<{
        merchantTxnId: string;
        gatewayOrderId: string;
        amount: number;
        currency: string;
        gateway: "RAZORPAY";
        sdkPayload: Record<string, unknown> | undefined;
    }>;
    verifyWalletTopup(userId: string, input: WalletTopupVerifyInput): Promise<{
        walletBalance: number;
        transactions: {
            id: string;
            type: import(".prisma/client").$Enums.WalletTransactionType;
            amount: number;
            balanceAfter: number;
            referenceType: string;
            referenceId: string | null;
            description: string | null;
            createdAt: Date;
        }[];
    }>;
    verifyWalletTopupFromWebhook(params: {
        userId: string;
        merchantTxnId: string;
        gatewayOrderId: string;
        gatewayPaymentId: string;
    }): Promise<{
        walletBalance: number;
        transactions: {
            id: string;
            type: import(".prisma/client").$Enums.WalletTransactionType;
            amount: number;
            balanceAfter: number;
            referenceType: string;
            referenceId: string | null;
            description: string | null;
            createdAt: Date;
        }[];
    }>;
}
//# sourceMappingURL=users.service.d.ts.map