"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentsRouter = void 0;
const express_1 = require("express");
const env_1 = require("../../config/env");
const errors_1 = require("../../shared/errors");
const payments_controller_1 = require("./payments.controller");
const middleware_1 = require("../../app/middleware");
const client_1 = require("@prisma/client");
const agents_middleware_1 = require("../agents/agents.middleware");
const payments_validation_1 = require("./payments.validation");
const paymentsRouter = (0, express_1.Router)();
exports.paymentsRouter = paymentsRouter;
const controller = new payments_controller_1.PaymentsController();
const cashfreeEnvironment = (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = req.get('X-Cashfree-Environment');
    const actual = env_1.env.CASHFREE_URL === 'https://api.cashfree.com' ? 'production' : 'sandbox';
    if (expected && expected !== actual)
        return next(new errors_1.ConflictError('Payment environment mismatch.'));
    next();
};
paymentsRouter.get('/options', cashfreeEnvironment, middleware_1.optionalAuth, (0, middleware_1.validate)({ query: payments_validation_1.paymentOptionsQuerySchema }), controller.getPaymentOptions);
paymentsRouter.get('/qr/static', cashfreeEnvironment, middleware_1.optionalAuth, controller.getStaticQrCodes);
paymentsRouter.post('/qr', cashfreeEnvironment, middleware_1.optionalAuth, (0, middleware_1.validate)({ body: payments_validation_1.createDynamicQrSchema }), controller.createDynamicQr);
// B2B Agent Wallet Payment — requires authenticated approved agent context
paymentsRouter.post('/wallet-pay', middleware_1.authenticate, agents_middleware_1.requireAgentContext, agents_middleware_1.requireAgentKycApproved, (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.BOOKING_AGENT), (0, middleware_1.idempotencyMiddleware)(), (0, middleware_1.validate)({ body: payments_validation_1.createPaymentIntentSchema.pick({ bookingId: true }) }), controller.payWithWallet);
// Create payment intent — allows both guest and authenticated users
paymentsRouter.post('/intent', cashfreeEnvironment, middleware_1.optionalAuth, (0, middleware_1.idempotencyMiddleware)(24, { replayBody: false }), (0, middleware_1.validate)({ body: payments_validation_1.createPaymentIntentSchema }), controller.createPaymentIntent);
// Resume must never create a replacement order, even if the client is offline for hours.
paymentsRouter.post('/resume', cashfreeEnvironment, middleware_1.optionalAuth, (0, middleware_1.validate)({ body: payments_validation_1.verifyPaymentSchema.pick({ bookingId: true, merchantTxnId: true }).extend({
        gatewayOrderId: payments_validation_1.verifyPaymentSchema.shape.gatewayOrderId.unwrap(),
    }) }), controller.resumePayment);
// Verify payment
paymentsRouter.post('/verify', cashfreeEnvironment, middleware_1.optionalAuth, (0, middleware_1.validate)({ body: payments_validation_1.verifyPaymentSchema }), controller.verifyPayment);
// Payment gateway webhook (Cashfree)
paymentsRouter.post('/webhook/cashfree', controller.handleCashfreeWebhook);
// Payment gateway return/redirect URL handler
paymentsRouter.get('/redirect', controller.handleRedirect);
paymentsRouter.post('/redirect', controller.handleRedirect);
// Cashfree Hosted & Mobile Checkout page
paymentsRouter.get('/checkout/:merchantTxnId', controller.renderCheckoutPage);
exports.default = paymentsRouter;
//# sourceMappingURL=payments.routes.js.map