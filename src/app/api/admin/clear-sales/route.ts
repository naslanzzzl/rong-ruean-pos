import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, syncTableStatus, toBkkTimestamp } from "@/lib/db";

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission(["admin_settings", "admin_reports"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่ลบหรือล้างยอดขายได้" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const mode = String(body.mode || "single");
    const db = getDb();

    if (mode === "single" && body.orderId) {
      const orderId = Number(body.orderId);
      const ord = db
        .prepare("SELECT table_id FROM orders WHERE id = ?")
        .get(orderId) as { table_id: number | null } | undefined;
      db.prepare("DELETE FROM payments WHERE order_id = ?").run(orderId);
      db.prepare("DELETE FROM order_splits WHERE order_id = ?").run(orderId);
      db.prepare("DELETE FROM order_items WHERE order_id = ?").run(orderId);
      db.prepare("DELETE FROM orders WHERE id = ?").run(orderId);
      if (ord?.table_id) syncTableStatus(ord.table_id);
      return NextResponse.json({ ok: true, message: "ลบบิลและยอดขายรายการนี้แล้ว" });
    }

    if (mode === "today") {
      const today = toBkkTimestamp().slice(0, 10);
      const rows = db
        .prepare(
          "SELECT id, table_id FROM orders WHERE substr(COALESCE(paid_at, created_at), 1, 10) = ?"
        )
        .all(today) as Array<{ id: number; table_id: number | null }>;
      for (const r of rows) {
        db.prepare("DELETE FROM payments WHERE order_id = ?").run(r.id);
        db.prepare("DELETE FROM order_splits WHERE order_id = ?").run(r.id);
        db.prepare("DELETE FROM order_items WHERE order_id = ?").run(r.id);
        db.prepare("DELETE FROM orders WHERE id = ?").run(r.id);
        if (r.table_id) syncTableStatus(r.table_id);
      }
      return NextResponse.json({
        ok: true,
        deletedCount: rows.length,
        message: `ล้างยอดขายวันนี้ (${rows.length} บิล) เรียบร้อยแล้ว`,
      });
    }

    if (mode === "all") {
      db.prepare("DELETE FROM payments").run();
      db.prepare("DELETE FROM order_splits").run();
      db.prepare("DELETE FROM order_items").run();
      db.prepare("DELETE FROM orders").run();
      db.prepare("UPDATE dining_tables SET status = 'available'").run();
      return NextResponse.json({
        ok: true,
        message: "ล้างยอดขายและประวัติบิลทั้งหมดเรียบร้อยแล้ว",
      });
    }

    return NextResponse.json({ error: "รูปแบบคำสั่งล้างยอดไม่ถูกต้อง" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ล้างยอดขายไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
