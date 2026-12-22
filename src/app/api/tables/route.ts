import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import {
  getDb,
  getTableZones,
  getTablesWithSummary,
  saveTableZones,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const codeParam = url.searchParams.get("code")?.trim().toUpperCase();

    // Public single-table lookup for customer QR ordering page
    if (codeParam) {
      const db = getDb();
      const row = db
        .prepare(
          "SELECT id, code, name, zone, capacity, status, allow_promptpay FROM dining_tables WHERE UPPER(code) = ?"
        )
        .get(codeParam) as
        | {
            id: number;
            code: string;
            name: string;
            zone: string;
            capacity: number;
            status: string;
            allow_promptpay: number;
          }
        | undefined;
      return NextResponse.json({
        table: row
          ? {
              ...row,
              allow_promptpay: Boolean(row.allow_promptpay),
            }
          : null,
      });
    }

    const { authorized } = await requireStaffRole(["admin", "cashier"]);
    if (!authorized) {
      return NextResponse.json(
        { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อดูผังโต๊ะทั้งหมด" },
        { status: 401 }
      );
    }
    return NextResponse.json({
      tables: getTablesWithSummary(),
      zones: getTableZones(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load tables" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อเพิ่มโต๊ะ" },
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
    const zone = String(body.zone || "ในร้าน").trim() || "ในร้าน";
    const capacity = Number(body.capacity || 4);
    const allowPromptpay = body.allow_promptpay ? 1 : 0;

    if (!code) {
      return NextResponse.json(
        { error: "กรุณาระบุรหัสโต๊ะ (เช่น T07)" },
        { status: 400 }
      );
    }

    const token = `tbl-${code.toLowerCase()}-${Date.now().toString(36)}`;
    db.prepare(
      "INSERT INTO dining_tables (code, name, zone, capacity, status, qr_token, allow_promptpay) VALUES (?, ?, ?, ?, 'available', ?, ?)"
    ).run(code, name, zone, capacity, token, allowPromptpay);

    const existingZones = getTableZones();
    if (!existingZones.includes(zone)) {
      saveTableZones([...existingZones, zone]);
    }

    return NextResponse.json(
      { tables: getTablesWithSummary(), zones: getTableZones() },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create table" },
      { status: 400 }
    );
  }
}
