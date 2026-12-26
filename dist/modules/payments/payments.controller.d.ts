import { Request, Response, NextFunction } from 'express';
export declare class PaymentsController {
    private paymentsService;
    constructor();
    getPaymentOptions: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    getStaticQrCodes: (_req: Request, res: Response, next: NextFunction) => Promise<void>;
    createDynamicQr: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    createPaymentIntent: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    payWithWallet: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    resumePayment: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    verifyPayment: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    handleCashfreeWebhook: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    handleRedirect: (req: Request, res: Response, next: NextFunction) => Promise<void>;
    renderCheckoutPage: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}
//# sourceMappingURL=payments.controller.d.ts.map