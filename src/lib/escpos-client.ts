import type { Order, OrderSplit, ShopSettings } from "./types";

/**
 * Browser-side Raster ESC/POS Generator + WebUSB / WebSerial Direct Hardware Transport.
 * Rendering Thai receipts onto an offscreen canvas and converting to ESC/POS `GS v 0`
 * raster bit-image guarantees 100% crisp Thai vowels & tone marks on EVERY thermal printer
 * without codepage configuration mismatches.
 */

export function renderReceiptCanvas(opts: {
  order?: Order | null;
  split?: OrderSplit | null;
  settings: ShopSettings;
  qrDataUrl?: string | null;
  isTestPrint?: boolean;
}): HTMLCanvasElement {
  const { order, split, settings, isTestPrint } = opts;
  const widthDots = settings.printer_paper_width === 58 ? 384 : 576;
  const pad = 20;
  const fontBase = settings.printer_paper_width === 58 ? 20 : 24;

  // Build line descriptors first to compute exact canvas height
  type DrawOp =
    | { kind: "center"; text: string; size: number; bold?: boolean }
    | { kind: "row"; left: string; right: string; size: number; bold?: boolean }
    | { kind: "left"; text: string; size: number; muted?: boolean }
    | { kind: "divider" }
    | { kind: "space"; h: number };

  const ops: DrawOp[] = [];
  ops.push({ kind: "space", h: 10 });
  ops.push({
    kind: "center",
    text: settings.shop_name || "โรงเรือน",
    size: fontBase + 10,
    bold: true,
  });
  if (settings.shop_subtitle) {
    ops.push({ kind: "center", text: settings.shop_subtitle, size: fontBase - 3 });
  }
  if (settings.address) {
    ops.push({ kind: "center", text: settings.address, size: fontBase - 4 });
  }
  ops.push({
    kind: "center",
    text: `โทร ${settings.phone || "-"}${settings.tax_id ? ` | TAX ${settings.tax_id}` : ""}`,
    size: fontBase - 4,
  });
  if (settings.opening_hours) {
    ops.push({ kind: "center", text: settings.opening_hours, size: fontBase - 5 });
  }
  if (settings.social_contact) {
    ops.push({ kind: "center", text: settings.social_contact, size: fontBase - 5 });
  }

  if (isTestPrint || !order) {
    ops.push({ kind: "divider" });
    ops.push({
      kind: "center",
      text: "ทดสอบเครื่องพิมพ์ความร้อน ESC/POS",
      size: fontBase + 2,
      bold: true,
    });
    ops.push({
      kind: "center",
      text: `ขนาดกระดาษ ${settings.printer_paper_width}mm (${widthDots} dots)`,
      size: fontBase - 2,
    });
    ops.push({
      kind: "center",
      text: "พิมพ์ภาษาไทย สระ วรรณยุกต์ คมชัด 100%",
      size: fontBase - 2,
    });
    ops.push({ kind: "divider" });
  } else {
    ops.push({
      kind: "center",
      text: split ? `ใบเสร็จแยกบิล • ${split.label}` : "ใบเสร็จรับเงินอย่างย่อ (ABB)",
      size: fontBase - 1,
      bold: true,
    });
    ops.push({ kind: "divider" });
    ops.push({ kind: "row", left: "เลขที่บิล", right: order.order_no, size: fontBase - 2 });
    ops.push({
      kind: "row",
      left: "วันที่/เวลา",
      right: order.paid_at || order.created_at,
      size: fontBase - 3,
    });
    ops.push({
      kind: "row",
      left: "ประเภท",
      right: order.table_code ? `ทานที่ร้าน (${order.table_code})` : "สั่งกลับบ้าน",
      size: fontBase - 2,
    });
    if (order.member_name) {
      ops.push({
        kind: "row",
        left: "สมาชิก",
        right: `${order.member_name}`,
        size: fontBase - 2,
      });
    }
    ops.push({ kind: "divider" });

    if (split && split.items.length > 0) {
      for (const si of split.items) {
        ops.push({
          kind: "row",
          left: `${si.quantity}x ${si.item_name}`,
          right: `฿${si.amount.toFixed(2)}`,
          size: fontBase - 1,
          bold: true,
        });
      }
    } else {
      for (const it of order.items) {
        ops.push({
          kind: "row",
          left: `${it.quantity}x ${it.item_name}`,
          right: `฿${it.item_total.toFixed(2)}`,
          size: fontBase - 1,
          bold: true,
        });
        if (it.options_summary) {
          ops.push({
            kind: "left",
            text: `   ${it.options_summary}`,
            size: fontBase - 4,
          });
        }
      }
    }

    ops.push({ kind: "divider" });

    if (split) {
      ops.push({
        kind: "row",
        left: "ยอดรวมทั้งโต๊ะ",
        right: `฿${order.total.toFixed(2)}`,
        size: fontBase - 2,
      });
      ops.push({
        kind: "row",
        left: `ยอดชำระ (${split.label})`,
        right: `฿${split.amount.toFixed(2)}`,
        size: fontBase + 4,
        bold: true,
      });
    } else {
      ops.push({
        kind: "row",
        left: "ยอดรวมสินค้า",
        right: `฿${order.subtotal.toFixed(2)}`,
        size: fontBase - 2,
      });
      if (order.discount > 0) {
        ops.push({
          kind: "row",
          left: "ส่วนลด",
          right: `-฿${order.discount.toFixed(2)}`,
          size: fontBase - 2,
        });
      }
      if (order.points_discount > 0) {
        ops.push({
          kind: "row",
          left: `แลกแต้ม (${order.points_redeemed} แต้ม)`,
          right: `-฿${order.points_discount.toFixed(2)}`,
          size: fontBase - 2,
        });
      }
      if (order.service_charge > 0) {
        ops.push({
          kind: "row",
          left: "Service Charge",
          right: `฿${order.service_charge.toFixed(2)}`,
          size: fontBase - 2,
        });
      }
      if (order.vat > 0) {
        ops.push({
          kind: "row",
          left: `VAT ${settings.vat_rate}%`,
          right: `฿${order.vat.toFixed(2)}`,
          size: fontBase - 2,
        });
      }
      ops.push({ kind: "divider" });
      ops.push({
        kind: "row",
        left: "ยอดสุทธิ",
        right: `฿${order.total.toFixed(2)}`,
        size: fontBase + 5,
        bold: true,
      });
    }

    const method = split ? split.payment_method : order.payment_method;
    ops.push({
      kind: "row",
      left: "ชำระโดย",
      right:
        method === "promptpay"
          ? "พร้อมเพย์ (PromptPay)"
          : method === "cash"
            ? "เงินสด"
            : method === "card"
              ? "บัตรเครดิต/เดบิต"
              : "รอชำระเงิน",
      size: fontBase - 2,
    });

    if (order.member_id && !split) {
      ops.push({ kind: "divider" });
      if (order.points_earned > 0) {
        ops.push({
          kind: "row",
          left: "แต้มสะสมที่ได้รับ",
          right: `+${order.points_earned} แต้ม`,
          size: fontBase - 2,
          bold: true,
        });
      }
      if (order.member_points != null) {
        ops.push({
          kind: "row",
          left: "แต้มสะสมคงเหลือ",
          right: `${order.member_points} แต้ม`,
          size: fontBase - 2,
        });
      }
    }

    ops.push({ kind: "space", h: 12 });
    const footerText =
      settings.receipt_footer || `ขอบคุณที่แวะมา ${settings.shop_name || "โรงเรือน"}`;
    for (const line of footerText.split("\n")) {
      if (line.trim()) {
        ops.push({
          kind: "center",
          text: line.trim(),
          size: fontBase - 3,
        });
      }
    }
  }

  ops.push({ kind: "space", h: 24 });

  let totalHeight = 0;
  for (const op of ops) {
    if (op.kind === "space") totalHeight += op.h;
    else if (op.kind === "divider") totalHeight += 18;
    else totalHeight += Math.round(op.size * 1.48);
  }

  const canvas = document.createElement("canvas");
  canvas.width = widthDots;
  canvas.height = Math.ceil(totalHeight / 8) * 8;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  let y = 0;
  for (const op of ops) {
    if (op.kind === "space") {
      y += op.h;
    } else if (op.kind === "divider") {
      ctx.save();
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pad, y + 9);
      ctx.lineTo(widthDots - pad, y + 9);
      ctx.stroke();
      ctx.restore();
      y += 18;
    } else if (op.kind === "center") {
      ctx.font = `${op.bold ? "700" : "500"} ${op.size}px Prompt, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(op.text, widthDots / 2, y, widthDots - pad * 2);
      y += Math.round(op.size * 1.48);
    } else if (op.kind === "left") {
      ctx.font = `400 ${op.size}px Prompt, sans-serif`;
      ctx.textAlign = "left";
      ctx.fillText(op.text, pad, y, widthDots - pad * 2);
      y += Math.round(op.size * 1.48);
    } else if (op.kind === "row") {
      ctx.font = `${op.bold ? "700" : "500"} ${op.size}px Prompt, sans-serif`;
      ctx.textAlign = "right";
      ctx.fillText(op.right, widthDots - pad, y);
      const rightWidth = ctx.measureText(op.right).width;
      ctx.textAlign = "left";
      ctx.fillText(op.left, pad, y, Math.max(60, widthDots - pad * 2 - rightWidth - 12));
      y += Math.round(op.size * 1.48);
    }
  }

  return canvas;
}

/**
 * Convert monochrome canvas into ESC/POS `GS v 0` raster bit-image command buffer
 */
export function canvasToEscPosRaster(
  canvas: HTMLCanvasElement,
  autoCut = true,
  openCashDrawer = false
): Uint8Array {
  const ctx = canvas.getContext("2d")!;
  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);

  const bitmap = new Uint8Array(bytesPerRow * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const lum =
        0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      if (lum < 165) {
        bitmap[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }

  const xL = bytesPerRow & 0xff;
  const xH = (bytesPerRow >> 8) & 0xff;
  const yL = height & 0xff;
  const yH = (height >> 8) & 0xff;

  const header = new Uint8Array([
    0x1b,
    0x40, // ESC @ init
    0x1d,
    0x76,
    0x30,
    0x00,
    xL,
    xH,
    yL,
    yH, // GS v 0 m xL xH yL yH
  ]);

  const tailBytes: number[] = [0x1b, 0x64, 0x03]; // Feed 3 lines
  if (openCashDrawer) {
    tailBytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
  }
  if (autoCut) {
    tailBytes.push(0x1d, 0x56, 0x42, 0x00);
  }
  const tail = new Uint8Array(tailBytes);

  const out = new Uint8Array(header.length + bitmap.length + tail.length);
  out.set(header, 0);
  out.set(bitmap, header.length);
  out.set(tail, header.length + bitmap.length);
  return out;
}

/**
 * Send ESC/POS byte stream directly to a USB Thermal Printer via WebUSB API
 */
export async function printViaWebUsb(payload: Uint8Array): Promise<void> {
  const nav = navigator as unknown as {
    usb?: {
      getDevices: () => Promise<UsbDeviceLike[]>;
      requestDevice: (opts: { filters: unknown[] }) => Promise<UsbDeviceLike>;
    };
  };

  if (!nav.usb) {
    throw new Error(
      "เบราว์เซอร์นี้ไม่รองรับ WebUSB (แนะนำให้เปิดด้วย Google Chrome หรือ Microsoft Edge หรือใช้โหมด LAN IP:9100)"
    );
  }

  interface UsbEndpointLike {
    direction: string;
    type: string;
    endpointNumber: number;
  }
  interface UsbDeviceLike {
    opened: boolean;
    configuration: {
      interfaces: Array<{
        interfaceNumber: number;
        alternates: Array<{ endpoints: UsbEndpointLike[] }>;
      }>;
    } | null;
    open: () => Promise<void>;
    selectConfiguration: (n: number) => Promise<void>;
    claimInterface: (n: number) => Promise<void>;
    transferOut: (ep: number, data: BufferSource) => Promise<unknown>;
  }

  const existing = await nav.usb.getDevices();
  const device =
    existing[0] || (await nav.usb.requestDevice({ filters: [] }));

  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }

  let ifaceNum = 0;
  let outEndpoint = 1;
  for (const iface of device.configuration?.interfaces || []) {
    for (const alt of iface.alternates) {
      const ep = alt.endpoints.find(
        (e) => e.direction === "out" && e.type === "bulk"
      );
      if (ep) {
        ifaceNum = iface.interfaceNumber;
        outEndpoint = ep.endpointNumber;
        break;
      }
    }
  }

  await device.claimInterface(ifaceNum);

  const chunkSize = 4096;
  for (let i = 0; i < payload.length; i += chunkSize) {
    const slice = payload.slice(i, i + chunkSize);
    await device.transferOut(outEndpoint, slice);
  }
}

/**
 * Send ESC/POS byte stream via Web Serial API (USB-COM / Bluetooth SPP thermal printers)
 */
export async function printViaWebSerial(payload: Uint8Array): Promise<void> {
  const nav = navigator as unknown as {
    serial?: {
      getPorts: () => Promise<SerialPortLike[]>;
      requestPort: () => Promise<SerialPortLike>;
    };
  };

  if (!nav.serial) {
    throw new Error(
      "เบราว์เซอร์นี้ไม่รองรับ Web Serial (แนะนำให้เปิดด้วย Chrome/Edge บนคอมพิวเตอร์)"
    );
  }

  interface SerialPortLike {
    writable: WritableStream<Uint8Array> | null;
    open: (opts: { baudRate: number }) => Promise<void>;
    close: () => Promise<void>;
  }

  const ports = await nav.serial.getPorts();
  const port = ports[0] || (await nav.serial.requestPort());
  if (!port.writable) {
    await port.open({ baudRate: 9600 });
  }
  const writer = port.writable!.getWriter();
  try {
    await writer.write(payload);
  } finally {
    writer.releaseLock();
  }
}
