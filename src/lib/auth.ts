import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { StaffPermission, StaffRole } from "@/lib/types";
import {
  defaultHomeForSession,
  hasAnyPermission,
} from "@/lib/permissions";

export type { StaffPermission, StaffRole };

export interface StaffSession {
  staffId: number;
  name: string;
  role: StaffRole;
  permissions?: StaffPermission[];
  exp: number;
}

export const SESSION_COOKIE_NAME = "rr_staff_session";
const SESSION_TTL_SECONDS = 60 * 60 * 16; // 16 hours (1 full restaurant shift)

function getAuthSecret(): string {
  return (
    process.env.POS_AUTH_SECRET ||
    "rong-ruean-pos-hmac-secret-change-in-production-2026"
  );
}

export function hashPin(pin: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(`pin:${pin.trim()}`)
    .digest("hex");
}

export function signSessionToken(payload: Omit<StaffSession, "exp">): string {
  const fullPayload: StaffSession = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const dataB64 = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(dataB64)
    .digest("base64url");
  return `${dataB64}.${sig}`;
}

export function verifySessionToken(token?: string | null): StaffSession | null {
  if (!token || !token.includes(".")) return null;
  const [dataB64, sig] = token.split(".");
  if (!dataB64 || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(dataB64)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(dataB64, "base64url").toString("utf8")
    ) as StaffSession;
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getCurrentStaffSession(): Promise<StaffSession | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export async function requireStaffRole(
  allowedRoles: StaffRole[]
): Promise<{ session: StaffSession | null; authorized: boolean }> {
  const session = await getCurrentStaffSession();
  if (!session) {
    return { session: null, authorized: false };
  }
  return {
    session,
    authorized: allowedRoles.includes(session.role),
  };
}

export async function requireStaffPermission(
  required: StaffPermission | StaffPermission[]
): Promise<{ session: StaffSession | null; authorized: boolean }> {
  const session = await getCurrentStaffSession();
  if (!session) {
    return { session: null, authorized: false };
  }
  const perms = Array.isArray(required) ? required : [required];
  return {
    session,
    authorized: hasAnyPermission(session, perms),
  };
}

export function defaultHomeForRole(
  role: StaffRole,
  permissions?: StaffPermission[]
): string {
  return defaultHomeForSession({ role, permissions });
}
