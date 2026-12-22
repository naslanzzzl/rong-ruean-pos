import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import {
  getDb,
  getTableZones,
  getTablesWithSummary,
  saveTableZones,
} from "@/lib/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อแก้ไขข้อมูลโต๊ะ" },
      { status: 403 }
    );
  }
  try {
    const { id } = await context.params;
    const body = await request.json();
    const db = getDb();
    const tableId = Number(id);

    if (body.status !== undefined) {
      db.prepare("UPDATE dining_tables SET status = ? WHERE id = ?").run(
        String(body.status),
        tableId
      );
    }
    if (body.name !== undefined) {
      db.prepare("UPDATE dining_tables SET name = ? WHERE id = ?").run(
        String(body.name).trim(),
        tableId
      );
    }
    if (body.zone !== undefined) {
      const nextZone = String(body.zone).trim() || "ในร้าน";
      db.prepare("UPDATE dining_tables SET zone = ? WHERE id = ?").run(
        nextZone,
        tableId
      );
      const existingZones = getTableZones();
      if (!existingZones.includes(nextZone)) {
        saveTableZones([...existingZones, nextZone]);
      }
    }
    if (body.capacity !== undefined) {
      db.prepare("UPDATE dining_tables SET capacity = ? WHERE id = ?").run(
        Math.max(1, Number(body.capacity || 1)),
        tableId
      );
    }
    if (body.allow_promptpay !== undefined) {
      db.prepare(
        "UPDATE dining_tables SET allow_promptpay = ? WHERE id = ?"
      ).run(body.allow_promptpay ? 1 : 0, tableId);
    }

    return NextResponse.json({
      tables: getTablesWithSummary(),
      zones: getTableZones(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update table" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffRole(["admin", "cashier"]);
  if (!authorized) {
    return NextResponse.json(
      { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อลบโต๊ะ" },
      { status: 403 }
    );
  }
  try {
    const { id } = await context.params;
    const db = getDb();
    db.prepare("DELETE FROM dining_tables WHERE id = ?").run(Number(id));
    return NextResponse.json({
      tables: getTablesWithSummary(),
      zones: getTableZones(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete table" },
      { status: 500 }
    );
  }
}
