import { searchSingleBusSchema } from '../search/search.validation';
import { Router } from 'express';
import { z } from 'zod';
import { SeatsController } from './seats.controller';
import { validate } from '../../app/middleware';

const seatsRouter = Router();
const controller = new SeatsController();

const seatChartParamsSchema = z.object({
  busId: z.coerce.number().int().positive(),
});

// Preserve bus-only lookups while validating any route information before caching.
const seatChartQuerySchema = searchSingleBusSchema.omit({ busId: true }).partial();
seatsRouter.get(
  '/:busId/chart',
  validate({ params: seatChartParamsSchema, query: seatChartQuerySchema }),
  controller.getSeatChart,
);

export { seatsRouter };
export default seatsRouter;
