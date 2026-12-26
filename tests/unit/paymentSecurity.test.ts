import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

const secret = "local-webhook-regression-test-secret";
let adapter: import("../../src/infrastructure/payments/adapters/CashfreeAdapter").CashfreeAdapter;

beforeAll(async () => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("DATABASE_URL", "postgresql://localhost/aibus_test");
  vi.stubEnv("JWT_ACCESS_SECRET", "a".repeat(32));
  vi.stubEnv("JWT_REFRESH_SECRET", "b".repeat(32));
  vi.stubEnv("GDS_CLIENT_ID", "1");
  vi.stubEnv("GDS_CLIENT_SECRET", "unused-by-these-tests");
  vi.stubEnv("CASHFREE_CLIENT_ID", "test");
  vi.stubEnv("CASHFREE_CLIENT_SECRET", secret);
  vi.stubEnv("CASHFREE_URL", "https://sandbox.cashfree.com");
  const { CashfreeAdapter } =
    await import("../../src/infrastructure/payments/adapters/CashfreeAdapter");
  adapter = new CashfreeAdapter();
});

const identity = { merchantTxnId: "test_123", gatewayOrderId: "test_123" };
const order = {
  order_id: "test_123",
  order_amount: 10.01,
  order_currency: "INR",
  order_status: "PAID",
  customer_details: { customer_id: "customer" },
};
const payment = {
  order_id: "test_123",
  payment_currency: "INR",
  payment_amount: 10.01,
  payment_status: "SUCCESS",
  cf_payment_id: 12345,
  is_captured: true,
};
function mock(...responses: unknown[]) {
  const request = vi.fn();
  for (const data of responses) request.mockResolvedValueOnce({ data });
  Object.assign(adapter, { client: { request } });
  return request;
}

describe("Cashfree webhook contract", () => {
  const timestamp = "1798000000000";
  const raw = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: { payment, order },
  });
  const signature = createHmac("sha256", secret)
    .update(timestamp + raw)
    .digest("base64");
  const headers = {
    "x-webhook-timestamp": timestamp,
    "x-webhook-signature": signature,
  };
  it("requires the original bytes and timestamp", () => {
    expect(adapter.verifyWebhookSignature(raw, headers)).toBe(true);
    expect(adapter.verifyWebhookSignature(raw + " ", headers)).toBe(false);
    expect(adapter.verifyWebhookSignature(raw, {})).toBe(false);
    expect(
      adapter.verifyWebhookSignature(raw, {
        ...headers,
        "x-webhook-timestamp": "1798000000001",
      }),
    ).toBe(false);
  });
  it("preserves all digits and deduplicates numeric and string IDs across webhook versions", () => {
    const exact = "1489883769342466560";
    const numeric = raw.replace("12345", exact);
    const quoted = raw.replace("12345", JSON.stringify(exact));
    const expected = {eventId: "cashfree-success-" + exact, gatewayPaymentId: exact};
    expect(adapter.parseWebhookPayload(numeric)).toMatchObject(expected);
    expect(adapter.parseWebhookPayload(quoted)).toMatchObject(expected);
    expect(adapter.parseWebhookPayload(raw.replace("12345", "1489883769342466561")).eventId)
      .not.toBe(expected.eventId);
  });

  it("only exempts valid, signed deliveries from client rate limiting", async () => {
    const { signedCashfreeDelivery } = await import("../../src/app/middleware/rateLimiter");
    const path = "/v1/payments/webhook/cashfree";
    expect(signedCashfreeDelivery("POST", path, raw, headers)).toBe(true);
    expect(signedCashfreeDelivery("POST", path + "/", raw, headers)).toBe(true);
    expect(signedCashfreeDelivery("POST", path, raw + " ", headers)).toBe(false);
    expect(signedCashfreeDelivery("POST", "/v1/payments/verify", raw, headers)).toBe(false);
    expect(signedCashfreeDelivery("GET", path, raw, headers)).toBe(false);
  });
  it("binds replay identity to the signed payment ID", () => {
    expect(adapter.parseWebhookPayload(raw)).toMatchObject({
      ...identity,
      status: "SUCCESS",
      eventId: "cashfree-success-12345",
    });
  });
  it("ignores unsuccessful attempts on reusable orders", () => {
    expect(
      adapter.parseWebhookPayload('{"type":"PAYMENT_FAILED_WEBHOOK"}').status,
    ).toBe("IGNORED");
  });
});

describe("Cashfree reconciliation", () => {
  it("rejects a paid order bound to another booking", async () => {
    const request = mock(order, [payment]);
    await expect(adapter.verifyPayment({ ...identity, bookingId: "other" }))
      .rejects.toThrow("Order binding mismatch");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("rejects substituted order IDs before contacting Cashfree", async () => {
    const request = mock();
    await expect(
      adapter.verifyPayment({ ...identity, gatewayOrderId: "other" }),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("finds success after a failed attempt without a client callback", async () => {
    mock(order, [{ ...payment, payment_status: "FAILED" }, payment]);
    expect(await adapter.verifyPayment(identity)).toMatchObject({
      success: true,
      amount: 10.01,
      gatewayPaymentId: "12345",
    });
  });
  it.each([
    { payment_currency: "USD" },
    { payment_amount: 11 },
    { order_id: "other" },
    { is_captured: false },
    { payment_status: "PENDING" },
  ])("rejects mismatched or uncaptured payment %o", async (change) => {
    mock(order, [{ ...payment, ...change }]);
    expect((await adapter.verifyPayment(identity)).success).toBe(false);
  });
  it.each([
    ["ACTIVE", "PENDING"],
    ["EXPIRED", "FAILED"],
    ["TERMINATED", "FAILED"],
  ])("handles %s", async (status, outcome) => {
    mock({ ...order, order_status: status });
    expect((await adapter.verifyPayment(identity)).status).toBe(outcome);
  });
  it("requires both wallet ownership and purpose", async () => {
    mock(order);
    await expect(
      adapter.verifyPayment({ ...identity, customerId: "customer" }),
    ).rejects.toThrow("binding");
  });
  it("does not expose merchant secrets on a transport failure", async () => {
    mock().mockRejectedValueOnce(new Error(secret));
    await expect(adapter.verifyPayment(identity)).rejects.toThrow(
      "Cashfree request failed (transport)",
    );
  });
  it("surfaces Cashfree 400 validation rejections as ProviderError without tripping the circuit breaker", async () => {
    const axiosErr = Object.assign(new Error("Request failed with status code 400"), {
      isAxiosError: true,
      response: {
        status: 400,
        data: {
          code: "order_meta.return_url_invalid",
          type: "invalid_request_error",
          message: "order_meta.return_url : url should be https",
        },
      },
    });
    Object.assign(adapter, { client: { request: vi.fn().mockRejectedValueOnce(axiosErr) } });
    await expect(
      adapter.createPaymentIntent({
        bookingId: "booking-1",
        bookingNumber: "AIB-1",
        amount: 102,
        currency: "INR",
        customerName: "Madhav",
        customerEmail: "madhav@example.com",
        customerPhone: "9876543210",
      }),
    ).rejects.toMatchObject({
      code: "PROVIDER_ERROR",
      statusCode: 502,
    });

    const { PaymentOrchestrator } =
      await import("../../src/infrastructure/payments/PaymentOrchestrator");
    const orchestrator = PaymentOrchestrator.getInstance();
    orchestrator.registerAdapter(adapter);
    const beforeMetrics = orchestrator.getHealthMetrics().CASHFREE;
    Object.assign(adapter, { client: { request: vi.fn().mockRejectedValueOnce(axiosErr) } });
    await expect(
      orchestrator.createPaymentIntent({
        bookingId: "booking-1",
        bookingNumber: "AIB-1",
        amount: 102,
        currency: "INR",
        customerName: "Madhav",
        customerEmail: "madhav@example.com",
        customerPhone: "9876543210",
      }),
    ).rejects.toMatchObject({
      code: "PROVIDER_ERROR",
      statusCode: 502,
    });
    const afterMetrics = orchestrator.getHealthMetrics().CASHFREE;
    expect(afterMetrics.failureCount).toBe(beforeMetrics.failureCount);
    expect(orchestrator.isGatewayHealthy("CASHFREE")).toBe(true);
  });
  it("reuses a stable idempotency key and polls accepted refunds without resubmission", async () => {
    const p = {
      merchantRefundId: "aaa-bbb",
      originalMerchantTxnId: "test_123",
      gatewayPaymentId: "12345",
      amount: 10.01,
    };
    const pending = {
      order_id: "test_123",
      refund_id: "aaabbb",
      cf_refund_id: "723",
      cf_payment_id: "12345",
      refund_currency: "INR",
      refund_amount: 10.01,
      refund_status: "PENDING",
    };
    const request = mock(pending, pending, {
      ...pending,
      refund_status: "SUCCESS",
    });
    expect((await adapter.processRefund(p)).code).toBe("REFUND_PENDING");
    await adapter.processRefund(p);
    expect(request.mock.calls[0][0].headers).toEqual(
      request.mock.calls[1][0].headers,
    );
    expect(
      (await adapter.processRefund({ ...p, gatewayRefundId: "723" })).success,
    ).toBe(true);
    expect(request.mock.calls[2][0]).toMatchObject({
      method: "GET",
      url: "/orders/test_123/refunds/aaabbb",
    });
  });
});

describe("Cashfree session recovery", () => {
  const active = { ...order, order_status: "ACTIVE", payment_session_id: "new_token" };
  it("opens the original order after a dropped or declined attempt", async () => {
    const request = mock(active, ["USER_DROPPED", "FAILED"].map(payment_status => ({
      order_id: order.order_id, payment_status,
    })));
    expect(await adapter.resumeSession(order.order_id, "customer", 10.01)).toMatchObject({
      orderId: order.order_id, paymentSessionId: "new_token", environment: "sandbox",
    });
    expect(request.mock.calls.map(([c]) => c.method)).toEqual(["GET", "GET"]);
  });
  it.each(["PENDING", "NOT_ATTEMPTED", "SUCCESS", "UNKNOWN"])("blocks new attempts during %s", async payment_status => {
    mock(active, [{ ...payment, payment_status }]);
    await expect(adapter.resumeSession(order.order_id, "customer", 10.01)).rejects.toThrow(/verified/);
  });
  it.each([
    { order_status: "PAID" }, { order_status: "EXPIRED" }, { order_status: "TERMINATED" },
    { order_amount: 5 }, { customer_details: { customer_id: "someone_else" } },
    { order_id: "different" }, { payment_session_id: null },
  ])("does not hand out a session for %o", async change => {
    const request = mock({ ...active, ...change });
    await expect(adapter.resumeSession(order.order_id, "customer", 10.01)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("requires explicit capture even on a paid order", async () => {
    mock(order, [{ ...payment, is_captured: undefined }]);
    expect((await adapter.verifyPayment(identity)).status).toBe("PENDING");
  });
  it("verifies success alongside an incomplete failed attempt", async () => {
    mock(order, [{ payment_status: "FAILED", payment_amount: 0 }, payment]);
    expect((await adapter.verifyPayment(identity)).success).toBe(true);
  });
});
