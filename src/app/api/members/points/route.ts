import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { getDb, getMembers, getPointTransactions } from "@/lib/db";

export async function DELETE(request: Request) {
  const { authorized } = await requireStaffPermission("admin_members");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะผู้ดูแลที่มีสิทธิ์จัดการสมาชิกเท่านั้นที่ลบประวัติแต้มได้" },
      { status: 403 }
    );
  }

  try {
    const db = getDb();
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get("id");
    let target:
      | { id: number; member_id: number; points: number; type: string }
      | undefined;

    if (idParam) {
      target = db
        .prepare("SELECT id, member_id, points, type FROM point_transactions WHERE id = ?")
        .get(Number(idParam)) as
        | { id: number; member_id: number; points: number; type: string }
        | undefined;
    } else {
      // Delete the latest positive point-addition entry
      target = db
        .prepare(
          "SELECT id, member_id, points, type FROM point_transactions WHERE points > 0 ORDER BY id DESC LIMIT 1"
        )
        .get() as
        | { id: number; member_id: number; points: number; type: string }
        | undefined;
    }

    if (!target) {
      return NextResponse.json(
        { error: "ไม่พบประวัติการเพิ่มแต้มที่จะลบ" },
        { status: 404 }
      );
    }

    db.prepare("DELETE FROM point_transactions WHERE id = ?").run(target.id);

    const member = db
      .prepare("SELECT id, points FROM members WHERE id = ?")
      .get(target.member_id) as { id: number; points: number } | undefined;
    if (member) {
      const nextPoints = Math.max(0, Number(member.points || 0) - Number(target.points || 0));
      db.prepare("UPDATE members SET points = ? WHERE id = ?").run(
        nextPoints,
        member.id
      );
    }

    return NextResponse.json({
      ok: true,
      deletedId: target.id,
      members: getMembers(),
      transactions: getPointTransactions(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ลบประวัติแต้มไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
