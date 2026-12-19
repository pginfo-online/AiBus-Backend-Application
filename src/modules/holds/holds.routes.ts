import { Router } from 'express';
import { HoldsController } from './holds.controller';
import { validate, optionalAuth, idempotencyMiddleware } from '../../app/middleware';
import { holdSeatsSchema } from './holds.validation';

const holdsRouter = Router();
const controller = new HoldsController();

// Optional auth allows both guests and authenticated users to hold seats
holdsRouter.post('/', optionalAuth, idempotencyMiddleware(), validate({ body: holdSeatsSchema }), controller.holdSeats);
holdsRouter.post('/status', optionalAuth, controller.checkHoldStatus);
holdsRouter.get('/:id/status', optionalAuth, controller.checkHoldStatus);
holdsRouter.get('/:id', optionalAuth, controller.getHold);

export { holdsRouter };
export default holdsRouter;
