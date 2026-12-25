import type { IPaymentGateway, PaymentIntentParams, PaymentIntentResult, VerifyPaymentParams, PaymentVerificationResult, ProcessRefundParams, RefundResult, WebhookEventNormalized } from "../IPaymentGateway";
export declare class CashfreeAdapter implements IPaymentGateway {
    readonly gatewayName: "CASHFREE";
    private readonly cfLogger;
    private readonly client;
    isConfigured(): boolean;
    private request;
    private resolveReturnUrl;
    createPaymentIntent(p: PaymentIntentParams): Promise<PaymentIntentResult>;
    verifyPayment(p: VerifyPaymentParams): Promise<PaymentVerificationResult>;
    processRefund(p: ProcessRefundParams): Promise<RefundResult>;
    verifyWebhookSignature(raw: string, headers: Record<string, string | string[] | undefined>): boolean;
    static isValidSignature(raw: string, headers: Record<string, string | string[] | undefined>): boolean;
    parseWebhookPayload(raw: string): WebhookEventNormalized;
}
//# sourceMappingURL=CashfreeAdapter.d.ts.map