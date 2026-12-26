import type { IPaymentGateway, PaymentIntentParams, PaymentIntentResult, PaymentMethodType, PaymentOptionsParams, PaymentOptionsResult, VerifyPaymentParams, PaymentVerificationResult, ProcessRefundParams, RefundResult, WebhookEventNormalized } from "../IPaymentGateway";
export declare function resolveCashfreeOrderPaymentMethods(mode?: PaymentMethodType): string | undefined;
export declare class CashfreeAdapter implements IPaymentGateway {
    readonly gatewayName: "CASHFREE";
    private readonly cfLogger;
    private readonly client;
    isConfigured(): boolean;
    private request;
    private resolveReturnUrl;
    createPaymentIntent(p: PaymentIntentParams): Promise<PaymentIntentResult>;
    getPaymentOptions(params?: PaymentOptionsParams): Promise<PaymentOptionsResult>;
    verifyPayment(p: VerifyPaymentParams): Promise<PaymentVerificationResult>;
    processRefund(p: ProcessRefundParams): Promise<RefundResult>;
    verifyWebhookSignature(raw: string, headers: Record<string, string | string[] | undefined>): boolean;
    static isValidSignature(raw: string, headers: Record<string, string | string[] | undefined>): boolean;
    parseWebhookPayload(raw: string): WebhookEventNormalized;
}
//# sourceMappingURL=CashfreeAdapter.d.ts.map