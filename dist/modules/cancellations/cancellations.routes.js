"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cancellationsRouter = void 0;
const express_1 = require("express");
const cancellations_controller_1 = require("./cancellations.controller");
const middleware_1 = require("../../app/middleware");
const constants_1 = require("../../shared/constants");
const bookings_validation_1 = require("../bookings/bookings.validation");
const cancellationsRouter = (0, express_1.Router)();
exports.cancellationsRouter = cancellationsRouter;
const controller = new cancellations_controller_1.CancellationsController();
// 1. Direct Mantis GDS endpoints (admin diagnostics only)
cancellationsRouter.get("/iscancellable", middleware_1.authenticate, (0, middleware_1.authorize)(constants_1.UserRole.ADMIN, constants_1.UserRole.SUPER_ADMIN), controller.checkDirectCancellability);
cancellationsRouter.post("/cancelseats", middleware_1.authenticate, (0, middleware_1.authorize)(constants_1.UserRole.ADMIN, constants_1.UserRole.SUPER_ADMIN), controller.cancelDirectSeats);
cancellationsRouter.get("/agent-balance", middleware_1.authenticate, (0, middleware_1.authorize)(constants_1.UserRole.ADMIN, constants_1.UserRole.SUPER_ADMIN), controller.getAgentBalance);
// 2. Bulk cancellation endpoints (authenticated owner only; must be registered before /:bookingId)
cancellationsRouter.post("/bulk/check", middleware_1.authenticate, (0, middleware_1.validate)({ body: bookings_validation_1.bulkCancelSchema }), controller.bulkCheckCancellability);
cancellationsRouter.post("/bulk", middleware_1.authenticate, (0, middleware_1.validate)({ body: bookings_validation_1.bulkCancelSchema }), controller.bulkCancelSeats);
// 3. Booking-specific cancellation endpoints
cancellationsRouter.get("/:bookingId/check", middleware_1.optionalAuth, controller.checkCancellability);
cancellationsRouter.post("/:bookingId", middleware_1.optionalAuth, (0, middleware_1.validate)({ body: bookings_validation_1.cancelBookingSchema }), controller.cancelSeats);
exports.default = cancellationsRouter;
//# sourceMappingURL=cancellations.routes.js.map