// Requires a local simulated-SMS server with outbound email disabled and a cancelled guest fixture.
const assert = require("node:assert/strict");
const e = process.env;
assert.equal(e.NODE_ENV, "test");
assert.equal(e.AIBUS_UAT, "local");
assert.equal(e.SMS_SIMULATE, "true");
const dbUrl = new URL(e.DATABASE_URL);
assert.equal(dbUrl.hostname, "localhost");
assert.match(dbUrl.pathname, /^\/aibus_uat_[a-z0-9_]+$/);
const db = new (require("@prisma/client").PrismaClient)();
const base = "http://127.0.0.1:4187/api/v1/";
let token;
async function check(path, body, expected = [200, 201]) {
  const method = body ? "POST" : "GET";
  const response = await fetch(base + path, {
    method, redirect: "manual", signal: AbortSignal.timeout(25000),
    headers: {"Content-Type":"application/json", ...(token ? {Authorization:"Bearer "+token} : {})},
    body: body ? JSON.stringify(body) : undefined,
  });
  const label = path.split("?")[0].replace(/[0-9a-f-]{36}/gi,":id").replace(/\/\d+\//g,"/:bus/");
  console.log(method, label, response.status);
  const type = response.headers.get("content-type") || "";
  if (!expected.includes(response.status)) {
    console.error("Unexpected response",label,type.includes("json") ? (await response.json()).error?.code : type);
    process.exitCode = 1;
    return;
  }
  if (path.endsWith("/events")) {
    assert(type.includes("text/event-stream"));
    const reader = response.body.getReader();
    assert((await reader.read()).value.length);
    await reader.cancel();
    return;
  }
  if (path.endsWith("/pdf")) {
    assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0,5).toString(),"%PDF-");
    return;
  }
  if (!type.includes("json")) return;
  const result = await response.json();
  if (response.ok) assert(result.success);
  return result.data;
}
async function run() {
  const b = await db.booking.findFirstOrThrow({
    where:{userId:null,contactPhone:"9999999106",status:"CANCELLED"},
    include:{holds:true}, orderBy:{createdAt:"desc"}
  });
  const holdId = b.holds[0].id;
  const route = new URLSearchParams({fromCityId:b.fromCityId,toCityId:b.toCityId,journeyDate:b.journeyDate});
  await check("cities?q=Madras");
  await check("search?"+route);
  await check("search/bus?"+route+"&busId="+b.busId);
  for (const path of ["seats","buses"]) await check(path+"/"+b.busId+"/chart?"+route);
  await check("holds/"+holdId);
  await check("holds/"+holdId+"/status");
  await check("holds/status",{holdId});
  const actual=await check("bookings/lookup",{identifier:b.bookingNumber,contact:b.contactPhone});
  assert.equal(actual.id,b.id);
  await check("bookings/lookup",{identifier:b.bookingNumber,contact:"0000000000"},[404]);
  await check("bookings/"+b.id);
  await check("bookings/"+b.id+"/events");
  await check("bookings/"+b.id+"/status");
  await check("bookings/status/"+holdId);
  await check("bookings/status",{bookingId:b.id});
  const query = {PNR:b.providerPnrNo,TicketNo:b.providerTicketNo};
  await check("tickets/gds-details?"+new URLSearchParams(query));
  await check("tickets/gds-details",query);
  await check("tickets/booking/"+b.id);
  await check("tickets/booking/"+b.id+"/pdf");
  await check("tickets/"+b.id+"/pdf");
  await check("tickets/booking/"+b.id+"/resend",{email:"test@example.com"});
  for(const alias of ["coupons","offers"]) {
    await check(alias);
    await check(alias+"/TEST25");
    await check(alias+"/validate",{code:"TEST25",totalFare:210});
  }
  const phone="9999999107";
  const {debugOtp:otp}=await check("auth/otp/send",{phone});
  token=(await check("auth/otp/verify",{phone,otp})).tokens.accessToken;
  const ticket=await check("support/tickets",{subject:"Local refund check",description:"Verify the status of my refund",category:"REFUND"});
  await check("support/tickets");
  await check("support/tickets/"+ticket.id);
  await check("support/tickets/"+ticket.id+"/reply",{message:"Local test follow-up"});
}
run().catch(err=>{console.error(err.message);process.exitCode=1}).finally(()=>db.$disconnect());
