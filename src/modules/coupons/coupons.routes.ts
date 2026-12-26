import { Router } from 'express';
import { CouponsController } from './coupons.controller';
import { validate, optionalAuth } from '../../app/middleware';
import {
  listCouponsQuerySchema,
  validateCouponSchema,
  couponCodeParamSchema,
} from './coupons.validation';

const router = Router();
const controller = new CouponsController();

// GET /api/v1/coupons (or /api/v1/offers) - Public list of active coupons (optional auth for usage counts)
router.get('/', optionalAuth, validate({ query: listCouponsQuerySchema }), controller.listCoupons);

// GET /api/v1/coupons/my-savings - Real user coupon savings & wallet summary
router.get('/my-savings', optionalAuth, controller.getSavingsSummary);

// POST /api/v1/coupons/validate - Authoritative validation & discount calculation
router.post('/validate', optionalAuth, validate({ body: validateCouponSchema }), controller.validateCoupon);

// GET /api/v1/coupons/:code - Single coupon details & terms
router.get('/:code', optionalAuth, validate({ params: couponCodeParamSchema }), controller.getCouponByCode);

export { router as couponsRouter };
export default router;
