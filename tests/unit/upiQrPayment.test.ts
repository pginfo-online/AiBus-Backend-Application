import express from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const envOverrides = vi.hoisted(() => ({
  CASHFREE_URL: "https://sandbox.cashfree.com" as const,
  CASHFREE_API_VERSION: "2025-01-01" as const,
  CASHFREE_CLIENT_ID: "cf_test_id",
  CASHFREE_CLIENT_SECRET: "cf_test_secret",
  CASHFREE_NOTIFY_URL: "",
  CASHFREE_RETURN_URL: "https://aibus.example/payment/complete?order_id={order_id}",
  CASHFREE_TERMINAL_ID: undefined as number | undefined,
  CASHFREE_TERMINAL_PHONE: undefined as string | undefined,
  PAYMENT_HOLD_CUTOFF_SECONDS: 90,
}));

const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn(), updateMany: vi.fn() },
  seatHold: { findFirst: vi.fn() },
  payment: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  customerTopup: { findUnique: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
}));

vi.mock("../../src/config/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/config/env")>();
  Object.assign(actual.env, envOverrides);
  return {
    ...actual,
    env: Object.assign(actual.env, envOverrides),
  };
});
vi.mock("../../src/infrastructure/database", () => ({
  getPrismaClient: () => db,
}));
vi.mock("../../src/infrastructure/redis", () => ({
  acquireLock: vi.fn(async () => true),
  releaseLock: vi.fn(async () => true),
  getRedisClient: vi.fn(() => null),
}));
vi.mock("../../src/infrastructure/queues", () => ({ addJob: vi.fn() }));
vi.mock("../../src/modules/bookings/bookings.service", () => ({
  BookingsService: { getInstance: () => ({}) },
}));

let CashfreeAdapter: typeof import("../../src/infrastructure/payments/adapters/CashfreeAdapter").CashfreeAdapter;
let PaymentsService: typeof import("../../src/modules/payments/payments.service").PaymentsService;
let paymentsRouter: typeof import("../../src/modules/payments/payments.routes").default;
let errorHandler: typeof import("../../src/app/middleware/errorHandler").errorHandler;

beforeAll(async () => {
  ({ CashfreeAdapter } = await import("../../src/infrastructure/payments/adapters/CashfreeAdapter"));
  ({ PaymentsService } = await import("../../src/modules/payments/payments.service"));
  ({ default: paymentsRouter } = await import("../../src/modules/payments/payments.routes"));
  ({ errorHandler } = await import("../../src/app/middleware/errorHandler"));
});

beforeEach(async () => {
  vi.clearAllMocks();
  const { env } = await import("../../src/config/env");
  env.CASHFREE_TERMINAL_ID = undefined;
  env.CASHFREE_TERMINAL_PHONE = undefined;
});

describe("CashfreeAdapter UPI QR integration", () => {
  it("generates a PG dynamic UPI QR code via /orders/sessions and normalizes image data URI", async () => {
    const adapter = new CashfreeAdapter();
    const requestApi = vi.fn(async (req: { url: string; method: string; data?: unknown; headers?: Record<string, string> }) => {
      if (req.url === "/orders/ord_1" && req.method === "GET") {
        return {
          data: {
            cf_order_id: "9876543",
            order_id: "ord_1",
            order_amount: 550,
            order_currency: "INR",
            order_status: "ACTIVE",
            payment_session_id: "session_live_123",
            customer_details: { customer_id: "booking-uuid-1" },
          },
        };
      }
      if (req.url === "/orders/sessions" && req.method === "POST") {
        return {
          data: {
            cf_payment_id: "44556677",
            channel: "qrcode",
            payment_method: "upi",
            payment_amount: 550,
            data: {
              url: null,
              payload: {
                qrcode: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
              },
            },
          },
        };
      }
      throw new Error(`Unexpected call: ${req.method} ${req.url}`);
    });
    Object.assign(adapter, { client: { request: requestApi } });

    const qr = await adapter.createOrderQrCode({
      orderId: "ord_1",
      expectedCustomerId: "booking-uuid-1",
      expectedAmount: 550,
      clientDevice: "mobile",
      clientOs: "Android",
      clientBrowser: "Chrome",
    });

    expect(qr.channel).toBe("qrcode");
    expect(qr.cfPaymentId).toBe("44556677");
    expect(qr.qrCode.startsWith("data:image/png;base64,iVBORw0")).toBe(true);
    expect(requestApi).toHaveBeenLastCalledWith(
      expect.objectContaining({
        url: "/orders/sessions",
        method: "POST",
        data: {
          payment_session_id: "session_live_123",
          payment_method: { upi: { channel: "qrcode" } },
        },
        headers: expect.objectContaining({
          "x-client-device": "mobile",
          "x-client-os": "Android",
          "x-client-browser": "Chrome",
        }),
      }),
    );
  });

  it("rejects QR generation when order amount or customer binding mismatches or order is already PAID", async () => {
    const adapter = new CashfreeAdapter();
    const requestApi = vi.fn().mockResolvedValueOnce({
      data: {
        order_id: "ord_mismatch",
        order_amount: 999,
        order_currency: "INR",
        order_status: "ACTIVE",
        payment_session_id: "sess_1",
        customer_details: { customer_id: "other-booking" },
      },
    });
    Object.assign(adapter, { client: { request: requestApi } });

    await expect(
      adapter.createOrderQrCode({
        orderId: "ord_mismatch",
        expectedCustomerId: "expected-booking",
        expectedAmount: 999,
      }),
    ).rejects.toThrow("Order binding mismatch");

    requestApi.mockResolvedValueOnce({
      data: {
        order_id: "ord_paid",
        order_amount: 550,
        order_currency: "INR",
        order_status: "PAID",
        payment_session_id: "sess_2",
        customer_details: { customer_id: "booking-2" },
      },
    });

    await expect(
      adapter.createOrderQrCode({
        orderId: "ord_paid",
        expectedCustomerId: "booking-2",
        expectedAmount: 550,
      }),
    ).rejects.toThrow("Payment already captured");
  });

  it("supports Cashfree Terminal Dynamic QR and Static Counter QR APIs when terminal config is present", async () => {
    const { env } = await import("../../src/config/env");
    env.CASHFREE_TERMINAL_ID = 10421;
    const adapter = new CashfreeAdapter();
    const requestApi = vi.fn(async (req: { url: string; method: string }) => {
      if (req.url === "/orders/ord_term" && req.method === "GET") {
        return {
          data: {
            cf_order_id: "778899",
            order_id: "ord_term",
            order_amount: 700,
            order_currency: "INR",
            order_status: "ACTIVE",
            payment_session_id: "sess_term",
            customer_details: { customer_id: "booking-term" },
          },
        };
      }
      if (req.url === "/terminal/transactions" && req.method === "POST") {
        return {
          data: {
            cf_payment_id: "8899001",
            cf_order_id: "778899",
            payment_amount: 700,
            payment_method: "QR_CODE",
            payment_url: "upi://pay?pa=test@cashfree",
            qrcode: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8AARAwMDEAAABgQAQ1lA+iQAAAABJRU5ErkJggg==",
          },
        };
      }
      if (req.url === "/terminal/qrcodes" && req.method === "GET") {
        return {
          data: [
            {
              bank_name: "Yes Bank",
              qrcode: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8AARAwMDEAAABgQAQ1lA+iQAAAABJRU5ErkJggg==",
              qrcode_content: "upi://pay?pa=aibus@yesbank&pn=AiBus",
              qrcode_status: "ACTIVE",
              vpa: "aibus@yesbank",
            },
          ],
        };
      }
      throw new Error(`Unexpected call: ${req.url}`);
    });
    Object.assign(adapter, { client: { request: requestApi } });

    const dynamicTerminal = await adapter.createOrderQrCode({
      orderId: "ord_term",
      expectedCustomerId: "booking-term",
      expectedAmount: 700,
      useTerminal: true,
    });
    expect(dynamicTerminal.channel).toBe("terminal_qr");
    expect(dynamicTerminal.cfPaymentId).toBe("8899001");
    expect(dynamicTerminal.paymentUrl).toBe("upi://pay?pa=test@cashfree");

    const staticQrs = await adapter.fetchTerminalQrCodes();
    expect(staticQrs).toHaveLength(1);
    expect(staticQrs[0]).toMatchObject({
      bankName: "Yes Bank",
      qrCodeStatus: "ACTIVE",
      vpa: "aibus@yesbank",
    });
    expect(staticQrs[0].qrCode.startsWith("data:image/png;base64,")).toBe(true);
  });
});

describe("PaymentsService & routes UPI QR workflow", () => {
  const bookingId = "11111111-1111-4111-8111-111111111111";

  it("creates a booking payment intent on demand when generating QR, stores metadata, and reuses active QR", async () => {
    const service = PaymentsService.getInstance();
    db.booking.findUnique.mockResolvedValue({
      id: bookingId,
      bookingNumber: "AB-QR-101",
      userId: "user-1",
      status: "HELD",
      version: 1,
      totalFare: 640,
      walletAmount: 0,
      contactName: "Asha",
      contactEmail: "asha@example.com",
      contactPhone: "9876543210",
    });
    db.seatHold.findFirst.mockResolvedValue({
      id: "hold-1",
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 10 * 60_000),
    });
    db.booking.updateMany.mockResolvedValue({ count: 1 });
    db.payment.create.mockResolvedValue({
      id: "pay-1",
      bookingId,
      amount: 640,
      gateway: "CASHFREE",
      merchantTxnId: "ord_qr_1",
      gatewayOrderId: "ord_qr_1",
      status: "PENDING",
    });

    const intentSpy = vi.spyOn(CashfreeAdapter.prototype, "createPaymentIntent").mockResolvedValue({
      gateway: "CASHFREE",
      merchantTxnId: "ord_qr_1",
      gatewayOrderId: "ord_qr_1",
      amount: 640,
      currency: "INR",
      paymentUrl: "/api/v1/payments/checkout/ord_qr_1",
      sdkPayload: {
        orderId: "ord_qr_1",
        paymentSessionId: "sess_qr_1",
        environment: "sandbox",
      },
    });
    const qrSpy = vi.spyOn(CashfreeAdapter.prototype, "createOrderQrCode").mockResolvedValue({
      gateway: "CASHFREE",
      orderId: "ord_qr_1",
      cfPaymentId: "cf_qr_99",
      channel: "qrcode",
      qrCode: "data:image/png;base64,ABC1234567890",
    });

    try {
      db.payment.findFirst.mockResolvedValueOnce(null);
      const created = await service.createDynamicQr({ kind: "booking", bookingId }, "user-1");
      expect(created.merchantTxnId).toBe("ord_qr_1");
      expect(created.qrCode).toBe("data:image/png;base64,ABC1234567890");
      expect(db.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "pay-1" },
          data: expect.objectContaining({
            paymentMethod: "UPI_QR",
          }),
        }),
      );

      // Reopen cached QR while payment attempt is still in flight on Cashfree
      db.booking.findUnique.mockResolvedValueOnce({
        id: bookingId,
        bookingNumber: "AB-QR-101",
        userId: "user-1",
        status: "PAYMENT_PENDING",
        version: 2,
        totalFare: 640,
        walletAmount: 0,
      });
      db.payment.findFirst.mockResolvedValueOnce({
        id: "pay-1",
        bookingId,
        amount: 640,
        gateway: "CASHFREE",
        merchantTxnId: "ord_qr_1",
        gatewayOrderId: "ord_qr_1",
        status: "PENDING",
        metadata: {
          upiQr: {
            qrCode: "data:image/png;base64,ABC1234567890",
            cfPaymentId: "cf_qr_99",
            channel: "qrcode",
          },
        },
      });

      const verifySpy = vi.spyOn(CashfreeAdapter.prototype, "verifyPayment").mockResolvedValue({
        gateway: "CASHFREE",
        success: false,
        status: "PENDING",
        merchantTxnId: "ord_qr_1",
        gatewayOrderId: "ord_qr_1",
      });
      const { ConflictError } = await import("../../src/shared/errors");
      const resumeSpy = vi
        .spyOn(CashfreeAdapter.prototype, "resumeSession")
        .mockRejectedValue(new ConflictError("Payment is still being verified."));

      const reused = await service.createDynamicQr(
        { kind: "booking", bookingId, merchantTxnId: "ord_qr_1", gatewayOrderId: "ord_qr_1" },
        "user-1",
      );
      expect(reused.qrCode).toBe("data:image/png;base64,ABC1234567890");
      expect(qrSpy).toHaveBeenCalledTimes(1);

      verifySpy.mockRestore();
      resumeSpy.mockRestore();
    } finally {
      intentSpy.mockRestore();
      qrSpy.mockRestore();
    }
  });

  it("enforces authentication for wallet QR orders and serves safe unconfigured static QR response", async () => {
    const app = express();
    app.use(express.json());
    app.use("/payments", paymentsRouter);
    app.use(errorHandler);

    const staticRes = await request(app).get("/payments/qr/static");
    expect(staticRes.status).toBe(200);
    expect(staticRes.body.data).toEqual({ configured: false, qrCodes: [] });

    const unauthWalletQr = await request(app)
      .post("/payments/qr")
      .send({ kind: "wallet", merchantTxnId: "WTOPUP-123" });
    expect(unauthWalletQr.status).toBe(401);

    const invalidPayload = await request(app).post("/payments/qr").send({ kind: "booking" });
    expect(invalidPayload.status).toBe(400);
  });

  it("generates dynamic QR for authenticated wallet top-ups and enforces guest order binding", async () => {
    const service = PaymentsService.getInstance();
    db.customerTopup.findUnique.mockResolvedValue({
      merchantTxnId: "WTOPUP-999",
      userId: "user-w1",
      amount: 500,
      completedAt: null,
    });
    const qrSpy = vi.spyOn(CashfreeAdapter.prototype, "createOrderQrCode").mockResolvedValue({
      gateway: "CASHFREE",
      orderId: "WTOPUP-999",
      cfPaymentId: "cf_wallet_1",
      channel: "qrcode",
      qrCode: "data:image/png;base64,WALLETQR12345",
    });

    try {
      const walletQr = await service.createDynamicQr(
        { kind: "wallet", merchantTxnId: "WTOPUP-999" },
        "user-w1",
      );
      expect(walletQr).toMatchObject({
        kind: "wallet",
        merchantTxnId: "WTOPUP-999",
        gatewayOrderId: "WTOPUP-999",
        amount: 500,
        qrCode: "data:image/png;base64,WALLETQR12345",
      });

      // Guest booking without matching gatewayOrderId on an existing PENDING order must be rejected
      db.booking.findUnique.mockResolvedValueOnce({
        id: bookingId,
        bookingNumber: "AB-GUEST-1",
        userId: null,
        status: "PAYMENT_PENDING",
        totalFare: 500,
        walletAmount: 0,
      });
      db.seatHold.findFirst.mockResolvedValueOnce({
        id: "hold-guest",
        status: "ACTIVE",
        expiresAt: new Date(Date.now() + 10 * 60_000),
      });
      db.payment.findFirst.mockResolvedValueOnce({
        id: "pay-guest",
        bookingId,
        amount: 500,
        gateway: "CASHFREE",
        merchantTxnId: "ord_guest_1",
        gatewayOrderId: "ord_guest_1",
        status: "PENDING",
        metadata: {},
      });

      await expect(
        service.createDynamicQr(
          { kind: "booking", bookingId, gatewayOrderId: "wrong_order" },
          undefined,
        ),
      ).rejects.toThrow("Payment transaction not found");
    } finally {
      qrSpy.mockRestore();
    }
  });
});
