import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { env } from "../../src/config/env";
import { errorHandler } from "../../src/app/middleware/errorHandler";
import { BookingsController } from "../../src/modules/bookings/bookings.controller";
import seatsRouter from "../../src/modules/seats/seats.routes";
import { SearchService } from "../../src/modules/search/search.service";
import { CitiesService } from "../../src/modules/cities/cities.service";
import { GdsAdapter } from "../../src/providers/gds/gdsAdapter";

describe("Android booking contracts", () => {
  it("rejects mixed environments before writing a booking", async () => {
    const app = express();
    app.post("/", new BookingsController().createCheckoutSession);
    app.use(errorHandler);
    const other = env.CASHFREE_URL.includes("sandbox") ? "production" : "sandbox";
    const res = await request(app).post("/").set("X-Cashfree-Environment", other);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/environment mismatch/);
  });

  it("validates seat chart queries before supplier lookup", async () => {
    const app = express();
    app.use(seatsRouter);
    app.use(errorHandler);
    for (const query of ["fromCityId=abc", "toCityId=-2", "journeyDate=2027-02-30"]) {
      const res = await request(app).get("/42/chart?" + query);
      expect(res.status).toBe(400);
    }
  });

  it("coalesces overlapping single-service searches and clears settled requests", async () => {
    const service = SearchService.getInstance();
    const cities = vi.spyOn(CitiesService.getInstance(), "getCityPair").mockResolvedValue([undefined, undefined]);
    const lookup = vi.spyOn(GdsAdapter.getInstance(), "searchBus").mockResolvedValue([]);
    const query = { busId: 423, fromCityId: 4292, toCityId: 4562, journeyDate: "2030-12-20" };
    try {
      await Promise.all([service.searchSingleBus(query), service.searchSingleBus(query)]);
      expect(lookup).toHaveBeenCalledTimes(1);
      await service.searchSingleBus(query);
      expect(lookup).toHaveBeenCalledTimes(2);
    } finally {
      lookup.mockRestore();
      cities.mockRestore();
    }
  });
});
