import crypto from "crypto";

export interface CreatePreOrderInput {
  merchOrderId: string;
  title: string;
  totalAmount: string; // e.g. "50" or "50.00" in ETB
  callbackInfo?: string;
  redirectUrl?: string;
}

export interface TelebirrPreOrderResponse {
  result: string;
  code: string;
  msg: string;
  nonce_str?: string;
  sign?: string;
  sign_type?: string;
  biz_content?: {
    merch_order_id?: string;
    prepay_id?: string;
  };
}

function getConfig() {
  const baseUrl = process.env.TELEBIRR_BASE_URL?.trim();
  const webPayBaseUrl = process.env.TELEBIRR_WEB_PAY_BASE_URL?.trim();
  const fabricAppId = process.env.TELEBIRR_FABRIC_APP_ID?.trim();
  const appSecret = process.env.TELEBIRR_APP_SECRET?.trim();
  const merchantAppId = process.env.TELEBIRR_MERCHANT_APP_ID?.trim();
  const merchantCode = (process.env.TELEBIRR_MERCHANT_CODE || "120745").trim();
  const rawPrivateKey = process.env.TELEBIRR_PRIVATE_KEY || "";
  const notifyUrl = process.env.TELEBIRR_NOTIFY_URL?.trim();
  const redirectUrl = process.env.TELEBIRR_REDIRECT_URL?.trim();

  if (!baseUrl || !fabricAppId || !appSecret || !merchantAppId || !rawPrivateKey) {
    throw new Error("Missing required Telebirr environment variables.");
  }

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    webPayBaseUrl: webPayBaseUrl || `${baseUrl.replace(/\/+$/, "")}/payment/web/paygate?`,
    fabricAppId,
    appSecret,
    merchantAppId,
    merchantCode,
    rawPrivateKey,
    notifyUrl: notifyUrl || "",
    redirectUrl: redirectUrl || "",
  };
}

function formatPrivateKeyToPem(rawKey: string): crypto.KeyObject {
  const cleaned = rawKey.replace(/\\n/g, "\n").trim();

  if (cleaned.startsWith("-----BEGIN")) {
    return crypto.createPrivateKey(cleaned);
  }

  const base64Only = cleaned.replace(/\s+/g, "");
  const wrapped = base64Only.match(/.{1,64}/g)?.join("\n") || base64Only;
  const pkcs8Pem = `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----`;

  try {
    return crypto.createPrivateKey(pkcs8Pem);
  } catch {
    const pkcs1Pem = `-----BEGIN RSA PRIVATE KEY-----\n${wrapped}\n-----END RSA PRIVATE KEY-----`;
    return crypto.createPrivateKey(pkcs1Pem);
  }
}

export function createTimeStamp(): string {
  return Math.floor(Date.now() / 1000).toString();
}

export function createNonceStr(length = 24): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.randomBytes(length);
  let result = "";
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

export function createMerchantOrderId(prefix = "CS"): string {
  const cleanPrefix = prefix.replace(/[^A-Za-z0-9]/g, "");
  const randomPart = createNonceStr(6);
  return `${cleanPrefix}${Date.now()}${randomPart}`.slice(0, 60);
}

/**
 * Flattens top-level primitives and biz_content fields, sorts keys alphabetically,
 * and signs using SHA256WithRSA.
 */
export function signRequestObject(params: Record<string, unknown>): string {
  const { rawPrivateKey } = getConfig();
  const keyObject = formatPrivateKeyToPem(rawPrivateKey);

  const flatEntries: Record<string, string> = {};

  for (const [key, val] of Object.entries(params)) {
    if (key === "sign" || key === "sign_type" || key === "biz_content") continue;
    if (val === undefined || val === null || val === "") continue;
    if (typeof val === "object") continue;
    flatEntries[key] = String(val);
  }

  if (
    params.biz_content &&
    typeof params.biz_content === "object" &&
    !Array.isArray(params.biz_content)
  ) {
    for (const [bKey, bVal] of Object.entries(
      params.biz_content as Record<string, unknown>
    )) {
      if (bVal === undefined || bVal === null || bVal === "") continue;
      if (typeof bVal === "object") continue;
      flatEntries[bKey] = String(bVal);
    }
  }

  const signingString = Object.keys(flatEntries)
    .sort()
    .map((key) => `${key}=${flatEntries[key]}`)
    .join("&");

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingString, "utf8");
  signer.end();

  return signer.sign(keyObject, "base64");
}

export async function applyFabricToken(): Promise<string> {
  const { baseUrl, fabricAppId, appSecret } = getConfig();

  const response = await fetch(`${baseUrl}/payment/v1/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-APP-Key": fabricAppId,
    },
    body: JSON.stringify({ appSecret }),
    cache: "no-store",
  });

  const rawText = await response.text();
  console.log("TELEBIRR TOKEN RAW:", response.status, rawText);

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error(`Failed to parse Telebirr token response: ${rawText}`);
  }

  const token =
    typeof data.token === "string"
      ? data.token
      : typeof (data.biz_content as Record<string, unknown> | undefined)?.token ===
        "string"
      ? ((data.biz_content as Record<string, unknown>).token as string)
      : "";

  if (!response.ok || !token) {
    throw new Error(
      `Failed to apply Telebirr fabric token: ${String(
        data?.msg || response.statusText
      )}`
    );
  }

  return token;
}

export async function createTelebirrPreOrder(
  input: CreatePreOrderInput
): Promise<{
  prepayId: string;
  merchOrderId: string;
  raw: TelebirrPreOrderResponse;
}> {
  const {
    baseUrl,
    fabricAppId,
    merchantAppId,
    merchantCode,
    notifyUrl,
    redirectUrl,
  } = getConfig();

  if (!notifyUrl) {
    throw new Error("TELEBIRR_NOTIFY_URL is not configured.");
  }

  const fabricToken = await applyFabricToken();

  const bizContent: Record<string, string> = {
    notify_url: notifyUrl,
    appid: merchantAppId,
    merch_code: merchantCode,
    merch_order_id: input.merchOrderId,
    trade_type: "Checkout",
    title: input.title,
    total_amount: input.totalAmount,
    trans_currency: "ETB",
    timeout_express: "120m",
    business_type: "BuyGoods",
    payee_identifier: merchantCode,
    payee_identifier_type: "04",
    payee_type: "5000",
  };

  if (input.redirectUrl || redirectUrl) {
    bizContent.redirect_url = input.redirectUrl || redirectUrl;
  }

  if (input.callbackInfo) {
    const callbackInfo = input.callbackInfo.trim();

    if (callbackInfo.length > 64) {
      throw new Error(
        `Telebirr callback_info must not exceed 64 characters. Current length: ${callbackInfo.length}`
      );
    }

    bizContent.callback_info = callbackInfo;
  }

  const payload: Record<string, unknown> = {
    timestamp: createTimeStamp(),
    nonce_str: createNonceStr(24),
    method: "payment.preorder",
    version: "1.0",
    biz_content: bizContent,
  };

  payload.sign = signRequestObject(payload);
  payload.sign_type = "SHA256WithRSA";

  const response = await fetch(`${baseUrl}/payment/v1/merchant/preOrder`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-APP-Key": fabricAppId,
      Authorization: fabricToken,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  const responseText = await response.text();

  console.log("========== TELEBIRR PREORDER DEBUG ==========");
  console.log("HTTP Status:", response.status);
  console.log("Response:", responseText);
  console.log("============================================");

  let result: TelebirrPreOrderResponse;

  try {
    result = JSON.parse(responseText);
  } catch {
    throw new Error(`Telebirr returned an invalid response: ${responseText}`);
  }

  if (
    !response.ok ||
    result.result !== "SUCCESS" ||
    !result.biz_content?.prepay_id
  ) {
    throw new Error(
      `Telebirr preOrder failed: ${result?.msg || result?.code || response.statusText}`
    );
  }

  return {
    prepayId: result.biz_content.prepay_id,
    merchOrderId: result.biz_content.merch_order_id || input.merchOrderId,
    raw: result,
  };
}

export function buildTelebirrCheckoutUrl(prepayId: string): string {
  const { webPayBaseUrl, merchantAppId, merchantCode } = getConfig();

  const rawMap: Record<string, string> = {
    appid: merchantAppId,
    merch_code: merchantCode,
    nonce_str: createNonceStr(24),
    prepay_id: prepayId,
    timestamp: createTimeStamp(),
  };

  const sign = signRequestObject(rawMap);

  const rawRequest = [
    `appid=${rawMap.appid}`,
    `merch_code=${rawMap.merch_code}`,
    `nonce_str=${rawMap.nonce_str}`,
    `prepay_id=${rawMap.prepay_id}`,
    `timestamp=${rawMap.timestamp}`,
    `sign=${encodeURIComponent(sign)}`,
    "sign_type=SHA256WithRSA",
  ].join("&");

  const separator = webPayBaseUrl.includes("?") ? "" : "?";
  return `${webPayBaseUrl}${separator}${rawRequest}&version=1.0&trade_type=Checkout`;
}

export async function queryTelebirrOrder(merchOrderId: string) {
  const { baseUrl, fabricAppId, merchantAppId, merchantCode } = getConfig();
  const fabricToken = await applyFabricToken();

  const payload: Record<string, unknown> = {
    timestamp: createTimeStamp(),
    nonce_str: createNonceStr(24),
    method: "payment.queryorder",
    version: "1.0",
    biz_content: {
      appid: merchantAppId,
      merch_code: merchantCode,
      merch_order_id: merchOrderId,
    },
  };

  payload.sign = signRequestObject(payload);
  payload.sign_type = "SHA256WithRSA";

  const response = await fetch(`${baseUrl}/payment/v1/merchant/queryOrder`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-APP-Key": fabricAppId,
      Authorization: fabricToken,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  return response.json();
}