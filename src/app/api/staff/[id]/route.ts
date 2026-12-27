import { NextResponse } from "next/server";
import { hashPin, requireStaffRole } from "@/lib/auth";
import { getDb, getStaffUsers } from "@/lib/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่แก้ไขสิทธิ์/PIN ได้" },
      { status: 403 }
    );
  }

  try {
    const { id } = await context.params;
    const staffId = Number(id);
    const body = await request.json();
    const db = getDb();

    const existing = db
      .prepare("SELECT * FROM staff_users WHERE id = ?")
      .get(staffId) as
      | { id: number; name: string; role: string; pin_hash: string; is_active: number }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "ไม่พบข้อมูลพนักงาน" }, { status: 404 });
    }

    // Prevent disabling or demoting the last active admin
    const isDemotingAdmin =
      existing.role === "admin" &&
      ((body.role && body.role !== "admin") || body.is_active === false);
    if (isDemotingAdmin) {
      const adminCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM staff_users WHERE role = 'admin' AND is_active = 1"
          )
          .get() as { c: number }
      ).c;
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "ต้องมีบัญชีเจ้าของร้าน (Admin) ที่เปิดใช้งานอย่างน้อย 1 บัญชีเสมอ" },
          { status: 400 }
        );
      }
    }

    let nextPinHash = existing.pin_hash;
    if (body.pin) {
      const cleanPin = String(body.pin).replace(/[^0-9]/g, "");
      if (cleanPin.length < 4 || cleanPin.length > 8) {
        return NextResponse.json(
          { error: "รหัส PIN ใหม่ต้องเป็นตัวเลข 4–8 หลัก" },
          { status: 400 }
        );
      }
      nextPinHash = hashPin(cleanPin);
    }

    db.prepare(`
      UPDATE staff_users SET
        name = ?,
        role = ?,
        pin_hash = ?,
        is_active = ?
      WHERE id = ?
    `).run(
      body.name !== undefined ? String(body.name).trim() : existing.name,
      body.role !== undefined ? String(body.role) : existing.role,
      nextPinHash,
      body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
      staffId
    );

    return NextResponse.json({ staff: getStaffUsers(false) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "แก้ไขข้อมูลพนักงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin"]);
  if (!authorized) {
    return NextResponse.json({ error: "ไม่มีสิทธิ์ลบพนักงาน" }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const staffId = Number(id);
    const body = await request.json().catch(() => ({}));
    const currentPin = String(body?.currentPin || "").trim();
    if (!currentPin) {
      return NextResponse.json(
        { error: "กรุณากรอกรหัส PIN เดิมของบัญชีนี้เพื่อยืนยันการลบ" },
        { status: 400 }
      );
    }

    const db = getDb();

    const target = db
      .prepare("SELECT id, role, pin_hash, is_active FROM staff_users WHERE id = ?")
      .get(staffId) as
      | { id: number; role: string; pin_hash: string; is_active: number }
      | undefined;

    if (!target) {
      return NextResponse.json({ error: "ไม่พบข้อมูลพนักงาน" }, { status: 404 });
    }

    if (hashPin(currentPin) !== target.pin_hash) {
      return NextResponse.json(
        { error: "รหัส PIN เดิมไม่ถูกต้อง ไม่สามารถลบบัญชีนี้ได้" },
        { status: 400 }
      );
    }

    if (target.role === "admin" && target.is_active === 1) {
      const adminCount = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM staff_users WHERE role = 'admin' AND is_active = 1"
          )
          .get() as { c: number }
      ).c;
      if (adminCount <= 1) {
        return NextResponse.json(
          { error: "ไม่สามารถลบบัญชีเจ้าของร้าน (Admin) บัญชีสุดท้ายได้" },
          { status: 400 }
        );
      }
    }

    db.prepare("DELETE FROM staff_users WHERE id = ?").run(staffId);
    return NextResponse.json({ staff: getStaffUsers(false) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบพนักงานไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
