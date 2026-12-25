"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.UsersService = void 0;
const node_crypto_1 = __importDefault(require("node:crypto"));
const database_1 = require("../../infrastructure/database");
const payments_1 = require("../../infrastructure/payments");
const errors_1 = require("../../shared/errors");
class UsersService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!UsersService.instance) {
            UsersService.instance = new UsersService();
        }
        return UsersService.instance;
    }
    async getProfile(userId) {
        const prisma = (0, database_1.getPrismaClient)();
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                dateOfBirth: true,
                gender: true,
                state: true,
                personalPhone: true,
                contactEmail: true,
                id: true,
                email: true,
                firstName: true,
                lastName: true,
                phone: true,
                role: true,
                status: true,
                walletBalance: true,
                emailVerified: true,
                phoneVerified: true,
                createdAt: true,
                updatedAt: true,
            },
        });
        if (!user) {
            throw new errors_1.NotFoundError("User not found");
        }
        return user;
    }
    async updateProfile(userId, data) {
        // Contact fields are separate from verified login identities. Editing them cannot claim another account.
        await (0, database_1.getPrismaClient)().user.update({
            where: { id: userId },
            data: {
                ...data,
                dateOfBirth: data.dateOfBirth === undefined
                    ? undefined
                    : data.dateOfBirth
                        ? new Date(`${data.dateOfBirth}T00:00:00Z`)
                        : null,
            },
        });
        return this.getProfile(userId);
    }
    async getWallet(userId) {
        const prisma = (0, database_1.getPrismaClient)();
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                walletBalance: true,
                walletTransactions: {
                    orderBy: { createdAt: "desc" },
                    take: 50,
                },
            },
        });
        if (!user) {
            throw new errors_1.NotFoundError("User not found");
        }
        return {
            walletBalance: Number(user.walletBalance),
            transactions: user.walletTransactions.map((tx) => ({
                id: tx.id,
                type: tx.type,
                amount: Number(tx.amount),
                balanceAfter: Number(tx.balanceAfter),
                referenceType: tx.referenceType,
                referenceId: tx.referenceId,
                description: tx.description,
                createdAt: tx.createdAt,
            })),
        };
    }
    async createWalletTopupIntent(userId, input) {
        const prisma = (0, database_1.getPrismaClient)();
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { id: true, firstName: true, lastName: true, email: true, contactEmail: true, phone: true, personalPhone: true },
        });
        if (!user) {
            throw new errors_1.NotFoundError("User not found");
        }
        const amount = Math.round(Number(input.amount) * 100) / 100;
        const merchantTxnId = `WTOPUP-${node_crypto_1.default.randomUUID()}`;
        const intent = await payments_1.PaymentOrchestrator.getInstance().createPaymentIntent({
            bookingId: userId,
            bookingNumber: merchantTxnId,
            merchantTxnId,
            amount,
            currency: "INR",
            customerName: `${user.firstName} ${user.lastName}`.trim() || "AiBus Customer",
            customerEmail: user.contactEmail || user.email,
            customerPhone: user.phone || user.personalPhone || "",
            isTopup: true,
            notes: {
                purpose: "CUSTOMER_WALLET_TOPUP",
                userId,
                merchantTxnId,
            },
        }, "CASHFREE");
        await prisma.customerTopup.create({
            data: { merchantTxnId, userId, amount },
        });
        return {
            merchantTxnId: intent.merchantTxnId,
            gatewayOrderId: intent.gatewayOrderId,
            amount: intent.amount,
            currency: intent.currency,
            gateway: intent.gateway,
            sdkPayload: intent.sdkPayload,
        };
    }
    async verifyWalletTopup(userId, input) {
        if (input.merchantTxnId !== input.gatewayOrderId)
            throw new errors_1.AuthorizationError("Wallet order mismatch");
        await this.settleWalletTopup(input.merchantTxnId, input.gatewayPaymentId, userId);
        return this.getWallet(userId);
    }
    async settleWalletTopup(merchantTxnId, gatewayPaymentId, owner, recovery = false) {
        const prisma = (0, database_1.getPrismaClient)();
        const order = await prisma.customerTopup.findUnique({ where: { merchantTxnId } });
        if (!order || (owner && order.userId !== owner))
            throw new errors_1.NotFoundError("Wallet order not found");
        if (order.completedAt)
            return;
        const { userId } = order;
        const verified = await payments_1.PaymentOrchestrator.getInstance().verifyPayment("CASHFREE", {
            merchantTxnId, gatewayOrderId: merchantTxnId, gatewayPaymentId, customerId: userId,
        });
        if (recovery && !verified.success)
            return;
        const creditAmount = Number(order.amount);
        if (!verified.success ||
            !verified.gatewayPaymentId ||
            Math.round(Number(verified.amount ?? 0) * 100) !==
                Math.round(creditAmount * 100)) {
            throw new errors_1.ValidationError("Wallet payment is not confirmed");
        }
        const idempotencyKey = `wallet-topup:${verified.gatewayPaymentId}`;
        // 4. Atomically credit wallet and record transaction
        await prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
            const claimed = await tx.customerTopup.updateMany({
                where: { merchantTxnId, completedAt: null },
                data: { completedAt: new Date(), gatewayPaymentId: verified.gatewayPaymentId },
            });
            if (!claimed.count)
                return;
            const updatedUser = await tx.user.update({
                where: { id: userId },
                data: { walletBalance: { increment: creditAmount } },
            });
            await tx.walletTransaction.create({
                data: {
                    userId,
                    type: "CREDIT",
                    amount: creditAmount,
                    balanceAfter: updatedUser.walletBalance,
                    referenceType: "WALLET_TOPUP",
                    referenceId: verified.gatewayPaymentId,
                    description: `Wallet top-up via Cashfree (${verified.paymentMethod || "Online"})`,
                    idempotencyKey,
                },
            });
        });
    }
}
exports.UsersService = UsersService;
//# sourceMappingURL=users.service.js.map