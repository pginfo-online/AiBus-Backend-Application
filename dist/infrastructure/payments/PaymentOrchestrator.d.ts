import { IPaymentGateway, GatewayName, PaymentIntentParams, PaymentIntentResult, PaymentOptionsParams, PaymentOptionsResult, VerifyPaymentParams, PaymentVerificationResult, ProcessRefundParams, RefundResult } from "./IPaymentGateway";
interface GatewayHealthState {
    failureCount: number;
    successCount: number;
    consecutiveFailures: number;
    lastFailureAt?: Date;
    isCircuitOpen: boolean;
    circuitOpenedAt?: Date;
}
/**
 * Single-gateway Cashfree Payment Manager with circuit breaker resilience.
 * Kept exported as PaymentOrchestrator for backward compatibility across services and tests.
 */
export declare class PaymentOrchestrator {
    private static instance;
    private adapters;
    private healthStates;
    private constructor();
    static getInstance(): PaymentOrchestrator;
    registerAdapter(adapter: IPaymentGateway): void;
    getAdapter(gateway: GatewayName): IPaymentGateway;
    /**
     * Startup check confirming Cashfree adapter readiness.
     */
    initialize(): Promise<void>;
    /**
     * Resolve the Cashfree adapter directly.
     */
    resolveGateway(requestedGateway?: string): Promise<IPaymentGateway>;
    /**
     * Create a Cashfree payment intent and track provider availability.
     */
    createPaymentIntent(params: PaymentIntentParams, requestedGateway?: string): Promise<PaymentIntentResult>;
    /**
     * Discover enabled Cashfree payment options cleanly with non-fatal fallback.
     */
    getPaymentOptions(params?: PaymentOptionsParams): Promise<PaymentOptionsResult>;
    /**
     * Cashfree payment verification.
     */
    verifyPayment(gatewayHint: GatewayName, params: VerifyPaymentParams): Promise<PaymentVerificationResult>;
    createOrderQrCode(params: import("./IPaymentGateway").CreateOrderQrParams): Promise<import("./IPaymentGateway").DynamicQrResult>;
    fetchTerminalQrCodes(params?: import("./IPaymentGateway").StaticQrQueryParams): Promise<import("./IPaymentGateway").StaticQrCodeItem[]>;
    /**
     * Cashfree refund processing.
     */
    processRefund(gatewayHint: GatewayName, params: ProcessRefundParams): Promise<RefundResult>;
    /**
     * Circuit Breaker & Health Monitoring.
     */
    isGatewayHealthy(gateway: GatewayName): boolean;
    recordSuccess(gateway: GatewayName): void;
    recordFailure(gateway: GatewayName): void;
    getHealthMetrics(): Record<string, GatewayHealthState>;
    getCashfreeMode(): "LIVE" | "TEST";
}
export {};
//# sourceMappingURL=PaymentOrchestrator.d.ts.map