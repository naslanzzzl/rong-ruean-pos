import type { StaffPermission, StaffRole } from "@/lib/types";

export interface PermissionDefinition {
  key: StaffPermission;
  label: string;
  shortLabel: string;
  description: string;
  group: "front" | "admin";
}

export const ALL_PERMISSIONS: PermissionDefinition[] = [
  {
    key: "pos",
    label: "ขายหน้าร้าน (POS)",
    shortLabel: "POS",
    description: "รับออเดอร์ คิดเงิน แยกบิล ออกใบเสร็จ",
    group: "front",
  },
  {
    key: "tables",
    label: "จัดการโต๊ะ & QR",
    shortLabel: "โต๊ะ & QR",
    description: "ดูผังโต๊ะ เปิด/ปิดโต๊ะ จัดการโซน และ QR สั่งอาหาร",
    group: "front",
  },
  {
    key: "kds",
    label: "จอครัว & บาร์น้ำ (KDS)",
    shortLabel: "จอครัว",
    description: "ดูคิวทำอาหาร กดเริ่มทำ/เสิร์ฟ แก้ไขหรือลบรายการ",
    group: "front",
  },
  {
    key: "approve_slip",
    label: "ตรวจสลิป & อนุมัติโอน",
    shortLabel: "ตรวจสลิป",
    description: "ดูสลิปพร้อมเพย์ ยืนยันรับเงินและส่งออเดอร์เข้าครัว",
    group: "front",
  },
  {
    key: "admin_reports",
    label: "รายงานยอดขาย & Export",
    shortLabel: "รายงาน",
    description: "ดูสรุปยอดขาย ประวัติบิล และส่งออก Excel/CSV",
    group: "admin",
  },
  {
    key: "admin_menu",
    label: "จัดการเมนู & หมวดหมู่",
    shortLabel: "เมนู",
    description: "เพิ่ม แก้ไข ลบเมนู รูปภาพ ราคา และตัวเลือกปรับแต่ง",
    group: "admin",
  },
  {
    key: "admin_inventory",
    label: "จัดการสต็อควัตถุดิบ",
    shortLabel: "สต็อค",
    description: "เพิ่ม ปรับยอด และลบรายการวัตถุดิบในคลัง",
    group: "admin",
  },
  {
    key: "admin_members",
    label: "จัดการสมาชิก & แต้มสะสม",
    shortLabel: "สมาชิก",
    description: "ดู เพิ่ม ปรับแต้ม และลบข้อมูลสมาชิก",
    group: "admin",
  },
  {
    key: "admin_staff",
    label: "จัดการพนักงาน & สิทธิ์",
    shortLabel: "พนักงาน",
    description: "เพิ่ม/ลบบัญชีพนักงาน เปลี่ยน PIN และกำหนดสิทธิ์",
    group: "admin",
  },
  {
    key: "admin_settings",
    label: "ตั้งค่าร้าน & ระบบ",
    shortLabel: "ตั้งค่า",
    description: "โลโก้ พร้อมเพย์ แจ้งเตือน Telegram/LINE Backup และล้างยอด",
    group: "admin",
  },
];

export const ALL_PERMISSION_KEYS: StaffPermission[] = ALL_PERMISSIONS.map(
  (p) => p.key
);

export const ADMIN_PERMISSION_KEYS: StaffPermission[] = ALL_PERMISSIONS.filter(
  (p) => p.group === "admin"
).map((p) => p.key);

export const DEFAULT_PERMISSIONS_BY_ROLE: Record<StaffRole, StaffPermission[]> = {
  admin: [...ALL_PERMISSION_KEYS],
  cashier: ["pos", "tables", "kds", "approve_slip"],
  kitchen: ["kds"],
};

const VALID_PERM_SET = new Set<string>(ALL_PERMISSION_KEYS);

export function normalizePermissions(
  raw: unknown,
  fallbackRole: StaffRole = "cashier"
): StaffPermission[] {
  let list: unknown[] | null = null;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  if (!list) {
    return [...(DEFAULT_PERMISSIONS_BY_ROLE[fallbackRole] || DEFAULT_PERMISSIONS_BY_ROLE.cashier)];
  }
  const unique: StaffPermission[] = [];
  for (const item of list) {
    const key = String(item || "").trim();
    if (VALID_PERM_SET.has(key) && !unique.includes(key as StaffPermission)) {
      unique.push(key as StaffPermission);
    }
  }
  return unique;
}

export function getEffectivePermissions(
  session?: { role: StaffRole; permissions?: StaffPermission[] } | null
): StaffPermission[] {
  if (!session) return [];
  if (Array.isArray(session.permissions)) {
    return session.permissions;
  }
  return DEFAULT_PERMISSIONS_BY_ROLE[session.role] || [];
}

export function hasPermission(
  session: { role: StaffRole; permissions?: StaffPermission[] } | null | undefined,
  perm: StaffPermission
): boolean {
  if (!session) return false;
  return getEffectivePermissions(session).includes(perm);
}

export function hasAnyPermission(
  session: { role: StaffRole; permissions?: StaffPermission[] } | null | undefined,
  perms: StaffPermission[]
): boolean {
  if (!session) return false;
  const eff = getEffectivePermissions(session);
  return perms.some((p) => eff.includes(p));
}

export function hasAnyAdminPermission(
  session: { role: StaffRole; permissions?: StaffPermission[] } | null | undefined
): boolean {
  return hasAnyPermission(session, ADMIN_PERMISSION_KEYS);
}

export function canAccessRoute(
  session: { role: StaffRole; permissions?: StaffPermission[] } | null | undefined,
  cleanPathname: string
): boolean {
  if (!session) return false;
  if (cleanPathname.startsWith("/admin")) {
    return hasAnyAdminPermission(session);
  }
  if (cleanPathname.startsWith("/kds")) {
    return hasPermission(session, "kds");
  }
  if (cleanPathname.startsWith("/tables")) {
    return hasPermission(session, "tables");
  }
  return hasPermission(session, "pos");
}

export function defaultHomeForSession(
  session?: { role: StaffRole; permissions?: StaffPermission[] } | null
): string {
  if (!session) return "/login";
  if (hasPermission(session, "pos")) return "/";
  if (hasPermission(session, "tables")) return "/tables";
  if (hasPermission(session, "kds")) return "/kds";
  if (hasAnyAdminPermission(session)) return "/admin";
  return "/login";
}
