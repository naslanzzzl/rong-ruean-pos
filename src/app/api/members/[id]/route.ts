import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, getMembers, getPointTransactions, toBkkTimestamp } from "@/lib/db";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffPermission("admin_members");
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่ปรับแต้ม/แก้ไขสมาชิกได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const memberId = Number(id);
    const body = await request.json();
    const db = getDb();

    const existing = db
      .prepare("SELECT * FROM members WHERE id = ?")
      .get(memberId) as
      | { id: number; name: string; phone: string; points: number; tier: string }
      | undefined;

    if (!existing) {
      return NextResponse.json({ error: "ไม่พบข้อมูลสมาชิก" }, { status: 404 });
    }

    const now = toBkkTimestamp();

    if (body.points_delta !== undefined) {
      const delta = Math.trunc(Number(body.points_delta));
      const nextPoints = Math.max(0, existing.points + delta);
      const actualDelta = nextPoints - existing.points;

      db.prepare("UPDATE members SET points = ? WHERE id = ?").run(nextPoints, memberId);

      if (actualDelta !== 0) {
        db.prepare(
          `
          INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
          VALUES (?, NULL, 'adjust', ?, ?, ?)
        `
        ).run(
          memberId,
          actualDelta,
          String(body.note || (actualDelta > 0 ? "เพิ่มแต้มพิเศษโดยผู้ดูแลร้าน" : "ปรับลดแต้มโดยผู้ดูแลร้าน")),
          now
        );
      }
    }

    if (body.name !== undefined || body.tier !== undefined) {
      db.prepare("UPDATE members SET name = ?, tier = ? WHERE id = ?").run(
        body.name !== undefined ? String(body.name).trim() : existing.name,
        body.tier !== undefined ? String(body.tier) : existing.tier,
        memberId
      );
    }

    return NextResponse.json({
      members: getMembers(),
      transactions: getPointTransactions(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "แก้ไขข้อมูลสมาชิกไม่สำเร็จ" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { authorized } = await requireStaffPermission("admin_members");
  if (!authorized) {
    return NextResponse.json({ error: "เฉพาะ Admin เท่านั้นที่ลบสมาชิกได้" }, { status: 403 });
  }
  try {
    const { id } = await context.params;
    const db = getDb();
    db.prepare("DELETE FROM members WHERE id = ?").run(Number(id));
    return NextResponse.json({ members: getMembers() });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบสมาชิกไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
