import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getSettings } from "@/lib/db";
import { sendExternalNotifications } from "@/lib/notifier";

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission("admin_settings");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่ทดสอบแจ้งเตือนได้" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json().catch(() => ({}));
    const current = getSettings();
    const merged = {
      ...current,
      telegram_bot_token:
        body.telegram_bot_token !== undefined
          ? String(body.telegram_bot_token)
          : current.telegram_bot_token,
      telegram_chat_id:
        body.telegram_chat_id !== undefined
          ? String(body.telegram_chat_id)
          : current.telegram_chat_id,
      line_channel_access_token:
        body.line_channel_access_token !== undefined
          ? String(body.line_channel_access_token)
          : current.line_channel_access_token,
      line_target_id:
        body.line_target_id !== undefined
          ? String(body.line_target_id)
          : current.line_target_id,
    };

    const text = `🔔 ทดสอบการแจ้งเตือนจาก ${merged.shop_name || "โรงเรือน POS"}\nระบบเชื่อมต่อแจ้งเตือนออเดอร์และสลิปพร้อมใช้งานแล้วครับ!`;
    const result = await sendExternalNotifications(merged, text);
    return NextResponse.json({ ok: true, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ส่งข้อความทดสอบไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
