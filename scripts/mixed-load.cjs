// Run only with the dedicated localhost fixture server on port 4207.
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const base = "http://127.0.0.1:4207/api/v1/";
const date = process.argv[2];
const phone = "9999999118";
let token;

async function request(path, body) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
    redirect: "error",
  });
  const result = await response.json();
  if (!response.ok || !result.success) throw Error(String(response.status));
  return result.data;
}

async function main() {
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, "localhost");
  assert.equal(url.pathname, "/aibus_uat_load26");
  assert.equal(process.env.NODE_ENV, "test");
  assert.equal(process.env.SMS_SIMULATE, "true");
  assert.equal(process.env.AIBUS_UAT, "local");
  assert.match(date, /^\d{4}-\d\d-\d\d$/);
  const { debugOtp: otp } = await request("auth/otp/send", { phone });
  assert(otp);
  token = (await request("auth/otp/verify", { phone, otp })).tokens.accessToken;
  const { id: userId } = await request("users/profile");
  await db.booking.createMany({
    skipDuplicates: true,
    data: Array.from({ length: 60 }, (_, i) => ({
      bookingNumber: "LOAD26-" + i, status: "HOLD_EXPIRED", userId,
      providerName: "LOCAL_FIXTURE", fromCityId: 4562, toCityId: 4292,
      fromCityName: "Madras", toCityName: "Bangalore", journeyDate: "2025-01-01",
      busId: 543, tripId: "fixture", pickupCode: "A", dropoffCode: "B",
      pickupLocation: "A", dropoffLocation: "B", pickupTime: "12:00", dropoffTime: "22:00",
      operatorName: "Test", busType: "Test", totalFare: 210, baseFare: 210, serviceTax: 0,
      contactName: "Test", contactEmail: "test@example.com", contactPhone: phone,
    })),
  });
  const route = "fromCityId=4562&toCityId=4292&journeyDate=" + date;
  const start = performance.now();
  const searches = await Promise.all(Array.from({length: 10}, () => request("search?" + route)));
  const bus = searches[0].results[0];
  assert(bus && searches.every(x => x.results.length === searches[0].results.length));
  console.log("Initial ten concurrent searches, elapsed ms", Math.round(performance.now()-start));
  const paths = {
    search: "search?" + route, cities: "cities?q=madras",
    chart: "buses/" + bus.RouteBusId + "/chart?" + route,
    history: "bookings/my-bookings?limit=20", profile: "users/profile",
  };
  const mix = ["cities","search","cities","search","chart","history","profile","history","search","cities"];
  function validate(key, data) {
    if (key === "search") assert(data.results.length);
    if (key === "chart") assert(data.Layout.length);
    if (key === "history") assert(data.items.length === 20 && data.nextCursor);
    if (key === "profile") assert.equal(data.id, userId);
    if (key === "cities") assert(data.length);
  }
  for (const key in paths) validate(key, await request(paths[key]));
  for (const concurrency of [8, 24, 48]) {
    const latency = {}, errors = {};
    let i = 0;
    const begin = performance.now();
    await Promise.all(Array.from({length:concurrency}, async () => {
      while (performance.now()-begin < 20000) {
        const key = mix[i++ % mix.length];
        const t = performance.now();
        try {
          validate(key, await request(paths[key]));
          (latency[key] ??= []).push(performance.now()-t);
        } catch (error) {
          const code = key + "-" + (error.name === "AssertionError" ? "invalid" : error.message);
          errors[code] = (errors[code] || 0) + 1;
          await delay(200);
        }
        await delay(40);
      }
    }));
    const stats = {};
    for (const [key, times] of Object.entries(latency)) {
      times.sort((a,b)=>a-b);
      stats[key] = [times.length, ...[.5,.95,.99].map(p=>Math.round(times[Math.ceil(times.length*p)-1]))];
    }
    console.log(JSON.stringify({concurrency,requests:i,rps:Math.round(i*1000/(performance.now()-begin)),errors,stats}));
    if (Object.keys(errors).length) process.exitCode = 1;
  }
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.$disconnect());
