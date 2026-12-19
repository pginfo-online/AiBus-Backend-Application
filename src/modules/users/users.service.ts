import crypto from "node:crypto";
import { getPrismaClient } from "../../infrastructure/database";
import { getRedisClient, isRedisAvailable } from "../../infrastructure/redis";
import { PaymentOrchestrator } from "../../infrastructure/payments";
import { RazorpayAdapter } from "../../infrastructure/payments/adapters/RazorpayAdapter";
import { ProfileInput, WalletTopupIntentInput, WalletTopupVerifyInput } from "./users.validation";
import { NotFoundError, ValidationError, AuthorizationError } from "../../shared/errors";

export class UsersService {
  private static instance: UsersService;

  private constructor() {}

  public static getInstance(): UsersService {
    if (!UsersService.instance) {
      UsersService.instance = new UsersService();
    }
    return UsersService.instance;
  }

  public async getProfile(userId: string) {
    const prisma = getPrismaClient();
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
      throw new NotFoundError("User not found");
    }

    return user;
  }

  public async updateProfile(userId: string, data: ProfileInput) {
    // Contact fields are separate from verified login identities. Editing them cannot claim another account.
    await getPrismaClient().user.update({
      where: { id: userId },
      data: {
        ...data,
        dateOfBirth:
          data.dateOfBirth === undefined
            ? undefined
            : data.dateOfBirth
              ? new Date(`${data.dateOfBirth}T00:00:00Z`)
              : null,
      },
    });
    return this.getProfile(userId);
  }

  public async getWallet(userId: string) {
    const prisma = getPrismaClient();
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
      throw new NotFoundError("User not found");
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

  public async createWalletTopupIntent(userId: string, input: WalletTopupIntentInput) {
    const prisma = getPrismaClient();
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, firstName: true, lastName: true, email: true, contactEmail: true, phone: true },
    });
    if (!user) {
      throw new NotFoundError("User not found");
    }

    const amount = Math.round(Number(input.amount) * 100) / 100;
    const merchantTxnId = `WTOPUP-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;

    const intent = await PaymentOrchestrator.getInstance().createPaymentIntent(
      {
        bookingId: userId,
        bookingNumber: merchantTxnId,
        merchantTxnId,
        amount,
        currency: "INR",
        customerName: `${user.firstName} ${user.lastName}`.trim() || "AiBus Customer",
        customerEmail: user.contactEmail || user.email,
        customerPhone: user.phone || "",
        isTopup: true,
        notes: {
          purpose: "CUSTOMER_WALLET_TOPUP",
          userId,
          merchantTxnId,
        },
      },
      "RAZORPAY"
    );

    if (isRedisAvailable() && intent.gatewayOrderId) {
      try {
        await getRedisClient().set(
          `wallet:topup:${intent.gatewayOrderId}`,
          JSON.stringify({ userId, amount, merchantTxnId }),
          "EX",
          1800
        );
      } catch {
        // Non-fatal; verify also checks Razorpay payment/order
      }
    }

    return {
      merchantTxnId: intent.merchantTxnId,
      gatewayOrderId: intent.gatewayOrderId,
      amount: intent.amount,
      currency: intent.currency,
      gateway: intent.gateway,
      sdkPayload: intent.sdkPayload,
    };
  }

  public async verifyWalletTopup(userId: string, input: WalletTopupVerifyInput) {
    const prisma = getPrismaClient();
    const idempotencyKey = `wallet-topup:${input.gatewayPaymentId}`;

    if (!input.merchantTxnId.startsWith("WTOPUP-")) {
      throw new AuthorizationError("Invalid wallet top-up transaction reference");
    }

    // 1. Check idempotency first
    const existingTx = await prisma.walletTransaction.findUnique({
      where: { idempotencyKey },
    });
    if (existingTx) {
      if (existingTx.userId !== userId) {
        throw new AuthorizationError("Payment does not belong to this account");
      }
      return this.getWallet(userId);
    }

    // 2. Reject any Razorpay order/payment already bound to a bus booking payment
    const conflictingBookingPayment = await prisma.payment.findFirst({
      where: {
        OR: [
          { gatewayOrderId: input.gatewayOrderId },
          { gatewayPaymentId: input.gatewayPaymentId },
        ],
      },
      select: { id: true },
    });
    if (conflictingBookingPayment) {
      throw new AuthorizationError("Payment order belongs to a booking, not a wallet top-up");
    }

    // 3. Verify order binding in Redis or directly from Razorpay Order notes
    let orderBound = false;
    if (isRedisAvailable()) {
      try {
        const raw = await getRedisClient().get(`wallet:topup:${input.gatewayOrderId}`);
        if (raw) {
          const bound = JSON.parse(raw) as { userId: string; amount: number; merchantTxnId: string };
          if (bound.userId !== userId || bound.merchantTxnId !== input.merchantTxnId) {
            throw new AuthorizationError("Wallet top-up order does not belong to this user");
          }
          orderBound = true;
        }
      } catch (err) {
        if (err instanceof AuthorizationError) throw err;
      }
    }

    if (!orderBound) {
      const order = await new RazorpayAdapter().fetchOrder(input.gatewayOrderId);
      if (
        !order ||
        order.notes?.purpose !== "CUSTOMER_WALLET_TOPUP" ||
        order.notes?.userId !== userId ||
        (order.receipt && order.receipt !== input.merchantTxnId)
      ) {
        throw new AuthorizationError("Wallet top-up order could not be verified for this account");
      }
    }

    // 4. Cryptographically verify Razorpay signature + fetch captured payment
    const verified = await PaymentOrchestrator.getInstance().verifyPayment("RAZORPAY", {
      merchantTxnId: input.merchantTxnId,
      gatewayOrderId: input.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      gatewaySignature: input.gatewaySignature,
    });

    if (!verified.success || verified.status !== "SUCCESS" || !verified.amount) {
      throw new ValidationError("Wallet top-up payment could not be verified as captured");
    }

    const creditAmount = Math.round(Number(verified.amount) * 100) / 100;
    if (creditAmount <= 0) {
      throw new ValidationError("Invalid top-up amount");
    }

    // 4. Atomically credit wallet and record transaction
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const duplicate = await tx.walletTransaction.findUnique({
        where: { idempotencyKey },
      });
      if (duplicate) return;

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
          referenceId: verified.gatewayPaymentId || input.gatewayOrderId,
          description: `Wallet top-up via Razorpay (${verified.paymentMethod || "Online"})`,
          idempotencyKey,
        },
      });
    });

    return this.getWallet(userId);
  }

  public async verifyWalletTopupFromWebhook(params: {
    userId: string;
    merchantTxnId: string;
    gatewayOrderId: string;
    gatewayPaymentId: string;
  }) {
    const prisma = getPrismaClient();
    const idempotencyKey = `wallet-topup:${params.gatewayPaymentId}`;

    const existingTx = await prisma.walletTransaction.findUnique({
      where: { idempotencyKey },
    });
    if (existingTx) {
      return this.getWallet(existingTx.userId);
    }

    const verified = await PaymentOrchestrator.getInstance().verifyPayment("RAZORPAY", {
      merchantTxnId: params.merchantTxnId,
      gatewayOrderId: params.gatewayOrderId,
      gatewayPaymentId: params.gatewayPaymentId,
    });

    if (!verified.success || verified.status !== "SUCCESS" || !verified.amount) {
      throw new ValidationError("Wallet top-up payment could not be verified as captured");
    }

    const creditAmount = Math.round(Number(verified.amount) * 100) / 100;
    if (creditAmount <= 0) {
      throw new ValidationError("Invalid top-up amount");
    }

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${params.userId}::uuid FOR UPDATE`;
      const duplicate = await tx.walletTransaction.findUnique({
        where: { idempotencyKey },
      });
      if (duplicate) return;

      const updatedUser = await tx.user.update({
        where: { id: params.userId },
        data: { walletBalance: { increment: creditAmount } },
      });

      await tx.walletTransaction.create({
        data: {
          userId: params.userId,
          type: "CREDIT",
          amount: creditAmount,
          balanceAfter: updatedUser.walletBalance,
          referenceType: "WALLET_TOPUP",
          referenceId: verified.gatewayPaymentId || params.gatewayOrderId,
          description: `Wallet top-up via Razorpay (${verified.paymentMethod || "Online"})`,
          idempotencyKey,
        },
      });
    });

    return this.getWallet(params.userId);
  }
}
