// Replays a settled fixture only. No payment session or customer details are logged.
const { PrismaClient } = require("@prisma/client");
const { createHmac } = require("node:crypto");
const assert = require("node:assert/strict");
const db = new PrismaClient();
const e = process.env;
async function test() {
  assert.equal(e.NODE_ENV, "test");
  assert.equal(e.AIBUS_UAT, "local");
  assert.equal(e.CASHFREE_URL, "https://sandbox.cashfree.com");
  const url = new URL(e.DATABASE_URL);
  assert.equal(url.hostname, "localhost");
  assert.match(url.pathname, /^\/aibus_uat_[a-z0-9_]+$/);
  const p = await db.payment.findFirstOrThrow({
    where: {gateway: "CASHFREE", webhookVerified: true, status: "REFUNDED"},
    orderBy: {createdAt: "desc"},
  });
  assert.match(p.gatewayPaymentId, /^\d+$/);
  const eventId = "cashfree-success-" + p.gatewayPaymentId;
  const snapshot = async () => Promise.all([
    db.webhookEvent.findUniqueOrThrow({where: {eventId}}),
    db.payment.findUniqueOrThrow({where: {id: p.id}}),
    db.refund.count({where: {bookingId: p.bookingId}}),
    db.ledgerEntry.count(),
  ]);
  const before = await snapshot();
  assert(before[0].processed);
  const raw = JSON.stringify({ type:"PAYMENT_SUCCESS_WEBHOOK", data:{
    order:{order_id:p.gatewayOrderId},
    payment:{cf_payment_id:p.gatewayPaymentId, payment_amount:Number(p.amount),
      payment_currency:"INR",payment_status:"SUCCESS"},
  }});
  const numeric = raw.replace(JSON.stringify(p.gatewayPaymentId),p.gatewayPaymentId);
  async function post(body, signed = body, suffix = "") {
    const timestamp = String(Date.now());
    const signature = createHmac("sha256",e.CASHFREE_CLIENT_SECRET).update(timestamp+signed).digest("base64");
    const res = await fetch("http://127.0.0.1:4187/api/v1/payments/webhook/cashfree"+suffix,{
      method:"POST", body, redirect:"error", signal:AbortSignal.timeout(10000),
      headers:{"content-type":"application/json","x-webhook-signature":signature,"x-webhook-timestamp":timestamp},
    });
    await res.arrayBuffer();
    return res.status;
  }
  assert.equal(await post(raw + " ",raw),403);
  for (let batch=0; batch<10; batch++) {
    const codes = await Promise.all(Array.from({length:16},(_,i)=>{
      const body = i%2 ? numeric : raw;
      return post(body,body,i%3 ? "" : "/");
    }));
    assert(codes.every(status=>status===200));
  }
  assert.deepEqual(await snapshot(),before);
  console.log("Tampering rejected. 160 signed replays accepted. Receipt, payment, refund count and ledger count unchanged.");
}
test().catch(err=>{console.error(err.name);process.exitCode=1}).finally(()=>db.$disconnect());
