// Confirm the unauthenticated response contract of protected Express routers in-process.
const assert = require("node:assert/strict");
const request = require("supertest");
const { execFileSync } = require("node:child_process");
assert.equal(process.env.NODE_ENV, "test");
assert.equal(new URL(process.env.DATABASE_URL).hostname, "localhost");
const routes = execFileSync(process.execPath, ["scripts/route-inventory.cjs"], {
  encoding: "utf8",
});
const express = require("express");
const app = express();
for (const name of ["admin", "agents", "users"]) {
  app.use(
    "/api/v1/" + name,
    require("../dist/modules/" + name + "/" + name + ".routes").default,
  );
}
app.use(require("../dist/app/middleware").errorHandler);
async function run() {
  let passed = 0;
  for (const line of routes.split("\n")) {
    if (
      !/^[A-Z]+ \/api\/v1\/(admin|agents|users)\//.test(line) ||
      line.endsWith("/agents/register")
    )
      continue;
    const [method, path] = line.split(" ");
    const res = await request(app)[method.toLowerCase()](
      path.replace(/:\w+/g, "00000000-0000-4000-8000-000000000001"),
    );
    console.log(res.status, line);
    assert.equal(res.status, 401);
    passed++;
  }
  assert(passed > 0);
  console.log(passed + " protected routes returned 401");
}
run().then(
  () => process.exit(0),
  (err) => {
    console.error(err.message);
    process.exit(1);
  },
);
