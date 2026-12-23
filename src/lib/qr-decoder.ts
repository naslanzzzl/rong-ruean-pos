"use client";

import jsQR from "jsqr";
import { extractMerchantNameFromEmvCo, isEmvCoQrPayload } from "./promptpay";

export interface DecodedMerchantQr {
  payload: string;
  merchantName: string;
}

/**
 * Decodes a Thai QR Payment / K SHOP / Mae Manee image file directly in the browser
 * using HTML5 Canvas + jsQR (tries multiple scales and center crops for bank poster images).
 */
export async function decodeMerchantQrFromImageFile(
  file: File
): Promise<DecodedMerchantQr> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("ไม่สามารถอ่านไฟล์รูป QR ได้"));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("ไฟล์รูปภาพไม่ถูกต้อง"));
    el.src = dataUrl;
  });

  const tryDecode = (
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    maxDim: number
  ): string | null => {
    const scale = Math.min(1, maxDim / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const decoded = jsQR(imgData.data, w, h, { inversionAttempts: "dontInvert" });
    return decoded?.data?.trim() || null;
  };

  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;

  // Attempt 1: full image at 900px, then 1400px, then center crop (for K SHOP / bank posters)
  const attempts: Array<[number, number, number, number, number]> = [
    [0, 0, w, h, 900],
    [0, 0, w, h, 1400],
    [w * 0.1, h * 0.15, w * 0.8, h * 0.6, 1000],
    [w * 0.12, h * 0.2, w * 0.76, h * 0.55, 1200],
  ];

  let found: string | null = null;
  for (const [sx, sy, sw, sh, maxDim] of attempts) {
    const res = tryDecode(sx, sy, sw, sh, maxDim);
    if (res) {
      found = res;
      break;
    }
  }

  if (!found) {
    throw new Error(
      "ไม่พบ QR Code ในรูปภาพนี้ กรุณาอัปโหลดรูป QR ที่คมชัดหรือครอบเฉพาะตัว QR"
    );
  }

  if (!isEmvCoQrPayload(found)) {
    throw new Error(
      "QR นี้ไม่ใช่มาตรฐาน Thai QR Payment / PromptPay (EMVCo) กรุณาใช้รูป QR รับเงินจากธนาคาร"
    );
  }

  return {
    payload: found,
    merchantName: extractMerchantNameFromEmvCo(found),
  };
}
