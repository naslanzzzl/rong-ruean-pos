import { NextResponse } from "next/server";
import { requireStaffRole } from "@/lib/auth";
import {
  getDb,
  getMemberByPhone,
  getMembers,
  getPointTransactions,
  toBkkTimestamp,
} from "@/lib/db";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const phone = searchParams.get("phone");
    const q = searchParams.get("q") || undefined;
    const includeHistory = searchParams.get("history") === "1";

    if (phone) {
      const member = getMemberByPhone(phone);
      if (!member) {
        return NextResponse.json({ member: null }, { status: 404 });
      }
      return NextResponse.json({
        member,
        transactions: includeHistory ? getPointTransactions(member.id) : undefined,
      });
    }

    const { authorized } = await requireStaffRole(["admin", "cashier"]);
    if (!authorized) {
      return NextResponse.json(
        { error: "กรุณาเข้าสู่ระบบพนักงานเพื่อดูทะเบียนสมาชิกทั้งหมด" },
        { status: 403 }
      );
    }

    return NextResponse.json({
      members: getMembers(q),
      transactions: includeHistory ? getPointTransactions() : undefined,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load members" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const digits = String(body.phone || "").replace(/[^0-9]/g, "");
    const name = String(body.name || "").trim();
    const welcomePoints = Math.max(0, Math.floor(Number(body.welcome_points ?? 10)));

    if (digits.length < 9 || digits.length > 12) {
      return NextResponse.json(
        { error: "กรุณาระบุเบอร์โทรศัพท์ให้ถูกต้อง (9–10 หลัก)" },
        { status: 400 }
      );
    }
    if (!name) {
      return NextResponse.json({ error: "กรุณาระบุชื่อสมาชิก" }, { status: 400 });
    }

    const existing = getMemberByPhone(digits);
    if (existing) {
      return NextResponse.json(
        { error: "เบอร์โทรศัพท์นี้เป็นสมาชิกอยู่แล้ว", member: existing },
        { status: 409 }
      );
    }

    const db = getDb();
    const now = toBkkTimestamp();
    const res = db
      .prepare(
        `
      INSERT INTO members (phone, name, tier, points, total_spent, visit_count, created_at, last_visit_at)
      VALUES (?, ?, 'Member', ?, 0, 0, ?, ?)
    `
      )
      .run(digits, name, welcomePoints, now, now);

    const newId = Number(res.lastInsertRowid);
    if (welcomePoints > 0) {
      db.prepare(
        `
        INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
        VALUES (?, NULL, 'earn', ?, 'คะแนนต้อนรับสมาชิกใหม่ โรงเรือน', ?)
      `
      ).run(newId, welcomePoints, now);
    }

    const member = getMemberByPhone(digits);
    return NextResponse.json({ member, members: getMembers() }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สมัครสมาชิกไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
