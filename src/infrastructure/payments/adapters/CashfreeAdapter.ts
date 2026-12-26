import { ProviderError, ValidationError } from "../../../shared/errors";
import { logger } from "../../logger";
import axios from "axios";
import { parse as parseJson } from "lossless-json";

// Cashfree sends the same ID as a number in some webhook versions and a
// decimal string in others. Preserve the original digits before Zod validation.
function gatewayJson(raw: string): unknown {
  return parseJson(raw, null, (digits: string) => {
    const n = Number(digits);
    return /^\d+$/.test(digits) && !Number.isSafeInteger(n) ? digits : n;
  });
}
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { env } from "../../../config/env";
import type {
  IPaymentGateway,
  PaymentIntentParams,
  PaymentIntentResult,
  PaymentMethodCategory,
  PaymentMethodType,
  PaymentOptionChoice,
  PaymentOptionsParams,
  PaymentOptionsResult,
  VerifyPaymentParams,
  PaymentVerificationResult,
  ProcessRefundParams,
  RefundResult,
  WebhookEventNormalized,
} from "../IPaymentGateway";

const CASHFREE_CONSUMER_SDK_VERSION = "20801";

export function resolveCashfreeOrderPaymentMethods(
  mode?: PaymentMethodType,
): string | undefined {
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

function normalizeChoice(
  category: PaymentMethodCategory,
  raw: Record<string, unknown>,
): PaymentOptionChoice | null {
  const codeRaw =
    raw.code ?? raw.bank_code ?? raw.nick ?? raw.channel ?? raw.id ?? raw.name;
  const code = codeRaw !== undefined && codeRaw !== null ? String(codeRaw).trim() : "";
  const displayRaw =
    raw.display ??
    raw.displayName ??
    raw.name ??
    raw.bank_name ??
    raw.provider ??
    raw.nick ??
    code;
  const displayName =
    displayRaw !== undefined && displayRaw !== null ? String(displayRaw).trim() : "";
  if (!code || !displayName) return null;
  const nick = typeof raw.nick === "string" && raw.nick.trim() ? raw.nick.trim() : undefined;
  const group =
    typeof raw.paymentGroup === "string" && raw.paymentGroup.trim()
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

function dedupeChoices(items: PaymentOptionChoice[]): PaymentOptionChoice[] {
  const seen = new Set<string>();
  const out: PaymentOptionChoice[] = [];
  for (const item of items) {
    const key = `${item.category}:${item.code.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function standardCashfreeCatalog(
  environment: "sandbox" | "production",
  source: PaymentOptionsResult["source"] = "catalog",
): PaymentOptionsResult {
  const upi: PaymentOptionChoice[] = [
    { category: "UPI", code: "intent", displayName: "Pay via any UPI App", nick: "intent", group: "upi" },
    { category: "UPI", code: "collect", displayName: "Enter UPI ID / VPA", nick: "collect", group: "upi" },
    { category: "UPI", code: "qrcode", displayName: "Scan & Pay UPI QR", nick: "qrcode", group: "upi" },
  ];
  const cards: PaymentOptionChoice[] = [
    { category: "CARD", code: "card", displayName: "Credit / Debit Card (Visa, Mastercard, RuPay, Amex)", nick: "card", group: "card" },
  ];
  const wallets: PaymentOptionChoice[] = [
    { category: "WALLET", code: "phonepe", displayName: "PhonePe Wallet", nick: "phonepe", group: "wallet" },
    { category: "WALLET", code: "paytm", displayName: "Paytm Wallet", nick: "paytm", group: "wallet" },
    { category: "WALLET", code: "amazon", displayName: "Amazon Pay", nick: "amazon", group: "wallet" },
    { category: "WALLET", code: "mobikwik", displayName: "MobiKwik", nick: "mobikwik", group: "wallet" },
    { category: "WALLET", code: "freecharge", displayName: "Freecharge", nick: "freecharge", group: "wallet" },
    { category: "WALLET", code: "airtel", displayName: "Airtel Money", nick: "airtel", group: "wallet" },
  ];
  const payLater: PaymentOptionChoice[] = [
    { category: "PAY_LATER", code: "lazypay", displayName: "LazyPay", nick: "lazypay", group: "pay_later" },
    { category: "PAY_LATER", code: "simpl", displayName: "Simpl", nick: "simpl", group: "pay_later" },
    { category: "PAY_LATER", code: "kotak", displayName: "Kotak PayLater", nick: "kotak", group: "pay_later" },
  ];
  return {
    gateway: "CASHFREE",
    environment,
    source,
    enabledModes: ["UPI", "CARD", "NETBANKING", "WALLET", "PAY_LATER"],
    upi,
    cards,
    netbanking: [],
    wallets,
    payLater,
    emi: [],
  };
}

const id = z.string().regex(/^[a-zA-Z0-9_-]{3,45}$/);
const cfId = z
  .union([z.string().regex(/^\d+$/), z.number().int().positive()])
  .transform(String);
const money = z.number().positive().multipleOf(0.01);
const orderSchema = z.object({
  order_id: id,
  order_amount: money,
  order_currency: z.literal("INR"),
  order_status: z.string(),
  payment_session_id: z.string().nullish(),
  customer_details: z.object({ customer_id: z.string() }),
  order_tags: z.record(z.string(), z.string()).nullish(),
});
const paymentSchema = z.object({
  order_id: id,
  cf_payment_id: cfId,
  payment_status: z.string(),
  payment_amount: money,
  payment_currency: z.string(),
  payment_group: z.string().nullish(),
  is_captured: z.boolean().optional(),
});
const refundSchema = z.object({
  order_id: id,
  refund_id: id,
  cf_refund_id: cfId,
  cf_payment_id: cfId,
  refund_amount: money,
  refund_status: z.string(),
  refund_currency: z.literal("INR"),
});

// A stable UUID for each distinct mutation, including retries after an ambiguous timeout.
function requestKey(operation: string) {
  const hex = createHash("sha256").update(operation).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    "5" + hex.slice(13, 16),
    "8" + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join("-");
}

export class CashfreeAdapter implements IPaymentGateway {
  readonly gatewayName = "CASHFREE" as const;
  private readonly cfLogger = logger.child({ module: "cashfree-adapter" });
  private readonly client = axios.create({
    baseURL: env.CASHFREE_URL + "/pg",
    timeout: 8000,
    transformResponse: [(body: unknown) => {
      if (typeof body !== "string" || !body.trim()) return body;
      try { return gatewayJson(body); } catch { throw new Error("Invalid Cashfree response"); }
    }],
    maxRedirects: 0,
    maxContentLength: 1024 * 1024,
    headers: {
      "x-client-id": env.CASHFREE_CLIENT_ID,
      "x-client-secret": env.CASHFREE_CLIENT_SECRET,
      "x-api-version": env.CASHFREE_API_VERSION,
    },
  });

  isConfigured() {
    return Boolean(env.CASHFREE_CLIENT_ID && env.CASHFREE_CLIENT_SECRET);
  }

  private async request(
    path: string,
    body?: object,
    key?: string,
  ): Promise<unknown> {
    if (!this.isConfigured()) throw new Error("Cashfree is not configured");
    try {
      const result = await this.client.request({
        url: path,
        method: body ? "POST" : "GET",
        data: body,
        headers: key ? { "x-idempotency-key": requestKey(key) } : undefined,
      });
      return result.data;
    } catch (err) {
      // Axios errors can include the entire request, including merchant secrets.
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 409 && key && body)
        return this.request(path + "/" + id.parse(key));
      const data = axios.isAxiosError(err) ? err.response?.data : undefined;
      const cfCode =
        typeof data?.code === "string" ? data.code.slice(0, 80) : undefined;
      const cfType =
        typeof data?.type === "string" ? data.type.slice(0, 80) : undefined;
      const cfMessage =
        typeof data?.message === "string"
          ? data.message.slice(0, 240)
          : undefined;
      if (status) {
        this.cfLogger.error(
          { status, path, cfCode, cfType, cfMessage },
          "Cashfree API request rejected",
        );
      }
      if (status === 400 || status === 422) {
        throw new ProviderError(
          "Cashfree",
          cfMessage || `Cashfree rejected the request (${status})`,
        );
      }
      throw new Error(
        "Cashfree request failed (" + (status ?? "transport") + ")",
      );
    }
  }

  private resolveReturnUrl(requestedUrl?: string, isTopup?: boolean): string | undefined {
    const isLive = env.CASHFREE_URL === "https://api.cashfree.com";
    let candidate = env.CASHFREE_RETURN_URL || "";

    if (requestedUrl) {
      try {
        const parsed = new URL(requestedUrl);
        const allowedOrigins = env.CORS_ORIGINS.split(",")
          .map((s) => s.trim())
          .filter((s) => s && s !== "*");
        if (env.CASHFREE_RETURN_URL) {
          try {
            allowedOrigins.push(new URL(env.CASHFREE_RETURN_URL).origin);
          } catch {}
        }
        const protoOk = isLive
          ? parsed.protocol === "https:"
          : parsed.protocol === "https:" || parsed.protocol === "http:";
        const pathOk =
          parsed.pathname === "/payment/complete" ||
          parsed.pathname === "/payment-result" ||
          parsed.pathname.endsWith("/payments/redirect");
        if (protoOk && pathOk && allowedOrigins.includes(parsed.origin)) {
          candidate = requestedUrl;
        }
      } catch {
        // Fall back to configured CASHFREE_RETURN_URL
      }
    }

    if (!candidate) return undefined;
    if (isLive && !candidate.startsWith("https://")) return undefined;

    if (isTopup) {
      try {
        const url = new URL(candidate);
        if (!url.searchParams.has("kind")) {
          url.searchParams.set("kind", "wallet");
        }
        return url.toString().replace(/%7Border_id%7D/gi, "{order_id}");
      } catch {
        return candidate;
      }
    }
    return candidate;
  }

  async createPaymentIntent(
    p: PaymentIntentParams,
  ): Promise<PaymentIntentResult> {
    const orderId = id.parse(p.merchantTxnId ?? randomUUID());
    const phone = (p.customerPhone ?? "")
      .replace(/\D/g, "")
      .replace(/^91(?=\d{10}$)/, "");
    if (
      !/^\d{10}$/.test(phone) ||
      p.currency !== "INR" ||
      money.parse(p.amount) < 1
    )
      throw new ValidationError(
        "Cashfree requires a valid Indian phone number and an INR amount of at least 1",
      );
    const cleanEmail =
      p.customerEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.customerEmail.trim()) &&
      !p.customerEmail.trim().endsWith("@mobile.aibus.app")
        ? p.customerEmail.trim().slice(0, 100)
        : undefined;
    const cleanName = p.customerName?.trim().slice(0, 100) || undefined;
    const returnUrl = this.resolveReturnUrl(p.redirectUrl, p.isTopup);
    const paymentMethods = resolveCashfreeOrderPaymentMethods(p.paymentMode);
    // Cashfree requires at least 15 minutes. The shorter supplier deadline still controls fulfillment.
    const order = orderSchema.parse(
      await this.request(
        "/orders",
        {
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
            notify_url: env.CASHFREE_NOTIFY_URL || undefined,
            ...(paymentMethods ? { payment_methods: paymentMethods } : {}),
          },
          order_tags: p.notes,
          order_expiry_time: new Date(
            Math.max(Date.now() + 16 * 60_000, p.expiresAt?.getTime() ?? 0),
          ).toISOString(),
        },
        orderId,
      ),
    );
    if (
      order.order_id !== orderId ||
      order.order_status !== "ACTIVE" ||
      order.order_amount !== p.amount ||
      order.customer_details.customer_id !== p.bookingId ||
      !order.payment_session_id
    )
      throw new Error("Unexpected Cashfree order");
    return {
      gateway: this.gatewayName,
      merchantTxnId: orderId,
      gatewayOrderId: orderId,
      amount: p.amount,
      currency: "INR",
      paymentUrl: p.isTopup
        ? undefined
        : "/api/" + env.API_VERSION + "/payments/checkout/" + orderId,
      sdkPayload: {
        orderId,
        paymentSessionId: order.payment_session_id,
        environment:
          env.CASHFREE_URL === "https://api.cashfree.com"
            ? "production"
            : "sandbox",
      },
      expiresAt: p.expiresAt,
    };
  }

  async getPaymentOptions(
    params: PaymentOptionsParams = {},
  ): Promise<PaymentOptionsResult> {
    const isLive = env.CASHFREE_URL === "https://api.cashfree.com";
    const environment: "sandbox" | "production" = isLive ? "production" : "sandbox";
    const upi: PaymentOptionChoice[] = [];
    const cards: PaymentOptionChoice[] = [];
    const netbanking: PaymentOptionChoice[] = [];
    const wallets: PaymentOptionChoice[] = [];
    const payLater: PaymentOptionChoice[] = [];
    const emi: PaymentOptionChoice[] = [];
    let hasSessionData = false;
    let hasEligibilityData = false;

    const addModeRows = (
      category: PaymentMethodCategory,
      target: PaymentOptionChoice[],
      rows: unknown,
    ) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        if (row && typeof row === "object" && !Array.isArray(row)) {
          const parsed = normalizeChoice(category, row as Record<string, unknown>);
          if (parsed) target.push(parsed);
        }
      }
    };

    if (params.paymentSessionId && params.paymentSessionId.trim().length >= 8) {
      try {
        const consumerBase = isLive
          ? "https://receiver.cashfree.com/pgnextgenconsumer"
          : "https://sandbox.cashfree.com/pgnextgenconsumer";
        const resp = await axios.get(`${consumerBase}/order/external/android/config`, {
          params: {
            token: params.paymentSessionId.trim(),
            version: CASHFREE_CONSUMER_SDK_VERSION,
            platform: "Android",
          },
          timeout: 3500,
          maxRedirects: 0,
          maxContentLength: 512 * 1024,
        });
        const modes = resp.data?.paymentModes;
        if (modes && typeof modes === "object") {
          hasSessionData = true;
          addModeRows("CARD", cards, modes.CARD);
          addModeRows("UPI", upi, modes.UPI);
          addModeRows("NB" in modes ? "NETBANKING" : "NETBANKING", netbanking, modes.NB);
          addModeRows("WALLET", wallets, modes.WALLET);
          addModeRows("PAY_LATER", payLater, modes.PAY_LATER);
          addModeRows("EMI", emi, modes.EMI);
        }
      } catch (err) {
        this.cfLogger.debug(
          { err: err instanceof Error ? err.message : "unknown" },
          "Cashfree session config fetch skipped",
        );
      }
    }

    const eligibleTypes = new Set<PaymentMethodCategory>();
    if (this.isConfigured() && params.amount && Number.isFinite(params.amount) && params.amount >= 1) {
      try {
        const phone = (params.customerPhone ?? "9999999999")
          .replace(/\D/g, "")
          .replace(/^91(?=\d{10}$)/, "");
        const cleanPhone = /^\d{10}$/.test(phone) ? phone : "9999999999";
        const raw = await this.request("/eligibility/payment_methods", {
          queries: {
            amount: Number(params.amount),
            customer_details: {
              customer_id: params.customerId || "aibus_guest",
              customer_phone: cleanPhone,
            },
          },
        });
        const items: unknown[] = Array.isArray(raw)
          ? raw
          : Array.isArray((raw as Record<string, unknown>)?.eligibility)
            ? ((raw as Record<string, unknown>).eligibility as unknown[])
            : Array.isArray((raw as Record<string, unknown>)?.eligible_payment_methods)
              ? ((raw as Record<string, unknown>).eligible_payment_methods as unknown[])
              : [];
        if (items.length > 0) {
          hasEligibilityData = true;
          for (const entry of items) {
            if (!entry || typeof entry !== "object") continue;
            const rec = entry as Record<string, unknown>;
            const rawType = String(
              rec.payment_method_type ?? rec.payment_mode ?? rec.type ?? "",
            ).toLowerCase();
            if (rawType.includes("upi")) eligibleTypes.add("UPI");
            else if (rawType.includes("cardless") || rawType.includes("paylater") || rawType.includes("pay_later"))
              eligibleTypes.add("PAY_LATER");
            else if (rawType.includes("emi")) eligibleTypes.add("EMI");
            else if (rawType.includes("card")) eligibleTypes.add("CARD");
            else if (rawType.includes("netbanking") || rawType === "nb") eligibleTypes.add("NETBANKING");
            else if (rawType.includes("wallet") || rawType === "app") eligibleTypes.add("WALLET");

            const entityDetails = rec.entity_details ?? rec.eligibility_details;
            if (Array.isArray(entityDetails)) {
              const cat: PaymentMethodCategory | null = rawType.includes("upi")
                ? "UPI"
                : rawType.includes("paylater") || rawType.includes("pay_later") || rawType.includes("cardless")
                  ? "PAY_LATER"
                  : rawType.includes("emi")
                    ? "EMI"
                    : rawType.includes("netbanking") || rawType === "nb"
                      ? "NETBANKING"
                      : rawType.includes("wallet") || rawType === "app"
                        ? "WALLET"
                        : rawType.includes("card")
                          ? "CARD"
                          : null;
              if (cat) {
                const target =
                  cat === "UPI"
                    ? upi
                    : cat === "CARD"
                      ? cards
                      : cat === "NETBANKING"
                        ? netbanking
                        : cat === "WALLET"
                          ? wallets
                          : cat === "PAY_LATER"
                            ? payLater
                            : emi;
                addModeRows(cat, target, entityDetails);
              }
            }
          }
        }
      } catch (err) {
        this.cfLogger.debug(
          { err: err instanceof Error ? err.message : "unknown" },
          "Cashfree eligibility check skipped",
        );
      }
    }

    const fallback = standardCashfreeCatalog(environment);
    const dedupedUpi = dedupeChoices(upi.length > 0 ? upi : fallback.upi);
    const dedupedCards = dedupeChoices(cards.length > 0 ? cards : fallback.cards);
    const dedupedNb = dedupeChoices(netbanking);
    const dedupedWallets = dedupeChoices(
      wallets.length > 0 ? wallets : hasSessionData ? [] : fallback.wallets,
    );
    const dedupedPayLater = dedupeChoices(
      payLater.length > 0 ? payLater : hasSessionData ? [] : fallback.payLater,
    );
    const dedupedEmi = dedupeChoices(emi);

    const enabledSet = new Set<PaymentMethodCategory>(eligibleTypes);
    if (dedupedUpi.length > 0) enabledSet.add("UPI");
    if (dedupedCards.length > 0) enabledSet.add("CARD");
    if (dedupedNb.length > 0 || !hasSessionData) enabledSet.add("NETBANKING");
    if (dedupedWallets.length > 0) enabledSet.add("WALLET");
    if (dedupedPayLater.length > 0) enabledSet.add("PAY_LATER");
    if (dedupedEmi.length > 0) enabledSet.add("EMI");

    const source: PaymentOptionsResult["source"] =
      hasSessionData && hasEligibilityData
        ? "cashfree_hybrid"
        : hasSessionData
          ? "cashfree_session"
          : hasEligibilityData
            ? "cashfree_eligibility"
            : "catalog";

    return {
      gateway: this.gatewayName,
      environment,
      source,
      enabledModes: Array.from(enabledSet),
      upi: dedupedUpi,
      cards: dedupedCards,
      netbanking: dedupedNb,
      wallets: dedupedWallets,
      payLater: dedupedPayLater,
      emi: dedupedEmi,
    };
  }

  async verifyPayment(
    p: VerifyPaymentParams,
  ): Promise<PaymentVerificationResult> {
    const orderId = id.parse(p.merchantTxnId);
    if (p.gatewayOrderId !== orderId) throw new Error("Order mismatch");
    const path = "/orders/" + orderId;
    const order = orderSchema.parse(await this.request(path));
    if (
      order.order_id !== orderId ||
      (p.bookingId && order.customer_details.customer_id !== p.bookingId) ||
      (p.customerId &&
        (order.customer_details.customer_id !== p.customerId ||
          order.order_tags?.purpose !== "CUSTOMER_WALLET_TOPUP" ||
          order.order_tags.userId !== p.customerId))
    )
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
    const attempts = z
      .array(paymentSchema)
      .parse(await this.request(path + "/payments"));
    const payment = attempts.find(
      (a) =>
        a.order_id === orderId &&
        a.payment_status === "SUCCESS" &&
        a.is_captured !== false &&
        a.payment_currency === "INR" &&
        a.payment_amount === order.order_amount &&
        (!p.gatewayPaymentId || a.cf_payment_id === p.gatewayPaymentId),
    );
    if (!payment) return { ...base, success: false, status: "PENDING" };
    return {
      ...base,
      success: true,
      status: "SUCCESS",
      gatewayPaymentId: payment.cf_payment_id,
      amount: payment.payment_amount,
      paymentMethod: payment.payment_group ?? undefined,
    };
  }

  async processRefund(p: ProcessRefundParams): Promise<RefundResult> {
    const orderId = id.parse(p.originalMerchantTxnId);
    const refundId = id.parse(p.merchantRefundId.replace(/-/g, ""));
    const path = "/orders/" + orderId + "/refunds";
    const result = refundSchema.parse(
      p.gatewayRefundId
        ? await this.request(path + "/" + refundId)
        : await this.request(
            path,
            {
              refund_id: refundId,
              refund_amount: money.parse(p.amount),
              refund_note: p.reason,
            },
            refundId,
          ),
    );
    if (
      result.order_id !== orderId ||
      result.cf_payment_id !== p.gatewayPaymentId ||
      result.refund_id !== refundId ||
      result.refund_amount !== p.amount ||
      (p.gatewayRefundId && result.cf_refund_id !== p.gatewayRefundId)
    )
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

  verifyWebhookSignature(
    raw: string,
    headers: Record<string, string | string[] | undefined>,
  ) {
    return CashfreeAdapter.isValidSignature(raw, headers);
  }

  static isValidSignature(raw: string, headers: Record<string, string | string[] | undefined>) {
    const timestamp = headers["x-webhook-timestamp"],
      signature = headers["x-webhook-signature"];
    if (
      !env.CASHFREE_CLIENT_SECRET ||
      !raw ||
      typeof timestamp !== "string" ||
      !/^\d{13}$/.test(timestamp) ||
      typeof signature !== "string"
    )
      return false;
    const expected = createHmac("sha256", env.CASHFREE_CLIENT_SECRET)
      .update(timestamp)
      .update(raw)
      .digest("base64");
    return (
      Buffer.byteLength(signature) === expected.length &&
      timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
    );
  }

  parseWebhookPayload(raw: string): WebhookEventNormalized {
    const event = z.object({
      type: z.string(),
      data: z.unknown().optional(),
    }).parse(gatewayJson(raw));
    const eventType = String(event?.type);
    const base = { gateway: this.gatewayName, eventType, rawPayload: event };
    if (eventType === "REFUND_STATUS_WEBHOOK" && event.data && typeof event.data === "object") {
      const parsedRefund = z
        .object({
          refund: z.object({
            order_id: id,
            refund_id: id,
            cf_refund_id: cfId,
            cf_payment_id: cfId.optional(),
            refund_amount: money,
            refund_status: z.string(),
            refund_currency: z.string(),
          }),
        })
        .safeParse(event.data);
      if (parsedRefund.success && parsedRefund.data.refund.refund_currency === "INR") {
        const ref = parsedRefund.data.refund;
        const normalizedStatus =
          ref.refund_status === "SUCCESS"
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
          amount: ref.refund_amount,
          status: normalizedStatus,
        };
      }
      return { ...base, merchantTxnId: "", eventId: "", status: "IGNORED" };
    }
    if (eventType !== "PAYMENT_SUCCESS_WEBHOOK")
      return { ...base, merchantTxnId: "", eventId: "", status: "IGNORED" };
    const { order, payment } = z.object({
      order: z.object({ order_id: id }),
      payment: z.object({
        cf_payment_id: cfId, payment_status: z.string(),
        payment_currency: z.string(), payment_amount: money,
      }),
    }).parse(event.data);
    const orderId = order.order_id;
    const paymentId = payment.cf_payment_id;
    if (
      payment.payment_status !== "SUCCESS" ||
      payment.payment_currency !== "INR"
    )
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
