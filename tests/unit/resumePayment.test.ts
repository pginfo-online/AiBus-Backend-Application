import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn() },
  seatHold: { findFirst: vi.fn() },
  payment: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
}));
const resumeSession = vi.hoisted(() => vi.fn());
const createPaymentIntent = vi.hoisted(() => vi.fn());
vi.mock("../../src/infrastructure/database", () => ({
  getPrismaClient: () => db,
}));
vi.mock("../../src/infrastructure/redis", () => ({
  acquireLock: async () => true,
  releaseLock: async () => true,
}));
vi.mock("../../src/infrastructure/payments", () => ({
  PaymentOrchestrator: { getInstance: () => ({ createPaymentIntent, getAdapter: () => ({ resumeSession }) }) },
}));
vi.mock("../../src/modules/bookings/bookings.service", () => ({
  BookingsService: { getInstance: () => ({}) },
}));
vi.mock("../../src/modules/tickets/tickets.service", () => ({
  TicketsService: { getInstance: () => ({}) },
}));
vi.mock("../../src/infrastructure/queues", () => ({ addJob: vi.fn() }));
import { PaymentsService } from "../../src/modules/payments/payments.service";

const request = { bookingId: "booking", gateway: "CASHFREE" as const };
const identity = { merchantTxnId: "order_test", gatewayOrderId: "order_test" };
const pending = {
  ...identity,
  amount: 210,
  gateway: "CASHFREE",
  status: "PENDING",
};
const service = PaymentsService.getInstance();
beforeEach(() => {
  vi.clearAllMocks();
  resumeSession.mockResolvedValue({ orderId: "order_test", paymentSessionId: "fresh", environment: "sandbox" });
  db.booking.findUnique.mockResolvedValue({
    id: "booking",
    userId: "owner",
    status: "PAYMENT_PENDING",
    totalFare: 210,
    walletAmount: 0,
  });
  db.seatHold.findFirst.mockResolvedValue({
    status: "ACTIVE",
    expiresAt: new Date(Date.now() + 600000),
  });
  db.payment.findFirst.mockResolvedValue(pending);
});
describe("resume an existing Cashfree order", () => {
  it("returns a current session for the original order", async () => {
    const result = await service.createPaymentIntent(
      request,
      "owner",
      identity,
    );
    expect(result).toMatchObject({
      ...identity,
      sdkPayload: { orderId: "order_test", paymentSessionId: "fresh" },
    });
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
  it("does not replace an old order until the gateway confirms its status", async () => {
    resumeSession.mockRejectedValueOnce(new Error("reconciliation"));
    await expect(service.createPaymentIntent(request, "owner")).rejects.toThrow(/reconciliation/);
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
  it("retries ambiguous order creation with the same merchant ID", async () => {
    db.booking.findUnique.mockResolvedValue({ id: "booking", status: "HELD", totalFare: 210, walletAmount: 0, version: 1 });
    db.payment.findFirst.mockResolvedValue(null);
    createPaymentIntent.mockRejectedValue(new Error("timeout"));
    for (let i = 0; i < 2; i++)
      await expect(service.createPaymentIntent(request, "owner")).rejects.toThrow("timeout");
    const ids = createPaymentIntent.mock.calls.map(([params]) => params.merchantTxnId);
    expect(ids[0]).toBeTruthy();
    expect(ids[0]).toEqual(ids[1]);
  });
  it.each([
    null,
    { ...pending, gatewayOrderId: "different" },
    { ...pending, merchantTxnId: "different" },
    { ...pending, amount: 200 },
    { ...pending, status: "PROCESSING" },
    { ...pending, status: "SUCCESS" },
  ])("rejects missing, changed or non-pending orders", async (value) => {
    db.payment.findFirst.mockResolvedValue(value);
    await expect(
      service.createPaymentIntent(request, "owner", identity),
    ).rejects.toThrow(/no longer available/);
    expect(db.payment.update).not.toHaveBeenCalled();
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
  it("checks persistence again after contacting Cashfree", async () => {
    db.payment.findFirst.mockResolvedValueOnce(pending).mockResolvedValueOnce(null);
    await expect(service.createPaymentIntent(request, "owner", identity)).rejects.toThrow(/changed/);
    expect(resumeSession).toHaveBeenCalledWith("order_test", "booking", 210);
    expect(createPaymentIntent).not.toHaveBeenCalled();
  });
  it("requires the original account and active hold", async () => {
    await expect(
      service.createPaymentIntent(request, "other", identity),
    ).rejects.toThrow(/not found/);
    db.seatHold.findFirst.mockResolvedValue(null);
    await expect(
      service.createPaymentIntent(request, "owner", identity),
    ).rejects.toThrow(/active seat hold/);
  });
});
