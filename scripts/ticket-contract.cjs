// Local test server only. Never point this test at a deployed service.
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:4187/api/v1/";
let token;
async function call(
  path,
  method = "GET",
  data,
  expected = [200, 201],
  headers = {},
) {
  const response = await fetch(base + path, {
    method,
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...headers,
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(data),
  });
  console.log(
    method,
    path
      .replace(/number\/.+$/, "number/:value")
      .replace(/[0-9a-f-]{36}/g, ":id"),
    response.status,
  );
  assert(expected.includes(response.status));
  const result = await response.json();
  if (response.ok) assert.equal(result.success, true);
  return result.data;
}
async function login(phone) {
  token = undefined;
  const { debugOtp: otp } = await call("auth/otp/send", "POST", { phone });
  assert(otp);
  token = (await call("auth/otp/verify", "POST", { phone, otp })).tokens
    .accessToken;
}
async function run() {
  assert.equal(process.env.AIBUS_UAT, "local");
  await login(process.env.UAT_TICKET_PHONE || "9999999101");
  const { items } = await call(
    "bookings/my-bookings?limit=20&filter=CANCELLED",
  );
  const trip = items.find(
    (t) => t.providerTicketNo && t.journeyDate === (process.env.UAT_TICKET_DATE || "2026-12-18"),
  );
  assert(trip);
  const path = "tickets/booking/" + trip.id;
  const ticket = await call(path);
  assert.equal(ticket.bookingId, trip.id);
  for (const value of [
    trip.providerTicketNo,
    trip.providerPnrNo,
    trip.bookingNumber,
  ])
    assert.equal(
      (await call("tickets/number/" + encodeURIComponent(value))).bookingId,
      trip.id,
    );
  console.log(
    "passenger fields",
    Object.keys(ticket.booking.passengers[0]).join(","),
  );
  const res = await fetch(base + path + "/pdf", {
    headers: { Authorization: "Bearer " + token },
    redirect: "error",
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control"), /no-store/);
  assert.equal(
    Buffer.from(await res.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    "%PDF-",
  );
  console.log("PDF header, owner and no-store verified");
  token = undefined;
  await call(path + "/pdf", "GET", undefined, [404]);
  await login("9999999102");
  await call(path, "GET", undefined, [404]);
  await call(path + "/pdf", "GET", undefined, [404]);
  const before = await call("users/profile");
  const patch = await call("users/profile", "PATCH", {
    state: before.state === "Goa" ? "Delhi" : "Goa",
  });
  assert.notEqual(patch.state, before.state);
  await call("users/profile", "PATCH", { state: before.state });
  const p = await call(
    "users/passengers",
    "POST",
    { name: "Test Person", gender: "F", dateOfBirth: "1991-12-09" },
    [200],
    { "Idempotency-Key": crypto.randomUUID() },
  );
  const person = "users/passengers/" + p.id;
  await call(person, "PATCH", { name: "Test Person", gender: "F", age: 35 });
  await call(person, "DELETE");
  assert(!(await call("users/passengers")).some((t) => t.id === p.id));
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
