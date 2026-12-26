// Run only against the local test server, disposable DB and sandbox credentials.
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
require("dotenv").config();
const e = process.env;
assert.equal(e.AIBUS_UAT, "book-and-cancel");
assert.equal(e.SMS_SIMULATE, "true");
assert.equal(new URL(e.REDIS_URL).hostname, "127.0.0.1");
assert.equal(e.NODE_ENV, "test");
assert.equal(e.CASHFREE_URL, "https://sandbox.cashfree.com");
assert.equal(e.GDS_CLIENT_ID, "50");
assert.equal(e.GDS_PARTNER_BASE_URL, "https://partnerapi.iamgds.com");
assert.equal(e.GDS_TRANSACTION_BASE_URL, "https://partnertranapi.iamgds.com");
const dbUrl = new URL(e.DATABASE_URL);
assert.equal(dbUrl.hostname, "localhost");
assert.match(dbUrl.pathname, /^\/aibus_uat_[a-z0-9_]+$/);
const db = new (require("@prisma/client").PrismaClient)();
const base = "http://127.0.0.1:4187/api/v1/";
let token;
async function call(path, data, method) {
  const r = await fetch(base + path, {
    method: method ?? (data ? "POST" : "GET"),
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(30000),
  });
  if (r.status === 204) return;
  const d = await r.json();
  if (!r.ok)
    throw new Error(
      path.split("/")[0] + " " + r.status + " " + d.error?.message,
    );
  return d.data;
}
async function until(fn) {
  for (let i = 0; i < 80; i++) {
    const x = await fn();
    if (x) return x;
    await delay(3000);
  }
  throw Error(
    "Timed out waiting for settlement. Review local booking and refund before rerunning.",
  );
}
async function pay(intent) {
  assert.equal(intent.gateway, "CASHFREE");
  assert.equal(intent.sdkPayload.environment, "sandbox");
  const response = await fetch(
    "https://sandbox.cashfree.com/pg/orders/sessions",
    {
      method: "POST",
      redirect: "error",
      headers: {
        "x-api-version": e.CASHFREE_API_VERSION || "2025-01-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        payment_session_id: intent.sdkPayload.paymentSessionId,
        payment_method: {
          upi: { channel: "collect", upi_id: "testsuccess@gocash" },
        },
      }),
    },
  );
  assert.equal(response.status, 200);
}
async function agent(mode) {
  const suffix = require("node:crypto").randomInt(10000000, 100000000);
  const password = crypto.randomUUID() + "T2";
  const email = "uat" + suffix + "@example.com";
  const { agent, tokens } = await call("agents/register", {
    businessName: "UAT Testing",
    contactPersonName: "Test Agent",
    email,
    phone: "99" + suffix,
    password,
    businessAddress: "Testing Street",
    city: "Madras",
    state: "Tamil Nadu",
  });
  token = tokens.accessToken;
  await call("agents/kyc/documents", {
    docType: "PAN_CARD",
    fileUrl: "https://example.com/fixture.pdf",
    storageKey: "uat",
  });
  await assert.rejects(call("agents/bookings", {}), /403/);
  await call("auth/logout", { refreshToken: tokens.refreshToken });
  const loggedIn = await call("auth/login", { email, password });
  const rotated = await call("auth/refresh", {
    refreshToken: loggedIn.tokens.refreshToken,
  });
  token = rotated.accessToken;
  await db.agent.update({
    where: { id: agent.id },
    data: { status: "APPROVED" },
  });
  await db.commissionRule.create({
    data: {
      name: "UAT test",
      agentId: agent.id,
      ruleType: "FLAT_AMOUNT",
      flatAmount: 10,
      createdBy: loggedIn.user.id,
      effectiveFrom: new Date(),
    },
  });
  await call("agents/profile", { city: "Bangalore" }, "PUT");
  await call("agents/bank-accounts", {
    accountHolderName: "Test Agency",
    accountNumber: "1234567890",
    bankName: "UAT Bank",
    ifscCode: "TEST0123456",
    isPrimary: true,
  });
  const invite = await call("agents/staff/invite", {
    email: "staff" + suffix + "@example.com",
    role: "VIEWER",
  });
  await call(
    "agents/staff/" + invite.staff.id + "/role",
    { role: "BOOKING_AGENT" },
    "PATCH",
  );
  await call("agents/staff/" + invite.staff.id, undefined, "DELETE");
  for (const path of [
    "profile",
    "wallet",
    "wallet/statement",
    "reports/bookings",
    "reports/commissions",
    "staff",
    "bank-accounts",
    "kyc/status",
  ]) {
    await call("agents/" + path);
  }
  const csv = await fetch(base + "agents/reports/export", {
    headers: { Authorization: "Bearer " + token },
  });
  assert(csv.ok && (await csv.text()).includes("BookingNumber"));
  console.log(
    "Agent auth, KYC, profile, staff, bank, wallet reads, reports and export verified",
  );
  if (mode === "b2b") return agent.id;
  const amount = mode === "b2b-wallet" ? 250 : 101;
  const intent = await call("agents/wallet/topup", { amount });
  await pay(intent);
  const a = new (require("../dist/infrastructure/payments").CashfreeAdapter)();
  const payment = await until(async () => {
    const v = await a.verifyPayment({
      ...intent,
      gatewayOrderId: intent.merchantTxnId,
    });
    return v.success && v;
  });
  const confirm = () =>
    call("agents/wallet/topup/confirm", {
      merchantTxnId: intent.merchantTxnId,
    });
  await Promise.all([confirm(), confirm()]);
  await call("agents/wallet/topup/" + intent.merchantTxnId + "/confirm", {});
  assert.equal((await call("agents/wallet/statement")).entries.length, 1);
  const wallet = await db.agentWallet.findUniqueOrThrow({
    where: { agentId: agent.id },
  });
  assert.equal(Number(wallet.cashBalance), amount);
  const entries = await db.ledgerEntry.findMany({
    where: { agentId: agent.id },
  });
  assert(entries.length >= 2);
  console.log("Agent credited once; ledger rows", entries.length);
  return agent.id;
}

function signedDelivery(raw) {
  const ts = String(Date.now());
  const signature = require("node:crypto")
    .createHmac("sha256", e.CASHFREE_CLIENT_SECRET)
    .update(ts + raw)
    .digest("base64");
  return async (tamper = false) => {
    const r = await fetch(base + "payments/webhook/cashfree", {
      method: "POST",
      body: tamper ? raw + " " : raw,
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        "x-webhook-timestamp": ts,
        "x-webhook-signature": signature,
      },
    });
    assert.equal(r.status, tamper ? 403 : 200);
  };
}

// Exercise the callback path with sandbox identifiers from this test's own refund.
async function refundCallback(bookingId) {
  const refund = await until(() => db.refund.findFirst({
    where: { bookingId, gatewayRefundId: { not: null }, destination: "ORIGINAL_PAYMENT_METHOD" },
    include: { payment: true },
  }));
  const eventId = "cashfree-refund-" + refund.gatewayRefundId + "-SUCCESS";
  const webhook = signedDelivery(JSON.stringify({
    type: "REFUND_STATUS_WEBHOOK",
    data: { refund: {
      order_id: refund.payment.gatewayOrderId,
      refund_id: refund.id.replaceAll("-", ""),
      cf_refund_id: refund.gatewayRefundId,
      cf_payment_id: refund.payment.gatewayPaymentId,
      refund_status: "SUCCESS",
      refund_amount: Number(refund.amount),
      refund_currency: "INR",
    } },
  }));
  await webhook(true);
  await Promise.all([webhook(), webhook(), webhook()]);
  await until(() => db.webhookEvent.findFirst({ where: { eventId, processed: true } }));
  const settled = await db.refund.findUniqueOrThrow({ where: { id: refund.id } });
  assert.equal(settled.status, "COMPLETED");
  assert.equal(settled.gatewayRefundId, refund.gatewayRefundId);
  console.log("Refund tampering rejected and duplicate callbacks reconciled");
}

async function wallet() {
  const uid = (await call("users/profile")).id;
  const initial = await db.user.findUniqueOrThrow({ where: { id: uid } });
  const intent = await call("users/wallet/topup/intent", { amount: 12.34 });
  assert(
    await db.customerTopup.findUnique({
      where: { merchantTxnId: intent.merchantTxnId },
    }),
  );
  await pay(intent);
  const a = new (require("../dist/infrastructure/payments").CashfreeAdapter)();
  const payment = await until(async () => {
    const v = await a.verifyPayment({ ...intent, customerId: uid });
    return v.success && v;
  });
  const raw = JSON.stringify({
    type: "PAYMENT_SUCCESS_WEBHOOK",
    data: {
      order: { order_id: intent.merchantTxnId },
      payment: {
        payment_status: "SUCCESS",
        payment_currency: "INR",
        payment_amount: 12.34,
        cf_payment_id: payment.gatewayPaymentId,
      },
    },
  });
  const webhook = signedDelivery(raw);
  await Promise.all([
    webhook(),
    call("users/wallet/topup/verify", {
      merchantTxnId: intent.merchantTxnId,
      gatewayOrderId: intent.gatewayOrderId,
    }),
  ]);
  await webhook();
  const final = await db.user.findUniqueOrThrow({ where: { id: uid } });
  assert.equal(
    final.walletBalance.minus(initial.walletBalance).toFixed(2),
    "12.34",
  );
  console.log(
    "Concurrent verification and webhook replay credited exactly once",
  );
}

async function run() {
  if (process.argv[2] === "agent") return agent();
  const mode = process.argv[3];
  const guest = mode === "guest";
  const split = mode === "split" || mode === "fund";
  const phone = guest
    ? "9999999106"
    : split
      ? "9999999103"
      : process.argv[2] === "wallet"
        ? "9999999105"
        : "9999999104";
  const agency = ["b2b", "b2b-wallet"].includes(mode)
    ? await agent(mode)
    : null;
  if (!guest && !agency) {
    const { debugOtp } = await call("auth/otp/send", { phone });
    assert(debugOtp);
    token = (await call("auth/otp/verify", { phone, otp: debugOtp })).tokens
      .accessToken;
    if (process.argv[2] === "wallet") return wallet();
    if (split) {
      const initial = Number((await call("users/profile")).walletBalance);
      if (initial === 0) {
        const userId = (await call("users/profile")).id;
        const pending = await db.customerTopup.findFirst({
          where: { userId, amount: 50, completedAt: null },
        });
        const topup = pending
          ? { ...pending, gatewayOrderId: pending.merchantTxnId }
          : await call("users/wallet/topup/intent", { amount: 50 });
        if (!pending) await pay(topup);
        const adapter =
          new (require("../dist/infrastructure/payments").CashfreeAdapter)();
        await until(
          async () =>
            (
              await adapter.verifyPayment({
                ...topup,
                amount: 50,
                customerId: userId,
              })
            ).success,
        );
        await until(async () => {
          await call("users/wallet/topup/verify", {
            merchantTxnId: topup.merchantTxnId,
            gatewayOrderId: topup.gatewayOrderId,
          });
          return Number((await call("users/profile")).walletBalance) === 50;
        });
      }
      assert.equal(Number((await call("users/profile")).walletBalance), 50);
      console.log("Verified test wallet balance 50");
      if (mode === "fund") return;
    }
  }
  const route = {
    fromCityId: 4562,
    toCityId: 4292,
    journeyDate: process.argv[2],
  };
  assert.match(route.journeyDate, /^\d{4}-\d\d-\d\d$/);
  const q = new URLSearchParams(route);
  if (agency) await call("cities?q=Madras");
  const search = await call("search?" + q);
  const bus = search.results.find(
    (b) => b.CompanyName === "GDS Demo Testpampa",
  );
  assert(bus);
  const busId = bus.RouteBusId;
  if (agency) await call("search/bus?" + q + "&busId=" + busId);
  const chart = await call("buses/" + busId + "/chart?" + q);
  const seat = chart.Layout.filter(
    (s) => s.seat_status === 1 && s.total_fare === 210,
  ).at(-1);
  assert(seat && !chart.NonRefundable);
  const passengers = [
    {
      name: "Test Traveller",
      age: 30,
      gender: "M",
      seatNo: String(seat.seat_no),
      fare: 210,
      seatTypeId: seat.seat_type,
    },
  ];
  const pickupId = String(chart.BoardingPoints[0].PickupCode),
    dropoffId = String(chart.DroppingPoints[0].DropoffCode);
  const email = "test@example.com";
  const hold = await call("holds", {
    ...route,
    busId,
    passengers,
    pickupId,
    dropoffId,
    contactInfo: {
      customerName: "Test Traveller",
      email,
      mobile: phone,
      phone,
    },
  });
  assert(await db.seatHold.findUnique({ where: { id: hold.id } }));
  console.log("Held", hold.totalFare);
  const fields = {
    useWallet: split,
    ...route,
    busId,
    passengers,
    holdId: hold.id,
    fromCityName: "Madras",
    toCityName: "Bangalore",
    tripId: String(busId),
    pickupCode: pickupId,
    dropoffCode: dropoffId,
    pickupLocation: "Madras",
    dropoffLocation: "Bangalore",
    pickupTime: "09:00",
    dropoffTime: "18:00",
    operatorName: bus.CompanyName,
    busType: bus.BusTypeName || "Demo",
    totalFare: 210,
    baseFare: 200,
    contactName: "Test Traveller",
    contactEmail: email,
    contactPhone: phone,
  };
  if (agency) {
    await call("holds/" + hold.id);
    const booking = await call("agents/bookings", {
      ...fields,
      expectedPayable: 210,
    });
    assert.equal(booking.agentId, agency);
    assert.equal(booking.userType, "AGENT");
    assert.equal((await call("agents/bookings", fields)).id, booking.id);
    assert.equal(
      (await call("agents/reports/bookings")).bookings[0].id,
      booking.id,
    );
    if (mode === "b2b-wallet") {
      const paid = await call("payments/wallet-pay", { bookingId: booking.id });
      try {
        assert.equal(paid.booking.status, "CONFIRMED");
        assert.equal(paid.netFarePaid, 200);
        assert.equal(
          Number((await call("agents/wallet")).cashBalance),
          250 - paid.netFarePaid,
        );
        const ticket = await call("tickets/booking/" + booking.id);
        const details = {
          PNR: ticket.pnrNumber,
          TicketNo: ticket.ticketNumber,
        };
        const bulk = { items: [{ bookingId: booking.id }] };
        const check = async (path, body) => {
          await call(path, body);
          console.log(
            "Passed",
            path
              .split("?")[0]
              .replace(/[0-9a-f-]{36}/g, ":id")
              .replace(ticket.ticketNumber, ":ticket"),
          );
        };
        for (const [path, body] of [
          ["tickets/number/" + encodeURIComponent(ticket.ticketNumber)],
          ["tickets/gds-details?" + new URLSearchParams(details)],
          ["tickets/gds-details", details],
          ["bookings/my-bookings"],
          [
            "bookings/lookup",
            { identifier: booking.bookingNumber, contact: phone },
          ],
          ["bookings/" + booking.id + "/status"],
          ["bookings/status/" + hold.id],
          ["bookings/status", { bookingId: booking.id }],
          ["holds/" + hold.id + "/status"],
          ["holds/status", { holdId: hold.id }],
          ["cancellations/bulk/check", bulk],
        ])
          await check(path, body);
        const headers = { Authorization: "Bearer " + token };
        for (const path of [
          "tickets/" + ticket.id + "/pdf",
          "tickets/booking/" + booking.id + "/pdf",
        ]) {
          const pdf = await fetch(base + path, {
            headers,
            signal: AbortSignal.timeout(30000),
          });
          assert.equal(
            Buffer.from(await pdf.arrayBuffer())
              .subarray(0, 4)
              .toString(),
            "%PDF",
          );
        }
        if (e.RESEND_API_KEY === "") {
          const resend = await call(
            "tickets/booking/" + booking.id + "/resend",
            {},
          );
          assert.equal(resend.sent, false);
        }
        const events = await fetch(
          base + "bookings/" + booking.id + "/events",
          { headers, signal: AbortSignal.timeout(10000) },
        );
        assert((await events.text()).includes("CONFIRMED"));
        console.log("Both PDF paths and confirmed booking event passed");
        await call("cancellations/" + booking.id + "/check");
      } finally {
        await call("cancellations/bulk", {
          items: [{ bookingId: booking.id }],
          refundToWallet: false,
        });
        if ((await call("bookings/" + booking.id)).status === "CONFIRMED") {
          await call("cancellations/" + booking.id, { refundToWallet: false });
          throw Error(
            "Bulk cancellation failed; single cancellation submitted",
          );
        }
      }
      assert.equal(Number((await call("agents/wallet")).cashBalance), 250);
      assert.equal((await call("agents/reports/commissions")).netCommission, 0);
      console.log("Agency wallet debit, ticket and refund verified");
      return;
    }
  }
  const session = agency
    ? { booking: await call("agents/bookings", fields) }
    : mode === "separate"
      ? { booking: await call("bookings", fields) }
      : await call("bookings/checkout-session", fields);
  const booking = session.booking;
  const intent =
    session.paymentIntent ??
    (await call("payments/intent", {
      bookingId: booking.id,
      gateway: "CASHFREE",
    }));
  assert.equal(Number(intent.amount), split ? 160 : 210);
  console.log("Cashfree amount", intent.amount);
  if (split)
    assert.equal(Number((await call("users/profile")).walletBalance), 0);
  const params = {
    bookingId: booking.id,
    merchantTxnId: intent.merchantTxnId,
    gatewayOrderId: intent.gatewayOrderId,
  };
  const resumed = await call("payments/resume", params);
  assert.equal(resumed.sdkPayload.orderId, intent.sdkPayload.orderId);
  assert.equal(resumed.sdkPayload.environment, "sandbox");
  assert(resumed.sdkPayload.paymentSessionId);
  const html = await fetch(base + "payments/checkout/" + intent.merchantTxnId);
  assert.equal(html.status, 200);
  assert((await html.text()).includes("sdk.cashfree.com"));
  if (process.argv[3] === "late") {
    await db.seatHold.update({
      where: { id: hold.id, bookingId: booking.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
  }
  await pay(resumed);
  console.log("Submitted sandbox payment");
  await until(
    async () =>
      (await call("payments/verify", params)).payment.status === "SUCCESS",
  );
  console.log("Payment verified");
  if (process.argv[3] === "late") {
    const record = await db.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    assert.equal(record.status, "BOOKING_FAILED");
    assert(!record.providerTicketNo);
    console.log("Late capture, no ticket");
  } else {
    const confirmed = await until(async () => {
      const b = await call("bookings/" + booking.id);
      return b.status === "CONFIRMED" && b;
    });
    try {
      assert(confirmed.providerPnrNo && confirmed.providerTicketNo);
      console.log("Confirmed with PNR and ticket");
      await call("cancellations/" + booking.id + "/check");
    } finally {
      await call("cancellations/" + booking.id, {
        reason: "UAT lifecycle verification",
        refundToWallet: false,
      });
      console.log("Cancellation submitted");
    }
  }
  if (split) {
    const refunds = await until(async () => {
      const rows = await db.refund.findMany({
        where: { bookingId: booking.id },
      });
      return (
        rows.length === 2 && rows.every((r) => r.status === "COMPLETED") && rows
      );
    });
    assert.deepEqual(
      refunds.map((r) => Number(r.amount)).sort((a, b) => a - b),
      [50, 160],
    );
    assert(refunds.find((r) => Number(r.amount) === 160).gatewayRefundId);
    assert.equal(Number((await call("users/profile")).walletBalance), 50);
    console.log("Settled wallet 50 and Cashfree 160");
    return;
  }
  if (process.argv[4] === "refund-callback") await refundCallback(booking.id);
  const refund = await until(() =>
    db.refund.findFirst({
      where: { bookingId: booking.id, status: "COMPLETED" },
    }),
  );
  assert.equal(Number(refund.amount), 210);
  assert(refund.gatewayRefundId);
  assert.equal(
    (
      await db.payment.findUnique({
        where: { merchantTxnId: intent.merchantTxnId },
      })
    ).status,
    "REFUNDED",
  );
  if (agency)
    assert.equal((await call("agents/reports/commissions")).netCommission, 0);
  console.log("Cashfree refund settled", Number(refund.amount));
}
run()
  .catch((err) => {
    console.error(err.message, err.stack.split("\n")[1]);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
