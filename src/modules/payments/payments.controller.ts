import { randomBytes } from 'node:crypto';
import { paymentRedirect } from './paymentRedirect';
import { Request, Response, NextFunction } from 'express';
import { PaymentsService } from './payments.service';
import { ApiResponse } from '../../shared/utils/response';

export class PaymentsController {
  private paymentsService: PaymentsService;

  constructor() {
    this.paymentsService = PaymentsService.getInstance();
  }

  public getPaymentOptions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.sub;
      const result = await this.paymentsService.getPaymentOptions(req.query as any, userId);
      ApiResponse.success(res, result, 'Cashfree payment options');
    } catch (error) {
      next(error);
    }
  };

  public getStaticQrCodes = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.paymentsService.getStaticTerminalQrCodes();
      ApiResponse.success(res, result, 'Static terminal UPI QR codes');
    } catch (error) {
      next(error);
    }
  };

  public createDynamicQr = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.sub;
      const result = await this.paymentsService.createDynamicQr(req.body, userId);
      ApiResponse.created(res, result, 'Dynamic UPI QR generated');
    } catch (error) {
      next(error);
    }
  };

  public createPaymentIntent = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.sub;
      const result = await this.paymentsService.createPaymentIntent(req.body, userId);
      ApiResponse.created(res, result, 'Payment intent created');
    } catch (error) {
      next(error);
    }
  };

  public payWithWallet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const bookingId = req.body.bookingId;
      const agentId = (req as any).agentId;
      const userId = (req as any).user?.sub;
      const result = await this.paymentsService.payWithWallet(bookingId, agentId, userId);
      ApiResponse.success(res, result, 'Wallet payment successful and booking confirmed');
    } catch (error) {
      next(error);
    }
  };

  public resumePayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { bookingId, merchantTxnId, gatewayOrderId } = req.body;
      const intent = await this.paymentsService.createPaymentIntent(
        { bookingId, gateway: 'CASHFREE' }, req.user?.sub, { merchantTxnId, gatewayOrderId },
      );
      ApiResponse.success(res, intent);
    } catch (error) {
      next(error);
    }
  };

  public verifyPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.paymentsService.verifyPayment(req.body, (req as any).user?.sub);
      ApiResponse.success(res, result, 'Current payment and booking status');
    } catch (error) {
      next(error);
    }
  };

  public handleCashfreeWebhook = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawBody = (req as any).rawBody;
      const result = await this.paymentsService.handleCashfreeWebhook(rawBody, req.headers as any);
      ApiResponse.success(res, result);
    } catch (error) {
      next(error);
    }
  };

  public handleRedirect = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const merchantTxnId = req.query.order_id ?? req.body?.order_id ?? req.query.merchantTxnId ?? req.body?.merchantTxnId;
      const bookingId = req.query.bookingId ?? req.body?.bookingId;
      const redirect = req.query.redirectUrl ?? req.body?.redirectUrl;
      const redirectUrlParam = typeof redirect === 'string' ? redirect : undefined;
      const target = new URL(paymentRedirect(redirectUrlParam));
      if (typeof merchantTxnId === 'string') target.searchParams.set('merchantTxnId', merchantTxnId);
      if (typeof bookingId === 'string') target.searchParams.set('bookingId', bookingId);
      const frontendUrl = target.toString();
      res.redirect(frontendUrl);
    } catch (error) {
      next(error);
    }
  };

  public renderCheckoutPage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const merchantTxnId = String(req.params.merchantTxnId || '');
      const nonce = randomBytes(18).toString('base64');
      const checkoutHtml = await this.paymentsService.generateCheckoutHtml(merchantTxnId, nonce);
      res.setHeader(
        'Content-Security-Policy',
        `default-src 'none'; script-src 'nonce-${nonce}' https://sdk.cashfree.com https://*.cashfree.com; frame-src https://*.cashfree.com https://sdk.cashfree.com; connect-src https://*.cashfree.com https://sdk.cashfree.com; img-src 'self' https://*.cashfree.com data: blob:; font-src 'self' https://*.cashfree.com data:; style-src 'unsafe-inline' https://*.cashfree.com; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'`
      );
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(checkoutHtml);
    } catch (error) {
      next(error);
    }
  };
}
