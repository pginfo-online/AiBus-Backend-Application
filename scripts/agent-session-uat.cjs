// Run against the isolated server from local-mobile-uat.sh. Never register on a remote API.
const assert = require("node:assert/strict");
const { randomInt, randomUUID } = require("node:crypto");
const env = process.env;
const db = new URL(env.DATABASE_URL);
assert.equal(env.NODE_ENV, "test");
assert.equal(env.SMS_SIMULATE, "true");
assert.equal(db.hostname, "localhost");
assert.match(db.pathname, /^\/aibus_uat_[a-z0-9_]+$/);
const origin = env.UAT_ORIGIN || "http://localhost:3000";
const base = "http://127.0.0.1:4187/api/v1/agents/session/";

async function post(action, data, cookie, status = 200) {
  const response = await fetch(base + action, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      origin,
      "Content-Type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(data),
  });
  assert.equal(response.status, status, action);
  const header = response.headers.get("set-cookie");
  const result = status === 204 ? undefined : (await response.json()).data;
  if (status === 200 || status === 201) {
    assert.match(header, /HttpOnly/i);
    assert.match(header, /SameSite=Strict/i);
    assert.match(header, /Path=\/api\/v1\/agents\/session/);
    assert(!JSON.stringify(result).includes("refreshToken"));
  } else if (status === 204) assert.match(header, /Expires=Thu, 01 Jan 1970/);
  return { result, cookie: header?.split(";")[0] };
}

async function run() {
  const suffix = randomInt(10000000, 100000000);
  const credentials = {
    email: "uat" + suffix + "@example.com",
    password: randomUUID() + "T9",
  };
  const registration = await post(
    "register",
    {
      ...credentials,
      phone: "99" + suffix,
      businessName: "Browser QA",
      contactPersonName: "Test Agent",
      businessAddress: "Test Street",
      city: "Madras",
      state: "Tamil Nadu",
    },
    null,
    201,
  );
  const sessionId = registration.result.tokens.sessionId;
  await post("refresh", { sessionId }, null, 401);
  const refreshed = await post("refresh", { sessionId }, registration.cookie);
  assert(refreshed.cookie !== registration.cookie);
  assert.equal(refreshed.result.sessionId, sessionId);
  await post("logout", { sessionId }, refreshed.cookie, 204);
  await post("refresh", { sessionId }, refreshed.cookie, 401);
  const login = await post("login", credentials);
  assert.equal(login.result.agent.id, registration.result.agent.id);
  await post(
    "logout",
    { sessionId: login.result.tokens.sessionId },
    login.cookie,
    204,
  );
  console.log(
    "Browser registration, session rotation, revocation, login and logout passed",
  );
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
