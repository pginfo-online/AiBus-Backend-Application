"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentsRouter = void 0;
const express_1 = require("express");
const payments_controller_1 = require("./payments.controller");
const middleware_1 = require("../../app/middleware");
const client_1 = require("@prisma/client");
const agents_middleware_1 = require("../agents/agents.middleware");
const payments_validation_1 = require("./payments.validation");
const paymentsRouter = (0, express_1.Router)();
exports.paymentsRouter = paymentsRouter;
const controller = new payments_controller_1.PaymentsController();
paymentsRouter.get('/options', middleware_1.optionalAuth, (0, middleware_1.validate)({ query: payments_validation_1.paymentOptionsQuerySchema }), controller.getPaymentOptions);
// B2B Agent Wallet Payment — requires authenticated approved agent context
paymentsRouter.post('/wallet-pay', middleware_1.authenticate, agents_middleware_1.requireAgentContext, agents_middleware_1.requireAgentKycApproved, (0, agents_middleware_1.requireAgentRoles)(client_1.AgentStaffRole.OWNER, client_1.AgentStaffRole.MANAGER, client_1.AgentStaffRole.BOOKING_AGENT), (0, middleware_1.idempotencyMiddleware)(), (0, middleware_1.validate)({ body: payments_validation_1.createPaymentIntentSchema.pick({ bookingId: true }) }), controller.payWithWallet);
// Create payment intent — allows both guest and authenticated users
paymentsRouter.post('/intent', middleware_1.optionalAuth, (0, middleware_1.idempotencyMiddleware)(), (0, middleware_1.validate)({ body: payments_validation_1.createPaymentIntentSchema }), controller.createPaymentIntent);
// Resume must never create a replacement order, even if the client is offline for hours.
paymentsRouter.post('/resume', middleware_1.optionalAuth, (0, middleware_1.validate)({ body: payments_validation_1.verifyPaymentSchema.pick({ bookingId: true, merchantTxnId: true }).extend({
        gatewayOrderId: payments_validation_1.verifyPaymentSchema.shape.gatewayOrderId.unwrap(),
    }) }), controller.resumePayment);
// Verify payment
paymentsRouter.post('/verify', middleware_1.optionalAuth, (0, middleware_1.validate)({ body: payments_validation_1.verifyPaymentSchema }), controller.verifyPayment);
// Payment gateway webhook (Cashfree)
paymentsRouter.post('/webhook/cashfree', controller.handleCashfreeWebhook);
// Payment gateway return/redirect URL handler
paymentsRouter.get('/redirect', controller.handleRedirect);
paymentsRouter.post('/redirect', controller.handleRedirect);
// Cashfree Hosted & Mobile Checkout page
paymentsRouter.get('/checkout/:merchantTxnId', controller.renderCheckoutPage);
exports.default = paymentsRouter;
//# sourceMappingURL=payments.routes.js.map