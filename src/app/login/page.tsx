"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChefHat,
  Coffee,
  Delete,
  KeyRound,
  Lock,
  ShieldCheck,
  Store,
} from "lucide-react";
import { canAccessRoute, defaultHomeForSession } from "@/lib/permissions";
import type { StaffRole } from "@/lib/types";

interface StaffOption {
  id: number;
  name: string;
  role: StaffRole;
}

function LoginInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "";

  const [shopName, setShopName] = useState("โรงเรือน");
  const [shopSubtitle, setShopSubtitle] = useState("ระบบยืนยันตัวตนพนักงานด้วยรหัส PIN");
  const [logoUrl, setLogoUrl] = useState("");
  const [staffList, setStaffList] = useState<StaffOption[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null);
  const [pin, setPin] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/login")
      .then((r) => r.json())
      .then((data) => {
        if (data.shopName) setShopName(data.shopName);
        if (data.shopSubtitle) setShopSubtitle(data.shopSubtitle);
        if (data.logoUrl) setLogoUrl(data.logoUrl);
        if (Array.isArray(data.staff)) {
          setStaffList(data.staff);
        }
        if (data.session) {
          const fallback = defaultHomeForSession(data.session);
          const dest =
            nextPath &&
            nextPath.startsWith("/") &&
            !nextPath.startsWith("/login") &&
            canAccessRoute(data.session, nextPath)
              ? nextPath
              : fallback;
          router.replace(dest);
        }
      })
      .catch(() => {});
  }, [nextPath, router]);

  const submitPin = useCallback(
    async (pinValue: string) => {
      if (pinValue.length < 4 || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pin: pinValue,
            staffId: selectedStaffId,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "รหัส PIN ไม่ถูกต้อง");
          setPin("");
          return;
        }

        let dest = data.redirectTo || defaultHomeForSession(data.user);
        if (nextPath && nextPath.startsWith("/") && !nextPath.startsWith("/login")) {
          if (canAccessRoute(data.user, nextPath)) {
            dest = nextPath;
          }
        }
        router.replace(dest);
      } catch {
        setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
      } finally {
        setSubmitting(false);
      }
    },
    [selectedStaffId, submitting, nextPath, router]
  );

  const appendDigit = useCallback(
    (d: string) => {
      setError(null);
      setPin((prev) => (prev.length >= 8 ? prev : prev + d));
    },
    []
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        appendDigit(e.key);
      } else if (e.key === "Backspace") {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === "Enter") {
        submitPin(pin);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [appendDigit, pin, submitPin]);

  const roleBadge = (role: StaffRole) => {
    if (role === "admin")
      return { label: "เจ้าของร้าน / Admin", icon: ShieldCheck, cls: "badge-crimson" };
    if (role === "kitchen")
      return { label: "ครัว & บาร์น้ำ", icon: ChefHat, cls: "badge-amber" };
    return { label: "แคชเชียร์ POS", icon: Store, cls: "badge-matcha" };
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
        background: "var(--bg-canvas)",
      }}
    >
      <div
        className="card"
        style={{
          width: "100%",
          maxWidth: 460,
          overflow: "hidden",
          boxShadow: "var(--shadow-lg)",
        }}
      >
        <div
          style={{
            background: "var(--bg-espresso)",
            color: "#fdf8f2",
            padding: "22px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 11,
                background: logoUrl ? "#ffffff" : "rgba(255,255,255,0.12)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                flexShrink: 0,
              }}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={shopName}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Coffee size={22} />
              )}
            </div>
            <div>
              <h1 style={{ fontSize: 19, fontWeight: 700, lineHeight: 1.2 }}>
                {shopName} POS
              </h1>
              <div style={{ fontSize: 12, opacity: 0.82 }}>{shopSubtitle}</div>
            </div>
          </div>
          <Lock size={20} style={{ opacity: 0.75 }} />
        </div>

        <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Staff Selector */}
          <div>
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: "var(--ink-secondary)",
                marginBottom: 8,
              }}
            >
              เลือกบัญชีผู้ใช้งาน (หรือกดรหัส PIN ได้เลย)
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7 }}>
              <button
                type="button"
                className={`cat-pill ${selectedStaffId === null ? "active" : ""}`}
                onClick={() => setSelectedStaffId(null)}
              >
                อัตโนมัติตาม PIN
              </button>
              {staffList.map((st) => {
                const meta = roleBadge(st.role);
                return (
                  <button
                    key={st.id}
                    type="button"
                    id={`staff-select-${st.role}`}
                    className={`cat-pill ${selectedStaffId === st.id ? "active" : ""}`}
                    onClick={() => {
                      setSelectedStaffId(st.id);
                      setError(null);
                    }}
                  >
                    {st.name} ({meta.label.split(" ")[0]})
                  </button>
                );
              })}
            </div>
          </div>

          {/* PIN Dots Display */}
          <div
            style={{
              padding: "14px 16px",
              borderRadius: 12,
              background: "var(--bg-subtle)",
              border: "1px solid var(--border-strong)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 6,
            }}
          >
            <div style={{ display: "flex", gap: 12, minHeight: 22, alignItems: "center" }}>
              {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => {
                const filled = i < pin.length;
                return (
                  <span
                    key={i}
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: "50%",
                      background: filled ? "var(--bg-espresso)" : "transparent",
                      border: "2px solid var(--bg-espresso)",
                      transition: "all 0.12s ease",
                    }}
                  />
                );
              })}
            </div>
            <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
              กรอกรหัส PIN 4–8 หลักเพื่อปลดล็อกหน้าพนักงาน
            </div>
          </div>

          {error && (
            <div className="slip-result fail" style={{ textAlign: "center" }}>
              {error}
            </div>
          )}

          {/* Numeric PIN Pad */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 10,
            }}
          >
            {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
              <button
                key={digit}
                type="button"
                id={`pin-key-${digit}`}
                className="btn btn-secondary mono"
                style={{
                  height: 54,
                  fontSize: 20,
                  fontWeight: 700,
                  borderRadius: 12,
                }}
                onClick={() => appendDigit(digit)}
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              id="pin-key-clear"
              className="btn btn-ghost"
              style={{ height: 54, fontSize: 13, fontWeight: 600, borderRadius: 12 }}
              onClick={() => {
                setPin("");
                setError(null);
              }}
            >
              ล้าง
            </button>
            <button
              type="button"
              id="pin-key-0"
              className="btn btn-secondary mono"
              style={{
                height: 54,
                fontSize: 20,
                fontWeight: 700,
                borderRadius: 12,
              }}
              onClick={() => appendDigit("0")}
            >
              0
            </button>
            <button
              type="button"
              id="pin-key-back"
              className="btn btn-ghost"
              style={{ height: 54, borderRadius: 12 }}
              onClick={() => setPin((p) => p.slice(0, -1))}
              aria-label="ลบตัวเลข"
            >
              <Delete size={20} />
            </button>
          </div>

          <button
            type="button"
            id="pin-submit-btn"
            className="btn btn-primary btn-lg btn-block"
            disabled={pin.length < 4 || submitting}
            onClick={() => submitPin(pin)}
          >
            <KeyRound size={17} />
            {submitting ? "กำลังตรวจสอบสิทธิ์..." : "เข้าสู่ระบบด้วย PIN"}
          </button>

          <div
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "#faf7f2",
              border: "1px dashed var(--border-strong)",
              fontSize: 12,
              color: "var(--ink-secondary)",
              lineHeight: 1.5,
            }}
          >
            <strong>รหัส PIN เริ่มต้น (เปลี่ยนได้ที่หน้าหลังบ้าน):</strong>
            <div className="mono" style={{ marginTop: 3 }}>
              • เจ้าของร้าน (Admin ทุกหน้า): <strong>9999</strong>
              <br />• แคชเชียร์ (POS + โต๊ะ + ครัว): <strong>1111</strong>
              <br />• ทีมครัว/บาร์น้ำ (เฉพาะจอ KDS): <strong>2222</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div style={{ padding: 32, textAlign: "center" }}>กำลังโหลดหน้าล็อกอิน...</div>}>
      <LoginInner />
    </Suspense>
  );
}
