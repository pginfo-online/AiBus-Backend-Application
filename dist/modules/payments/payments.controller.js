"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentsController = void 0;
const paymentRedirect_1 = require("./paymentRedirect");
const payments_service_1 = require("./payments.service");
const response_1 = require("../../shared/utils/response");
class PaymentsController {
    paymentsService;
    constructor() {
        this.paymentsService = payments_service_1.PaymentsService.getInstance();
    }
    createPaymentIntent = async (req, res, next) => {
        try {
            const userId = req.user?.sub;
            const result = await this.paymentsService.createPaymentIntent(req.body, userId);
            response_1.ApiResponse.created(res, result, 'Payment intent created');
        }
        catch (error) {
            next(error);
        }
    };
    payWithWallet = async (req, res, next) => {
        try {
            const bookingId = req.body.bookingId;
            const agentId = req.agentId;
            const userId = req.user?.sub;
            const result = await this.paymentsService.payWithWallet(bookingId, agentId, userId);
            response_1.ApiResponse.success(res, result, 'Wallet payment successful and booking confirmed');
        }
        catch (error) {
            next(error);
        }
    };
    resumePayment = async (req, res, next) => {
        try {
            const { bookingId, merchantTxnId, gatewayOrderId } = req.body;
            const intent = await this.paymentsService.createPaymentIntent({ bookingId, gateway: 'RAZORPAY' }, req.user?.sub, { merchantTxnId, gatewayOrderId });
            response_1.ApiResponse.success(res, intent);
        }
        catch (error) {
            next(error);
        }
    };
    verifyPayment = async (req, res, next) => {
        try {
            const result = await this.paymentsService.verifyPayment(req.body, req.user?.sub);
            response_1.ApiResponse.success(res, result, 'Current payment and booking status');
        }
        catch (error) {
            next(error);
        }
    };
    handleRazorpayWebhook = async (req, res, next) => {
        try {
            const rawBody = req.rawBody;
            const result = await this.paymentsService.handleRazorpayWebhook(rawBody, req.headers);
            response_1.ApiResponse.success(res, result);
        }
        catch (error) {
            next(error);
        }
    };
    handleRedirect = async (req, res, next) => {
        try {
            const merchantTxnId = (req.query.merchantOrderId || req.query.merchantTxnId || req.body?.merchantOrderId || req.body?.merchantTxnId || req.query.transactionId || '');
            const bookingId = (req.query.bookingId || req.body?.bookingId || '');
            const redirectUrlParam = (req.query.redirectUrl || req.body?.redirectUrl || '');
            if (redirectUrlParam && (redirectUrlParam.startsWith('aibus://') || redirectUrlParam.startsWith('exp://'))) {
                const validated = (0, paymentRedirect_1.paymentRedirect)(redirectUrlParam);
                const target = new URL(validated);
                target.searchParams.set('merchantTxnId', merchantTxnId);
                target.searchParams.set('bookingId', bookingId);
                res.redirect(target.toString());
                return;
            }
            const target = new URL((0, paymentRedirect_1.paymentRedirect)(redirectUrlParam));
            target.searchParams.set('merchantTxnId', merchantTxnId);
            target.searchParams.set('bookingId', bookingId);
            for (const key of ['razorpay_order_id', 'razorpay_payment_id', 'razorpay_signature']) {
                const value = req.body?.[key] || req.query?.[key];
                if (typeof value === 'string')
                    target.searchParams.set(key, value);
            }
            const frontendUrl = target.toString();
            res.redirect(frontendUrl);
        }
        catch (error) {
            next(error);
        }
    };
    renderCheckoutPage = async (req, res, next) => {
        try {
            const merchantTxnId = String(req.params.merchantTxnId || '');
            const redirectUrlParam = req.query.redirectUrl || undefined;
            const checkoutHtml = await this.paymentsService.generateCheckoutHtml(merchantTxnId, redirectUrlParam);
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Referrer-Policy', 'no-referrer');
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.send(checkoutHtml);
        }
        catch (error) {
            next(error);
        }
    };
}
exports.PaymentsController = PaymentsController;
//# sourceMappingURL=payments.controller.js.map