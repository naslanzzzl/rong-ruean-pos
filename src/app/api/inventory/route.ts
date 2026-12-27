import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, getIngredients, toBkkTimestamp } from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffPermission(["admin_inventory", "pos"]);
  if (!authorized) {
    return NextResponse.json({ error: "กรุณาเข้าสู่ระบบพนักงาน" }, { status: 403 });
  }
  try {
    return NextResponse.json({ ingredients: getIngredients() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load inventory" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission("admin_inventory");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่เพิ่มวัตถุดิบได้" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const db = getDb();

    if (!body.name || !body.unit) {
      return NextResponse.json(
        { error: "กรุณาระบุชื่อวัตถุดิบและหน่วยนับ" },
        { status: 400 }
      );
    }

    db.prepare(`
      INSERT INTO ingredients (name, unit, stock_qty, min_stock_qty, cost_per_unit, category, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      String(body.name).trim(),
      String(body.unit).trim(),
      Number(body.stock_qty || 0),
      Number(body.min_stock_qty || 10),
      Number(body.cost_per_unit || 0),
      String(body.category || "ทั่วไป").trim(),
      toBkkTimestamp()
    );

    return NextResponse.json({ ingredients: getIngredients() }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to add ingredient" },
      { status: 500 }
    );
  }
}
