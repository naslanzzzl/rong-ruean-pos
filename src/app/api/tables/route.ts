import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import { getDb, getTablesWithSummary } from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อดูผังโต๊ะทั้งหมด" },
      { status: 401 }
    );
  }
  try {
    return NextResponse.json({ tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load tables" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่เพิ่มโต๊ะได้" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const db = getDb();
    const code = String(body.code || "")
      .trim()
      .toUpperCase();
    const name = String(body.name || `โต๊ะ ${code}`).trim();
    const zone = String(body.zone || "ในร้าน").trim();
    const capacity = Number(body.capacity || 4);

    if (!code) {
      return NextResponse.json(
        { error: "กรุณาระบุรหัสโต๊ะ (เช่น T07)" },
        { status: 400 }
      );
    }

    const token = `tbl-${code.toLowerCase()}-${Date.now().toString(36)}`;
    db.prepare(
      "INSERT INTO dining_tables (code, name, zone, capacity, status, qr_token) VALUES (?, ?, ?, ?, 'available', ?)"
    ).run(code, name, zone, capacity, token);

    return NextResponse.json({ tables: getTablesWithSummary() }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create table" },
      { status: 400 }
    );
  }
}
