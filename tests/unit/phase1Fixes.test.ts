import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { z } from "zod";
import { errorHandler } from "../../src/app/middleware/errorHandler";
import { holdSeatsSchema } from "../../src/modules/holds/holds.validation";
import cancellationsRouter from "../../src/modules/cancellations/cancellations.routes";

describe("Phase 1 backend fixes", () => {
  it("converts ZodError thrown by controllers into 400 VALIDATION_ERROR", async () => {
    const app = express();
    app.use(express.json());
    app.post("/test-zod", (req, _res, next) => {
      try {
        z.object({ businessName: z.string() }).parse(req.body);
      } catch (err) {
        next(err);
      }
    });
    app.use(errorHandler);

    const res = await request(app).post("/test-zod").send({});
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.details[0].field).toBe("businessName");
  });

  it("rejects digits in hold passenger and contact names", () => {
    const invalidPassenger = holdSeatsSchema.safeParse({
      fromCityId: 4292,
      toCityId: 4562,
      journeyDate: "2026-12-20",
      busId: 1,
      pickupId: "39436",
      dropoffId: "750",
      contactInfo: {
        customerName: "Valid Name",
        email: "user@example.com",
        phone: "9876543210",
        mobile: "9876543210",
      },
      passengers: [
        { name: "Passenger 1", age: 25, gender: "M", seatNo: "1", fare: 100 },
      ],
    });
    expect(invalidPassenger.success).toBe(false);

    const validPassenger = holdSeatsSchema.safeParse({
      fromCityId: 4292,
      toCityId: 4562,
      journeyDate: "2026-12-20",
      busId: 1,
      pickupId: "39436",
      dropoffId: "750",
      contactInfo: {
        customerName: "Kavya Menon",
        email: "user@example.com",
        phone: "9876543210",
        mobile: "9876543210",
      },
      passengers: [
        { name: "आशा पाटील", age: 25, gender: "F", seatNo: "1", fare: 100 },
      ],
    });
    expect(validPassenger.success).toBe(true);
  });

  it("blocks unauthenticated callers from direct GDS cancellation/balance endpoints", async () => {
    const app = express();
    app.use(express.json());
    app.use("/cancellations", cancellationsRouter);
    app.use(errorHandler);

    const balRes = await request(app).get("/cancellations/agent-balance");
    expect(balRes.status).toBe(401);

    const cancelCheckRes = await request(app).get("/cancellations/iscancellable?ticketNo=123&seatNos=1");
    expect(cancelCheckRes.status).toBe(401);

    const cancelPostRes = await request(app).post("/cancellations/cancelseats").send({ TicketNo: "123", SeatNos: "1" });
    expect(cancelPostRes.status).toBe(401);
  });

  it("rejects partial seatNos cancellation requests on check and cancel routes", async () => {
    const app = express();
    app.use(express.json());
    app.use("/cancellations", cancellationsRouter);
    app.use(errorHandler);

    const checkRes = await request(app).get("/cancellations/BOOK-1/check?seatNos=A1");
    expect(checkRes.status).toBe(400);
    expect(checkRes.body.error.code).toBe("VALIDATION_ERROR");

    const postRes = await request(app).post("/cancellations/BOOK-1").send({ seatNos: ["A1"] });
    expect(postRes.status).toBe(400);
    expect(postRes.body.error.code).toBe("VALIDATION_ERROR");
  });
});
