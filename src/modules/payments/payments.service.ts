import { releaseExpiredReservation } from "../bookings/expireCheckout";
import {
  paymentOutcome,
  settledPaymentStatuses,
} from "../bookings/bookingOutcome";
import { addJob } from "../../infrastructure/queues";
import { QueueName } from "../../shared/constants";
import { acquireLock, releaseLock } from "../../infrastructure/redis";
import { AgentsService } from "../agents/agents.service";
import { v4 as uuidv4, v5 as uuidv5 } from "uuid";
import { env } from "../../config/env";
import { getPrismaClient } from "../../infrastructure/database";
import { BookingsService } from "../bookings/bookings.service";
import { emitBookingStatus } from "../bookings/bookingEvents";
import {
  NotFoundError,
  ValidationError,
  AuthorizationError,
  ConflictError,
} from "../../shared/errors";
import { logger } from "../../infrastructure/logger";
import { PaymentStatus, BookingStatus, HoldStatus } from "@prisma/client";
import {
  CreatePaymentIntentInput,
  PaymentOptionsQueryInput,
  VerifyPaymentInput,
} from "./payments.validation";
import {
  buildBookingPaymentLines,
  buildLedgerPostingData,
} from "../../infrastructure/ledger";
import {
  PaymentOrchestrator,
  PaymentVerificationResult,
} from "../../infrastructure/payments";
import { CouponsService } from "../coupons/coupons.service";

const paymentLogger = logger.child({ module: "payments-service" });

export class PaymentsService {
  private static instance: PaymentsService;
  private bookingsService: BookingsService;

  private constructor() {
    this.bookingsService = BookingsService.getInstance();
  }

  public static getInstance(): PaymentsService {
    if (!PaymentsService.instance) {
      PaymentsService.instance = new PaymentsService();
    }
    return PaymentsService.instance;
  }

  public async getPaymentOptions(
    input: PaymentOptionsQueryInput,
    userId?: string,
  ) {
    let amount = input.amount;
    let paymentSessionId = input.paymentSessionId;
    let customerId = userId;
    let customerPhone: string | undefined;

    if (input.bookingId) {
      const prisma = getPrismaClient();
      const booking = await prisma.booking.findUnique({
        where: { id: input.bookingId },
        include: {
          payments: {
            where: { status: PaymentStatus.PENDING, gateway: "CASHFREE" },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      });
      if (!booking || (booking.userId && booking.userId !== userId)) {
        throw new NotFoundError("Booking not found");
      }
      customerId = booking.userId ?? booking.id;
      customerPhone = booking.contactPhone;
      if (!amount) {
        amount = Math.max(1, Number(booking.totalFare) - Number(booking.walletAmount || 0));
      }
      const sdkPayload = (booking.payments[0]?.metadata as Record<string, any> | undefined)
        ?.sdkPayload;
      if (!paymentSessionId && typeof sdkPayload?.paymentSessionId === "string") {
        paymentSessionId = sdkPayload.paymentSessionId;
      }
    }

    return PaymentOrchestrator.getInstance().getPaymentOptions({
      amount,
      currency: "INR",
      paymentSessionId,
      customerId,
      customerPhone,
    });
  }

  private async safePaymentOptions(
    amount: number,
    sdkPayload: unknown,
    customerId?: string,
    customerPhone?: string,
  ) {
    try {
      const sessionId =
        sdkPayload &&
        typeof sdkPayload === "object" &&
        typeof (sdkPayload as Record<string, unknown>).paymentSessionId === "string"
          ? ((sdkPayload as Record<string, unknown>).paymentSessionId as string)
          : undefined;
      return await PaymentOrchestrator.getInstance().getPaymentOptions({
        amount,
        currency: "INR",
        paymentSessionId: sessionId,
        customerId,
        customerPhone,
      });
    } catch {
      return undefined;
    }
  }

  public async createPaymentIntent(
    input: CreatePaymentIntentInput,
    userId?: string,
    resume?: { merchantTxnId: string; gatewayOrderId: string },
  ) {
    const key = `lock:payment-intent:${input.bookingId}`;
    const owner = uuidv4();
    if (!(await acquireLock(key, owner, 30)))
      throw new ConflictError("Payment initiation is in progress");
    try {
      return await this.createCashfreeIntent(input, userId, resume);
    } finally {
      await releaseLock(key, owner).catch(() =>
        paymentLogger.warn("Could not release payment intent lock"),
      );
    }
  }

  private async createCashfreeIntent(
    input: CreatePaymentIntentInput,
    userId?: string,
    resume?: { merchantTxnId: string; gatewayOrderId: string },
  ) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({
      where: { id: input.bookingId },
    });

    if (!booking || (booking.userId && booking.userId !== userId)) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.status === BookingStatus.CONFIRMED) {
      throw new ValidationError("Booking is already confirmed and completed");
    }

    if (booking.status === BookingStatus.CANCELLED) {
      throw new ValidationError(
        "Cannot initiate payment for a cancelled booking",
      );
    }

    const eligibleStatuses: BookingStatus[] = [
      BookingStatus.HELD,
      BookingStatus.INITIATED,
      BookingStatus.PAYMENT_PENDING,
      BookingStatus.PAYMENT_FAILED,
    ];

    if (!eligibleStatuses.includes(booking.status)) {
      throw new ValidationError(
        `Cannot initiate payment for booking in status ${booking.status}`,
      );
    }

    // Reject checkout when the remaining hold cannot cover confirmation.
    const latestHold = await prisma.seatHold.findFirst({
      where: { bookingId: booking.id },
      orderBy: { createdAt: "desc" },
    });
    if (!latestHold || latestHold.status !== HoldStatus.ACTIVE) {
      throw new ValidationError("An active seat hold is required");
    }
    {
      const now = Date.now();
      const expiresAt = new Date(latestHold.expiresAt).getTime();
      if (expiresAt < now) {
        throw new ValidationError(
          "Seat hold has expired. Please reselect your seats.",
        );
      }
      const cutoffMs = (env.PAYMENT_HOLD_CUTOFF_SECONDS || 90) * 1000;
      if (expiresAt - now < cutoffMs) {
        throw new ValidationError(
          `Seat hold is expiring in less than ${env.PAYMENT_HOLD_CUTOFF_SECONDS || 90} seconds. Please reselect your seats to ensure successful confirmation.`,
        );
      }
    }

    const amount =
      Math.round(
        (Number(booking.totalFare) - Number(booking.walletAmount)) * 100,
      ) / 100;

    // A local timer cannot prove that a previously issued order is unpayable.
    const existingPayment = await prisma.payment.findFirst({
      where: { bookingId: booking.id, status: PaymentStatus.PENDING },
      orderBy: { createdAt: "desc" },
    });

    const reusable = existingPayment &&
      Number(existingPayment.amount) === amount &&
      Date.now() - existingPayment.createdAt.getTime() < 14 * 60_000;
    if (resume && (!reusable ||
      booking.status !== BookingStatus.PAYMENT_PENDING || !existingPayment ||
      existingPayment.gateway !== "CASHFREE" || existingPayment.merchantTxnId !== resume.merchantTxnId ||
      existingPayment.gatewayOrderId !== resume.gatewayOrderId
    )) {
      throw new ConflictError("This order is no longer available. Check booking status.");
    }
    if (
      existingPayment &&
      reusable &&
      existingPayment.gateway === "CASHFREE"
    ) {
      const meta = (existingPayment.metadata as any) || {};
      const paymentOptions =
        input.paymentMode && input.paymentMode !== "ALL"
          ? undefined
          : await this.safePaymentOptions(
              amount,
              meta.sdkPayload,
              booking.userId ?? booking.id,
              booking.contactPhone,
            );
      return {
        paymentId: existingPayment.id,
        merchantTxnId: existingPayment.merchantTxnId,
        amount,
        currency: "INR",
        gateway: existingPayment.gateway,
        expiresAt: latestHold.expiresAt,
        paymentUrl:
          meta.paymentUrl ||
          `/api/v1/payments/checkout/${existingPayment.merchantTxnId}`,
        upiIntentUrl: meta.upiIntentUrl,
        gatewayOrderId: existingPayment.gatewayOrderId,
        sdkPayload: meta.sdkPayload,
        ...(paymentOptions ? { paymentOptions } : {}),
      };
    }

    if (existingPayment) throw new ConflictError("Previous payment requires reconciliation");

    // Create the Cashfree order
    const orchestrator = PaymentOrchestrator.getInstance();
    const intentResult = await orchestrator.createPaymentIntent(
      {
        bookingId: booking.id,
        bookingNumber: booking.bookingNumber,
        // The version advances atomically with persistence. A lost HTTP response or
        // rolled back DB write must replay the same gateway mutation.
        merchantTxnId: uuidv5(`aibus:checkout:${booking.id}:${booking.version}`, uuidv5.URL),
        amount,
        currency: "INR",
        customerName: booking.contactName,
        customerEmail: booking.contactEmail,
        customerPhone: booking.contactPhone,
        expiresAt: latestHold.expiresAt,
        paymentMode: input.paymentMode,
        redirectUrl: input.redirectUrl,
      },
      input.gateway,
    );

    const payment = await prisma.$transaction(async (tx) => {
      const changed = await tx.booking.updateMany({
        where: { id: booking.id, version: booking.version, status: { in: eligibleStatuses },
          holds: {some: {id: latestHold.id, status: HoldStatus.ACTIVE, expiresAt: {gt: new Date()}}} },
        data: { status: BookingStatus.PAYMENT_PENDING, version: { increment: 1 } },
      });
      if (!changed.count)
        throw new ConflictError(
          "Booking state changed during payment initiation",
        );
      return tx.payment.create({
        data: {
          bookingId: booking.id,
          userId: userId ?? booking.userId ?? null,
          amount,
          currency: "INR",
          status: PaymentStatus.PENDING,
          gateway: intentResult.gateway,
          paymentMethod: input.paymentMode,
          merchantTxnId: intentResult.merchantTxnId,
          gatewayOrderId: intentResult.gatewayOrderId,
          metadata: {
            paymentUrl: intentResult.paymentUrl,
            upiIntentUrl: intentResult.upiIntentUrl,
            sdkPayload: intentResult.sdkPayload as any,
          } as any,
        },
      });
    });

    paymentLogger.info(
      {
        bookingId: booking.id,
        paymentId: payment.id,
        gateway: intentResult.gateway,
        merchantTxnId: intentResult.merchantTxnId,
        amount,
      },
      "Payment intent created successfully via orchestrator",
    );

    const paymentOptions = await this.safePaymentOptions(
      amount,
      intentResult.sdkPayload,
      booking.userId ?? booking.id,
      booking.contactPhone,
    );

    return {
      paymentId: payment.id,
      expiresAt: latestHold.expiresAt,
      merchantTxnId: intentResult.merchantTxnId,
      amount,
      currency: "INR",
      gateway: intentResult.gateway,
      paymentUrl: intentResult.paymentUrl,
      upiIntentUrl: intentResult.upiIntentUrl,
      gatewayOrderId: intentResult.gatewayOrderId,
      sdkPayload: intentResult.sdkPayload,
      ...(paymentOptions ? { paymentOptions } : {}),
    };
  }

  // A late failed attempt must not fail a replacement order or a captured booking.
  private async recordFailure(payment: { id: string; bookingId: string }, webhook = false) {
    return getPrismaClient().$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR UPDATE`;
      const changed = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: [PaymentStatus.PENDING, PaymentStatus.PROCESSING] } },
        data: { status: PaymentStatus.FAILED, ...(webhook && { webhookVerified: true }) },
      });
      if (!changed.count) return false;
      const booking = await tx.booking.updateMany({
        where: {
          id: payment.bookingId, status: BookingStatus.PAYMENT_PENDING,
          payments: { none: { id: { not: payment.id }, status: { in: [
            PaymentStatus.PENDING, PaymentStatus.PROCESSING, PaymentStatus.SUCCESS,
          ] } } },
        },
        data: { status: BookingStatus.PAYMENT_FAILED },
      });
      return booking.count > 0;
    });
  }

  public async verifyPayment(
    input: VerifyPaymentInput,
    userId?: string,
    fromWebhook = false,
    options?: { source?: "client" | "webhook" | "recovery" },
  ) {
    const isWebhookSource = options?.source ? options.source === "webhook" : fromWebhook;
    const prisma = getPrismaClient();
    const payment = await prisma.payment.findUnique({
      where: { merchantTxnId: input.merchantTxnId },
      include: { booking: true },
    });
    if (
      !payment ||
      payment.bookingId !== input.bookingId ||
      (input.gatewayOrderId !== undefined && input.gatewayOrderId !== payment.gatewayOrderId) ||
      (!fromWebhook &&
        (payment.booking.userId
          ? payment.booking.userId !== userId
          : input.gatewayOrderId !== payment.gatewayOrderId))
    ) {
      throw new NotFoundError("Payment transaction not found");
    }
    let currentPayment = payment;
    if (
      !settledPaymentStatuses.includes(payment.status) &&
      payment.gateway === "CASHFREE"
    ) {
      let verified: PaymentVerificationResult;
      try {
        verified = await PaymentOrchestrator.getInstance().verifyPayment(
          "CASHFREE",
          {
            bookingId: payment.bookingId,
            merchantTxnId: payment.merchantTxnId,
            gatewayOrderId: payment.gatewayOrderId ?? undefined,
            gatewayPaymentId:
              input.gatewayPaymentId ||
              (payment.status === PaymentStatus.FAILED ? undefined : payment.gatewayPaymentId || undefined),
          },
        );
      } catch {
        paymentLogger.warn({paymentId: payment.id}, "Cashfree verification deferred to recovery");
        return {
          status: "PENDING" as const,
          payment: { id: payment.id, status: payment.status, gateway: payment.gateway, amount: Number(payment.amount), gatewayPaymentId: payment.gatewayPaymentId },
          booking: payment.booking,
        };
      }
      if (
        verified.success &&
        Math.round(Number(verified.amount) * 100) ===
          Math.round(Number(payment.amount) * 100) &&
        verified.gatewayPaymentId
      ) {
        const createdRefundKeys: string[] = [];
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR UPDATE`;
          await releaseExpiredReservation(tx, payment.bookingId, 0);
          // Persist capture even if a hold has expired. A captured payment must never disappear.
          const captured = await tx.payment.updateMany({
            where: {
              id: payment.id,
              status: {
                notIn: [
                  PaymentStatus.SUCCESS,
                  PaymentStatus.REFUNDED,
                  PaymentStatus.PARTIALLY_REFUNDED,
                ],
              },
            },
            data: {
              status: PaymentStatus.SUCCESS,
              gatewayPaymentId: verified.gatewayPaymentId,
              webhookVerified: isWebhookSource || payment.webhookVerified,
            },
          });
          if (!captured.count) return;
          const currentBooking = await tx.booking.findUniqueOrThrow({
            where: { id: payment.bookingId },
          });
          if (
            currentBooking.status === BookingStatus.HOLD_EXPIRED ||
            currentBooking.status === BookingStatus.CANCELLED ||
            currentBooking.status === BookingStatus.BOOKING_FAILED
          ) {
            const key = `late-capture:${payment.id}`;
            await tx.refund.createMany({
              data: [
                {
                  bookingId: payment.bookingId,
                  paymentId: payment.id,
                  userId: payment.userId,
                  amount: payment.amount,
                  status: "PENDING",
                  destination: "ORIGINAL_PAYMENT_METHOD",
                  idempotencyKey: key,
                  reason: "Payment captured after checkout expired or closed",
                },
              ],
              skipDuplicates: true,
            });
            createdRefundKeys.push(key);
            if (currentBooking.status === BookingStatus.HOLD_EXPIRED) {
              await tx.booking.update({
                where: { id: payment.bookingId },
                data: { status: BookingStatus.BOOKING_FAILED },
              });
            }
          }
          const otherCapture = currentBooking.paidPaymentId ? currentBooking.paidPaymentId !== payment.id : await tx.payment.findFirst({
            where: {
              bookingId: payment.bookingId,
              id: { not: payment.id },
              gateway: "CASHFREE",
              status: {
                in: [
                  PaymentStatus.SUCCESS,
                  PaymentStatus.REFUNDED,
                  PaymentStatus.PARTIALLY_REFUNDED,
                ],
              },
            },
          });
          if (
            otherCapture &&
            currentBooking.status !== BookingStatus.HOLD_EXPIRED &&
            currentBooking.status !== BookingStatus.CANCELLED &&
            currentBooking.status !== BookingStatus.BOOKING_FAILED
          ) {
            const key = `duplicate-capture:${payment.id}`;
            await tx.refund.createMany({
              data: [
                {
                  bookingId: payment.bookingId,
                  paymentId: payment.id,
                  userId: payment.userId,
                  amount: payment.amount,
                  status: "PENDING",
                  destination: "ORIGINAL_PAYMENT_METHOD",
                  idempotencyKey: key,
                  reason: "Duplicate captured payment",
                },
              ],
              skipDuplicates: true,
            });
            createdRefundKeys.push(key);
            return;
          }
          await tx.booking.updateMany({
            where: {
              id: payment.bookingId,
              status: {
                in: [
                  BookingStatus.HELD,
                  BookingStatus.PAYMENT_PENDING,
                  BookingStatus.PAYMENT_FAILED,
                ],
              },
            },
            data: {
              status: BookingStatus.PAYMENT_SUCCESS,
              paidPaymentId: payment.id,
              version: { increment: 1 },
            },
          });
        });
        if (createdRefundKeys.length > 0 && typeof prisma.refund?.findMany === "function") {
          const pendingRefunds = await prisma.refund.findMany({
            where: { idempotencyKey: { in: createdRefundKeys }, status: "PENDING" },
            select: { id: true },
          });
          for (const r of pendingRefunds) {
            await addJob(
              QueueName.REFUND_PROCESSING,
              "process-refund",
              { refundId: r.id },
              {
                jobId: `refund-${r.id}`,
                attempts: 8,
                backoff: { type: "exponential", delay: 30000 },
              },
            ).catch(() => {});
          }
        }
      } else if (verified.status === "FAILED") {
        await this.recordFailure(payment);
      }
      currentPayment = await prisma.payment.findUniqueOrThrow({
        where: { id: payment.id },
        include: { booking: true },
      });
    }
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { id: payment.bookingId },
      include: { seats: true, passengers: true, ticket: true, refunds: true },
    });
    if (
      settledPaymentStatuses.includes(currentPayment.status) &&
      ["PAYMENT_SUCCESS", "BOOKING_REQUESTED", "BOOKING_UNKNOWN"].includes(
        booking.status,
      )
    ) {
      emitBookingStatus({
        bookingId: booking.id,
        status: booking.status,
        paymentStatus: currentPayment.status,
      });
      // Database state is the durable work source. The recovery scanner repairs a lost enqueue.
      const queued = await addJob(
        QueueName.BOOKING_RECONCILIATION,
        "complete-paid-booking",
        { bookingId: booking.id, providerHoldId: booking.providerHoldId },
        {
          jobId: `booking-${booking.id}`,
          attempts: 8,
          backoff: { type: "exponential", delay: 5000 },
        },
      );
      if (!queued && booking.status === "PAYMENT_SUCCESS" && booking.providerHoldId && process.env.NODE_ENV !== "test") {
        // Fast-path async confirmation when Redis/BullMQ is unavailable so users don't wait for recovery loop.
        setImmediate(() => {
          void this.bookingsService.confirmBooking(booking.id).catch((err) => {
            paymentLogger.warn(
              { err, bookingId: booking.id },
              "Fast-path async booking confirmation deferred to recovery scanner",
            );
          });
        });
      }
    } else if (currentPayment.status === PaymentStatus.FAILED || booking.status === BookingStatus.PAYMENT_FAILED) {
      emitBookingStatus({
        bookingId: booking.id,
        status: booking.status,
        paymentStatus: currentPayment.status,
      });
    } else if (booking.status === BookingStatus.BOOKING_FAILED) {
      emitBookingStatus({
        bookingId: booking.id,
        status: booking.status,
        paymentStatus: currentPayment.status,
      });
    }
    return {
      status: paymentOutcome(booking.status, currentPayment.status),
      payment: {
        id: currentPayment.id,
        status: currentPayment.status,
        gateway: currentPayment.gateway,
        amount: Number(currentPayment.amount),
        gatewayPaymentId: currentPayment.gatewayPaymentId,
      },
      booking,
    };
  }

  /**
   * Cashfree Webhook Ingestion & Processing
   * Authenticates the original body and reconciles successful attempts.
   */
  public async handleCashfreeWebhook(
    rawBody: string,
    headers: Record<string, string | string[] | undefined>,
  ) {
    const prisma = getPrismaClient();
    const cashfreeAdapter =
      PaymentOrchestrator.getInstance().getAdapter("CASHFREE");
    if (
      typeof rawBody !== "string" ||
      !cashfreeAdapter.verifyWebhookSignature(rawBody, headers)
    ) {
      throw new AuthorizationError("Invalid Cashfree webhook signature");
    }

    const event = cashfreeAdapter.parseWebhookPayload(rawBody);
    if (event.eventType === "REFUND_STATUS_WEBHOOK" && event.gatewayOrderId && event.eventId) {
      await prisma.webhookEvent.createMany({
        data: [
          {
            eventId: event.eventId,
            gateway: "CASHFREE",
            eventType: event.eventType,
            verified: true,
            payload: {
              orderId: event.gatewayOrderId,
              paymentId: event.gatewayPaymentId,
              status: event.status,
              amount: event.amount,
            },
          },
        ],
        skipDuplicates: true,
      });
      const refundReceipt = await prisma.webhookEvent.findUniqueOrThrow({
        where: { eventId: event.eventId },
      });
      if (refundReceipt.processed) return { status: "OK" };
      const refundPayment = await prisma.payment.findFirst({
        where: { gateway: "CASHFREE", gatewayOrderId: event.gatewayOrderId },
      });
      if (refundPayment) {
        const { processRefund } = await import("../../jobs");
        const pendingRefunds = await prisma.refund.findMany({
          where: {
            paymentId: refundPayment.id,
            destination: "ORIGINAL_PAYMENT_METHOD",
            status: { in: ["PENDING", "PROCESSING", "FAILED"] },
          },
          select: { id: true },
        });
        for (const r of pendingRefunds) {
          await processRefund({ refundId: r.id }).catch(() => {});
        }
      }
      await prisma.webhookEvent.update({
        where: { id: refundReceipt.id },
        data: { processed: true, processedAt: new Date() },
      });
      return { status: "OK" };
    }
    if (!event.gatewayOrderId || event.status !== "SUCCESS") {
      return { status: "IGNORED" };
    }
    const {eventId} = event;
    await prisma.webhookEvent.createMany({
      data: [
        {
          eventId,
          gateway: "CASHFREE",
          eventType: event.eventType,
          verified: true,
          payload: {
            orderId: event.gatewayOrderId,
            paymentId: event.gatewayPaymentId,
            status: event.status,
          },
        },
      ],
      skipDuplicates: true,
    });
    const receipt = await prisma.webhookEvent.findUniqueOrThrow({
      where: { eventId },
    });
    const stored = receipt.payload as { orderId?: string; paymentId?: string };
    if (stored?.orderId !== event.gatewayOrderId || stored.paymentId !== event.gatewayPaymentId)
      throw new ValidationError("Webhook receipt does not match the original order");
    if (receipt.processed) return { status: "OK" };

    const payment = await prisma.payment.findFirst({
      where: { gateway: "CASHFREE", gatewayOrderId: event.gatewayOrderId },
    });

    if (payment) {
      if (
        Math.round(Number(payment.amount) * 100) !==
          Math.round(Number(event.amount ?? 0) * 100) ||
        !event.gatewayPaymentId
      )
        throw new ValidationError("Webhook amount or payment identifier mismatch");
      const result = await this.verifyPayment(
        {
          bookingId: payment.bookingId,
          merchantTxnId: payment.merchantTxnId,
          gatewayPaymentId: event.gatewayPaymentId,
        },
        undefined,
        true,
        { source: "webhook" },
      );
      if (!settledPaymentStatuses.includes(result.payment.status))
        throw new Error("Captured payment reconciliation is pending");
      if (result.payment.gatewayPaymentId !== event.gatewayPaymentId)
        throw new ValidationError("Webhook does not match the settled payment");
      // Client verification may already have captured this order before delivery.
      if (!payment.webhookVerified)
        await prisma.payment.updateMany({
          where: { id: payment.id, gatewayPaymentId: event.gatewayPaymentId, webhookVerified: false },
          data: { webhookVerified: true },
        });
    } else {
      const topup = await prisma.walletTopup.findFirst({
        where: { gateway: "CASHFREE", gatewayOrderId: event.gatewayOrderId },
      });
      if (topup) {
        if (!event.gatewayPaymentId)
          throw new Error("Topup payment identification pending");
        await AgentsService.getInstance().confirmTopup(
          topup.merchantTxnId,
          event.gatewayPaymentId,
          topup.agentId, "webhook",
        );
      } else {
        if (event.merchantTxnId.startsWith("WTOPUP-") && event.gatewayPaymentId) {
          const { UsersService } = await import("../users/users.service");
          await UsersService.getInstance().settleWalletTopup(event.merchantTxnId, event.gatewayPaymentId);
        } else {
          throw new Error("Cashfree order is not recorded locally");
        }
      }
    }

    await prisma.webhookEvent.update({
      where: { id: receipt.id },
      data: { processed: true, processedAt: new Date() },
    });
    return { status: "OK" };
  }

  /**
   * B2B Agent Wallet Debit Payment
   * Deducts net fare (grossFare - commissionAmt) from agent wallet with optimistic concurrency,
   * posts balanced double-entry ledger entries, and confirms booking.
   */
  public async payWithWallet(
    bookingId: string,
    agentId: string,
    userId?: string,
  ) {
    const prisma = getPrismaClient();

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        commissionSnapshot: true,
      },
    });

    if (!booking) {
      throw new NotFoundError("Booking not found");
    }

    if (booking.agentId !== agentId) {
      throw new AuthorizationError(
        "Booking does not belong to this agent organization",
      );
    }

    if (booking.status === BookingStatus.CONFIRMED) {
      return {
        success: true,
        booking,
        message: "Booking is already confirmed",
      };
    }

    if (booking.status !== BookingStatus.HELD) {
      throw new ValidationError(
        `Cannot pay for booking in status ${booking.status}`,
      );
    }

    // Verify hold validity if hold exists
    const latestHold = await prisma.seatHold.findFirst({
      where: { bookingId: booking.id },
      orderBy: { createdAt: "desc" },
    });
    if (
      !latestHold ||
      latestHold.status !== HoldStatus.ACTIVE ||
      latestHold.expiresAt.getTime() <= Date.now()
    ) {
      throw new ValidationError(
        "Seat hold has expired. Please reselect your seats.",
      );
    }

    // Fetch and validate agent wallet
    const wallet = await prisma.agentWallet.findUnique({
      where: { agentId },
    });

    if (!wallet) {
      throw new NotFoundError("Agent wallet not found");
    }

    if (wallet.isFrozen) {
      throw new AuthorizationError(
        `Agent wallet is frozen: ${wallet.frozenReason || "Contact platform administration"}`,
      );
    }

    const grossFare = Number(booking.totalFare);
    const commissionAmt = booking.commissionSnapshot
      ? Number(booking.commissionSnapshot.commissionAmt)
      : 0;
    const netFare = Math.max(0, grossFare - commissionAmt);

    const cashBal = Number(wallet.cashBalance);
    const creditLimit = Number(wallet.creditLimit);
    const creditUsed = Number(wallet.creditUsed);
    const availableCredit = Math.max(0, creditLimit - creditUsed);
    const totalAvailable = cashBal + availableCredit;

    if (totalAvailable < netFare) {
      throw new ValidationError(
        `Insufficient funds. Required: ₹${netFare.toFixed(2)}, Available: ₹${totalAvailable.toFixed(2)} (Cash: ₹${cashBal.toFixed(2)}, Credit: ₹${availableCredit.toFixed(2)})`,
      );
    }

    // Execute atomic wallet debit + double-entry ledger posting + payment creation
    const txResult = await prisma.$transaction(async (tx) => {
      const claim = await tx.booking.updateMany({
        where: { id: booking.id, status: BookingStatus.HELD },
        data: {
          status: BookingStatus.PAYMENT_SUCCESS,
          version: { increment: 1 },
        },
      });
      if (!claim.count)
        throw new ConflictError("Booking has already been claimed for payment");
      let newCash = cashBal;
      let newCreditUsed = creditUsed;
      if (cashBal >= netFare) {
        newCash = cashBal - netFare;
      } else {
        const shortfall = netFare - cashBal;
        newCash = 0;
        newCreditUsed = creditUsed + shortfall;
      }

      // Optimistic locking update
      const updateResult = await tx.agentWallet.updateMany({
        where: { id: wallet.id, version: wallet.version, isFrozen: false },
        data: {
          cashBalance: newCash,
          creditUsed: newCreditUsed,
          totalSpent: { increment: netFare },
          totalCommission: { increment: commissionAmt },
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new ConflictError(
          "Concurrent wallet modification detected. Please try again.",
        );
      }

      // Post double-entry balanced ledger batch
      const idempotencyPrefix = `BOOKING-${booking.id}`;
      const ledgerLines = buildBookingPaymentLines({
        bookingId: booking.id,
        agentId,
        netFare,
        commissionAmt,
        grossFare,
        idempotencyPrefix,
      });

      const ledgerData = buildLedgerPostingData({
        agentId,
        bookingId: booking.id,
        referenceId: booking.bookingNumber,
        createdBy: userId || "AGENT",
        lines: ledgerLines,
      });

      await tx.ledgerEntry.createMany({
        data: ledgerData,
        skipDuplicates: true,
      });

      // Create Payment record
      const merchantTxnId = `WALLET-${booking.bookingNumber}-${Date.now()}`;
      const payment = await tx.payment.create({
        data: {
          bookingId: booking.id,
          userId: userId ?? booking.userId ?? null,
          merchantTxnId,
          amount: netFare,
          status: PaymentStatus.SUCCESS,
          gateway: "WALLET",
          paymentMethod: "WALLET",
          metadata: {
            cashDebited: cashBal - newCash,
            creditDebited: newCreditUsed - creditUsed,
          },
        },
      });

      await tx.booking.update({ where: { id: booking.id }, data: { paidPaymentId: payment.id } });

      return { payment, netFare, commissionAmt };
    });

    paymentLogger.info(
      { bookingId: booking.id, agentId, netFare: txResult.netFare },
      "Agent wallet debited and ledger posted — confirming booking",
    );

    // Confirm booking with upstream provider
    const confirmedBooking = await this.bookingsService.confirmBooking(
      booking.id,
    );

    return {
      success: true,
      booking: confirmedBooking,
      payment: txResult.payment,
      netFarePaid: txResult.netFare,
      commissionEarned: txResult.commissionAmt,
    };
  }

  public async generateCheckoutHtml(merchantTxnId: string, nonce: string): Promise<string> {
    const payment = await getPrismaClient().payment.findUnique({
      where: { merchantTxnId },
      include: { booking: { select: { status: true, holds: { orderBy: { createdAt: 'desc' }, take: 1 } } } },
    });
    const hold = payment?.booking.holds[0];
    const sdk = (payment?.metadata as { sdkPayload?: {orderId?: string; paymentSessionId?: string; environment?: string} } | null)?.sdkPayload;
    if (payment?.gateway !== 'CASHFREE' || payment.status !== 'PENDING' ||
        payment.booking.status !== 'PAYMENT_PENDING' || hold?.status !== 'ACTIVE' ||
        hold.expiresAt.getTime() <= Date.now() ||
        !sdk?.paymentSessionId) throw new NotFoundError('Checkout is unavailable');
    const environment = env.CASHFREE_URL === "https://api.cashfree.com" ? "production" : "sandbox";
    if (sdk.environment !== environment || payment.gatewayOrderId !== merchantTxnId ||
        sdk.orderId !== merchantTxnId)
      throw new NotFoundError("Checkout is unavailable");
    const payload = JSON.stringify({
      environment,
      paymentSessionId: sdk.paymentSessionId,
      bookingId: payment.bookingId,
      merchantTxnId,
      returnUrl: env.CASHFREE_RETURN_URL || "",
    }).replace(/</g, '\\u003c');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>AiBus checkout</title>
<style>
body{font:16px/1.5 system-ui,-apple-system,sans-serif;margin:0;background:#f6f7fb;color:#20283e}
main{max-width:26rem;margin:10vh auto;padding:24px;background:#fff;border-radius:20px;box-shadow:0 12px 32px rgba(20,24,40,.08)}
h1{font-size:1.35rem;margin:.5rem 0}button{border:0;border-radius:14px;color:#fff;background:#d63941;
font:inherit;font-weight:700;min-height:50px;width:100%;cursor:pointer}button:disabled{opacity:.65;cursor:not-allowed}
.status{color:#4b5563;font-size:.95rem}.err{color:#b91c1c;font-weight:600}
.alt{display:inline-block;margin-top:12px;color:#3b49df;font-weight:600;text-decoration:none}
</style></head>
<body><main><strong>AiBus</strong><h1>Pay ₹${Number(payment.amount).toFixed(2)} with Cashfree</h1>
<p id="status" class="status" role="status">Loading Cashfree secure checkout…</p>
<button id="pay" disabled>Continue to Cashfree</button>
<p class="status">After payment, you will be redirected back to AiBus. If debited, check booking status before trying again.</p>
<a id="fallback-link" class="alt" hidden>Check booking status</a></main>
<script nonce="${nonce}">
const session = ${payload};
const statusEl = document.getElementById('status');
const button = document.getElementById('pay');
const fallbackLink = document.getElementById('fallback-link');
let cfInstance = null;
let launching = false;
if (session.returnUrl) {
  fallbackLink.href = session.returnUrl.replace('{order_id}', encodeURIComponent(session.merchantTxnId));
  fallbackLink.hidden = false;
}
function getCashfreeInstance() {
  if (cfInstance) return cfInstance;
  if (typeof window.Cashfree !== 'function') {
    throw new Error('Cashfree SDK did not initialize.');
  }
  cfInstance = window.Cashfree({ mode: session.environment });
  return cfInstance;
}
async function launchCheckout(isAuto) {
  if (launching) return;
  launching = true;
  button.disabled = true;
  statusEl.className = 'status';
  statusEl.textContent = 'Opening Cashfree secure payment page…';
  try {
    const cf = getCashfreeInstance();
    const isMobileWebView =
      typeof window.Android !== 'undefined' ||
      /Android|wv/i.test(navigator.userAgent || '') ||
      window.innerWidth < 768;
    const target = isMobileWebView ? '_self' : '_modal';
    const result = await cf.checkout({
      paymentSessionId: session.paymentSessionId,
      redirectTarget: target,
    });
    if (result && result.redirect) {
      statusEl.textContent = 'Redirecting to Cashfree…';
      return;
    }
    if (result && result.paymentDetails) {
      statusEl.textContent = 'Payment finished. Verifying status…';
      if (fallbackLink.href) window.location.assign(fallbackLink.href);
      return;
    }
    if (result && result.error) {
      const msg = result.error.message || 'Cashfree checkout closed before payment completed.';
      if (target === '_modal' && result.error.type === 'atom_load_error') {
        const retry = await cf.checkout({
          paymentSessionId: session.paymentSessionId,
          redirectTarget: '_self',
        });
        if (retry && retry.redirect) return;
      }
      statusEl.className = 'status err';
      statusEl.textContent = msg;
    } else if (!isAuto) {
      statusEl.textContent = 'Checkout closed. Tap Continue to Cashfree to retry.';
    }
  } catch (err) {
    statusEl.className = 'status err';
    statusEl.textContent = (err && err.message) ? err.message : 'Could not open checkout. Check your connection and tap Continue to Cashfree.';
  } finally {
    launching = false;
    button.disabled = false;
  }
}
button.onclick = () => launchCheckout(false);
const script = document.createElement('script');
script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
script.onload = () => {
  button.disabled = false;
  statusEl.textContent = 'Tap Continue to Cashfree or wait a moment…';
  setTimeout(() => {
    try { getCashfreeInstance(); } catch {}
    launchCheckout(true);
  }, 180);
};
script.onerror = () => {
  statusEl.className = 'status err';
  statusEl.textContent = 'Could not load Cashfree. Check your network and tap Retry.';
  button.textContent = 'Retry Cashfree';
  button.disabled = false;
  button.onclick = () => location.reload();
};
document.head.appendChild(script);
</script></body></html>`;
  }
}
