import { NextResponse } from "next/server";
import { getCurrentStaffSession, requireStaffPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getDb, getSettings } from "@/lib/db";
import { sanitizePromptPayId } from "@/lib/promptpay";
import type { ShopSettings } from "@/lib/types";

export async function GET() {
  try {
    const settings = getSettings();
    const session = await getCurrentStaffSession();
    const isAdmin = hasPermission(session, "admin_settings");

    if (!isAdmin) {
      return NextResponse.json({
        settings: {
          ...settings,
          slipok_api_key: "",
          easyslip_api_key: "",
          telegram_bot_token: "",
          line_channel_access_token: "",
        },
      });
    }

    return NextResponse.json({ settings });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load settings" },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  const { authorized } = await requireStaffPermission("admin_settings");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่แก้ไขการตั้งค่าร้านได้" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const current = getSettings();
    const db = getDb();

    const nextPromptPayType = (body.promptpay_type ?? current.promptpay_type) as ShopSettings["promptpay_type"];
    const nextPromptPayId =
      body.promptpay_id !== undefined
        ? sanitizePromptPayId(String(body.promptpay_id), nextPromptPayType)
        : current.promptpay_id;

    db.prepare(`
      UPDATE settings SET
        shop_name = ?,
        shop_subtitle = ?,
        shop_description = ?,
        logo_url = ?,
        opening_hours = ?,
        social_contact = ?,
        receipt_footer = ?,
        address = ?,
        phone = ?,
        tax_id = ?,
        vat_rate = ?,
        service_charge_rate = ?,
        promptpay_type = ?,
        promptpay_id = ?,
        promptpay_name = ?,
        slip_provider = ?,
        slipok_branch_id = ?,
        slipok_api_key = ?,
        easyslip_api_key = ?,
        auto_approve_verified_slip = ?,
        baht_per_point = ?,
        point_value_baht = ?,
        printer_mode = ?,
        printer_paper_width = ?,
        printer_ip = ?,
        printer_port = ?,
        printer_auto_cut = ?,
        printer_cash_drawer = ?,
        online_order_enabled = ?,
        online_require_prepay = ?,
        telegram_bot_token = ?,
        telegram_chat_id = ?,
        line_channel_access_token = ?,
        line_target_id = ?,
        notify_on_order = ?
      WHERE id = 1
    `).run(
      body.shop_name ?? current.shop_name,
      body.shop_subtitle ?? current.shop_subtitle,
      body.shop_description ?? current.shop_description ?? "",
      body.logo_url ?? current.logo_url ?? "",
      body.opening_hours ?? current.opening_hours ?? "",
      body.social_contact ?? current.social_contact ?? "",
      body.receipt_footer ?? current.receipt_footer ?? "",
      body.address ?? current.address,
      body.phone ?? current.phone,
      body.tax_id ?? current.tax_id,
      Number(body.vat_rate ?? current.vat_rate),
      Number(body.service_charge_rate ?? current.service_charge_rate),
      body.promptpay_type ?? current.promptpay_type,
      nextPromptPayId || current.promptpay_id,
      body.promptpay_name ?? current.promptpay_name,
      body.slip_provider ?? current.slip_provider,
      body.slipok_branch_id ?? current.slipok_branch_id,
      body.slipok_api_key ?? current.slipok_api_key,
      body.easyslip_api_key ?? current.easyslip_api_key,
      body.auto_approve_verified_slip !== undefined
        ? body.auto_approve_verified_slip
          ? 1
          : 0
        : current.auto_approve_verified_slip,
      Math.max(1, Number(body.baht_per_point ?? current.baht_per_point ?? 25)),
      Math.max(0.1, Number(body.point_value_baht ?? current.point_value_baht ?? 1)),
      body.printer_mode ?? current.printer_mode ?? "webusb",
      Number(body.printer_paper_width) === 58 ? 58 : 80,
      String(body.printer_ip ?? current.printer_ip ?? "192.168.1.200").trim(),
      Number(body.printer_port ?? current.printer_port ?? 9100),
      body.printer_auto_cut !== undefined
        ? body.printer_auto_cut
          ? 1
          : 0
        : current.printer_auto_cut,
      body.printer_cash_drawer !== undefined
        ? body.printer_cash_drawer
          ? 1
          : 0
        : current.printer_cash_drawer,
      body.online_order_enabled !== undefined
        ? body.online_order_enabled
          ? 1
          : 0
        : (current.online_order_enabled ?? 1),
      body.online_require_prepay !== undefined
        ? body.online_require_prepay
          ? 1
          : 0
        : (current.online_require_prepay ?? 1),
      String(body.telegram_bot_token ?? current.telegram_bot_token ?? "").trim(),
      String(body.telegram_chat_id ?? current.telegram_chat_id ?? "").trim(),
      String(body.line_channel_access_token ?? current.line_channel_access_token ?? "").trim(),
      String(body.line_target_id ?? current.line_target_id ?? "").trim(),
      body.notify_on_order !== undefined
        ? body.notify_on_order
          ? 1
          : 0
        : (current.notify_on_order ?? 1)
    );

    return NextResponse.json({ settings: getSettings() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update settings" },
      { status: 500 }
    );
  }
}
