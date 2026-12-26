import { Router } from 'express';
import { PaymentsController } from './payments.controller';
import { validate, optionalAuth, authenticate, idempotencyMiddleware } from '../../app/middleware';
import { AgentStaffRole } from '@prisma/client';
import { requireAgentContext, requireAgentKycApproved, requireAgentRoles } from '../agents/agents.middleware';
import {
  createPaymentIntentSchema,
  paymentOptionsQuerySchema,
  verifyPaymentSchema,
} from './payments.validation';

const paymentsRouter = Router();
const controller = new PaymentsController();

paymentsRouter.get(
  '/options',
  optionalAuth,
  validate({ query: paymentOptionsQuerySchema }),
  controller.getPaymentOptions
);

// B2B Agent Wallet Payment — requires authenticated approved agent context
paymentsRouter.post(
  '/wallet-pay',
  authenticate,
  requireAgentContext,
  requireAgentKycApproved,
  requireAgentRoles(AgentStaffRole.OWNER, AgentStaffRole.MANAGER, AgentStaffRole.BOOKING_AGENT),
  idempotencyMiddleware(),
  validate({body: createPaymentIntentSchema.pick({bookingId: true})}),
  controller.payWithWallet
);

// Create payment intent — allows both guest and authenticated users
paymentsRouter.post(
  '/intent',
  optionalAuth,
  idempotencyMiddleware(),
  validate({ body: createPaymentIntentSchema }),
  controller.createPaymentIntent
);

// Resume must never create a replacement order, even if the client is offline for hours.
paymentsRouter.post(
  '/resume',
  optionalAuth,
  validate({ body: verifyPaymentSchema.pick({ bookingId: true, merchantTxnId: true }).extend({
    gatewayOrderId: verifyPaymentSchema.shape.gatewayOrderId.unwrap(),
  }) }),
  controller.resumePayment
);

// Verify payment
paymentsRouter.post(
  '/verify',
  optionalAuth,
  validate({ body: verifyPaymentSchema }),
  controller.verifyPayment
);

// Payment gateway webhook (Cashfree)
paymentsRouter.post(
  '/webhook/cashfree',
  controller.handleCashfreeWebhook
);
// Payment gateway return/redirect URL handler
paymentsRouter.get('/redirect', controller.handleRedirect);
paymentsRouter.post('/redirect', controller.handleRedirect);

// Cashfree Hosted & Mobile Checkout page
paymentsRouter.get('/checkout/:merchantTxnId', controller.renderCheckoutPage);


export { paymentsRouter };
export default paymentsRouter;
