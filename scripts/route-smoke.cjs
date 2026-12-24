// Exercise the registered HTTP surface in-process on a disposable, seeded local schema.
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const request = require("supertest");
const { randomUUID } = require("node:crypto");
const e = process.env;
assert.equal(e.NODE_ENV, "test");
assert.equal(e.AIBUS_UAT, "local");
const url = new URL(e.DATABASE_URL);
assert.equal(url.hostname, "localhost");
assert.match(url.pathname, /^\/aibus_uat_[a-z0-9_]+$/);
assert.equal(new URL(e.REDIS_URL).hostname, "127.0.0.1");
e.REDIS_KEY_PREFIX = "smoke-" + randomUUID();
e.AUTH_RATE_LIMIT_MAX_REQUESTS = "50";
e.RATE_LIMIT_MAX_REQUESTS = "5000";
e.LOG_LEVEL = "fatal";
e.SMS_SIMULATE = "true";
e.RESEND_API_KEY = "";
e.JWT_ACCESS_SECRET = randomUUID();
e.JWT_REFRESH_SECRET = randomUUID();
const { createApp } = require("../dist/app");
const { getPrismaClient } = require("../dist/infrastructure/database");
const db = getPrismaClient();
const app = createApp();
const routes = execFileSync(process.execPath, ["scripts/route-inventory.cjs"], {
  encoding: "utf8",
})
  .split("\n")
  .filter((x) => /^[A-Z]+ \//.test(x));
async function run() {
  const admin = await db.user.create({
    data: {
      email: randomUUID() + "@example.com",
      firstName: "Local",
      lastName: "Test",
      role: "SUPER_ADMIN",
      passwordHash: "disabled",
    },
  });
  try {
    const token = require("jsonwebtoken").sign(
      { sub: admin.id, role: admin.role },
      e.JWT_ACCESS_SECRET,
      { issuer: e.JWT_ISSUER, expiresIn: "5m" },
    );
    const ids = {};
    for (const [resource, model] of Object.entries({
      agents: "agent",
      payments: "payment",
      bookings: "booking",
      refunds: "refund",
      coupons: "coupon",
      users: "user",
      providers: "providerTransaction",
    })) {
      const row = await db[model].findFirst({ select: { id: true } });
      if (row) ids[resource] = row.id;
    }
    let failures = 0;
    for (const route of routes) {
      const [method, path] = route.split(" ");
      const adminRead = method === "GET" && path.startsWith("/api/v1/admin/");
      const id = (adminRead && ids[path.split("/")[4]]) || randomUUID();
      const target = path
        .replace(":busId", "invalid")
        .replace(":name", "GDS")
        .replace(/:\w+/g, id);
      const test = request(app)[method.toLowerCase()](target).timeout(12000);
      if (adminRead) test.set("Authorization", "Bearer " + token);
      if (method !== "GET") test.send({});
      const res = await test;
      const fields =
        res.body?.data &&
        typeof res.body.data === "object" &&
        !Array.isArray(res.body.data)
          ? Object.keys(res.body.data).join(",")
          : "";
      console.log(
        [
          route,
          adminRead ? "admin" : "anonymous",
          res.status,
          fields ||
            res.body?.error?.code?.replace(/[A-F0-9-]{36}/gi, ":id") ||
            res.type,
        ].join("\t"),
      );
      if (
        res.status >= 500 ||
        res.status === 429 ||
        (adminRead && [401, 403].includes(res.status))
      )
        failures++;
    }
    assert.equal(failures, 0);
  } finally {
    await db.user.delete({ where: { id: admin.id } });
  }
}
run().then(
  () => process.exit(0),
  (err) => {
    console.error(err.message);
    process.exit(1);
  },
);
