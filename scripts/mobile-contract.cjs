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
  console.log(method, path.replace(/[0-9a-f-]{36}/g, ":id"), response.status);
  assert(expected.includes(response.status));
  const result = await response.json();
  if (response.ok) assert.equal(result.success, true);
  return result.data;
}
async function run() {
  assert.equal(process.env.AIBUS_UAT, "local");
  await call("users/profile", "GET", undefined, [401]);
  await call("bookings/my-bookings", "GET", undefined, [401]);
  await call(
    "search?fromCityId=4562&toCityId=4292&journeyDate=2020-01-01",
    "GET",
    undefined,
    [400, 422],
  );
  await call("payments/webhook/razorpay", "POST", {}, [403]);
  await call("offers");
  const phone = "9999999102";
  const otp = (await call("auth/otp/send", "POST", { phone })).debugOtp;
  assert(otp);
  const { tokens } = await call("auth/otp/verify", "POST", { phone, otp });
  token = tokens.accessToken;
  const refreshed = await call("auth/refresh", "POST", {
    refreshToken: tokens.refreshToken,
  });
  token = refreshed.accessToken;
  await call("users/profile");
  await call("users/wallet");
  const passenger = { name: "Test Passenger", age: 31, gender: "F" };
  const headers = { "Idempotency-Key": crypto.randomUUID() };
  const save = () =>
    call("users/passengers", "POST", passenger, [200, 201], headers);
  const first = await save();
  assert.equal((await save()).id, first.id);
  await call("users/passengers/" + first.id, "PATCH", {
    ...passenger,
    age: 32,
  });
  assert(
    (await call("users/passengers")).some(
      (p) => p.id === first.id && p.age === 32,
    ),
  );
  await call("bookings/my-bookings?limit=20");
  await call("auth/logout", "POST", { refreshToken: refreshed.refreshToken });
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
