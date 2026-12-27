import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, getIngredients, toBkkTimestamp } from "@/lib/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffPermission("admin_inventory");
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่ปรับสต็อกได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const ingId = Number(id);
    const body = await request.json();
    const db = getDb();

    const existing = db.prepare("SELECT * FROM ingredients WHERE id = ?").get(ingId) as
      | { stock_qty: number; min_stock_qty: number; cost_per_unit: number; name: string; unit: string; category: string }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "ไม่พบวัตถุดิบนี้" }, { status: 404 });
    }

    const nextQty =
      body.delta !== undefined
        ? Math.max(0, existing.stock_qty + Number(body.delta))
        : body.stock_qty !== undefined
          ? Math.max(0, Number(body.stock_qty))
          : existing.stock_qty;

    db.prepare(`
      UPDATE ingredients SET
        name = ?,
        unit = ?,
        stock_qty = ?,
        min_stock_qty = ?,
        cost_per_unit = ?,
        category = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      body.name ?? existing.name,
      body.unit ?? existing.unit,
      nextQty,
      body.min_stock_qty !== undefined ? Number(body.min_stock_qty) : existing.min_stock_qty,
      body.cost_per_unit !== undefined ? Number(body.cost_per_unit) : existing.cost_per_unit,
      body.category ?? existing.category,
      toBkkTimestamp(),
      ingId
    );

    return NextResponse.json({ ingredients: getIngredients() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update ingredient" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffPermission("admin_inventory");
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่ลบวัตถุดิบได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const db = getDb();
    db.prepare("DELETE FROM ingredients WHERE id = ?").run(Number(id));
    return NextResponse.json({ ingredients: getIngredients() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete ingredient" },
      { status: 500 }
    );
  }
}
