import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import {
  deductIngredientsForOrderItems,
  generateOrderNumber,
  getDb,
  getMemberByPhone,
  getSettings,
  getSingleHydratedOrder,
  hydrateOrders,
  toBkkTimestamp,
} from "@/lib/db";
import {
  formatOrderNotificationText,
  sendExternalNotifications,
} from "@/lib/notifier";
import type { Member, SelectedOption } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const db = getDb();
    const settings = getSettings();
    const { searchParams } = new URL(request.url);
    const scope = searchParams.get("scope") || "all";
    const tableCode = searchParams.get("tableCode");
    const orderNosParam = searchParams.get("orderNos");
    const phoneParam = (searchParams.get("phone") || "").replace(/[^0-9]/g, "");
    const orderNosList = orderNosParam
      ? orderNosParam
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 30)
      : [];

    if (!tableCode && orderNosList.length === 0 && phoneParam.length < 9) {
      const { authorized } = await requireStaffRole(["admin", "cashier", "kitchen"]);
      if (!authorized) {
        return NextResponse.json(
          { error: "กรุณาเข้าสู่ระบบพนักงานด้วยรหัส PIN ก่อนเข้าดูรายการออเดอร์รวม" },
          { status: 401 }
        );
      }
    }

    let sql = `
      SELECT o.*, t.code as table_code, t.name as table_name
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      LEFT JOIN members m ON m.id = o.member_id
    `;
    const params: (string | number)[] = [];
    const clauses: string[] = [];

    if (scope === "kds") {
      clauses.push("o.status IN ('pending', 'preparing', 'ready')");
      clauses.push("o.payment_status != 'pending_verification'");
      if ((settings.online_require_prepay ?? 1) === 1) {
        clauses.push("NOT (o.order_type = 'online' AND o.payment_status != 'paid')");
      }
    } else if (scope === "active") {
      clauses.push(
        "o.status != 'cancelled' AND (o.payment_status != 'paid' OR o.status IN ('pending', 'preparing', 'ready'))"
      );
    } else if (scope === "unpaid") {
      clauses.push("o.payment_status != 'paid' AND o.status != 'cancelled'");
    }

    if (tableCode) {
      clauses.push("UPPER(t.code) = UPPER(?)");
      params.push(tableCode);
      clauses.push("o.status != 'cancelled'");
    }

    if (orderNosList.length > 0) {
      const placeholders = orderNosList.map(() => "?").join(", ");
      clauses.push(`o.order_no IN (${placeholders})`);
      params.push(...orderNosList);
    }

    if (phoneParam.length >= 9) {
      clauses.push("o.status != 'cancelled'");
      clauses.push("o.payment_status IN ('paid', 'pending_verification')");
      clauses.push(
        "(REPLACE(REPLACE(COALESCE(m.phone, ''), '-', ''), ' ', '') = ? OR REPLACE(REPLACE(COALESCE(o.note, ''), '-', ''), ' ', '') LIKE ?)"
      );
      params.push(phoneParam, `%${phoneParam}%`);
    }

    if (clauses.length > 0) {
      sql += ` WHERE ${clauses.join(" AND ")}`;
    }

    sql +=
      scope === "kds"
        ? " ORDER BY o.created_at ASC"
        : phoneParam.length >= 9
          ? " ORDER BY o.id DESC LIMIT 20"
          : " ORDER BY o.id DESC LIMIT 60";

    const rows = db.prepare(sql).all(...params);
    return NextResponse.json({ orders: hydrateOrders(rows) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch orders" },
      { status: 500 }
    );
  }
}

interface IncomingOrderItem {
  menu_item_id?: number;
  item_name: string;
  station?: "bar" | "kitchen";
  quantity: number;
  unit_price: number;
  options?: SelectedOption[];
  note?: string;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const db = getDb();
    const settings = getSettings();

    const items: IncomingOrderItem[] = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return NextResponse.json({ error: "กรุณาเลือกอย่างน้อย 1 เมนู" }, { status: 400 });
    }

    let tableId: number | null = body.table_id ? Number(body.table_id) : null;
    if (!tableId && body.table_code) {
      const tbl = db
        .prepare("SELECT id FROM dining_tables WHERE UPPER(code) = UPPER(?)")
        .get(String(body.table_code)) as { id: number } | undefined;
      if (tbl) tableId = tbl.id;
    }

    // Resolve optional member by ID or phone
    let member: Member | null = null;
    if (body.member_id) {
      const row = db
        .prepare("SELECT * FROM members WHERE id = ?")
        .get(Number(body.member_id));
      if (row) member = JSON.parse(JSON.stringify(row)) as Member;
    } else if (body.member_phone) {
      member = getMemberByPhone(String(body.member_phone));
    }

    const orderType =
      body.order_type === "online"
        ? "online"
        : body.order_type === "takeaway" || !tableId
          ? "takeaway"
          : "dine_in";

    if (orderType === "online" && (settings.online_order_enabled ?? 1) === 0) {
      return NextResponse.json(
        { error: "ขณะนี้ร้านปิดรับออเดอร์ออนไลน์ชั่วคราว" },
        { status: 403 }
      );
    }
    const manualDiscount = Math.max(0, Number(body.discount || 0));
    const applyVat = body.apply_vat !== false;
    const applyService = body.apply_service_charge === true || settings.service_charge_rate > 0;

    let subtotal = 0;
    const normalizedItems = items.map((it) => {
      const opts = Array.isArray(it.options) ? it.options : [];
      const optionDelta = opts.reduce((s, o) => s + Number(o.priceDelta || 0), 0);
      const unitPrice = Number(it.unit_price) + optionDelta;
      const qty = Math.max(1, Number(it.quantity || 1));
      const itemTotal = Math.round(unitPrice * qty * 100) / 100;
      subtotal += itemTotal;
      return {
        menu_item_id: it.menu_item_id || null,
        item_name: String(it.item_name),
        station: it.station === "kitchen" ? "kitchen" : "bar",
        quantity: qty,
        unit_price: unitPrice,
        options: opts,
        options_summary: opts.map((o) => o.choiceLabel).join(", "),
        item_total: itemTotal,
        note: String(it.note || "").trim(),
      };
    });

    // Calculate member point redemption
    let pointsRedeemed = 0;
    let pointsDiscount = 0;
    const requestedPoints = Math.max(0, Math.floor(Number(body.points_redeemed || 0)));
    if (member && requestedPoints > 0) {
      const pointValue = Math.max(0.1, Number(settings.point_value_baht || 1));
      const maxUsableByBalance = member.points;
      const maxSubtotalAfterManual = Math.max(0, subtotal - manualDiscount);
      const maxUsableByBill = Math.floor(maxSubtotalAfterManual / pointValue);
      pointsRedeemed = Math.min(requestedPoints, maxUsableByBalance, maxUsableByBill);
      pointsDiscount = Math.round(pointsRedeemed * pointValue * 100) / 100;
    }

    const netBeforeCharges = Math.max(0, subtotal - manualDiscount - pointsDiscount);
    const serviceCharge =
      applyService && orderType === "dine_in"
        ? Math.round(netBeforeCharges * (settings.service_charge_rate / 100) * 100) / 100
        : 0;
    const vat = applyVat
      ? Math.round((netBeforeCharges + serviceCharge) * (settings.vat_rate / 100) * 100) / 100
      : 0;
    const total = Math.round((netBeforeCharges + serviceCharge + vat) * 100) / 100;

    const orderNo = generateOrderNumber();
    const now = toBkkTimestamp();

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_no, order_type, table_id, member_id, customer_name, status, payment_status,
        subtotal, discount, points_redeemed, points_discount, points_earned,
        service_charge, vat, total, note, created_at
      ) VALUES (?, ?, ?, ?, ?, 'pending', 'unpaid', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
    `);

    const res = insertOrder.run(
      orderNo,
      orderType,
      tableId,
      member ? member.id : null,
      String(
        body.customer_name ||
          (member ? member.name : tableId ? "ลูกค้าที่โต๊ะ" : "ลูกค้ากลับบ้าน")
      ),
      Math.round(subtotal * 100) / 100,
      manualDiscount,
      pointsRedeemed,
      pointsDiscount,
      serviceCharge,
      vat,
      total,
      String(body.note || "").trim(),
      now
    );

    const orderId = Number(res.lastInsertRowid);

    // Deduct redeemed loyalty points right away and record transaction
    if (member && pointsRedeemed > 0) {
      db.prepare("UPDATE members SET points = MAX(0, points - ?) WHERE id = ?").run(
        pointsRedeemed,
        member.id
      );
      db.prepare(
        `
        INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
        VALUES (?, ?, 'redeem', ?, ?, ?)
      `
      ).run(
        member.id,
        orderId,
        -pointsRedeemed,
        `แลกแต้มส่วนลด ฿${pointsDiscount.toFixed(2)} บิล ${orderNo}`,
        now
      );
    }

    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, menu_item_id, item_name, station, quantity, unit_price,
        options_json, options_summary, item_total, status, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `);

    for (const item of normalizedItems) {
      insertItem.run(
        orderId,
        item.menu_item_id,
        item.item_name,
        item.station,
        item.quantity,
        item.unit_price,
        JSON.stringify(item.options),
        item.options_summary,
        item.item_total,
        item.note
      );
    }

    deductIngredientsForOrderItems(normalizedItems);

    if (tableId) {
      db.prepare("UPDATE dining_tables SET status = 'occupied' WHERE id = ?").run(tableId);
    }

    const created = getSingleHydratedOrder(orderId);
    if (
      created &&
      (settings.notify_on_order ?? 1) === 1 &&
      (created.order_type === "online" ||
        (created.table_code && (created.customer_name || "").includes("QR")))
    ) {
      void sendExternalNotifications(
        settings,
        formatOrderNotificationText(created, "new_order")
      ).catch(() => {});
    }
    return NextResponse.json({ order: created }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ไม่สามารถสร้างออเดอร์ได้" },
      { status: 500 }
    );
  }
}
