import type { Order, ShopSettings } from "./types";

export interface NotifyResult {
  telegram: { sent: boolean; message: string };
  line: { sent: boolean; message: string };
}

export async function sendExternalNotifications(
  settings: ShopSettings,
  text: string,
  imageUrl?: string | null
): Promise<NotifyResult> {
  const result: NotifyResult = {
    telegram: { sent: false, message: "ยังไม่ได้ตั้งค่า Telegram" },
    line: { sent: false, message: "ยังไม่ได้ตั้งค่า LINE OA" },
  };

  const tgToken = String(settings.telegram_bot_token || "").trim();
  const tgChatId = String(settings.telegram_chat_id || "").trim();
  const lineToken = String(settings.line_channel_access_token || "").trim();
  const lineTarget = String(settings.line_target_id || "").trim();
  const httpsImg =
    imageUrl && imageUrl.startsWith("https://") ? imageUrl : null;

  // 1. Telegram Bot API
  if (tgToken && tgChatId) {
    try {
      let sentOk = false;
      if (httpsImg) {
        const photoRes = await fetch(
          `https://api.telegram.org/bot${tgToken}/sendPhoto`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: tgChatId,
              photo: httpsImg,
              caption: text.slice(0, 1000),
            }),
          }
        );
        if (photoRes.ok) {
          sentOk = true;
          result.telegram = { sent: true, message: "ส่งแจ้งเตือนพร้อมรูปเข้า Telegram แล้ว" };
        }
      }
      if (!sentOk) {
        const msgRes = await fetch(
          `https://api.telegram.org/bot${tgToken}/sendMessage`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              chat_id: tgChatId,
              text,
            }),
          }
        );
        if (msgRes.ok) {
          result.telegram = { sent: true, message: "ส่งแจ้งเตือนเข้า Telegram สำเร็จ" };
        } else {
          const errText = await msgRes.text();
          result.telegram = {
            sent: false,
            message: `Telegram ส่งไม่สำเร็จ (${msgRes.status}): ${errText.slice(0, 120)}`,
          };
        }
      }
    } catch (err) {
      result.telegram = {
        sent: false,
        message: err instanceof Error ? err.message : "เชื่อมต่อ Telegram ไม่สำเร็จ",
      };
    }
  }

  // 2. LINE Messaging API (Push Message)
  if (lineToken && lineTarget) {
    try {
      const messages: Array<Record<string, string>> = [{ type: "text", text }];
      if (httpsImg) {
        messages.push({
          type: "image",
          originalContentUrl: httpsImg,
          previewImageUrl: httpsImg,
        });
      }
      const lineRes = await fetch("https://api.line.me/v2/bot/message/push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${lineToken}`,
        },
        body: JSON.stringify({
          to: lineTarget,
          messages,
        }),
      });
      if (lineRes.ok) {
        result.line = { sent: true, message: "ส่งแจ้งเตือนเข้า LINE OA สำเร็จ" };
      } else {
        const errText = await lineRes.text();
        result.line = {
          sent: false,
          message: `LINE OA ส่งไม่สำเร็จ (${lineRes.status}): ${errText.slice(0, 120)}`,
        };
      }
    } catch (err) {
      result.line = {
        sent: false,
        message: err instanceof Error ? err.message : "เชื่อมต่อ LINE OA ไม่สำเร็จ",
      };
    }
  }

  return result;
}

export function formatOrderNotificationText(
  order: Order,
  kind: "new_order" | "slip_uploaded"
): string {
  const source =
    order.order_type === "online"
      ? "ออเดอร์ออนไลน์"
      : order.table_code
        ? `โต๊ะ ${order.table_code}`
        : order.order_type === "takeaway"
          ? "หน้าร้าน (ซื้อกลับ)"
          : "หน้าร้าน (POS)";
  const header =
    kind === "slip_uploaded"
      ? `💳 มีสลิปพร้อมเพย์รอตรวจสอบ! (${source})`
      : `🔔 ออเดอร์ใหม่เข้ามา! (${source})`;

  const lines = [
    header,
    `บิล: ${order.order_no}`,
    `ลูกค้า: ${order.customer_name}`,
  ];
  if (order.note) lines.push(`รายละเอียด: ${order.note}`);
  lines.push("รายการ:");
  for (const it of order.items || []) {
    const opt = it.options_summary ? ` (${it.options_summary})` : "";
    const note = it.note ? ` [${it.note}]` : "";
    lines.push(`• ${it.quantity}× ${it.item_name}${opt}${note}`);
  }
  lines.push(`ยอดรวม: ฿${Number(order.total || 0).toFixed(2)}`);
  if (kind === "slip_uploaded") {
    lines.push("กรุณาเปิดระบบ POS เพื่อตรวจสอบสลิปและกดอนุมัติส่งเข้าครัว");
  }
  return lines.join("\n");
}
