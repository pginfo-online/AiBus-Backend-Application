"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CashfreeAdapter = void 0;
exports.resolveCashfreeOrderPaymentMethods = resolveCashfreeOrderPaymentMethods;
const errors_1 = require("../../../shared/errors");
const logger_1 = require("../../logger");
const axios_1 = __importDefault(require("axios"));
const lossless_json_1 = require("lossless-json");
// Cashfree sends the same ID as a number in some webhook versions and a
// decimal string in others. Preserve the original digits before Zod validation.
function gatewayJson(raw) {
    return (0, lossless_json_1.parse)(raw, null, (digits) => {
        const n = Number(digits);
        return /^\d+$/.test(digits) && !Number.isSafeInteger(n) ? digits : n;
    });
}
const node_crypto_1 = require("node:crypto");
const zod_1 = require("zod");
const env_1 = require("../../../config/env");
function resolveCashfreeOrderPaymentMethods(mode) {
    switch (mode) {
        case "UPI":
            return "upi";
        case "CARD":
            return "cc,dc,ccc,ppc";
        case "NETBANKING":
            return "nb";
        case "WALLET":
            return "app";
        case "PAY_LATER":
            return "paylater";
        case "EMI":
            return "emi";
        default:
            return undefined;
    }
}
function normalizeChoice(category, raw) {
    const codeRaw = raw.code ?? raw.bank_code ?? raw.nick ?? raw.channel ?? raw.id ?? raw.name;
    const code = codeRaw !== undefined && codeRaw !== null ? String(codeRaw).trim() : "";
    const displayRaw = raw.display ??
        raw.displayName ??
        raw.name ??
        raw.bank_name ??
        raw.provider ??
        raw.nick ??
        code;
    const displayName = displayRaw !== undefined && displayRaw !== null ? String(displayRaw).trim() : "";
    if (!code || !displayName)
        return null;
    const nick = typeof raw.nick === "string" && raw.nick.trim() ? raw.nick.trim() : undefined;
    const group = typeof raw.paymentGroup === "string" && raw.paymentGroup.trim()
        ? raw.paymentGroup.trim()
        : typeof raw.group === "string" && raw.group.trim()
            ? raw.group.trim()
            : undefined;
    return {
        category,
        code,
        displayName,
        ...(nick ? { nick } : {}),
        ...(group ? { group } : {}),
    };
}
function dedupeChoices(items) {
    const seen = new Set();
    const out = [];
    for (const item of items) {
        const key = `${item.category}:${item.code.toLowerCase()}`;
        if (!seen.has(key)) {
            seen.add(key);
            out.push(item);
        }
    }
    return out;
}
const id = zod_1.z.string().regex(/^[a-zA-Z0-9_-]{3,45}$/);
const cfId = zod_1.z
    .union([zod_1.z.string().regex(/^\d+$/), zod_1.z.number().int().positive()])
    .transform(String);
const money = zod_1.z.number().positive().multipleOf(0.01);
const orderSchema = zod_1.z.object({
    cf_order_id: cfId.optional(),
    order_id: id,
    order_amount: money,
    order_currency: zod_1.z.literal("INR"),
    order_status: zod_1.z.string(),
    payment_session_id: zod_1.z.string().regex(/^\S+$/).nullish(),
    customer_details: zod_1.z.object({ customer_id: zod_1.z.string() }),
    order_tags: zod_1.z.record(zod_1.z.string(), zod_1.z.string()).nullish(),
});
const orderPayQrSchema = zod_1.z.object({
    cf_payment_id: cfId,
    channel: zod_1.z.string().optional(),
    payment_method: zod_1.z.string().optional(),
    payment_amount: money.optional(),
    data: zod_1.z.object({
        url: zod_1.z.string().nullish(),
        payload: zod_1.z.object({
            qrcode: zod_1.z.string().min(10),
        }).passthrough(),
    }),
}).passthrough();
const terminalTxQrSchema = zod_1.z.object({
    cf_payment_id: cfId,
    cf_order_id: cfId.optional(),
    payment_amount: money.optional(),
    payment_method: zod_1.z.string().optional(),
    payment_url: zod_1.z.string().nullish(),
    qrcode: zod_1.z.string().min(10),
}).passthrough();
const terminalStaticQrSchema = zod_1.z.object({
    bank_name: zod_1.z.string().min(1),
    qrcode: zod_1.z.string().min(10),
    qrcode_content: zod_1.z.string().nullish(),
    qrcode_status: zod_1.z.string().min(1),
    vpa: zod_1.z.string().min(3),
}).passthrough();
function normalizeQrCodeImage(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith("data:image/") || trimmed.startsWith("https://")) {
        return trimmed;
    }
    return `data:image/png;base64,${trimmed}`;
}
const paymentSchema = zod_1.z.object({
    order_id: id,
    cf_payment_id: cfId,
    payment_status: zod_1.z.string(),
    payment_amount: money,
    payment_currency: zod_1.z.string(),
    payment_group: zod_1.z.string().nullish(),
    is_captured: zod_1.z.literal(true),
});
const refundSchema = zod_1.z.object({
    order_id: id,
    refund_id: id,
    cf_refund_id: cfId,
    cf_payment_id: cfId,
    refund_amount: money,
    refund_status: zod_1.z.string(),
    refund_currency: zod_1.z.literal("INR"),
});
// A stable UUID for each distinct mutation, including retries after an ambiguous timeout.
function requestKey(operation) {
    const hex = (0, node_crypto_1.createHash)("sha256").update(operation).digest("hex");
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        "5" + hex.slice(13, 16),
        "8" + hex.slice(17, 20),
        hex.slice(20, 32),
    ].join("-");
}
class CashfreeAdapter {
    gatewayName = "CASHFREE";
    cfLogger = logger_1.logger.child({ module: "cashfree-adapter" });
    client = axios_1.default.create({
        baseURL: env_1.env.CASHFREE_URL + "/pg",
        timeout: 8000,
        transformResponse: [(body) => {
                if (typeof body !== "string" || !body.trim())
                    return body;
                try {
                    return gatewayJson(body);
                }
                catch {
                    throw new Error("Invalid Cashfree response");
                }
            }],
        maxRedirects: 0,
        maxContentLength: 1024 * 1024,
        headers: {
            "x-client-id": env_1.env.CASHFREE_CLIENT_ID,
            "x-client-secret": env_1.env.CASHFREE_CLIENT_SECRET,
            "x-api-version": env_1.env.CASHFREE_API_VERSION,
        },
    });
    isConfigured() {
        return Boolean(env_1.env.CASHFREE_CLIENT_ID && env_1.env.CASHFREE_CLIENT_SECRET);
    }
    async request(path, body, key, opts) {
        if (!this.isConfigured())
            throw new Error("Cashfree is not configured");
        try {
            const result = await this.client.request({
                url: path,
                method: body ? "POST" : "GET",
                data: body,
                params: opts?.params,
                headers: {
                    ...(key ? { "x-idempotency-key": requestKey(key) } : {}),
                    ...(opts?.headers ?? {}),
                },
            });
            return result.data;
        }
        catch (err) {
            // Axios errors can include the entire request, including merchant secrets.
            const status = axios_1.default.isAxiosError(err) ? err.response?.status : undefined;
            if (status === 409 && key && body)
                return this.request(path + "/" + id.parse(key));
            const data = axios_1.default.isAxiosError(err) ? err.response?.data : undefined;
            const cfCode = typeof data?.code === "string" ? data.code.slice(0, 80) : undefined;
            const cfType = typeof data?.type === "string" ? data.type.slice(0, 80) : undefined;
            if (status) {
                this.cfLogger.error({ status, path, cfCode, cfType }, "Cashfree API request rejected");
            }
            if (status === 400 || status === 422) {
                throw new errors_1.ProviderError("Cashfree", `Cashfree rejected the request (${status})`);
            }
            throw new Error("Cashfree request failed (" + (status ?? "transport") + ")");
        }
    }
    resolveReturnUrl(requestedUrl, isTopup) {
        const isLive = env_1.env.CASHFREE_URL === "https://api.cashfree.com";
        let candidate = env_1.env.CASHFREE_RETURN_URL || "";
        if (requestedUrl) {
            try {
                const parsed = new URL(requestedUrl);
                const allowedOrigins = env_1.env.CORS_ORIGINS.split(",")
                    .map((s) => s.trim())
                    .filter((s) => s && s !== "*");
                if (env_1.env.CASHFREE_RETURN_URL) {
                    try {
                        allowedOrigins.push(new URL(env_1.env.CASHFREE_RETURN_URL).origin);
                    }
                    catch { }
                }
                const protoOk = isLive
                    ? parsed.protocol === "https:"
                    : parsed.protocol === "https:" || parsed.protocol === "http:";
                const pathOk = parsed.pathname === "/payment/complete" ||
                    parsed.pathname === "/payment-result" ||
                    parsed.pathname.endsWith("/payments/redirect");
                if (protoOk && pathOk && allowedOrigins.includes(parsed.origin)) {
                    candidate = requestedUrl;
                }
            }
            catch {
                // Fall back to configured CASHFREE_RETURN_URL
            }
        }
        if (!candidate)
            return undefined;
        if (isLive && !candidate.startsWith("https://"))
            return undefined;
        if (isTopup) {
            try {
                const url = new URL(candidate);
                if (!url.searchParams.has("kind")) {
                    url.searchParams.set("kind", "wallet");
                }
                return url.toString().replace(/%7Border_id%7D/gi, "{order_id}");
            }
            catch {
                return candidate;
            }
        }
        return candidate;
    }
    async createPaymentIntent(p) {
        const orderId = id.parse(p.merchantTxnId ?? (0, node_crypto_1.randomUUID)());
        const phone = (p.customerPhone ?? "")
            .replace(/\D/g, "")
            .replace(/^91(?=\d{10}$)/, "");
        if (!/^\d{10}$/.test(phone) ||
            p.currency !== "INR" ||
            money.parse(p.amount) < 1)
            throw new errors_1.ValidationError("Cashfree requires a valid Indian phone number and an INR amount of at least 1");
        const cleanEmail = p.customerEmail &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.customerEmail.trim()) &&
            !p.customerEmail.trim().endsWith("@mobile.aibus.app")
            ? p.customerEmail.trim().slice(0, 100)
            : undefined;
        const cleanName = p.customerName?.trim().slice(0, 100) || undefined;
        const returnUrl = this.resolveReturnUrl(p.redirectUrl, p.isTopup);
        const paymentMethods = resolveCashfreeOrderPaymentMethods(p.paymentMode);
        // Cashfree requires at least 15 minutes. The shorter supplier deadline still controls fulfillment.
        const order = orderSchema.parse(await this.request("/orders", {
            order_id: orderId,
            order_currency: "INR",
            order_amount: p.amount,
            customer_details: {
                customer_id: p.bookingId,
                customer_phone: phone,
                ...(cleanEmail ? { customer_email: cleanEmail } : {}),
                ...(cleanName ? { customer_name: cleanName } : {}),
            },
            order_meta: {
                return_url: returnUrl,
                notify_url: env_1.env.CASHFREE_NOTIFY_URL || undefined,
                ...(paymentMethods ? { payment_methods: paymentMethods } : {}),
            },
            order_tags: p.notes,
            order_expiry_time: new Date(Math.max(Date.now() + 16 * 60_000, p.expiresAt?.getTime() ?? 0)).toISOString(),
        }, orderId));
        if (order.order_id !== orderId ||
            order.order_status !== "ACTIVE" ||
            order.order_amount !== p.amount ||
            order.customer_details.customer_id !== p.bookingId ||
            !order.payment_session_id)
            throw new Error("Unexpected Cashfree order");
        return {
            gateway: this.gatewayName,
            merchantTxnId: orderId,
            gatewayOrderId: orderId,
            amount: p.amount,
            currency: "INR",
            paymentUrl: p.isTopup
                ? undefined
                : "/api/" + env_1.env.API_VERSION + "/payments/checkout/" + orderId,
            sdkPayload: {
                orderId,
                paymentSessionId: order.payment_session_id,
                environment: env_1.env.CASHFREE_URL === "https://api.cashfree.com"
                    ? "production"
                    : "sandbox",
            },
            expiresAt: p.expiresAt,
        };
    }
    async getPaymentOptions(params = {}) {
        const result = {
            gateway: this.gatewayName,
            environment: env_1.env.CASHFREE_URL === "https://api.cashfree.com" ? "production" : "sandbox",
            source: "catalog",
            enabledModes: [], upi: [], cards: [], netbanking: [], wallets: [], payLater: [], emi: [],
        };
        if (!this.isConfigured() || !params.amount || params.amount < 1)
            return result;
        const groups = new Map([
            ["upi", "UPI"], ["credit_card", "CARD"], ["debit_card", "CARD"],
            ["prepaid_card", "CARD"], ["netbanking", "NETBANKING"], ["wallet", "WALLET"],
            ["paylater", "PAY_LATER"], ["credit_card_emi", "EMI"], ["debit_card_emi", "EMI"],
            ["cardless_emi", "EMI"],
        ]);
        const choices = {
            UPI: result.upi, CARD: result.cards, NETBANKING: result.netbanking,
            WALLET: result.wallets, PAY_LATER: result.payLater, EMI: result.emi,
        };
        try {
            const raw = await this.request("/eligibility/payment_methods", {
                queries: {
                    amount: params.amount,
                    ...(params.customerId && params.customerPhone ? {
                        customer_details: { customer_id: params.customerId, customer_phone: params.customerPhone },
                    } : {}),
                },
            });
            if (!Array.isArray(raw))
                return result;
            result.source = "cashfree_eligibility";
            for (const entry of raw) {
                const category = groups.get(entry?.entity_value);
                if (!category || entry.eligibility !== true)
                    continue;
                const methods = entry.entity_details?.payment_method_details;
                if (!Array.isArray(methods))
                    continue;
                for (const method of methods) {
                    if (method?.eligibility !== true)
                        continue;
                    const choice = normalizeChoice(category, method);
                    if (choice)
                        choices[category].push(choice);
                }
            }
            for (const category of Object.keys(choices)) {
                const rows = choices[category];
                if (!rows.length)
                    continue;
                result.enabledModes.push(category);
                rows.splice(0, rows.length, ...dedupeChoices(rows));
            }
        }
        catch {
            // Only show shortcuts backed by eligibility. Hosted checkout remains available.
            this.cfLogger.warn("Cashfree eligibility unavailable");
        }
        return result;
    }
    async resumeSession(orderId, bookingId, amount) {
        const path = "/orders/" + id.parse(orderId);
        try {
            const order = orderSchema.parse(await this.request(path));
            if (order.order_id !== orderId || order.customer_details.customer_id !== bookingId ||
                order.order_amount !== amount || order.order_status !== "ACTIVE" || !order.payment_session_id) {
                throw new errors_1.ConflictError("Checkout unavailable. Check the latest payment status.");
            }
            // ACTIVE can still have an outstanding bank request. Never invite a second debit.
            const attempts = zod_1.z.array(zod_1.z.object({ order_id: id, payment_status: zod_1.z.string() }))
                .parse(await this.request(path + "/payments"));
            if (attempts.some(a => a.order_id !== orderId ||
                !["FAILED", "USER_DROPPED", "CANCELLED", "VOID"].includes(a.payment_status))) {
                throw new errors_1.ConflictError("Payment is still being verified. Check status before trying again.");
            }
            return {
                orderId,
                paymentSessionId: order.payment_session_id,
                environment: env_1.env.CASHFREE_URL === "https://api.cashfree.com" ? "production" : "sandbox",
            };
        }
        catch (error) {
            if (error instanceof errors_1.ConflictError)
                throw error;
            throw new errors_1.ProviderUnavailableError("Cashfree");
        }
    }
    async createOrderQrCode(params) {
        const orderId = id.parse(params.orderId);
        const order = orderSchema.parse(await this.request("/orders/" + orderId));
        if (order.order_id !== orderId ||
            (params.expectedCustomerId && order.customer_details.customer_id !== params.expectedCustomerId) ||
            (params.expectedAmount !== undefined && order.order_amount !== params.expectedAmount)) {
            throw new Error("Order binding mismatch");
        }
        if (order.order_status === "PAID") {
            throw new errors_1.ConflictError("Payment already captured for this order.");
        }
        if (order.order_status !== "ACTIVE" || !order.payment_session_id) {
            throw new errors_1.ConflictError("Checkout unavailable. Check the latest payment status.");
        }
        const terminalId = params.cfTerminalId ?? env_1.env.CASHFREE_TERMINAL_ID;
        const terminalPhone = params.terminalPhoneNo ?? env_1.env.CASHFREE_TERMINAL_PHONE;
        if (params.useTerminal && (terminalId || terminalPhone)) {
            const cfOrderId = params.cfOrderId ?? order.cf_order_id;
            if (!cfOrderId) {
                throw new errors_1.ValidationError("Cashfree order ID unavailable for terminal QR generation");
            }
            const terminalRes = terminalTxQrSchema.parse(await this.request("/terminal/transactions", {
                cf_order_id: Number(cfOrderId) || cfOrderId,
                ...(terminalId ? { cf_terminal_id: terminalId } : {}),
                ...(terminalPhone ? { terminal_phone_no: terminalPhone } : {}),
                payment_method: "QR_CODE",
                add_invoice: false,
            }));
            return {
                gateway: this.gatewayName,
                orderId,
                cfPaymentId: terminalRes.cf_payment_id,
                cfOrderId: terminalRes.cf_order_id ?? cfOrderId,
                channel: "terminal_qr",
                qrCode: normalizeQrCodeImage(terminalRes.qrcode),
                paymentUrl: terminalRes.payment_url ?? undefined,
                paymentAmount: terminalRes.payment_amount ?? order.order_amount,
            };
        }
        const sessionId = params.paymentSessionId || order.payment_session_id;
        const headers = {};
        if (params.clientDevice)
            headers["x-client-device"] = params.clientDevice;
        if (params.clientOs)
            headers["x-client-os"] = params.clientOs.slice(0, 40);
        if (params.clientBrowser)
            headers["x-client-browser"] = params.clientBrowser.slice(0, 40);
        const qrRes = orderPayQrSchema.parse(await this.request("/orders/sessions", {
            payment_session_id: sessionId,
            payment_method: {
                upi: {
                    channel: "qrcode",
                },
            },
        }, undefined, Object.keys(headers).length ? { headers } : undefined));
        return {
            gateway: this.gatewayName,
            orderId,
            cfPaymentId: qrRes.cf_payment_id,
            cfOrderId: order.cf_order_id,
            channel: "qrcode",
            qrCode: normalizeQrCodeImage(qrRes.data.payload.qrcode),
            paymentUrl: qrRes.data.url ?? undefined,
            paymentAmount: qrRes.payment_amount ?? order.order_amount,
        };
    }
    async fetchTerminalQrCodes(params = {}) {
        const cfTerminalId = params.cfTerminalId ?? env_1.env.CASHFREE_TERMINAL_ID;
        const terminalPhoneNo = params.terminalPhoneNo ?? env_1.env.CASHFREE_TERMINAL_PHONE;
        if (!cfTerminalId && !terminalPhoneNo) {
            throw new errors_1.ValidationError("Cashfree terminal configuration is not enabled");
        }
        const query = {};
        if (cfTerminalId)
            query.cf_terminal_id = cfTerminalId;
        else if (terminalPhoneNo)
            query.terminal_phone_no = terminalPhoneNo;
        const raw = await this.request("/terminal/qrcodes", undefined, undefined, { params: query });
        const rows = zod_1.z.array(terminalStaticQrSchema).parse(raw);
        return rows.map((row) => ({
            bankName: row.bank_name,
            qrCode: normalizeQrCodeImage(row.qrcode),
            qrCodeContent: row.qrcode_content ?? undefined,
            qrCodeStatus: row.qrcode_status,
            vpa: row.vpa,
        }));
    }
    async verifyPayment(p) {
        const orderId = id.parse(p.merchantTxnId);
        if (p.gatewayOrderId !== orderId)
            throw new Error("Order mismatch");
        const path = "/orders/" + orderId;
        const order = orderSchema.parse(await this.request(path));
        if (order.order_id !== orderId ||
            (p.bookingId && order.customer_details.customer_id !== p.bookingId) ||
            (p.customerId &&
                (order.customer_details.customer_id !== p.customerId ||
                    order.order_tags?.purpose !== "CUSTOMER_WALLET_TOPUP" ||
                    order.order_tags.userId !== p.customerId)))
            throw new Error("Order binding mismatch");
        const base = {
            gateway: this.gatewayName,
            merchantTxnId: orderId,
            gatewayOrderId: orderId,
        };
        // Failed or abandoned attempts can be followed by success on the same order.
        if (order.order_status !== "PAID")
            return {
                ...base,
                success: false,
                status: ["EXPIRED", "TERMINATED"].includes(order.order_status)
                    ? "FAILED"
                    : "PENDING",
            };
        // An incomplete failed attempt must not invalidate another successful capture.
        const attempts = zod_1.z.array(zod_1.z.unknown()).parse(await this.request(path + "/payments"));
        const payment = attempts.map(row => paymentSchema.safeParse(row).data).find((a) => a &&
            a.order_id === orderId &&
            a.payment_status === "SUCCESS" &&
            a.is_captured &&
            a.payment_currency === "INR" &&
            a.payment_amount === order.order_amount &&
            (!p.gatewayPaymentId || a.cf_payment_id === p.gatewayPaymentId));
        if (!payment)
            return { ...base, success: false, status: "PENDING" };
        return {
            ...base,
            success: true,
            status: "SUCCESS",
            gatewayPaymentId: payment.cf_payment_id,
            amount: payment.payment_amount,
            paymentMethod: payment.payment_group ?? undefined,
        };
    }
    async processRefund(p) {
        const orderId = id.parse(p.originalMerchantTxnId);
        const refundId = id.parse(p.merchantRefundId.replace(/-/g, ""));
        const path = "/orders/" + orderId + "/refunds";
        const result = refundSchema.parse(p.gatewayRefundId
            ? await this.request(path + "/" + refundId)
            : await this.request(path, {
                refund_id: refundId,
                refund_amount: money.parse(p.amount),
                refund_note: p.reason,
            }, refundId));
        if (result.order_id !== orderId ||
            result.cf_payment_id !== p.gatewayPaymentId ||
            result.refund_id !== refundId ||
            result.refund_amount !== p.amount ||
            (p.gatewayRefundId && result.cf_refund_id !== p.gatewayRefundId))
            throw new Error("Refund binding mismatch");
        const success = result.refund_status === "SUCCESS";
        return {
            gateway: this.gatewayName,
            gatewayRefundId: result.cf_refund_id,
            success,
            code: success
                ? "SUCCESS"
                : ["PENDING", "ONHOLD", "IN_PROGRESS"].includes(result.refund_status)
                    ? "REFUND_PENDING"
                    : "REFUND_FAILED",
        };
    }
    verifyWebhookSignature(raw, headers) {
        return CashfreeAdapter.isValidSignature(raw, headers);
    }
    static isValidSignature(raw, headers) {
        const timestamp = headers["x-webhook-timestamp"], signature = headers["x-webhook-signature"];
        if (!env_1.env.CASHFREE_CLIENT_SECRET ||
            !raw ||
            typeof timestamp !== "string" ||
            !/^\d{13}$/.test(timestamp) ||
            typeof signature !== "string")
            return false;
        const expected = (0, node_crypto_1.createHmac)("sha256", env_1.env.CASHFREE_CLIENT_SECRET)
            .update(timestamp)
            .update(raw)
            .digest("base64");
        return (Buffer.byteLength(signature) === expected.length &&
            (0, node_crypto_1.timingSafeEqual)(Buffer.from(signature), Buffer.from(expected)));
    }
    parseWebhookPayload(raw) {
        const event = zod_1.z.object({
            type: zod_1.z.string(),
            data: zod_1.z.unknown().optional(),
        }).parse(gatewayJson(raw));
        const eventType = String(event?.type);
        const base = { gateway: this.gatewayName, eventType, rawPayload: event };
        if (eventType === "REFUND_STATUS_WEBHOOK" && event.data && typeof event.data === "object") {
            const parsedRefund = zod_1.z
                .object({
                refund: zod_1.z.object({
                    order_id: id,
                    refund_id: id,
                    cf_refund_id: cfId,
                    cf_payment_id: cfId.optional(),
                    refund_amount: money,
                    refund_status: zod_1.z.string(),
                    refund_currency: zod_1.z.string(),
                }),
            })
                .safeParse(event.data);
            if (parsedRefund.success && parsedRefund.data.refund.refund_currency === "INR") {
                const ref = parsedRefund.data.refund;
                const normalizedStatus = ref.refund_status === "SUCCESS"
                    ? "SUCCESS"
                    : ["PENDING", "ONHOLD", "IN_PROGRESS"].includes(ref.refund_status)
                        ? "PENDING"
                        : "FAILED";
                return {
                    ...base,
                    eventId: `cashfree-refund-${ref.cf_refund_id}-${ref.refund_status}`,
                    merchantTxnId: ref.order_id,
                    gatewayOrderId: ref.order_id,
                    gatewayPaymentId: ref.cf_payment_id,
                    gatewayRefundId: ref.cf_refund_id,
                    amount: ref.refund_amount,
                    status: normalizedStatus,
                };
            }
            return { ...base, merchantTxnId: "", eventId: "", status: "IGNORED" };
        }
        if (eventType !== "PAYMENT_SUCCESS_WEBHOOK")
            return { ...base, merchantTxnId: "", eventId: "", status: "IGNORED" };
        const { order, payment } = zod_1.z.object({
            order: zod_1.z.object({ order_id: id }),
            payment: zod_1.z.object({
                cf_payment_id: cfId, payment_status: zod_1.z.string(),
                payment_currency: zod_1.z.string(), payment_amount: money,
            }),
        }).parse(event.data);
        const orderId = order.order_id;
        const paymentId = payment.cf_payment_id;
        if (payment.payment_status !== "SUCCESS" ||
            payment.payment_currency !== "INR")
            throw new Error("Unexpected payment webhook");
        return {
            ...base,
            eventId: "cashfree-success-" + paymentId,
            merchantTxnId: orderId,
            gatewayOrderId: orderId,
            gatewayPaymentId: paymentId,
            status: "SUCCESS",
            amount: payment.payment_amount,
        };
    }
}
exports.CashfreeAdapter = CashfreeAdapter;
//# sourceMappingURL=CashfreeAdapter.js.map