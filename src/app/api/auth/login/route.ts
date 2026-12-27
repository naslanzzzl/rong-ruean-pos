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
    const rawSession = await getCurrentStaffSession();
    const activeStaff = getStaffUsers(true);
    let session = rawSession;
    if (rawSession) {
      const liveUser = activeStaff.find((u) => u.id === rawSession.staffId);
      if (liveUser) {
        session = {
          ...rawSession,
          name: liveUser.name,
          role: liveUser.role,
          permissions: liveUser.permissions,
        };
      }
    }
    const staffList = activeStaff.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      permissions: u.permissions,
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
      permissions: user.permissions,
    });

    const response = NextResponse.json({
      ok: true,
      user: {
        staffId: user.id,
        name: user.name,
        role: user.role,
        permissions: user.permissions,
      },
      redirectTo: defaultHomeForRole(user.role, user.permissions),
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
