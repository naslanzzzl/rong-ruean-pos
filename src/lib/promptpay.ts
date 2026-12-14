import QRCode from "qrcode";
import type { PromptPayType } from "./types";

/**
 * Thai PromptPay EMVCo Merchant-Presented Mode QR Code Generator
 * Compliant with Bank of Thailand PromptPay QR Standard (AID: A000000677010111)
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

export function sanitizePromptPayId(raw: string): string {
  return raw.replace(/[^0-9]/g, "");
}

export function formatPromptPayDisplay(raw: string, type: PromptPayType): string {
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
  const digits = sanitizePromptPayId(rawTarget);
  if (!digits) {
    throw new Error("กรุณาระบุหมายเลขพร้อมเพย์");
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
    // Convert Thai local mobile 08XXXXXXXX -> 00668XXXXXXXX
    const normalized = digits.startsWith("66")
      ? digits.slice(2)
      : digits.replace(/^0/, "");
    formattedTarget = `0066${normalized}`.slice(0, 13);
  }

  const merchantAccountInfo = [
    formatTLV("00", "A000000677010111"), // PromptPay AID
    formatTLV(subTagId, formattedTarget),
  ].join("");

  const hasAmount = typeof amount === "number" && Number.isFinite(amount) && amount > 0;

  const fields = [
    formatTLV("00", "01"), // Payload Format Indicator
    formatTLV("01", hasAmount ? "12" : "11"), // 12 = Dynamic QR, 11 = Static QR
    formatTLV("29", merchantAccountInfo), // Merchant Account Information (PromptPay)
    formatTLV("53", "764"), // Transaction Currency: THB (ISO 4217)
  ];

  if (hasAmount) {
    fields.push(formatTLV("54", amount.toFixed(2)));
  }

  fields.push(formatTLV("58", "TH")); // Country Code: Thailand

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
