import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import { getDb, getMenuItems } from "@/lib/db";

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่แก้ไขเมนูได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const itemId = Number(id);
    const body = await request.json();
    const db = getDb();

    const existing = db.prepare("SELECT * FROM menu_items WHERE id = ?").get(itemId) as
      | Record<string, unknown>
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "ไม่พบเมนูนี้" }, { status: 404 });
    }

    db.prepare(`
      UPDATE menu_items SET
        category_id = ?,
        name = ?,
        name_en = ?,
        description = ?,
        price = ?,
        station = ?,
        image_url = ?,
        option_groups = ?,
        is_available = ?,
        is_featured = ?
      WHERE id = ?
    `).run(
      body.category_id !== undefined ? Number(body.category_id) : Number(existing.category_id),
      body.name !== undefined ? String(body.name) : String(existing.name),
      body.name_en !== undefined ? String(body.name_en) : String(existing.name_en),
      body.description !== undefined ? String(body.description) : String(existing.description),
      body.price !== undefined ? Number(body.price) : Number(existing.price),
      body.station !== undefined ? String(body.station) : String(existing.station),
      body.image_url !== undefined ? String(body.image_url) : String(existing.image_url),
      body.option_groups !== undefined
        ? JSON.stringify(body.option_groups)
        : String(existing.option_groups),
      body.is_available !== undefined ? (body.is_available ? 1 : 0) : Number(existing.is_available),
      body.is_featured !== undefined ? (body.is_featured ? 1 : 0) : Number(existing.is_featured),
      itemId
    );

    return NextResponse.json({ items: getMenuItems(true) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update menu item" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่ลบเมนูได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const db = getDb();
    db.prepare("DELETE FROM menu_items WHERE id = ?").run(Number(id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete menu item" },
      { status: 500 }
    );
  }
}
