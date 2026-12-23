"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Cloud,
  Coffee,
  ExternalLink,
  LayoutGrid,
  Lock,
  LogOut,
  Menu,
  MonitorPlay,
  QrCode,
  Settings,
  ShieldAlert,
  Store,
  UserCheck,
  X,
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
  { href: "/", label: "POS", icon: Store, roles: ["admin", "cashier"] },
  {
    href: "/tables",
    label: "โต๊ะ & QR",
    icon: LayoutGrid,
    roles: ["admin", "cashier"],
  },
  {
    href: "/kds",
    label: "จอครัว",
    icon: MonitorPlay,
    roles: ["admin", "cashier", "kitchen"],
  },
  {
    href: "/admin",
    label: "หลังบ้าน",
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

  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<ActiveSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [brandSettings, setBrandSettings] = useState<Partial<ShopSettings>>({});
  const [gasConnected, setGasConnected] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const syncGas = () => setGasConnected(Boolean(getConfiguredGasUrl()));
    syncGas();
    window.addEventListener("rr-cloud-config-changed", syncGas);
    return () => window.removeEventListener("rr-cloud-config-changed", syncGas);
  }, []);

  useEffect(() => {
    let mountedFlag = true;
    fetch("/api/auth/login")
      .then((r) => r.json())
      .then((data) => {
        if (!mountedFlag) return;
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
        if (mountedFlag) {
          router.replace(`/login?next=${encodeURIComponent(cleanPathname)}`);
        }
      });
    return () => {
      mountedFlag = false;
    };
  }, [cleanPathname, router]);

  useEffect(() => {
    if (!session) return;
    let mountedFlag = true;
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        if (mountedFlag && d?.settings) {
          setBrandSettings(d.settings);
        }
      })
      .catch(() => {});
    return () => {
      mountedFlag = false;
    };
  }, [session]);

  const handleLogout = async () => {
    setMenuOpen(false);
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
    promptpayDisplay && !promptpayDisplay.includes("000201")
      ? promptpayDisplay
      : brandSettings.promptpay_id
        ? brandSettings.promptpay_type === "merchant_qr" ||
          brandSettings.promptpay_id.startsWith("000201")
          ? `QR ร้านค้า: ${brandSettings.promptpay_name || "Thai QR Payment"}`
          : `PromptPay: ${brandSettings.promptpay_id}`
        : "PromptPay พร้อมใช้งาน";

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
        <div className="topbar-row-main">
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
                  maxWidth: 160,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {finalSubtitle}
              </div>
            </div>
          </Link>

          <nav className="nav-tabs nav-tabs-desktop" aria-label="เมนูหลัก">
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

          <div className="topbar-actions">
            <StaffOrderAlertCenter role={session.role} />

            <button
              type="button"
              id="topbar-menu-btn"
              className="btn btn-secondary btn-sm"
              onClick={() => setMenuOpen(true)}
              aria-label="เปิดเมนูเพิ่มเติม"
              title="เมนูเพิ่มเติม (ข้อมูลพนักงาน, พร้อมเพย์, Google Sheets, สลับ PIN)"
              style={{ padding: "6px 10px" }}
            >
              <Menu size={17} />
            </button>
          </div>
        </div>

        {/* Mobile/Tablet full-visible nav bar (no horizontal scroll!) */}
        <nav className="nav-tabs-mobile" aria-label="เมนูหลักมือถือ">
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
                className={`nav-tab-mobile ${active ? "active" : ""}`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Hamburger Menu Drawer Popup (Portaled to document.body) */}
      {mounted &&
        menuOpen &&
        createPortal(
          <div
            className="modal-backdrop"
            style={{ justifyContent: "flex-end", alignItems: "flex-start", padding: 14 }}
            onClick={() => setMenuOpen(false)}
          >
            <div
              className="modal"
              style={{
                maxWidth: 340,
                width: "100%",
                margin: 0,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="modal-header">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Menu size={17} color="var(--accent)" />
                  <h2 style={{ fontSize: 16 }}>เมนูและสถานะระบบ</h2>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setMenuOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="modal-body" style={{ gap: 12 }}>
                {/* Staff Info */}
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "var(--bg-subtle)",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <UserCheck size={18} color="var(--accent)" />
                  <div>
                    <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                      ผู้ใช้งานปัจจุบัน
                    </div>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                      {displayBadgeText}
                    </div>
                  </div>
                </div>

                {/* PromptPay Status */}
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    background: "var(--promptpay-sky)",
                    color: "var(--promptpay-navy)",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <QrCode size={16} />
                  <span>{finalPromptPay}</span>
                </div>

                {/* Google Sheets Status */}
                {(gasConnected || isStaticPagesBuild()) && (
                  <Link
                    href="/admin"
                    onClick={() => setMenuOpen(false)}
                    style={{
                      padding: "10px 12px",
                      borderRadius: 10,
                      border: "1px solid var(--border-soft)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      textDecoration: "none",
                      color: "var(--ink-primary)",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <Cloud size={15} color={gasConnected ? "var(--matcha)" : "var(--amber)"} />
                      <span>ฐานข้อมูล Cloud</span>
                    </span>
                    <span className={`badge ${gasConnected ? "badge-matcha" : "badge-amber"}`}>
                      {gasConnected ? "Google Sheets" : "รอผูก Sheets"}
                    </span>
                  </Link>
                )}

                {/* Quick Online Store Link */}
                <Link
                  href="/order?mode=online"
                  target="_blank"
                  onClick={() => setMenuOpen(false)}
                  className="btn btn-secondary btn-block"
                  style={{ justifyContent: "space-between" }}
                >
                  <span>เปิดหน้าร้านสั่งออนไลน์</span>
                  <ExternalLink size={14} />
                </Link>

                {/* Switch PIN / Logout */}
                <button
                  type="button"
                  id="logout-pin-btn"
                  className="btn btn-danger btn-block"
                  onClick={handleLogout}
                >
                  <LogOut size={15} />
                  <span>สลับรหัส PIN / ออกจากระบบ</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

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
