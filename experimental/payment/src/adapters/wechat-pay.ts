 




















import {
  assertValidPaymentInput,
  type PaymentAdapter,
  type PaymentEvent,
  type PaymentSession,
  type PaymentSessionInput,
  type WebhookParseResult,
} from "../index.js";

export interface WechatPayConfig {
  appId: string;
  mchId: string;
  apiV3Key: string;
  certSerial: string;
  privateKey: string;
  notifyUrl: string;
  apiBase?: string;
  fetchImpl?: typeof fetch;
}

export class WechatPayAdapter implements PaymentAdapter {
  readonly channel = "wechat-pay" as const;
  private readonly cfg: Required<WechatPayConfig>;

  constructor(cfg: WechatPayConfig) {
    if (!cfg.appId?.startsWith("wx")) throw new Error("WeChat appId 必须以 wx 开头");
    if (!cfg.mchId) throw new Error("WeChat mchId 不能为空");
    if (cfg.apiV3Key.length !== 32) throw new Error("WeChat API v3 key 必须是 32 字节");
    if (!cfg.privateKey.includes("BEGIN PRIVATE KEY") && !cfg.privateKey.includes("BEGIN RSA PRIVATE KEY")) {
      throw new Error("WeChat privateKey 必须是 PEM 格式");
    }
    this.cfg = {
      apiBase: "https://api.mch.weixin.qq.com",
      fetchImpl: globalThis.fetch,
      ...cfg,
    };
  }

  async createSession(input: PaymentSessionInput): Promise<PaymentSession> {
    assertValidPaymentInput(input);
    if (input.currency !== "CNY") {
      throw new Error("WeChat Pay 仅支持 CNY");
    }
    const url = "/v3/pay/transactions/native";
    const body = JSON.stringify({
      appid: this.cfg.appId,
      mchid: this.cfg.mchId,
      description: `NinIDE ${input.planId}`,
      out_trade_no: input.orderNo,
       
      amount: { total: input.amountMinor, currency: input.currency },
      notify_url: this.cfg.notifyUrl,
      attach: input.walletId ? `wallet:${input.walletId}` : `tenant:${input.tenantId}`,
    });
    const authHeader = await this.sign("POST", url, body);
    const res = await this.cfg.fetchImpl(`${this.cfg.apiBase}${url}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: authHeader,
        "User-Agent": "ninide-payment/0.1",
      },
      body,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`WeChat createSession 失败 ${res.status}: ${errText.slice(0, 200)}`);
    }
    const data = (await res.json()) as { code_url: string };
    return {
      channelSessionId: input.orderNo,
      redirectUrl: data.code_url,  
      qrCode: data.code_url,
    };
  }

  async parseWebhook(rawBody: string, signature: string): Promise<WebhookParseResult> {
     
     
     
     
     
    const headers = parseWechatSignatureHeader(signature);
    if (!headers.signature) throw new Error("WeChat webhook 签名格式错误");
    const message = `${headers.timestamp}\n${headers.nonce}\n${rawBody}\n`;
    const expected = await rsaSHA256(message, this.cfg.privateKey);
    if (!timingSafeEqual(expected, headers.signature)) {
      throw new Error("WeChat webhook 签名验证失败");
    }
     
    const payload = JSON.parse(rawBody) as {
      id: string;
      create_time: string;
      event_type: string;
      resource: { ciphertext: string; associated_data: string; nonce: string };
    };
    const plaintext = await aesGcmDecrypt(
      payload.resource.ciphertext,
      payload.resource.associated_data,
      payload.resource.nonce,
      this.cfg.apiV3Key,
    );
    const data = JSON.parse(plaintext) as {
      out_trade_no: string;
      transaction_id: string;
      amount: { total: number };
      result_code?: string;
    };
    return {
      event: {
        channelEventId: payload.id,
        type: "payment.succeeded",
        orderNo: data.out_trade_no,
        channelPaymentId: data.transaction_id,
        amountMinor: data.amount.total,
        currency: "CNY",
        timestamp: new Date(payload.create_time).getTime(),
        raw: data,
      },
      dedupeKey: payload.id,
    };
  }

  async refund(channelPaymentId: string, amountMinor: number): Promise<{ refundId: string }> {
    const url = `/v3/refund/domestic/refunds`;
    const body = JSON.stringify({
      transaction_id: channelPaymentId,
      out_refund_no: `rf_${Date.now()}`,
      amount: { refund: amountMinor, total: amountMinor, currency: "CNY" },
    });
    const authHeader = await this.sign("POST", url, body);
    const res = await this.cfg.fetchImpl(`${this.cfg.apiBase}${url}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
      },
      body,
    });
    if (!res.ok) throw new Error(`WeChat refund 失败 ${res.status}`);
    const data = (await res.json()) as { refund_id: string };
    return { refundId: data.refund_id };
  }

   
  private async sign(method: string, urlPath: string, body: string): Promise<string> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = Math.random().toString(36).slice(2, 18);
    const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`;
    const signature = await rsaSHA256(message, this.cfg.privateKey);
    return `WECHATPAY2-SHA256-RSA2048 mchid="${this.cfg.mchId}",nonce_str="${nonce}",timestamp="${timestamp}",serial_no="${this.cfg.certSerial}",signature="${signature}"`;
  }
}

function parseWechatSignatureHeader(header: string): { timestamp: string; nonce: string; signature: string } {
  const out = { timestamp: "", nonce: "", signature: "" };
  const re = /(\w+)="?([^,"]+)"?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(header)) !== null) {
    const [, k, v] = match;
    if (k === "timestamp") out.timestamp = v;
    if (k === "nonce_str") out.nonce = v;
    if (k === "signature") out.signature = v;
  }
  return out;
}

async function rsaSHA256(message: string, privateKeyPem: string): Promise<string> {
   
  const enc = new TextEncoder();
  if (typeof process !== "undefined" && process.versions?.node) {
    const { createSign } = await import("node:crypto");
    const signer = createSign("RSA-SHA256");
    signer.update(message);
    signer.end();
    return signer.sign(privateKeyPem, "base64");
  }
   
  const pemBody = privateKeyPem
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "");
  const binaryKey = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    binaryKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(message));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}

async function aesGcmDecrypt(ciphertext: string, associatedData: string, nonce: string, key: string): Promise<string> {
  const enc = new TextEncoder();
  const keyBytes = enc.encode(key);
  const cryptoKey = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const ciphertextBytes = Uint8Array.from(atob(ciphertext), (c) => c.charCodeAt(0));
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: Uint8Array.from(atob(nonce), (c) => c.charCodeAt(0)), additionalData: enc.encode(associatedData) },
    cryptoKey,
    ciphertextBytes,
  );
  return new TextDecoder().decode(plaintext);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

 
export function createWechatPayAdapter(cfg: WechatPayConfig): PaymentAdapter {
  return new WechatPayAdapter(cfg);
}
