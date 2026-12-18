const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
async function run() {
  const url = new URL(process.env.DATABASE_URL);
  assert(
    ["localhost", "127.0.0.1"].includes(url.hostname) &&
      url.pathname.startsWith("/aibus_uat_") &&
      process.env.AIBUS_UAT === "local",
  );
  const user = await db.user.findFirstOrThrow({
    where: { phone: "9999999101" },
  });
  const userId = user.id,
    bookingNumber = "UAT-PAST-ONLY";
  if (process.argv[2] === "remove") {
    await db.booking.deleteMany({
      where: {
        userId,
        bookingNumber,
        status: "HOLD_EXPIRED",
        providerName: "LOCAL_FIXTURE",
      },
    });
    return;
  }
  assert.equal(process.argv[2], "create");
  await db.booking.create({
    data: {
      userId,
      bookingNumber,
      status: "HOLD_EXPIRED",
      providerName: "LOCAL_FIXTURE",
      fromCityId: 4562,
      toCityId: 4292,
      fromCityName: "Madras",
      toCityName: "Bangalore",
      journeyDate: "2025-01-01",
      busId: 543,
      tripId: "fixture",
      pickupCode: "A",
      dropoffCode: "B",
      pickupLocation: "Madras",
      dropoffLocation: "Bangalore",
      pickupTime: "12:00",
      dropoffTime: "22:00",
      operatorName: "UAT expired hold",
      busType: "Test",
      totalFare: 210,
      baseFare: 210,
      serviceTax: 0,
      contactName: "Test",
      contactEmail: "test@example.com",
      contactPhone: "9999999101",
    },
  });
}
run().finally(() => db.$disconnect());
