const assert = require("node:assert/strict");
assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.AIBUS_UAT, "local");
assert.equal(process.env.SMS_SIMULATE, "true");
assert.match(process.argv[2] ?? "", /^\d{4}-\d\d-\d\d$/);
const base = "http://127.0.0.1:4187/api/v1/";
async function run() {
  const phone = "9999999107";
  async function post(url, data) {
    return fetch(base + url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  }
  const otp = (await (await post("auth/otp/send", { phone })).json()).data
    .debugOtp;
  const codes = await Promise.all(
    Array.from(
      { length: 5 },
      async () => (await post("auth/otp/verify", { otp, phone })).status,
    ),
  );
  console.log("Concurrent OTP verification", codes);
  assert.equal(codes.filter((x) => x === 200).length, 1);
  for (const p of [
    "cities?q=chennai",
    "search?fromCityId=4562&toCityId=4292&journeyDate=" + process.argv[2],
  ]) {
    const get = async () => {
      const start = performance.now();
      const r = await fetch(base + p);
      const data = await r.json();
      assert.equal(r.status, 200);
      assert(data.success);
      assert(
        Array.isArray(data.data) ? data.data.length : data.data.results.length,
      );
      return performance.now() - start;
    };
    await get();
    const times = [],
      start = performance.now();
    await Promise.all(
      Array.from({ length: 20 }, async () => {
        for (let i = 0; i < 20; i++) times.push(await get());
      }),
    );
    times.sort((a, b) => a - b);
    console.log(
      p.split("?")[0],
      times.length,
      "req/sec",
      Math.round(400000 / (performance.now() - start)),
      "p50/p95/p99 ms",
      ...[199, 379, 395].map((i) => Math.round(times[i])),
    );
  }
}
run().catch((e) => {
  console.log(e.message);
  process.exitCode = 1;
});
