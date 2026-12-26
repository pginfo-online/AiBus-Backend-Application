import { env } from "../../config/env";
import { logger } from "../logger";
import {
  IPaymentGateway,
  GatewayName,
  PaymentIntentParams,
  PaymentIntentResult,
  PaymentOptionsParams,
  PaymentOptionsResult,
  VerifyPaymentParams,
  PaymentVerificationResult,
  ProcessRefundParams,
  RefundResult,
} from "./IPaymentGateway";
import { CashfreeAdapter } from "./adapters/CashfreeAdapter";
import {
  NotFoundError,
  ValidationError,
  ProviderError,
  ProviderUnavailableError,
} from "../../shared/errors";

const gatewayLogger = logger.child({ module: "cashfree-gateway" });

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
export class PaymentOrchestrator {
  private static instance: PaymentOrchestrator;
  private adapters = new Map<GatewayName, IPaymentGateway>();
  private healthStates = new Map<GatewayName, GatewayHealthState>();

  private constructor() {
    this.registerAdapter(new CashfreeAdapter());

    this.healthStates.set("CASHFREE", {
      failureCount: 0,
      successCount: 0,
      consecutiveFailures: 0,
      isCircuitOpen: false,
    });
  }

  public static getInstance(): PaymentOrchestrator {
    if (!PaymentOrchestrator.instance) {
      PaymentOrchestrator.instance = new PaymentOrchestrator();
    }
    return PaymentOrchestrator.instance;
  }

  public registerAdapter(adapter: IPaymentGateway): void {
    this.adapters.set(adapter.gatewayName, adapter);
  }

  public getAdapter(gateway: GatewayName): IPaymentGateway {
    const adapter = this.adapters.get(gateway);
    if (!adapter) {
      throw new NotFoundError(
        `Payment gateway adapter '${gateway}' not registered`,
      );
    }
    return adapter;
  }

  /**
   * Startup check confirming Cashfree adapter readiness.
   */
  public async initialize(): Promise<void> {
    const adapter = this.getAdapter("CASHFREE");
    const mode =
      env.CASHFREE_URL === "https://api.cashfree.com" ? "LIVE" : "TEST";
    gatewayLogger.info(
      { configured: adapter.isConfigured(), mode },
      "Cashfree payment gateway initialized",
    );
  }

  /**
   * Resolve the Cashfree adapter directly.
   */
  public async resolveGateway(
    requestedGateway?: string,
  ): Promise<IPaymentGateway> {
    if (
      requestedGateway &&
      requestedGateway !== "AUTO" &&
      requestedGateway !== "CASHFREE"
    ) {
      throw new ValidationError("Only Cashfree payment gateway is supported");
    }

    const adapter = this.getAdapter("CASHFREE");
    if (!adapter.isConfigured() || !this.isGatewayHealthy("CASHFREE")) {
      throw new ProviderUnavailableError("Cashfree");
    }

    return adapter;
  }

  /**
   * Create a Cashfree payment intent and track provider availability.
   */
  public async createPaymentIntent(
    params: PaymentIntentParams,
    requestedGateway?: string,
  ): Promise<PaymentIntentResult> {
    const adapter = await this.resolveGateway(requestedGateway);

    try {
      const result = await adapter.createPaymentIntent(params);
      this.recordSuccess(adapter.gatewayName);
      return result;
    } catch (primaryErr: unknown) {
      if (
        primaryErr instanceof ValidationError ||
        primaryErr instanceof ProviderError
      ) {
        throw primaryErr;
      }
      const errMessage =
        primaryErr instanceof Error ? primaryErr.message : "Unknown error";
      gatewayLogger.error(
        {
          err: errMessage,
          gateway: adapter.gatewayName,
          bookingId: params.bookingId,
        },
        "Cashfree intent creation failed",
      );
      this.recordFailure(adapter.gatewayName);

      throw new ProviderUnavailableError("Cashfree");
    }
  }

  /**
   * Discover enabled Cashfree payment options cleanly with non-fatal fallback.
   */
  public async getPaymentOptions(
    params: PaymentOptionsParams = {},
  ): Promise<PaymentOptionsResult> {
    const adapter = this.getAdapter("CASHFREE");
    if (typeof adapter.getPaymentOptions === "function") {
      return adapter.getPaymentOptions(params);
    }
    const environment =
      env.CASHFREE_URL === "https://api.cashfree.com" ? "production" : "sandbox";
    return {
      gateway: "CASHFREE",
      environment,
      source: "catalog",
      enabledModes: ["UPI", "CARD", "NETBANKING", "WALLET", "PAY_LATER"],
      upi: [],
      cards: [],
      netbanking: [],
      wallets: [],
      payLater: [],
      emi: [],
    };
  }

  /**
   * Cashfree payment verification.
   */
  public async verifyPayment(
    gatewayHint: GatewayName,
    params: VerifyPaymentParams,
  ): Promise<PaymentVerificationResult> {
    const adapter = this.getAdapter(gatewayHint);
    return adapter.verifyPayment(params);
  }

  public async createOrderQrCode(params: import("./IPaymentGateway").CreateOrderQrParams) {
    const adapter = this.getAdapter("CASHFREE");
    if (typeof adapter.createOrderQrCode !== "function") {
      throw new ProviderUnavailableError("Cashfree");
    }
    return adapter.createOrderQrCode(params);
  }

  public async fetchTerminalQrCodes(params?: import("./IPaymentGateway").StaticQrQueryParams) {
    const adapter = this.getAdapter("CASHFREE");
    if (typeof adapter.fetchTerminalQrCodes !== "function") {
      throw new ProviderUnavailableError("Cashfree");
    }
    return adapter.fetchTerminalQrCodes(params);
  }

  /**
   * Cashfree refund processing.
   */
  public async processRefund(
    gatewayHint: GatewayName,
    params: ProcessRefundParams,
  ): Promise<RefundResult> {
    const adapter = this.getAdapter(gatewayHint);
    return adapter.processRefund(params);
  }

  /**
   * Circuit Breaker & Health Monitoring.
   */
  public isGatewayHealthy(gateway: GatewayName): boolean {
    const state = this.healthStates.get(gateway);
    if (!state) return true;

    if (state.isCircuitOpen) {
      if (
        state.circuitOpenedAt &&
        Date.now() - state.circuitOpenedAt.getTime() > 60000
      ) {
        gatewayLogger.info(
          { gateway },
          "Cashfree circuit entering HALF-OPEN state (canary test)",
        );
        return true;
      }
      return false;
    }

    return state.consecutiveFailures < 5;
  }

  public recordSuccess(gateway: GatewayName): void {
    const state = this.healthStates.get(gateway);
    if (state) {
      state.successCount++;
      state.consecutiveFailures = 0;
      if (state.isCircuitOpen) {
        state.isCircuitOpen = false;
        gatewayLogger.info(
          { gateway },
          "Cashfree gateway recovered — circuit CLOSED",
        );
      }
    }
  }

  public recordFailure(gateway: GatewayName): void {
    const state = this.healthStates.get(gateway);
    if (state) {
      state.failureCount++;
      state.consecutiveFailures++;
      state.lastFailureAt = new Date();

      if (state.consecutiveFailures >= 5 && !state.isCircuitOpen) {
        state.isCircuitOpen = true;
        state.circuitOpenedAt = new Date();
        gatewayLogger.error(
          { gateway, consecutiveFailures: state.consecutiveFailures },
          "Cashfree error threshold breached — CIRCUIT TRIPPED OPEN",
        );
      }
    }
  }

  public getHealthMetrics(): Record<string, GatewayHealthState> {
    const result: Record<string, GatewayHealthState> = {};
    for (const [key, val] of this.healthStates.entries()) {
      result[key] = { ...val };
    }
    return result;
  }

  public getCashfreeMode(): "LIVE" | "TEST" {
    return env.CASHFREE_URL === "https://api.cashfree.com" ? "LIVE" : "TEST";
  }
}
