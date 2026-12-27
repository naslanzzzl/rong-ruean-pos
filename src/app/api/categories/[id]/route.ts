import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getCategories, getDb } from "@/lib/db";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffPermission("admin_menu");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะ Admin เท่านั้นที่ลบหมวดหมู่ได้" },
      { status: 403 }
    );
  }
  try {
    const { id } = await context.params;
    const catId = Number(id);
    const db = getDb();
    const countRow = db
      .prepare("SELECT COUNT(*) as c FROM menu_items WHERE category_id = ?")
      .get(catId) as { c: number };
    if (countRow && countRow.c > 0) {
      return NextResponse.json(
        {
          error: `ยังมีเมนูอยู่ในหมวดหมู่นี้ ${countRow.c} รายการ กรุณาย้ายหรือลบเมนูก่อนลบหมวดหมู่`,
        },
        { status: 400 }
      );
    }
    db.prepare("DELETE FROM categories WHERE id = ?").run(catId);
    return NextResponse.json({ categories: getCategories() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete category" },
      { status: 500 }
    );
  }
}
