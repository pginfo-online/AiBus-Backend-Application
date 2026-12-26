// ---------------------------------------------------------------------------
// Universal Payment Gateway Interface & Types (AiBus Payment Orchestrator)
// ---------------------------------------------------------------------------

export type GatewayName = 'CASHFREE';
export type PaymentMethodCategory =
  | 'UPI'
  | 'CARD'
  | 'NETBANKING'
  | 'WALLET'
  | 'PAY_LATER'
  | 'EMI';
export type PaymentMethodType = PaymentMethodCategory | 'ALL';

export interface PaymentOptionChoice {
  category: PaymentMethodCategory;
  code: string;
  displayName: string;
  nick?: string;
  group?: string;
  minAmount?: number;
  maxAmount?: number;
}

export interface PaymentOptionsParams {
  amount?: number;
  currency?: string;
  customerId?: string;
  customerPhone?: string;
}

export interface PaymentOptionsResult {
  gateway: GatewayName;
  environment: 'sandbox' | 'production';
  source: 'cashfree_session' | 'cashfree_eligibility' | 'cashfree_hybrid' | 'catalog';
  enabledModes: PaymentMethodCategory[];
  upi: PaymentOptionChoice[];
  cards: PaymentOptionChoice[];
  netbanking: PaymentOptionChoice[];
  wallets: PaymentOptionChoice[];
  payLater: PaymentOptionChoice[];
  emi: PaymentOptionChoice[];
}

export interface PaymentIntentParams {
  bookingId: string;
  bookingNumber: string;
  amount: number; // In INR (e.g. 1250.50)
  currency: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  paymentMode?: PaymentMethodType;
  redirectUrl?: string;
  notes?: Record<string, string>;
  isTopup?: boolean;
  expiresAt?: Date;
  merchantTxnId?: string;
}

export interface PaymentIntentResult {
  gateway: GatewayName;
  merchantTxnId: string;
  gatewayOrderId: string;
  amount: number;
  currency: string;
  paymentUrl?: string;       // Web checkout URL or deep link
  upiIntentUrl?: string;     // upi://pay URL for native app launch
  sdkPayload?: Record<string, unknown>; // Client SDK parameters (Cashfree options)
  paymentOptions?: PaymentOptionsResult;
  expiresAt?: Date;
}

export interface VerifyPaymentParams {
  bookingId?: string;
  merchantTxnId: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  customerId?: string;
  rawBody?: string;
}

export interface PaymentVerificationResult {
  gateway: GatewayName;
  success: boolean;
  status: 'SUCCESS' | 'PENDING' | 'FAILED';
  merchantTxnId: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  amount?: number;
  paymentMethod?: string;
  bankTransactionId?: string;
  failureReason?: string;
}

export interface ProcessRefundParams {
  merchantRefundId: string;
  originalMerchantTxnId: string;
  gatewayRefundId?: string;
  gatewayPaymentId?: string;
  amount: number; // In INR
  reason?: string;
}

export interface RefundResult {
  gateway: GatewayName;
  success: boolean;
  gatewayRefundId?: string;
  code: string;
  message?: string;
}

export interface WebhookEventNormalized {
  gateway: GatewayName;
  eventId: string;
  eventType: string;
  merchantTxnId: string;
  gatewayOrderId?: string;
  gatewayPaymentId?: string;
  gatewayRefundId?: string;
  amount?: number;
  status: 'SUCCESS' | 'FAILED' | 'PENDING' | 'IGNORED';
  rawPayload: unknown;
}

export interface CreateOrderQrParams {
  orderId: string;
  paymentSessionId?: string;
  cfOrderId?: string;
  expectedCustomerId?: string;
  expectedAmount?: number;
  useTerminal?: boolean;
  cfTerminalId?: number;
  terminalPhoneNo?: string;
  clientDevice?: 'desktop' | 'mobile';
  clientOs?: string;
  clientBrowser?: string;
}

export interface DynamicQrResult {
  gateway: GatewayName;
  orderId: string;
  cfPaymentId?: string;
  cfOrderId?: string;
  channel: 'qrcode' | 'terminal_qr';
  qrCode: string;
  paymentUrl?: string;
  paymentAmount?: number;
}

export interface StaticQrQueryParams {
  cfTerminalId?: number;
  terminalPhoneNo?: string;
}

export interface StaticQrCodeItem {
  bankName: string;
  qrCode: string;
  qrCodeContent?: string;
  qrCodeStatus: string;
  vpa: string;
}

export interface IPaymentGateway {
  readonly gatewayName: GatewayName;
  isConfigured(): boolean;
  createPaymentIntent(params: PaymentIntentParams): Promise<PaymentIntentResult>;
  resumeSession(orderId: string, bookingId: string, amount: number): Promise<{
    orderId: string;
    paymentSessionId: string;
    environment: "sandbox" | "production";
  }>;
  createOrderQrCode?(params: CreateOrderQrParams): Promise<DynamicQrResult>;
  fetchTerminalQrCodes?(params?: StaticQrQueryParams): Promise<StaticQrCodeItem[]>;
  verifyPayment(params: VerifyPaymentParams): Promise<PaymentVerificationResult>;
  processRefund(params: ProcessRefundParams): Promise<RefundResult>;
  verifyWebhookSignature(rawBody: string, headers: Record<string, string | string[] | undefined>): boolean;
  parseWebhookPayload(rawBody: string): WebhookEventNormalized;
  getPaymentOptions?(params: PaymentOptionsParams): Promise<PaymentOptionsResult>;
}
