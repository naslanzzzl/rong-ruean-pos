import type { Order, OrderSplit, ShopSettings } from "./types";

/**
 * Encode Thai + ASCII string into TIS-620 / Windows-874 single-byte codepage
 * for native ESC/POS thermal printers (Epson TM-T82/T88, Xprinter, Gprinter).
 */
export function encodeTis620(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code >= 0x0e01 && code <= 0x0e5b) {
      // Unicode Thai block U+0E01..U+0E5B maps to TIS-620 0xA1..0xFB
      bytes.push(code - 0x0e00 + 0xa0);
    } else if (code === 0x0e3f) {
      // Thai Baht symbol ฿ in Windows-874
      bytes.push(0xdf);
    } else {
      bytes.push(0x3f); // '?'
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Count visible column width for Thai strings (excluding combining vowels/tone marks above & below)
 */
export function thaiVisualLength(text: string): number {
  let len = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const isCombining =
      c === 0x0e31 ||
      (c >= 0x0e34 && c <= 0x0e3a) ||
      (c >= 0x0e47 && c <= 0x0e4e);
    if (!isCombining) len++;
  }
  return len;
}

function formatColumns(left: string, right: string, totalCols: number): string {
  const rLen = thaiVisualLength(right);
  const maxLeft = Math.max(4, totalCols - rLen - 1);
  let trimmedLeft = left;
  while (thaiVisualLength(trimmedLeft) > maxLeft) {
    trimmedLeft = trimmedLeft.slice(0, -1);
  }
  const spaces = Math.max(1, totalCols - thaiVisualLength(trimmedLeft) - rLen);
  return `${trimmedLeft}${" ".repeat(spaces)}${right}`;
}

export interface BuildEscPosOptions {
  order?: Order | null;
  split?: OrderSplit | null;
  settings: ShopSettings;
  promptpayPayload?: string | null;
  isTestPrint?: boolean;
}

/**
 * Build raw ESC/POS binary byte buffer (with TIS-620 Thai text, native QR, paper cut, and cash drawer kick)
 */
export function buildEscPosReceiptBuffer(opts: BuildEscPosOptions): Uint8Array {
  const { order, split, settings, promptpayPayload, isTestPrint } = opts;
  const cols = settings.printer_paper_width === 58 ? 32 : 46;
  const divider = "-".repeat(cols);

  const chunks: Uint8Array[] = [];
  const pushBytes = (...arr: number[]) => chunks.push(new Uint8Array(arr));
  const pushLine = (line = "") => {
    chunks.push(encodeTis620(line));
    pushBytes(0x0a);
  };

  // 1. Initialize printer (ESC @) & select Thai codepage Windows-874 / TIS-620 (ESC t 21)
  pushBytes(0x1b, 0x40);
  pushBytes(0x1b, 0x74, 21);

  // 2. Center Header
  pushBytes(0x1b, 0x61, 0x01); // Align Center
  pushBytes(0x1b, 0x45, 0x01); // Bold ON
  pushBytes(0x1d, 0x21, 0x11); // Double width + height
  pushLine(settings.shop_name || "โรงเรือน");
  pushBytes(0x1d, 0x21, 0x00); // Normal size
  pushBytes(0x1b, 0x45, 0x00); // Bold OFF

  if (settings.shop_subtitle) pushLine(settings.shop_subtitle);
  if (settings.address) pushLine(settings.address);
  pushLine(`โทร ${settings.phone || "-"} | TAX: ${settings.tax_id || "-"}`);

  if (isTestPrint || !order) {
    pushLine(divider);
    pushBytes(0x1b, 0x45, 0x01);
    pushLine("*** ทดสอบเครื่องพิมพ์ความร้อน ESC/POS ***");
    pushBytes(0x1b, 0x45, 0x00);
    pushLine(`โหมด: ${settings.printer_mode.toUpperCase()} (${settings.printer_paper_width}mm)`);
    pushLine(`พร้อมเพย์: ${settings.promptpay_id}`);
    pushLine(`เวลาพิมพ์: ${new Date().toISOString().slice(0, 19).replace("T", " ")}`);
    pushLine(divider);
    pushLine("พิมพ์ภาษาไทย สระ วรรณยุกต์ ครบถ้วน");
  } else {
    pushLine(
      split ? `ใบเสร็จแยกบิล (${split.label})` : "ใบเสร็จรับเงินอย่างย่อ (ABB)"
    );
    pushLine(divider);

    // Left align metadata
    pushBytes(0x1b, 0x61, 0x00);
    pushLine(formatColumns("เลขที่บิล", order.order_no, cols));
    pushLine(formatColumns("วันที่/เวลา", order.paid_at || order.created_at, cols));
    pushLine(
      formatColumns(
        "ประเภท",
        order.table_code ? `โต๊ะ ${order.table_code}` : "สั่งกลับบ้าน",
        cols
      )
    );
    if (order.member_name) {
      pushLine(
        formatColumns("สมาชิก", `${order.member_name} (${order.member_phone || ""})`, cols)
      );
    }
    pushLine(divider);

    // Order Items
    if (split && split.items.length > 0) {
      for (const sItem of split.items) {
        pushLine(
          formatColumns(
            `${sItem.quantity}x ${sItem.item_name}`,
            sItem.amount.toFixed(2),
            cols
          )
        );
      }
    } else {
      for (const item of order.items) {
        pushLine(
          formatColumns(
            `${item.quantity}x ${item.item_name}`,
            item.item_total.toFixed(2),
            cols
          )
        );
        if (item.options_summary) {
          pushLine(`  + ${item.options_summary}`);
        }
      }
    }

    pushLine(divider);

    // Totals
    if (split) {
      pushLine(formatColumns("ยอดบิลเต็ม", order.total.toFixed(2), cols));
      pushBytes(0x1b, 0x45, 0x01);
      pushLine(formatColumns(`ยอดชำระ (${split.label})`, `฿${split.amount.toFixed(2)}`, cols));
      pushBytes(0x1b, 0x45, 0x00);
    } else {
      pushLine(formatColumns("ยอดรวมสินค้า", order.subtotal.toFixed(2), cols));
      if (order.discount > 0) {
        pushLine(formatColumns("ส่วนลด", `-${order.discount.toFixed(2)}`, cols));
      }
      if (order.points_discount > 0) {
        pushLine(
          formatColumns(
            `แลกแต้ม (${order.points_redeemed} แต้ม)`,
            `-${order.points_discount.toFixed(2)}`,
            cols
          )
        );
      }
      if (order.service_charge > 0) {
        pushLine(formatColumns("Service Charge", order.service_charge.toFixed(2), cols));
      }
      if (order.vat > 0) {
        pushLine(formatColumns(`VAT ${settings.vat_rate}%`, order.vat.toFixed(2), cols));
      }
      pushLine(divider);
      pushBytes(0x1b, 0x45, 0x01);
      pushLine(formatColumns("ยอดสุทธิ (TOTAL)", `฿${order.total.toFixed(2)}`, cols));
      pushBytes(0x1b, 0x45, 0x00);
    }

    const payMethod = split ? split.payment_method : order.payment_method;
    const payLabel =
      payMethod === "promptpay"
        ? "พร้อมเพย์ (PromptPay)"
        : payMethod === "cash"
          ? "เงินสด"
          : payMethod === "card"
            ? "บัตรเครดิต/เดบิต"
            : "รอชำระเงิน";
    pushLine(formatColumns("การชำระเงิน", payLabel, cols));

    if (order.member_id && !split) {
      pushLine(divider);
      if (order.points_earned > 0) {
        pushLine(formatColumns("แต้มที่ได้รับบิลนี้", `+${order.points_earned} แต้ม`, cols));
      }
      if (order.member_points != null) {
        pushLine(formatColumns("แต้มสะสมคงเหลือ", `${order.member_points} แต้ม`, cols));
      }
    }

    // Native ESC/POS QR Code if unpaid and PromptPay payload provided
    if (promptpayPayload && order.payment_status !== "paid") {
      pushBytes(0x1b, 0x61, 0x01); // Center
      pushLine(divider);
      pushLine("สแกนจ่ายพร้อมเพย์ (PromptPay)");
      const qrBytes = new TextEncoder().encode(promptpayPayload);
      const storeLen = qrBytes.length + 3;
      const pL = storeLen & 0xff;
      const pH = (storeLen >> 8) & 0xff;
      // Model 2
      pushBytes(0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
      // Module size 5
      pushBytes(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x05);
      // Error correction M (49)
      pushBytes(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31);
      // Store QR data
      pushBytes(0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
      chunks.push(qrBytes);
      // Print QR
      pushBytes(0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);
      pushBytes(0x0a);
    }

    pushBytes(0x1b, 0x61, 0x01);
    pushLine("");
    pushLine(`ขอบคุณที่แวะมา ${settings.shop_name || "โรงเรือน"}`);
  }

  // Feed 4 lines
  pushBytes(0x1b, 0x64, 0x04);

  // Kick Cash Drawer (RJ-11 Pin 2) if enabled and paid by cash (or test print)
  const shouldOpenDrawer =
    Boolean(settings.printer_cash_drawer) &&
    (isTestPrint || order?.payment_method === "cash");
  if (shouldOpenDrawer) {
    pushBytes(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }

  // Auto Cut Paper (GS V 66 0)
  if (settings.printer_auto_cut) {
    pushBytes(0x1d, 0x56, 0x42, 0x00);
  }

  const totalLength = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}
