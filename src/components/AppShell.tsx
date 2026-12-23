"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Cloud,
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
import {
  getConfiguredGasUrl,
  isStaticPagesBuild,
  resolveAssetUrl,
} from "@/lib/cloud-config";
import StaffOrderAlertCenter from "@/components/StaffOrderAlertCenter";
import type { ShopSettings, StaffRole } from "@/lib/types";

interface AppShellProps {
  children: React.ReactNode;
  shopName?: string;
  shopSubtitle?: string;
  logoUrl?: string;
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

function normalizeRoutePath(pathname: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
  let clean = pathname || "/";
  if (base && clean.startsWith(base)) {
    clean = clean.slice(base.length) || "/";
  }
  if (clean.length > 1 && clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  return clean;
}

function allowedRolesForPath(pathname: string): StaffRole[] {
  const clean = normalizeRoutePath(pathname);
  if (clean.startsWith("/admin")) return ["admin"];
  if (clean.startsWith("/kds")) return ["admin", "cashier", "kitchen"];
  return ["admin", "cashier"];
}

export default function AppShell({
  children,
  shopName,
  shopSubtitle,
  logoUrl,
  promptpayDisplay,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const cleanPathname = useMemo(() => normalizeRoutePath(pathname), [pathname]);

  const [session, setSession] = useState<ActiveSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [brandSettings, setBrandSettings] = useState<Partial<ShopSettings>>({});
  const [gasConnected, setGasConnected] = useState(false);

  useEffect(() => {
    const syncGas = () => setGasConnected(Boolean(getConfiguredGasUrl()));
    syncGas();
    window.addEventListener("rr-cloud-config-changed", syncGas);
    return () => window.removeEventListener("rr-cloud-config-changed", syncGas);
  }, []);

  useEffect(() => {
    let mounted = true;
    fetch("/api/auth/login")
      .then((r) => r.json())
      .then((data) => {
        if (!mounted) return;
        if (!data.session) {
          router.replace(`/login?next=${encodeURIComponent(cleanPathname)}`);
          return;
        }
        setBrandSettings((prev) => ({
          ...prev,
          shop_name: data.shopName || prev.shop_name,
          shop_subtitle: data.shopSubtitle || prev.shop_subtitle,
          logo_url: data.logoUrl !== undefined ? data.logoUrl : prev.logo_url,
        }));
        setSession(data.session);
        setCheckingAuth(false);
      })
      .catch(() => {
        if (mounted) {
          router.replace(`/login?next=${encodeURIComponent(cleanPathname)}`);
        }
      });
    return () => {
      mounted = false;
    };
  }, [cleanPathname, router]);

  useEffect(() => {
    if (!session) return;
    let mounted = true;
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (mounted && d?.settings) {
          setBrandSettings(d.settings);
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [session]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const allowedRoles = useMemo(
    () => allowedRolesForPath(cleanPathname),
    [cleanPathname]
  );
  const isRolePermitted = session ? allowedRoles.includes(session.role) : false;

  const finalShopName = shopName || brandSettings.shop_name || "โรงเรือน";
  const finalSubtitle =
    shopSubtitle || brandSettings.shop_subtitle || "Cafe & Bistro POS";
  const finalLogo = resolveAssetUrl(
    logoUrl !== undefined ? logoUrl : brandSettings.logo_url
  );
  const finalPromptPay =
    promptpayDisplay ||
    (brandSettings.promptpay_id
      ? `PromptPay: ${brandSettings.promptpay_id}`
      : "PromptPay พร้อมใช้งาน");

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
          กำลังตรวจสอบสิทธิ์พนักงาน {finalShopName}...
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
          <span
            className="brand-mark"
            style={
              finalLogo
                ? {
                    padding: 0,
                    overflow: "hidden",
                    background: "#ffffff",
                    border: "1px solid var(--border-soft)",
                  }
                : undefined
            }
          >
            {finalLogo ? (
              <img
                src={finalLogo}
                alt={finalShopName}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "cover",
                  display: "block",
                }}
              />
            ) : (
              <Coffee size={20} />
            )}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="brand-title">{finalShopName}</div>
            <div
              className="brand-sub"
              style={{
                maxWidth: 190,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {finalSubtitle}
            </div>
          </div>
        </Link>

        <nav className="nav-tabs" aria-label="เมนูหลัก">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? cleanPathname === "/"
                : cleanPathname.startsWith(item.href);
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
          <StaffOrderAlertCenter role={session.role} />

          {(gasConnected || isStaticPagesBuild()) && (
            <Link
              href="/admin"
              className={`badge ${gasConnected ? "badge-matcha" : "badge-amber"}`}
              style={{ padding: "5px 9px", fontSize: 11.5, textDecoration: "none" }}
              title={
                gasConnected
                  ? "เชื่อมต่อฐานข้อมูล Google Sheets แล้ว"
                  : "โหมดจำลองในเบราว์เซอร์ — คลิกเพื่อผูก Google Sheets"
              }
            >
              <Cloud size={12} />
              <span>{gasConnected ? "Google Sheets" : "รอผูก Sheets"}</span>
            </Link>
          )}

          <span className="pp-chip" title="สถานะพร้อมเพย์">
            <QrCode size={13} />
            <span>{finalPromptPay}</span>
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
              คุณกำลังใช้งานในสิทธิ์{" "}
              <strong>
                {session.name} ({roleLabel})
              </strong>{" "}
              หากต้องการเข้าหน้าหลังบ้านหรือหน้าอื่น กรุณาสลับรหัส PIN เป็นบัญชีเจ้าของร้าน
              (Admin)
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
