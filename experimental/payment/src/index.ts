 








































export type PaymentChannel = "stripe" | "wechat-pay" | "alipay" | "hmac-generic";

export type Currency = "CNY" | "USD" | "EUR" | "JPY" | "HKD";

export type PaymentEventType = "payment.succeeded" | "payment.failed" | "payment.expired" | "payment.refunded";

export interface PaymentSessionInput {
   
  orderNo: string;
   
  amountMinor: number;
   
  currency: Currency;
   
  planId: string;
   
  tenantId: string;
   
  subject: string;
   
  walletId?: string;
   
  returnUrl: string;
   
  cancelUrl?: string;
   
  metadata?: Record<string, string>;
}

export interface PaymentSession {
   
  channelSessionId: string;
   
  redirectUrl: string;
   
  qrCode?: string;
   
  expiresAt?: string;
}

export interface PaymentEvent {
   
  channelEventId: string;
   
  type: PaymentEventType;
   
  orderNo: string;
   
  channelPaymentId?: string;
   
  amountMinor?: number;
  currency?: Currency;
   
  failureReason?: string;
   
  timestamp: number;
   
  raw: Record<string, unknown>;
}

export interface WebhookParseResult {
  event: PaymentEvent;
   
  dedupeKey: string;
}

 





export interface PaymentAdapter {
   
  readonly channel: PaymentChannel;

   
  createSession(input: PaymentSessionInput): Promise<PaymentSession>;

   






  parseWebhook(rawBody: string, signature: string): Promise<WebhookParseResult>;

   
  queryOrder?(channelOrderId: string): Promise<{ status: "pending" | "paid" | "failed" | "refunded" }>;

   
  refund?(channelPaymentId: string, amountMinor: number): Promise<{ refundId: string }>;
}

 


export function assertValidPaymentInput(input: PaymentSessionInput): void {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 1) {
    throw new Error(`Payment amount 必须为正整数（分），收到 ${input.amountMinor}`);
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    throw new Error(`Currency 必须是 ISO 4217 三字母代码，收到 ${input.currency}`);
  }
  if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(input.orderNo)) {
    throw new Error(`OrderNo 非法: ${input.orderNo}`);
  }
  if (!input.planId.trim()) throw new Error("planId 不能为空");
  if (!input.tenantId.trim()) throw new Error("tenantId 不能为空");
  if (!input.subject.trim()) throw new Error("subject 不能为空");
  if (!/^https?:\/\//.test(input.returnUrl)) throw new Error("returnUrl 必须是 http(s) URL");
}

export { StripeAdapter, createStripeAdapter } from "./adapters/stripe.js";
export { WechatPayAdapter, createWechatPayAdapter } from "./adapters/wechat-pay.js";
export { AlipayAdapter, createAlipayAdapter } from "./adapters/alipay.js";
export { HmacGenericAdapter, createHmacGenericAdapter } from "./adapters/hmac.js";
