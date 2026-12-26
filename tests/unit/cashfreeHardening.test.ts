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
      status: "SUCCESS",
      amount: 250,
    });
  });

  it("serves hosted checkout HTML with Cashfree-compatible CSP and safe _self fallback", async () => {
    const prisma = getPrismaClient();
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
      expect(res.text).toContain("Continue to Cashfree");
      expect(res.text).toContain("atom_load_error");
      expect(res.text).toContain("redirectTarget: '_self'");
      expect(res.text).toContain("https://sdk.cashfree.com/js/v3/cashfree.js");
    } finally {
      spy.mockRestore();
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

  it("normalizes Cashfree session config, eligibility API, and catalog options across all channels", async () => {
    const axiosMod = await import("axios");
    const axiosGetSpy = vi.spyOn(axiosMod.default, "get").mockResolvedValueOnce({
      data: {
        paymentModes: {
          CARD: [{ code: 1001, nick: "card", display: "Credit / Debit Card", paymentGroup: "card" }],
          UPI: [{ code: 2001, nick: "gpay", display: "Google Pay", paymentGroup: "upi" }],
          NB: [
            { code: 3003, nick: "HDFCR", display: "HDFC Bank", paymentGroup: "net_banking" },
            { code: 3022, nick: "ICICR", display: "ICICI Bank", paymentGroup: "net_banking" },
          ],
          WALLET: [{ code: 4001, nick: "phonepe", display: "PhonePe Wallet", paymentGroup: "wallet" }],
          PAY_LATER: [{ code: 5001, nick: "lazypay", display: "LazyPay", paymentGroup: "pay_later" }],
          EMI: [{ code: 6001, nick: "hdfc_emi", display: "HDFC EMI", paymentGroup: "emi" }],
        },
      },
    } as never);

    const adapter = new CashfreeAdapter();
    const mockRequest = vi.fn().mockResolvedValueOnce({
      data: [
        { payment_method_type: "upi" },
        { payment_method_type: "netbanking" },
      ],
    });
    Object.assign(adapter, { client: { request: mockRequest } });

    try {
      const options = await adapter.getPaymentOptions({
        amount: 1250,
        paymentSessionId: "session_test_123456",
        customerPhone: "9876543210",
      });
      expect(options.source).toBe("cashfree_hybrid");
      expect(options.environment).toBe("sandbox");
      expect(options.enabledModes).toEqual(
        expect.arrayContaining(["UPI", "CARD", "NETBANKING", "WALLET", "PAY_LATER", "EMI"]),
      );
      expect(options.netbanking.map((b) => `${b.code}:${b.displayName}`)).toEqual([
        "3003:HDFC Bank",
        "3022:ICICI Bank",
      ]);
      expect(options.wallets[0]?.nick).toBe("phonepe");
      expect(options.payLater[0]?.nick).toBe("lazypay");
      expect(options.emi[0]?.code).toBe("6001");

      const app = express();
      app.use("/payments", paymentsRouter);
      const { errorHandler } = await import("../../src/app/middleware/errorHandler");
      app.use(errorHandler);
      const invalidRes = await request(app).get("/payments/options?amount=-5");
      expect(invalidRes.status).toBe(400);
    } finally {
      axiosGetSpy.mockRestore();
    }
  });
});
