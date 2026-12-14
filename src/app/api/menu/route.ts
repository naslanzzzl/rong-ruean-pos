import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import { getCategories, getDb, getMenuItems } from "@/lib/db";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const includeAll = searchParams.get("all") === "1";
    return NextResponse.json({
      categories: getCategories(),
      items: getMenuItems(includeAll),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load menu" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่เพิ่มเมนูได้" }, { status: 403 });
  }
  try {
    const body = await request.json();
    const db = getDb();

    if (!body.name || !body.category_id || body.price === undefined) {
      return NextResponse.json(
        { error: "กรุณาระบุชื่อเมนู หมวดหมู่ และราคา" },
        { status: 400 }
      );
    }

    const res = db
      .prepare(
        `
      INSERT INTO menu_items (
        category_id, name, name_en, description, price, station, image_url, option_groups, is_available, is_featured
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
      )
      .run(
        Number(body.category_id),
        String(body.name).trim(),
        String(body.name_en || "").trim(),
        String(body.description || "").trim(),
        Number(body.price),
        body.station === "kitchen" ? "kitchen" : "bar",
        String(body.image_url || "/images/menu/iced-latte.jpg"),
        JSON.stringify(Array.isArray(body.option_groups) ? body.option_groups : []),
        body.is_available === false ? 0 : 1,
        body.is_featured ? 1 : 0
      );

    return NextResponse.json(
      { id: Number(res.lastInsertRowid), items: getMenuItems(true) },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create menu item" },
      { status: 500 }
    );
  }
}
