import { NextResponse } from "next/server";
import {
  defaultHomeForRole,
  getCurrentStaffSession,
  SESSION_COOKIE_NAME,
  signSessionToken,
} from "@/lib/auth";
import { authenticateStaffPin, getSettings, getStaffUsers } from "@/lib/db";

export async function GET() {
  try {
    const session = await getCurrentStaffSession();
    const staffList = getStaffUsers(true).map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
    }));
    const settings = getSettings();
    return NextResponse.json({
      session,
      staff: staffList,
      shopName: settings.shop_name,
      shopSubtitle: settings.shop_subtitle,
      logoUrl: settings.logo_url || "",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to check session" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const pin = String(body.pin || "").trim();
    const staffId = body.staffId ? Number(body.staffId) : null;

    if (!pin || pin.length < 4) {
      return NextResponse.json(
        { error: "กรุณากรอกรหัส PIN อย่างน้อย 4 หลัก" },
        { status: 400 }
      );
    }

    const user = authenticateStaffPin(pin, staffId);
    if (!user) {
      return NextResponse.json(
        { error: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" },
        { status: 401 }
      );
    }

    const token = signSessionToken({
      staffId: user.id,
      name: user.name,
      role: user.role,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        staffId: user.id,
        name: user.name,
        role: user.role,
      },
      redirectTo: defaultHomeForRole(user.role),
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 16,
    });

    return response;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "เข้าสู่ระบบไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
