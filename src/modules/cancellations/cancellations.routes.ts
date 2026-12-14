import { Router } from "express";
import { CancellationsController } from "./cancellations.controller";
import {
  authenticate,
  optionalAuth,
  validate,
} from "../../app/middleware";
import { bulkCancelSchema, cancelBookingSchema } from "../bookings/bookings.validation";

const cancellationsRouter = Router();
const controller = new CancellationsController();

// 1. Direct Mantis GDS endpoints (pass-through / diagnostics)
cancellationsRouter.get(
  "/iscancellable",
  optionalAuth,
  controller.checkDirectCancellability,
);

cancellationsRouter.post(
  "/cancelseats",
  optionalAuth,
  controller.cancelDirectSeats,
);

cancellationsRouter.get(
  "/agent-balance",
  optionalAuth,
  controller.getAgentBalance,
);

// 2. Bulk cancellation endpoints (authenticated owner only; must be registered before /:bookingId)
cancellationsRouter.post(
  "/bulk/check",
  authenticate,
  validate({ body: bulkCancelSchema }),
  controller.bulkCheckCancellability,
);

cancellationsRouter.post(
  "/bulk",
  authenticate,
  validate({ body: bulkCancelSchema }),
  controller.bulkCancelSeats,
);

// 3. Booking-specific cancellation endpoints
cancellationsRouter.get(
  "/:bookingId/check",
  optionalAuth,
  controller.checkCancellability,
);

cancellationsRouter.post(
  "/:bookingId",
  optionalAuth,
  validate({ body: cancelBookingSchema }),
  controller.cancelSeats,
);

export { cancellationsRouter };
export default cancellationsRouter;
