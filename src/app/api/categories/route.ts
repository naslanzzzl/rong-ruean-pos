import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getCategories, getDb } from "@/lib/db";

export async function GET() {
  try {
    return NextResponse.json({ categories: getCategories() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load categories" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission("admin_menu");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะ Admin เท่านั้นที่เพิ่มหมวดหมู่ได้" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    if (!name) {
      return NextResponse.json(
        { error: "กรุณาระบุชื่อหมวดหมู่" },
        { status: 400 }
      );
    }
    const db = getDb();
    const maxRow = db
      .prepare("SELECT COALESCE(MAX(sort_order), 0) as m FROM categories")
      .get() as { m: number };
    const res = db
      .prepare(
        "INSERT INTO categories (name, name_en, station, sort_order) VALUES (?, ?, ?, ?)"
      )
      .run(
        name,
        String(body.name_en || "").trim(),
        body.station === "kitchen" ? "kitchen" : "bar",
        Number(maxRow?.m || 0) + 1
      );
    return NextResponse.json(
      { id: Number(res.lastInsertRowid), categories: getCategories() },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create category" },
      { status: 500 }
    );
  }
}
