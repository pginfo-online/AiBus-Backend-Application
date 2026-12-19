import { Router } from "express";
import { z } from "zod";
import { CancellationsController } from "./cancellations.controller";
import {
  authenticate,
  authorize,
  idempotencyMiddleware,
  optionalAuth,
  validate,
} from "../../app/middleware";
import { UserRole } from "../../shared/constants";
import { bulkCancelSchema, cancelBookingSchema } from "../bookings/bookings.validation";

const bookingParamSchema = z.object({
  bookingId: z.string().trim().min(1).max(64),
});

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
  idempotencyMiddleware(),
  validate({ body: bulkCancelSchema }),
  controller.bulkCancelSeats,
);

// 3. Booking-specific cancellation endpoints (full ticket only)
cancellationsRouter.get(
  "/:bookingId/check",
  optionalAuth,
  validate({ params: bookingParamSchema }),
  controller.checkCancellability,
);

cancellationsRouter.post(
  "/:bookingId",
  optionalAuth,
  idempotencyMiddleware(),
  validate({ params: bookingParamSchema, body: cancelBookingSchema }),
  controller.cancelSeats,
);

export { cancellationsRouter };
export default cancellationsRouter;
