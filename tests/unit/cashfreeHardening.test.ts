import express from "express";
import request from "supertest";
import { beforeAll, describe, expect, it, vi } from "vitest";

let CashfreeAdapter: typeof import("../../src/infrastructure/payments/adapters/CashfreeAdapter").CashfreeAdapter;
let resolveCashfreeOrderPaymentMethods: typeof import("../../src/infrastructure/payments/adapters/CashfreeAdapter").resolveCashfreeOrderPaymentMethods;
let PaymentsController: typeof import("../../src/modules/payments/payments.controller").PaymentsController;
let paymentsRouter: typeof import("../../src/modules/payments/payments.routes").default;
let getPrismaClient: typeof import("../../src/infrastructure/database").getPrismaClient;

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/aibus_test");
  vi.stubEnv("JWT_ACCESS_SECRET", "a".repeat(32));
  vi.stubEnv("JWT_REFRESH_SECRET", "b".repeat(32));
  vi.stubEnv("GDS_CLIENT_ID", "1");
  vi.stubEnv("GDS_CLIENT_SECRET", "unused-by-these-tests");
  vi.stubEnv("CASHFREE_CLIENT_ID", "test-client-id");
  vi.stubEnv("CASHFREE_CLIENT_SECRET", "test-client-secret");
  vi.stubEnv("CASHFREE_URL", "https://sandbox.cashfree.com");
  vi.stubEnv("CASHFREE_RETURN_URL", "http://localhost:3000/payment/complete?order_id={order_id}");

  ({ CashfreeAdapter, resolveCashfreeOrderPaymentMethods } = await import(
    "../../src/infrastructure/payments/adapters/CashfreeAdapter"
  ));
  ({ PaymentsController } = await import("../../src/modules/payments/payments.controller"));
  ({ default: paymentsRouter } = await import("../../src/modules/payments/payments.routes"));
  ({ getPrismaClient } = await import("../../src/infrastructure/database"));
});

describe("Cashfree checkout and adapter hardening", () => {
  it("appends kind=wallet on wallet top-up return_url while keeping literal {order_id}", async () => {
    const adapter = new CashfreeAdapter();
    const mockRequest = vi.fn().mockResolvedValueOnce({
      data: {
        order_id: "topup_order_1",
        order_currency: "INR",
        order_status: "ACTIVE",
        order_amount: 500,
        payment_session_id: "session_wallet_1",
        customer_details: { customer_id: "user_1" },
      },
    });
    Object.assign(adapter, { client: { request: mockRequest } });

    await adapter.createPaymentIntent({
      bookingId: "user_1",
      merchantTxnId: "topup_order_1",
      amount: 500,
      currency: "INR",
      customerPhone: "9876543210",
      customerEmail: "alice@example.com",
      customerName: "Alice",
      isTopup: true,
    });

    const sentBody = mockRequest.mock.calls[0]?.[0]?.data;
    expect(sentBody.order_meta.return_url).toBe(
      "http://localhost:3000/payment/complete?order_id={order_id}&kind=wallet",
    );
    expect(sentBody.customer_details).toEqual({
      customer_id: "user_1",
      customer_phone: "9876543210",
      customer_email: "alice@example.com",
      customer_name: "Alice",
    });
  });

  it("drops synthetic mobile placeholder emails and rejects untrusted return URLs", async () => {
    const adapter = new CashfreeAdapter();
    const mockRequest = vi.fn().mockResolvedValueOnce({
      data: {
        order_id: "book_order_1",
        order_currency: "INR",
        order_status: "ACTIVE",
        order_amount: 750,
        payment_session_id: "session_book_1",
        customer_details: { customer_id: "booking_1" },
      },
    });
    Object.assign(adapter, { client: { request: mockRequest } });

    await adapter.createPaymentIntent({
      bookingId: "booking_1",
      merchantTxnId: "book_order_1",
      amount: 750,
      currency: "INR",
      customerPhone: "+91 9876543210",
      customerEmail: "9876543210@mobile.aibus.app",
      redirectUrl: "https://evil.example.com/phish",
    });

    const sentBody = mockRequest.mock.calls[0]?.[0]?.data;
    expect(sentBody.customer_details.customer_email).toBeUndefined();
    expect(sentBody.order_meta.return_url).toBe(
      "http://localhost:3000/payment/complete?order_id={order_id}",
    );
  });

  it("parses REFUND_STATUS_WEBHOOK payloads safely", () => {
    const adapter = new CashfreeAdapter();
    const raw = JSON.stringify({
      type: "REFUND_STATUS_WEBHOOK",
      data: {
        refund: {
          order_id: "ord_ref_1",
          refund_id: "rf_1",
          cf_refund_id: "987654321",
          refund_status: "SUCCESS",
          refund_amount: 250,
          refund_currency: "INR",
        },
      },
    });
    expect(adapter.parseWebhookPayload(raw)).toMatchObject({
      gateway: "CASHFREE",
      merchantTxnId: "ord_ref_1",
      gatewayOrderId: "ord_ref_1",
      eventId: "cashfree-refund-987654321-SUCCESS",
      gatewayRefundId: "987654321",
      status: "SUCCESS",
      amount: 250,
    });
  });

  it("serves hosted checkout HTML with Cashfree-compatible CSP and safe _self fallback", async () => {
    const prisma = getPrismaClient();
    const session = vi.spyOn(CashfreeAdapter.prototype, "resumeSession").mockResolvedValue({
      orderId: "ord_host_1", paymentSessionId: "fresh_session", environment: "sandbox",
    });
    const current = vi.spyOn(prisma.payment, "findFirst").mockResolvedValue({ id: "pay-1" } as never);
    const spy = vi.spyOn(prisma.payment, "findUnique").mockResolvedValueOnce({
      id: "pay-1",
      bookingId: "book-1",
      merchantTxnId: "ord_host_1",
      gatewayOrderId: "ord_host_1",
      gateway: "CASHFREE",
      status: "PENDING",
      amount: 600,
      metadata: {
        sdkPayload: {
          orderId: "ord_host_1",
          paymentSessionId: "session_live_safe_1",
          environment: "sandbox",
        },
      },
      booking: {
        status: "PAYMENT_PENDING",
        holds: [{ status: "ACTIVE", expiresAt: new Date(Date.now() + 180_000) }],
      },
    } as never);

    try {
      const app = express();
      app.get("/checkout/:merchantTxnId", new PaymentsController().renderCheckoutPage);
      const res = await request(app).get("/checkout/ord_host_1");
      expect(res.status).toBe(200);
      const csp = res.headers["content-security-policy"];
      expect(csp).toContain("https://*.cashfree.com");
      expect(csp).toContain("img-src");
      expect(csp).toContain("font-src");
      expect(csp).toContain("form-action 'self' https:");
      expect(res.text).toContain("fresh_session");
      expect(res.text).not.toContain("session_live_safe_1");
      expect(res.text).toContain("Continue to Cashfree");
      expect(res.text).toContain("atom_load_error");
      expect(res.text).toContain("redirectTarget: '_self'");
      expect(res.text).toContain("https://sdk.cashfree.com/js/v3/cashfree.js");
    } finally {
      spy.mockRestore();
      session.mockRestore();
      current.mockRestore();
    }
  });

  it("isolates authRateLimiter buckets per phone behind shared proxy IPs", async () => {
    const { authRateLimiter } = await import("../../src/app/middleware/rateLimiter");
    const { errorHandler } = await import("../../src/app/middleware/errorHandler");
    const app = express();
    app.use(express.json());
    app.post("/otp", authRateLimiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });
    app.use(errorHandler);

    for (let i = 0; i < 10; i++) {
      const r = await request(app).post("/otp").send({ phone: "9999888877" });
      expect(r.status).toBe(200);
    }
    const blockedSamePhone = await request(app).post("/otp").send({ phone: "9999888877" });
    expect(blockedSamePhone.status).toBe(429);

    const allowedDifferentPhone = await request(app).post("/otp").send({ phone: "9999888866" });
    expect(allowedDifferentPhone.status).toBe(200);
  });

  it("maps order_meta.payment_methods accurately without suppressing ALL/default options", () => {
    expect(resolveCashfreeOrderPaymentMethods(undefined)).toBeUndefined();
    expect(resolveCashfreeOrderPaymentMethods("ALL")).toBeUndefined();
    expect(resolveCashfreeOrderPaymentMethods("UPI")).toBe("upi");
    expect(resolveCashfreeOrderPaymentMethods("CARD")).toBe("cc,dc,ccc,ppc");
    expect(resolveCashfreeOrderPaymentMethods("NETBANKING")).toBe("nb");
    expect(resolveCashfreeOrderPaymentMethods("WALLET")).toBe("app");
    expect(resolveCashfreeOrderPaymentMethods("PAY_LATER")).toBe("paylater");
    expect(resolveCashfreeOrderPaymentMethods("EMI")).toBe("emi");
  });

  it("uses only eligible payment methods from the merchant API", async () => {
    const adapter = new CashfreeAdapter();
    const methods = (entity_value: string, eligibility: boolean) => ({
      entity_value, eligibility, entity_type: "payment_methods",
      entity_details: { payment_method_details: [
        { code: 3003, nick: "hdfc", display: "HDFC Bank", eligibility: true },
        { code: 3004, nick: "disabled", display: "Disabled", eligibility: false },
      ] },
    });
    const requestApi = vi.fn().mockResolvedValue({ data: [
      methods("netbanking", true), methods("wallet", false), methods("sbc_upi", true),
    ] });
    Object.assign(adapter, { client: { request: requestApi } });
    const options = await adapter.getPaymentOptions({ amount: 1250 });
    expect(requestApi).toHaveBeenCalledWith(expect.objectContaining({
      url: "/eligibility/payment_methods", data: { queries: { amount: 1250 } },
    }));
    expect(options.source).toBe("cashfree_eligibility");
    expect(options.enabledModes).toEqual(["NETBANKING"]);
    expect(options.netbanking.map(b => b.code)).toEqual(["3003"]);
    expect(options.wallets).toEqual([]);
    const app = express();
    app.use("/payments", paymentsRouter);
    const { errorHandler } = await import("../../src/app/middleware/errorHandler");
    app.use(errorHandler);
    expect((await request(app).get("/payments/options?amount=-5")).status).toBe(400);
  });
});

describe("mobile payment delivery", () => {
  it("never starts another refund when a signed status refers to an unknown refund", async () => {
    const { PaymentsService } = await import("../../src/modules/payments/payments.service");
    const db = getPrismaClient();
    const receipt = vi.spyOn(db.webhookEvent, "findUniqueOrThrow").mockResolvedValue({
      gateway: "CASHFREE", eventType: "REFUND_STATUS_WEBHOOK", verified: true, processed: false,
      payload: { orderId: "order", paymentId: "123", gatewayRefundId: "456", amount: 11, status: "SUCCESS" },
    } as never);
    const lookup = vi.spyOn(db.refund, "findFirst").mockResolvedValue(null);
    const provider = vi.spyOn(CashfreeAdapter.prototype, "processRefund");
    try {
      await expect(PaymentsService.getInstance().processCashfreeReceipt("receipt"))
        .rejects.toThrow("not recorded locally");
      expect(lookup.mock.calls[0][0]?.where).toEqual({
        gatewayRefundId: "456", amount: 11, destination: "ORIGINAL_PAYMENT_METHOD",
        payment: { gateway: "CASHFREE", gatewayOrderId: "order", gatewayPaymentId: "123" },
      });
      expect(provider).not.toHaveBeenCalled();
    } finally {
      for (const spy of [receipt, lookup, provider]) spy.mockRestore();
    }
  });

  it("can replay a stored success after restart and only completes it after matching capture", async () => {
    const { PaymentsService } = await import("../../src/modules/payments/payments.service");
    const service = PaymentsService.getInstance();
    const db = getPrismaClient();
    const receipt = vi.spyOn(db.webhookEvent, "findUniqueOrThrow").mockResolvedValue({
      id: "receipt", gateway: "CASHFREE", eventType: "PAYMENT_SUCCESS_WEBHOOK",
      verified: true, processed: false, payload: { orderId: "order", paymentId: "123", amount: 11 },
    } as never);
    const payment = vi.spyOn(db.payment, "findFirst").mockResolvedValue({
      id: "local", merchantTxnId: "order", bookingId: "booking", amount: 11, webhookVerified: false,
    } as never);
    const verify = vi.spyOn(service, "verifyPayment")
      .mockResolvedValueOnce({ payment: { status: "PENDING" } } as never)
      .mockResolvedValueOnce({ payment: { status: "SUCCESS", gatewayPaymentId: "456" } } as never)
      .mockResolvedValueOnce({ payment: { status: "SUCCESS", gatewayPaymentId: "123" } } as never);
    const mark = vi.spyOn(db.payment, "updateMany").mockResolvedValue({ count: 1 });
    const done = vi.spyOn(db.webhookEvent, "update").mockResolvedValue({} as never);
    try {
      await expect(service.processCashfreeReceipt("receipt")).rejects.toThrow("pending");
      await expect(service.processCashfreeReceipt("receipt")).rejects.toThrow("does not match");
      expect(mark).not.toHaveBeenCalled();
      expect(done).not.toHaveBeenCalled();
      await service.processCashfreeReceipt("receipt");
      expect(verify).toHaveBeenLastCalledWith(
        { bookingId: "booking", merchantTxnId: "order", gatewayPaymentId: "123" },
        undefined, true, { source: "webhook" },
      );
      expect(mark).toHaveBeenCalledWith({
        where: { id: "local", gatewayPaymentId: "123", webhookVerified: false },
        data: { webhookVerified: true },
      });
      expect(done).toHaveBeenCalledWith({
        where: { id: "receipt" }, data: { processed: true, processedAt: expect.any(Date) },
      });
    } finally {
      for (const spy of [receipt, payment, verify, mark, done]) spy.mockRestore();
    }
  });

  it.each(["intent", "resume", "verify"])("rejects mixed environments before %s", async route => {
    const app = express();
    app.use("/payments", paymentsRouter);
    const { errorHandler } = await import("../../src/app/middleware/errorHandler");
    app.use(errorHandler);
    const res = await request(app).post("/payments/" + route).set("X-Cashfree-Environment", "production");
    expect(res.status).toBe(409);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("rechecks checkout on replay without caching a payment token", async () => {
    const { idempotencyMiddleware } = await import("../../src/app/middleware/idempotency");
    const db = getPrismaClient();
    const records = db.idempotencyRecord;
    const find = vi.spyOn(records, "findUnique").mockResolvedValue({
      id: "existing", status: "RESOLVED", expiresAt: new Date(Date.now() + 60_000),
      requestHash: (await import("node:crypto")).createHash("sha256").update("POST:/checkout:{}").digest("hex"),
      responseCode: 200, responseBody: { token: "stale" },
    } as never);
    const update = vi.spyOn(records, "updateMany").mockResolvedValue({ count: 1 });
    try {
      const app = express();
      app.use(express.json());
      app.post("/checkout", idempotencyMiddleware(24, { replayBody: false }), (_req, res) => {
        res.json({ token: "fresh" });
      });
      const response = await request(app).post("/checkout").set("Idempotency-Key", "retry-order").send({});
      expect(response.body).toEqual({ token: "fresh" });
      expect(update.mock.calls.at(-1)?.[0].data).toMatchObject({ responseBody: null, status: "RESOLVED" });
    } finally {
      update.mockRestore();
      find.mockRestore();
    }
  });
});
