import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import {
  getDb,
  getTableZones,
  getTablesWithSummary,
  saveTableZones,
} from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อดูรายการโซนโต๊ะ" },
      { status: 401 }
    );
  }
  return NextResponse.json({ zones: getTableZones() });
}

export async function POST(request: Request) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อเพิ่มโซนโต๊ะ" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    if (!name) {
      return NextResponse.json({ error: "กรุณาระบุชื่อโซน" }, { status: 400 });
    }
    const zones = getTableZones();
    if (zones.includes(name)) {
      return NextResponse.json(
        { error: `มีโซน "${name}" อยู่แล้ว` },
        { status: 400 }
      );
    }
    const updated = saveTableZones([...zones, name]);
    return NextResponse.json({ zones: updated, tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เพิ่มโซนไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อแก้ไขโซนโต๊ะ" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const db = getDb();

    // Bulk toggle PromptPay for a zone or all tables
    if (body.allow_promptpay !== undefined) {
      const val = body.allow_promptpay ? 1 : 0;
      if (body.zone && body.zone !== "__ALL__") {
        db.prepare("UPDATE dining_tables SET allow_promptpay = ? WHERE zone = ?").run(
          val,
          String(body.zone)
        );
      } else {
        db.prepare("UPDATE dining_tables SET allow_promptpay = ?").run(val);
      }
      return NextResponse.json({
        zones: getTableZones(),
        tables: getTablesWithSummary(),
      });
    }

    // Rename zone
    const oldName = String(body.oldName || "").trim();
    const newName = String(body.newName || "").trim();
    if (!oldName || !newName) {
      return NextResponse.json(
        { error: "กรุณาระบุชื่อโซนเดิมและชื่อโซนใหม่" },
        { status: 400 }
      );
    }
    const zones = getTableZones();
    const nextZones = zones.map((z) => (z === oldName ? newName : z));
    if (!nextZones.includes(newName)) nextZones.push(newName);
    db.prepare("UPDATE dining_tables SET zone = ? WHERE zone = ?").run(
      newName,
      oldName
    );
    const updated = saveTableZones(nextZones);
    return NextResponse.json({ zones: updated, tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "แก้ไขโซนไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อลบโซนโต๊ะ" },
      { status: 403 }
    );
  }
  try {
    const body = await request.json();
    const name = String(body.name || "").trim();
    const moveToZone = String(body.moveToZone || "").trim();
    if (!name) {
      return NextResponse.json({ error: "กรุณาระบุชื่อโซนที่ต้องการลบ" }, { status: 400 });
    }
    const db = getDb();
    const remaining = getTableZones().filter((z) => z !== name);
    const targetZone = moveToZone || remaining[0] || "ในร้าน";

    const tableCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM dining_tables WHERE zone = ?")
        .get(name) as { c: number }
    ).c;

    if (tableCount > 0) {
      db.prepare("UPDATE dining_tables SET zone = ? WHERE zone = ?").run(
        targetZone,
        name
      );
      if (!remaining.includes(targetZone)) {
        remaining.push(targetZone);
      }
    }

    const updated = saveTableZones(remaining.length > 0 ? remaining : [targetZone]);
    return NextResponse.json({ zones: updated, tables: getTablesWithSummary() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบโซนไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
