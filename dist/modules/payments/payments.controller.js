"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentsController = void 0;
const node_crypto_1 = require("node:crypto");
const paymentRedirect_1 = require("./paymentRedirect");
const payments_service_1 = require("./payments.service");
const response_1 = require("../../shared/utils/response");
class PaymentsController {
    paymentsService;
    constructor() {
        this.paymentsService = payments_service_1.PaymentsService.getInstance();
    }
    getPaymentOptions = async (req, res, next) => {
        try {
            const userId = req.user?.sub;
            const result = await this.paymentsService.getPaymentOptions(req.query, userId);
            response_1.ApiResponse.success(res, result, 'Cashfree payment options');
        }
        catch (error) {
            next(error);
        }
    };
    getStaticQrCodes = async (_req, res, next) => {
        try {
            const result = await this.paymentsService.getStaticTerminalQrCodes();
            response_1.ApiResponse.success(res, result, 'Static terminal UPI QR codes');
        }
        catch (error) {
            next(error);
        }
    };
    createDynamicQr = async (req, res, next) => {
        try {
            const userId = req.user?.sub;
            const result = await this.paymentsService.createDynamicQr(req.body, userId);
            response_1.ApiResponse.created(res, result, 'Dynamic UPI QR generated');
        }
        catch (error) {
            next(error);
        }
    };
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
            const intent = await this.paymentsService.createPaymentIntent({ bookingId, gateway: 'CASHFREE' }, req.user?.sub, { merchantTxnId, gatewayOrderId });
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
    handleCashfreeWebhook = async (req, res, next) => {
        try {
            const rawBody = req.rawBody;
            const result = await this.paymentsService.handleCashfreeWebhook(rawBody, req.headers);
            response_1.ApiResponse.success(res, result);
        }
        catch (error) {
            next(error);
        }
    };
    handleRedirect = async (req, res, next) => {
        try {
            const merchantTxnId = req.query.order_id ?? req.body?.order_id ?? req.query.merchantTxnId ?? req.body?.merchantTxnId;
            const bookingId = req.query.bookingId ?? req.body?.bookingId;
            const redirect = req.query.redirectUrl ?? req.body?.redirectUrl;
            const redirectUrlParam = typeof redirect === 'string' ? redirect : undefined;
            const target = new URL((0, paymentRedirect_1.paymentRedirect)(redirectUrlParam));
            if (typeof merchantTxnId === 'string')
                target.searchParams.set('merchantTxnId', merchantTxnId);
            if (typeof bookingId === 'string')
                target.searchParams.set('bookingId', bookingId);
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
            const nonce = (0, node_crypto_1.randomBytes)(18).toString('base64');
            const checkoutHtml = await this.paymentsService.generateCheckoutHtml(merchantTxnId, nonce);
            res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}' https://sdk.cashfree.com https://*.cashfree.com; frame-src https://*.cashfree.com https://sdk.cashfree.com; connect-src https://*.cashfree.com https://sdk.cashfree.com; img-src 'self' https://*.cashfree.com data: blob:; font-src 'self' https://*.cashfree.com data:; style-src 'unsafe-inline' https://*.cashfree.com; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'`);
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