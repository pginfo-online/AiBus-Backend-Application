"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ticketsRouter = void 0;
const zod_1 = require("zod");
const express_1 = require("express");
const tickets_controller_1 = require("./tickets.controller");
const middleware_1 = require("../../app/middleware");
const ticketsRouter = (0, express_1.Router)();
exports.ticketsRouter = ticketsRouter;
const controller = new tickets_controller_1.TicketsController();
ticketsRouter.use((_req, res, next) => {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
});
ticketsRouter.get("/gds-details", middleware_1.optionalAuth, controller.getGdsBookingDetails);
ticketsRouter.post("/gds-details", middleware_1.optionalAuth, controller.getGdsBookingDetails);
ticketsRouter.get("/booking/:bookingId", middleware_1.optionalAuth, controller.getTicketByBookingId);
ticketsRouter.get("/booking/:bookingId/pdf", middleware_1.optionalAuth, controller.downloadTicketPdf);
ticketsRouter.post("/booking/:bookingId/resend", middleware_1.optionalAuth, (0, middleware_1.validate)({ body: zod_1.z.object({ email: zod_1.z.string().trim().email().max(254).optional() }) }), controller.resendTicketEmail);
ticketsRouter.get("/number/:ticketNumber", middleware_1.authenticate, controller.getTicketByTicketNumber);
ticketsRouter.get("/:id/pdf", middleware_1.optionalAuth, controller.downloadTicketPdf);
exports.default = ticketsRouter;
//# sourceMappingURL=tickets.routes.js.map