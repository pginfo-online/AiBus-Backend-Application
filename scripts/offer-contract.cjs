const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const base = "http://127.0.0.1:4187/api/v1/offers";
async function check(path, status, code) {
  const response = await fetch(base + path, {
    redirect: "error",
    ...(code
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, totalFare: 210 }),
        }
      : {}),
  });
  console.log(path || "/", code || "", response.status);
  assert.equal(response.status, status);
  return response.json();
}
async function run() {
  const url = new URL(process.env.DATABASE_URL);
  assert(
    ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname.startsWith("/aibus_uat_") &&
      process.env.AIBUS_UAT === "local",
  );
  for (const [code, type, value, minOrderValue, description] of [
    ["TEST25", "FLAT", 25, 100, "Save ₹25 on your next bus trip"],
    ["RIDE10", "PERCENTAGE", 10, 150, "Get 10% off bus tickets"],
    ["LONG50", "FLAT", 50, 800, "Save ₹50 on longer journeys"],
    ["OLD10", "FLAT", 10, 100, "Expired test"],
  ]) {
    const dates = {
      validFrom: new Date(Date.now() - 86400000),
      validUntil: new Date(Date.now() + (code === "OLD10" ? -1000 : 864000000)),
    };
    await db.coupon.upsert({
      where: { code },
      create: { code, type, value, minOrderValue, description, ...dates },
      update: dates,
    });
  }
  assert((await check("?limit=1", 200)).meta.pagination.hasNextPage);
  assert(
    (await check("?type=PERCENTAGE", 200)).data.every(
      (o) => o.type === "PERCENTAGE",
    ),
  );
  assert(!(await check("", 200)).data.some((o) => o.code === "OLD10"));
  await check("/OLD10", 404);
  assert((await check("/TEST25", 200)).data.termsAndConditions.length);
  for (const [code, expected] of [
    ["TEST25", 185],
    ["RIDE10", 189],
  ])
    assert.equal(
      (await check("/validate", 200, code)).data.finalPayableAmount,
      expected,
    );
  for (const code of ["OLD10", "LONG50", "UNKNOWN"])
    await check("/validate", 400, code);
}
run().finally(() => db.$disconnect());
