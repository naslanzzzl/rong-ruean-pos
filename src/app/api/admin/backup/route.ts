import { NextResponse } from "next/server";
import { requireStaffPermission } from "@/lib/auth";
import { createSqliteBackupBuffer, toBkkTimestamp } from "@/lib/db";

export async function GET() {
  const { authorized } = await requireStaffPermission("admin_settings");
  if (!authorized) {
    return NextResponse.json(
      { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่ดาวน์โหลดไฟล์สำรองฐานข้อมูลได้" },
      { status: 403 }
    );
  }

  try {
    const buffer = createSqliteBackupBuffer();
    const stamp = toBkkTimestamp().replace(/[: ]/g, "-");
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/x-sqlite3",
        "Content-Disposition": `attachment; filename="rong-ruean-db-backup-${stamp}.sqlite"`,
        "Content-Length": String(buffer.length),
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "สำรองฐานข้อมูลไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
