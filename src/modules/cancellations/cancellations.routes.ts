import { Router } from "express";
import { CancellationsController } from "./cancellations.controller";
import {
  authenticate,
  authorize,
  optionalAuth,
  validate,
} from "../../app/middleware";
import { UserRole } from "../../shared/constants";
import { bulkCancelSchema, cancelBookingSchema } from "../bookings/bookings.validation";

const cancellationsRouter = Router();
const controller = new CancellationsController();

// 1. Direct Mantis GDS endpoints (admin diagnostics only)
cancellationsRouter.get(
  "/iscancellable",
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  controller.checkDirectCancellability,
);

cancellationsRouter.post(
  "/cancelseats",
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
  controller.cancelDirectSeats,
);

cancellationsRouter.get(
  "/agent-balance",
  authenticate,
  authorize(UserRole.ADMIN, UserRole.SUPER_ADMIN),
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
