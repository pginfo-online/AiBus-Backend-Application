import { Router } from 'express';
import { z } from 'zod';
import { SeatsController } from './seats.controller';
import { validate } from '../../app/middleware';

const seatsRouter = Router();
const controller = new SeatsController();

const seatChartParamsSchema = z.object({
  busId: z.coerce.number().int().positive(),
});

seatsRouter.get('/:busId/chart', validate({ params: seatChartParamsSchema }), controller.getSeatChart);

export { seatsRouter };
export default seatsRouter;
