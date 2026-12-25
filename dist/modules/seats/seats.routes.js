"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.seatsRouter = void 0;
const search_validation_1 = require("../search/search.validation");
const express_1 = require("express");
const zod_1 = require("zod");
const seats_controller_1 = require("./seats.controller");
const middleware_1 = require("../../app/middleware");
const seatsRouter = (0, express_1.Router)();
exports.seatsRouter = seatsRouter;
const controller = new seats_controller_1.SeatsController();
const seatChartParamsSchema = zod_1.z.object({
    busId: zod_1.z.coerce.number().int().positive(),
});
// Preserve bus-only lookups while validating any route information before caching.
const seatChartQuerySchema = search_validation_1.searchSingleBusSchema.omit({ busId: true }).partial();
seatsRouter.get('/:busId/chart', (0, middleware_1.validate)({ params: seatChartParamsSchema, query: seatChartQuerySchema }), controller.getSeatChart);
exports.default = seatsRouter;
//# sourceMappingURL=seats.routes.js.map