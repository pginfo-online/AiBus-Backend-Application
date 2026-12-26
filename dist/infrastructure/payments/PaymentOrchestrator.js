"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PaymentOrchestrator = void 0;
const env_1 = require("../../config/env");
const logger_1 = require("../logger");
const CashfreeAdapter_1 = require("./adapters/CashfreeAdapter");
const errors_1 = require("../../shared/errors");
const gatewayLogger = logger_1.logger.child({ module: "cashfree-gateway" });
/**
 * Single-gateway Cashfree Payment Manager with circuit breaker resilience.
 * Kept exported as PaymentOrchestrator for backward compatibility across services and tests.
 */
class PaymentOrchestrator {
    static instance;
    adapters = new Map();
    healthStates = new Map();
    constructor() {
        this.registerAdapter(new CashfreeAdapter_1.CashfreeAdapter());
        this.healthStates.set("CASHFREE", {
            failureCount: 0,
            successCount: 0,
            consecutiveFailures: 0,
            isCircuitOpen: false,
        });
    }
    static getInstance() {
        if (!PaymentOrchestrator.instance) {
            PaymentOrchestrator.instance = new PaymentOrchestrator();
        }
        return PaymentOrchestrator.instance;
    }
    registerAdapter(adapter) {
        this.adapters.set(adapter.gatewayName, adapter);
    }
    getAdapter(gateway) {
        const adapter = this.adapters.get(gateway);
        if (!adapter) {
            throw new errors_1.NotFoundError(`Payment gateway adapter '${gateway}' not registered`);
        }
        return adapter;
    }
    /**
     * Startup check confirming Cashfree adapter readiness.
     */
    async initialize() {
        const adapter = this.getAdapter("CASHFREE");
        const mode = env_1.env.CASHFREE_URL === "https://api.cashfree.com" ? "LIVE" : "TEST";
        gatewayLogger.info({ configured: adapter.isConfigured(), mode }, "Cashfree payment gateway initialized");
    }
    /**
     * Resolve the Cashfree adapter directly.
     */
    async resolveGateway(requestedGateway) {
        if (requestedGateway &&
            requestedGateway !== "AUTO" &&
            requestedGateway !== "CASHFREE") {
            throw new errors_1.ValidationError("Only Cashfree payment gateway is supported");
        }
        const adapter = this.getAdapter("CASHFREE");
        if (!adapter.isConfigured() || !this.isGatewayHealthy("CASHFREE")) {
            throw new errors_1.ProviderUnavailableError("Cashfree");
        }
        return adapter;
    }
    /**
     * Create a Cashfree payment intent and track provider availability.
     */
    async createPaymentIntent(params, requestedGateway) {
        const adapter = await this.resolveGateway(requestedGateway);
        try {
            const result = await adapter.createPaymentIntent(params);
            this.recordSuccess(adapter.gatewayName);
            return result;
        }
        catch (primaryErr) {
            if (primaryErr instanceof errors_1.ValidationError ||
                primaryErr instanceof errors_1.ProviderError) {
                throw primaryErr;
            }
            const errMessage = primaryErr instanceof Error ? primaryErr.message : "Unknown error";
            gatewayLogger.error({
                err: errMessage,
                gateway: adapter.gatewayName,
                bookingId: params.bookingId,
            }, "Cashfree intent creation failed");
            this.recordFailure(adapter.gatewayName);
            throw new errors_1.ProviderUnavailableError("Cashfree");
        }
    }
    /**
     * Discover enabled Cashfree payment options cleanly with non-fatal fallback.
     */
    async getPaymentOptions(params = {}) {
        const adapter = this.getAdapter("CASHFREE");
        if (typeof adapter.getPaymentOptions === "function") {
            return adapter.getPaymentOptions(params);
        }
        const environment = env_1.env.CASHFREE_URL === "https://api.cashfree.com" ? "production" : "sandbox";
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
    async verifyPayment(gatewayHint, params) {
        const adapter = this.getAdapter(gatewayHint);
        return adapter.verifyPayment(params);
    }
    async createOrderQrCode(params) {
        const adapter = this.getAdapter("CASHFREE");
        if (typeof adapter.createOrderQrCode !== "function") {
            throw new errors_1.ProviderUnavailableError("Cashfree");
        }
        return adapter.createOrderQrCode(params);
    }
    async fetchTerminalQrCodes(params) {
        const adapter = this.getAdapter("CASHFREE");
        if (typeof adapter.fetchTerminalQrCodes !== "function") {
            throw new errors_1.ProviderUnavailableError("Cashfree");
        }
        return adapter.fetchTerminalQrCodes(params);
    }
    /**
     * Cashfree refund processing.
     */
    async processRefund(gatewayHint, params) {
        const adapter = this.getAdapter(gatewayHint);
        return adapter.processRefund(params);
    }
    /**
     * Circuit Breaker & Health Monitoring.
     */
    isGatewayHealthy(gateway) {
        const state = this.healthStates.get(gateway);
        if (!state)
            return true;
        if (state.isCircuitOpen) {
            if (state.circuitOpenedAt &&
                Date.now() - state.circuitOpenedAt.getTime() > 60000) {
                gatewayLogger.info({ gateway }, "Cashfree circuit entering HALF-OPEN state (canary test)");
                return true;
            }
            return false;
        }
        return state.consecutiveFailures < 5;
    }
    recordSuccess(gateway) {
        const state = this.healthStates.get(gateway);
        if (state) {
            state.successCount++;
            state.consecutiveFailures = 0;
            if (state.isCircuitOpen) {
                state.isCircuitOpen = false;
                gatewayLogger.info({ gateway }, "Cashfree gateway recovered — circuit CLOSED");
            }
        }
    }
    recordFailure(gateway) {
        const state = this.healthStates.get(gateway);
        if (state) {
            state.failureCount++;
            state.consecutiveFailures++;
            state.lastFailureAt = new Date();
            if (state.consecutiveFailures >= 5 && !state.isCircuitOpen) {
                state.isCircuitOpen = true;
                state.circuitOpenedAt = new Date();
                gatewayLogger.error({ gateway, consecutiveFailures: state.consecutiveFailures }, "Cashfree error threshold breached — CIRCUIT TRIPPED OPEN");
            }
        }
    }
    getHealthMetrics() {
        const result = {};
        for (const [key, val] of this.healthStates.entries()) {
            result[key] = { ...val };
        }
        return result;
    }
    getCashfreeMode() {
        return env_1.env.CASHFREE_URL === "https://api.cashfree.com" ? "LIVE" : "TEST";
    }
}
exports.PaymentOrchestrator = PaymentOrchestrator;
//# sourceMappingURL=PaymentOrchestrator.js.map