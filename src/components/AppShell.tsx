"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Coffee,
  LayoutGrid,
  Lock,
  LogOut,
  MonitorPlay,
  QrCode,
  Settings,
  ShieldAlert,
  Store,
} from "lucide-react";
import type { StaffRole } from "@/lib/types";

interface AppShellProps {
  children: React.ReactNode;
  shopName?: string;
  promptpayDisplay?: string;
}

interface ActiveSession {
  staffId: number;
  name: string;
  role: StaffRole;
}

const NAV_ITEMS: Array<{
  href: string;
  label: string;
  icon: typeof Store;
  roles: StaffRole[];
}> = [
  { href: "/", label: "POS ขายหน้าร้าน", icon: Store, roles: ["admin", "cashier"] },
  {
    href: "/tables",
    label: "โต๊ะ & QR สั่งอาหาร",
    icon: LayoutGrid,
    roles: ["admin", "cashier"],
  },
  {
    href: "/kds",
    label: "จอครัว & บาร์น้ำ",
    icon: MonitorPlay,
    roles: ["admin", "cashier", "kitchen"],
  },
  {
    href: "/admin",
    label: "หลังบ้าน & ตั้งค่า",
    icon: Settings,
    roles: ["admin"],
  },
];

function allowedRolesForPath(pathname: string): StaffRole[] {
  if (pathname.startsWith("/admin")) return ["admin"];
  if (pathname.startsWith("/kds")) return ["admin", "cashier", "kitchen"];
  return ["admin", "cashier"];
}

export default function AppShell({
  children,
  shopName = "โรงเรือน",
  promptpayDisplay = "PromptPay พร้อมใช้งาน",
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();

  const [session, setSession] = useState<ActiveSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let mounted = true;
    fetch("/api/auth/login")
      .then((r) => r.json())
      .then((data) => {
        if (!mounted) return;
        if (!data.session) {
          router.replace(`/login?next=${encodeURIComponent(pathname)}`);
          return;
        }
        setSession(data.session);
        setCheckingAuth(false);
      })
      .catch(() => {
        if (mounted) {
          router.replace(`/login?next=${encodeURIComponent(pathname)}`);
        }
      });
    return () => {
      mounted = false;
    };
  }, [pathname, router]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const allowedRoles = useMemo(() => allowedRolesForPath(pathname), [pathname]);
  const isRolePermitted = session ? allowedRoles.includes(session.role) : false;

  if (checkingAuth || !session) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          color: "var(--ink-secondary)",
        }}
      >
        <Lock size={26} color="var(--accent)" />
        <div style={{ fontSize: 14, fontWeight: 500 }}>
          กำลังตรวจสอบสิทธิ์พนักงาน โรงเรือน...
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) =>
    item.roles.includes(session.role)
  );

  const roleLabel =
    session.role === "admin"
      ? "Admin"
      : session.role === "kitchen"
        ? "ครัว/บาร์"
        : "แคชเชียร์";

  const displayBadgeText = session.name.includes(roleLabel)
    ? session.name
    : `${session.name} (${roleLabel})`;

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link
          href={session.role === "kitchen" ? "/kds" : "/"}
          className="brand"
        >
          <span className="brand-mark">
            <Coffee size={20} />
          </span>
          <div>
            <div className="brand-title">{shopName}</div>
            <div className="brand-sub">Cafe & Bistro POS</div>
          </div>
        </Link>

        <nav className="nav-tabs" aria-label="เมนูหลัก">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-tab ${active ? "active" : ""}`}
              >
                <Icon size={15} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="topbar-meta">
          <span className="pp-chip" title="สถานะพร้อมเพย์">
            <QrCode size={13} />
            <span>{promptpayDisplay}</span>
          </span>

          <span
            className="badge badge-sand"
            style={{ padding: "5px 10px", fontSize: 12 }}
          >
            {displayBadgeText}
          </span>

          <button
            type="button"
            id="logout-pin-btn"
            className="btn btn-secondary btn-sm"
            onClick={handleLogout}
            title="ล็อกหน้าจอหรือสลับพนักงาน"
          >
            <LogOut size={14} />
            <span>สลับ PIN</span>
          </button>
        </div>
      </header>

      <main className="main-container">
        {isRolePermitted ? (
          children
        ) : (
          <div
            className="card card-pad"
            style={{
              maxWidth: 480,
              margin: "48px auto",
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 12,
              padding: "32px 24px",
            }}
          >
            <ShieldAlert size={38} color="var(--crimson)" />
            <h1 style={{ fontSize: 19, fontWeight: 700 }}>
              บัญชีนี้ไม่มีสิทธิ์เข้าถึงหน้านี้
            </h1>
            <p style={{ fontSize: 13.5, color: "var(--ink-secondary)" }}>
              คุณกำลังใช้งานในสิทธิ์ <strong>{session.name} ({roleLabel})</strong>{" "}
              หากต้องการเข้าหน้าหลังบ้านหรือหน้าอื่น กรุณาสลับรหัส PIN เป็นบัญชีเจ้าของร้าน (Admin)
            </p>
            <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
              <Link
                href={session.role === "kitchen" ? "/kds" : "/"}
                className="btn btn-secondary"
              >
                กลับหน้าหลักของคุณ
              </Link>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleLogout}
              >
                สลับรหัส PIN
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
