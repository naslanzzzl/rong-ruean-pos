import { NextResponse } from "next/server";
import { hashPin, requireStaffRole } from "@/lib/auth";
import { getDb, getStaffUsers, toBkkTimestamp } from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่จัดการพนักงานได้" },
      { status: 403 }
    );
  }
  return NextResponse.json({ staff: getStaffUsers(false) });
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่เพิ่มพนักงานได้" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const role = ["admin", "cashier", "kitchen"].includes(body.role)
      ? String(body.role)
      : "cashier";
    const pin = String(body.pin || "").replace(/[^0-9]/g, "");

    if (!name) {
      return NextResponse.json({ error: "กรุณาระบุชื่อพนักงาน" }, { status: 400 });
    }
    if (pin.length < 4 || pin.length > 8) {
      return NextResponse.json(
        { error: "รหัส PIN ต้องเป็นตัวเลข 4–8 หลัก" },
        { status: 400 }
      );
    }

    const db = getDb();
    db.prepare(
      "INSERT INTO staff_users (name, role, pin_hash, is_active, created_at) VALUES (?, ?, ?, 1, ?)"
    ).run(name, role, hashPin(pin), toBkkTimestamp());

    return NextResponse.json({ staff: getStaffUsers(false) }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เพิ่มพนักงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
