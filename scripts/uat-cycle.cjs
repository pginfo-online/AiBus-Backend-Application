// Run from backend after npm run build with a disposable local DB and isolated Redis.
const assert = require("node:assert/strict");
require("dotenv").config();
const env = process.env;
assert.equal(env.AIBUS_UAT, "book-and-cancel");
assert.equal(env.GDS_CLIENT_ID, "50");
assert.equal(env.GDS_PARTNER_BASE_URL, "https://partnerapi.iamgds.com");
assert.match(new URL(env.DATABASE_URL).pathname, /^\/aibus_uat_[a-z0-9_]+$/);
assert.equal(new URL(env.REDIS_URL).hostname, "127.0.0.1");
assert.equal(new URL(env.DATABASE_URL).hostname, "localhost");
assert.equal(env.GDS_TRANSACTION_BASE_URL, "https://partnertranapi.iamgds.com");
process.env.LOG_LEVEL = "fatal";
const g = require("../dist/providers/gds/gdsAdapter").GdsAdapter.getInstance();
async function run() {
  const route = {
    fromCityId: 4562,
    toCityId: 4292,
    journeyDate: process.argv[2],
  };
  assert.match(route.journeyDate, /^\d{4}-\d\d-\d\d$/);
  console.log("Cities", (await g.getCities()).length);
  const bus = (await g.searchBuses(route)).find(
    (b) => /^GDS Demo Testpampa$/.test(b.CompanyName),
  );
  assert(bus);
  assert((await g.searchBus({ ...route, busId: bus.RouteBusId })).length);
  const c = await g.getSeatChart(bus.RouteBusId, route);
  const s = c.Layout.find((s) => s.seat_status === 1 && s.total_fare === 210);
  assert(s && !c.NonRefundable);
  const balance = await g.getBalance();
  console.log("Balance fields", Object.keys(balance));
  const h = await g.holdSeats({
    FromCityId: 4562,
    ToCityId: 4292,
    JourneyDate: route.journeyDate,
    BusId: bus.RouteBusId,
    PickUpID: c.BoardingPoints[0].PickupCode,
    DropOffID: c.DroppingPoints[0].DropoffCode,
    ContactInfo: {
      CustomerName: "Test Traveller",
      Email: "test@example.com",
      Mobile: "9999999999",
      Phone: "9999999999",
    },
    Passengers: [
      {
        Name: "Test Traveller",
        Age: 30,
        Gender: "M",
        SeatNo: s.seat_no,
        Fare: s.total_fare,
        SeatTypeId: s.seat_type,
        IsAcSeat: false,
      },
    ],
  });
  assert.equal(h.TotalFare, 210);
  console.log("Held");
  const { TicketNo, PNRNo } = await g.bookSeats(h.HoldId, 210);
  try {
    const status = await g.checkBookingStatus(h.HoldId);
    console.log("Booking status", status.Status);
    assert.equal(status.Status, 1);
    assert(await g.getBookingDetails(PNRNo, TicketNo));
  } finally {
    const quote = await g.isCancellable(TicketNo, s.seat_no, PNRNo);
    assert(quote.IsCancellable);
    const result = await g.cancelSeats({ TicketNo, PNRNo, SeatNos: s.seat_no });
    console.log(
      "Cancelled",
      result.Status,
      "refund",
      result.RefundAmount,
      "balance restored",
      JSON.stringify(await g.getBalance()) === JSON.stringify(balance),
    );
    assert.equal(result.RefundAmount, 210);
  }
}
run().then(
  () => process.exit(0),
  (e) => {
    console.error(e.message, e.stack.split("\n")[1]);
    process.exit(1);
  },
);
