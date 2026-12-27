import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, getMembers, getPointTransactions } from "@/lib/db";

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

    if (body.points_delta !== undefined) {
      return NextResponse.json(
        {
          error:
            "ไม่อนุญาตให้ปรับเพิ่ม/ลดแต้มด้วยตนเอง แต้มจะคำนวณจากยอดซื้อเท่านั้น และมีอายุ 1 ปีนับจากวันที่ได้รับ",
        },
        { status: 400 }
      );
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
