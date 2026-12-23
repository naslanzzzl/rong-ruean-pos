import QRCode from "qrcode";
import type { PromptPayType } from "./types";

/**
 * Thai PromptPay & Merchant Thai QR Payment (EMVCo MPM) Dynamic QR Generator
 * Supports:
 * - Tag 29 PromptPay (Phone / National ID / e-Wallet)
 * - Tag 30/31 Merchant QR (K SHOP, Mae Manee, Krungthai Tung Ngern, etc.) with Dynamic Amount (Tag 54) + CRC-16
 */

function formatTLV(id: string, value: string): string {
  const len = value.length.toString().padStart(2, "0");
  return `${id}${len}${value}`;
}

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF)
 */
function crc16ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface EmvCoField {
  tag: string;
  value: string;
}

export function parseEmvCoTlv(raw: string): EmvCoField[] {
  const s = raw.trim();
  const fields: EmvCoField[] = [];
  let idx = 0;
  while (idx + 4 <= s.length) {
    const tag = s.slice(idx, idx + 2);
    const lenStr = s.slice(idx + 2, idx + 4);
    if (!/^[0-9]{2}$/.test(tag) || !/^[0-9]{2}$/.test(lenStr)) {
      break;
    }
    const len = Number(lenStr);
    const valStart = idx + 4;
    const valEnd = valStart + len;
    if (valEnd > s.length) break;
    fields.push({ tag, value: s.slice(valStart, valEnd) });
    idx = valEnd;
    if (tag === "63") break;
  }
  return fields;
}

export function isEmvCoQrPayload(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("000201")) return false;
  const fields = parseEmvCoTlv(trimmed);
  return fields.some((f) => f.tag === "00" && f.value === "01");
}

export function extractMerchantNameFromEmvCo(raw: string): string {
  const fields = parseEmvCoTlv(raw);
  const tag59 = fields.find((f) => f.tag === "59");
  return tag59?.value?.trim() || "";
}

/**
 * Takes a Static or Dynamic Thai QR Payment EMVCo payload (e.g. K SHOP, Mae Manee, BBL, SCB, PromptPay)
 * and injects Tag 54 (Transaction Amount) + updates Tag 01 (Point of Initiation Method) + recalculates Tag 63 (CRC16).
 */
export function injectAmountIntoMerchantQr(
  rawPayload: string,
  amount?: number
): string {
  const trimmed = rawPayload.trim();
  const fields = parseEmvCoTlv(trimmed);
  if (fields.length === 0 || !fields.some((f) => f.tag === "00" && f.value === "01")) {
    throw new Error("โค้ด QR ร้านค้าไม่ถูกต้อง (ไม่ใช่มาตรฐาน Thai QR / EMVCo)");
  }

  const hasAmount =
    typeof amount === "number" && Number.isFinite(amount) && amount > 0;

  // Rebuild fields without old Tag 54 (amount) and Tag 63 (CRC)
  const rebuilt: EmvCoField[] = [];
  let insertedAmount = false;
  let hasTag01 = false;

  for (const f of fields) {
    if (f.tag === "63" || f.tag === "54") continue;
    if (f.tag === "01") {
      hasTag01 = true;
      rebuilt.push({ tag: "01", value: hasAmount ? "12" : "11" });
      continue;
    }
    if (hasAmount && !insertedAmount && f.tag === "58") {
      rebuilt.push({ tag: "54", value: amount.toFixed(2) });
      insertedAmount = true;
    }
    rebuilt.push(f);
    if (hasAmount && !insertedAmount && f.tag === "53") {
      rebuilt.push({ tag: "54", value: amount.toFixed(2) });
      insertedAmount = true;
    }
  }

  if (!hasTag01 && rebuilt.length > 0 && rebuilt[0].tag === "00") {
    rebuilt.splice(1, 0, { tag: "01", value: hasAmount ? "12" : "11" });
  }

  if (hasAmount && !insertedAmount) {
    rebuilt.push({ tag: "54", value: amount.toFixed(2) });
  }

  const body = rebuilt.map((f) => formatTLV(f.tag, f.value)).join("");
  const payloadWithoutCrc = `${body}6304`;
  const crc = crc16ccitt(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
}

export function sanitizePromptPayId(raw: string, type?: PromptPayType): string {
  const trimmed = String(raw || "").trim();
  if (type === "merchant_qr" || trimmed.startsWith("000201")) {
    return trimmed;
  }
  return trimmed.replace(/[^0-9]/g, "");
}

export function formatPromptPayDisplay(raw: string, type: PromptPayType): string {
  if (type === "merchant_qr" || String(raw || "").trim().startsWith("000201")) {
    const merchant = extractMerchantNameFromEmvCo(raw);
    return merchant ? `QR ร้านค้า: ${merchant}` : "QR ร้านค้า (EMVCo Dynamic)";
  }
  const digits = sanitizePromptPayId(raw);
  if (type === "phone" && digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (type === "national_id" && digits.length === 13) {
    return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  return digits || raw;
}

export function generatePromptPayPayload(
  rawTarget: string,
  amount?: number,
  explicitType?: PromptPayType
): string {
  const trimmed = String(rawTarget || "").trim();
  if (explicitType === "merchant_qr" || trimmed.startsWith("000201")) {
    return injectAmountIntoMerchantQr(trimmed, amount);
  }

  const digits = sanitizePromptPayId(trimmed);
  if (!digits) {
    throw new Error("กรุณาระบุหมายเลขพร้อมเพย์หรืออัปโหลด QR ร้านค้า");
  }

  let subTagId = "01"; // Mobile phone
  let formattedTarget = "";

  const inferredType: PromptPayType =
    explicitType ||
    (digits.length >= 15
      ? "ewallet"
      : digits.length === 13
        ? "national_id"
        : "phone");

  if (inferredType === "ewallet" || digits.length >= 15) {
    subTagId = "03";
    formattedTarget = digits.slice(0, 15);
  } else if (inferredType === "national_id" || digits.length === 13) {
    subTagId = "02";
    formattedTarget = digits.slice(0, 13);
  } else {
    subTagId = "01";
    const normalized = digits.startsWith("66")
      ? digits.slice(2)
      : digits.replace(/^0/, "");
    formattedTarget = `0066${normalized}`.slice(0, 13);
  }

  const merchantAccountInfo = [
    formatTLV("00", "A000000677010111"),
    formatTLV(subTagId, formattedTarget),
  ].join("");

  const hasAmount = typeof amount === "number" && Number.isFinite(amount) && amount > 0;

  const fields = [
    formatTLV("00", "01"),
    formatTLV("01", hasAmount ? "12" : "11"),
    formatTLV("29", merchantAccountInfo),
    formatTLV("53", "764"),
  ];

  if (hasAmount) {
    fields.push(formatTLV("54", amount.toFixed(2)));
  }

  fields.push(formatTLV("58", "TH"));

  const payloadWithoutCrc = `${fields.join("")}6304`;
  const crc = crc16ccitt(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
}

export async function generatePromptPayQrDataUrl(
  rawTarget: string,
  amount?: number,
  explicitType?: PromptPayType
): Promise<{ payload: string; qrDataUrl: string }> {
  const payload = generatePromptPayPayload(rawTarget, amount, explicitType);
  const qrDataUrl = await QRCode.toDataURL(payload, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
    color: {
      dark: "#113566",
      light: "#FFFFFF",
    },
  });
  return { payload, qrDataUrl };
}

export async function generateGenericQrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: "M",
    margin: 2,
    width: 320,
    color: {
      dark: "#1F1915",
      light: "#FFFFFF",
    },
  });
}
