import { NextResponse } from "next/server";
import { hashPin, requireStaffPermission } from "@/lib/auth";
import { getDb, getStaffUsers, toBkkTimestamp } from "@/lib/db";
import { normalizePermissions } from "@/lib/permissions";
import type { StaffRole } from "@/lib/types";

export async function GET() {
  const { authorized } = await requireStaffPermission("admin_staff");
  if (!authorized) {
    return NextResponse.json(
      { error: "คุณไม่มีสิทธิ์จัดการบัญชีพนักงาน" },
      { status: 403 }
    );
  }
  return NextResponse.json({ staff: getStaffUsers(false) });
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffPermission("admin_staff");
  if (!authorized) {
    return NextResponse.json(
      { error: "คุณไม่มีสิทธิ์เพิ่มบัญชีพนักงาน" },
      { status: 403 }
    );
  }

  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const role = (["admin", "cashier", "kitchen"].includes(body.role)
      ? String(body.role)
      : "cashier") as StaffRole;
    const pin = String(body.pin || "").replace(/[^0-9]/g, "");
    const permissions = normalizePermissions(body.permissions, role);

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
      "INSERT INTO staff_users (name, role, pin_hash, permissions_json, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)"
    ).run(name, role, hashPin(pin), JSON.stringify(permissions), toBkkTimestamp());

    return NextResponse.json({ staff: getStaffUsers(false) }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เพิ่มพนักงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
