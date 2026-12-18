import { z } from "zod";
import { Router } from "express";
import { TicketsController } from "./tickets.controller";
import { optionalAuth, authenticate, validate } from "../../app/middleware";

const ticketsRouter = Router();
const controller = new TicketsController();
ticketsRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

ticketsRouter.get(
  "/gds-details",
  optionalAuth,
  controller.getGdsBookingDetails,
);
ticketsRouter.post(
  "/gds-details",
  optionalAuth,
  controller.getGdsBookingDetails,
);
ticketsRouter.get(
  "/booking/:bookingId",
  optionalAuth,
  controller.getTicketByBookingId,
);
ticketsRouter.get(
  "/booking/:bookingId/pdf",
  optionalAuth,
  controller.downloadTicketPdf,
);
ticketsRouter.post(
  "/booking/:bookingId/resend",
  optionalAuth,
  validate({ body: z.object({ email: z.string().trim().email().max(254).optional() }) }),
  controller.resendTicketEmail,
);
ticketsRouter.get(
  "/number/:ticketNumber",
  authenticate,
  controller.getTicketByTicketNumber,
);
ticketsRouter.get("/:id/pdf", optionalAuth, controller.downloadTicketPdf);

export { ticketsRouter };
export default ticketsRouter;
