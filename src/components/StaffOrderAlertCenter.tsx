"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  Check,
  Sun,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
} from "lucide-react";
import { normalizeSlipImageUrl } from "@/lib/cloud-config";
import { hasPermission } from "@/lib/permissions";
import type { Order, StaffPermission, StaffRole } from "@/lib/types";

const SOUND_PREF_KEY = "rr_pos_alert_sound_v1";
const WAKE_LOCK_PREF_KEY = "rr_pos_wake_lock_v1";

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface AlertItem {
  id: string;
  title: string;
  detail: string;
  kind: "slip" | "online" | "table";
  orderId: number;
}

function playCafeChime(kind: "slip" | "order" = "order") {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const notes =
      kind === "slip"
        ? [880, 1174.66, 1318.51, 1760]
        : [783.99, 1046.5, 1318.51];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);

      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.36);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.38);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore autoplay errors until first user interaction
  }
}

export default function StaffOrderAlertCenter({
  role,
  permissions,
}: {
  role: StaffRole;
  permissions?: StaffPermission[];
}) {
  const canApproveSlip = hasPermission({ role, permissions }, "approve_slip");
  const [mounted, setMounted] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [wakeLockEnabled, setWakeLockEnabled] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [pendingOrders, setPendingOrders] = useState<Order[]>([]);
  const [recentChannelOrders, setRecentChannelOrders] = useState<Order[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [showCenterModal, setShowCenterModal] = useState(false);
  const [modalTab, setModalTab] = useState<"slips" | "orders">(
    canApproveSlip ? "slips" : "orders"
  );
  const [zoomSlipUrl, setZoomSlipUrl] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<number | null>(null);

  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const initializedRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<number>>(new Set());
  const seenPendingPaymentIdsRef = useRef<Set<number>>(new Set());
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    setMounted(true);
    try {
      const savedSound = window.localStorage.getItem(SOUND_PREF_KEY);
      if (savedSound === "0") {
        setSoundEnabled(false);
        soundEnabledRef.current = false;
      }
      const savedWake = window.localStorage.getItem(WAKE_LOCK_PREF_KEY);
      if (savedWake === "1") {
        setWakeLockEnabled(true);
      }
    } catch {
      // ignore
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    if (typeof navigator === "undefined") return;
    const nav = navigator as unknown as {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
    };
    if (!nav.wakeLock) return;
    try {
      const sentinel = await nav.wakeLock.request("screen");
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
      sentinel.addEventListener?.("release", () => {
        setWakeLockActive(false);
      });
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    if (wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // ignore
      }
      wakeLockRef.current = null;
    }
    setWakeLockActive(false);
  }, []);

  useEffect(() => {
    if (!wakeLockEnabled) {
      void releaseWakeLock();
      return;
    }
    void acquireWakeLock();
    const onVisibility = () => {
      if (document.visibilityState === "visible" && wakeLockEnabled) {
        void acquireWakeLock();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      void releaseWakeLock();
    };
  }, [wakeLockEnabled, acquireWakeLock, releaseWakeLock]);

  const toggleWakeLock = () => {
    const next = !wakeLockEnabled;
    setWakeLockEnabled(next);
    try {
      window.localStorage.setItem(WAKE_LOCK_PREF_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    soundEnabledRef.current = next;
    try {
      window.localStorage.setItem(SOUND_PREF_KEY, next ? "1" : "0");
    } catch {
      // ignore
    }
    if (next) {
      playCafeChime("order");
    }
  };

  const pushAlert = useCallback((item: AlertItem) => {
    setAlerts((prev) => [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 4));
    setTimeout(() => {
      setAlerts((prev) => prev.filter((x) => x.id !== item.id));
    }, 12000);
  }, []);

  const pollOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/orders?scope=active");
      if (!res.ok) return;
      const data = await res.json();
      const orders: Order[] = Array.isArray(data.orders) ? data.orders : [];

      const pendingSlips = orders.filter(
        (o) =>
          o.payment_status === "pending_verification" &&
          o.status !== "cancelled"
      );
      setPendingOrders(pendingSlips);

      const channelOrders = orders
        .filter(
          (o) =>
            o.status !== "cancelled" &&
            (o.order_type === "online" || Boolean(o.table_code))
        )
        .slice(0, 20);
      setRecentChannelOrders(channelOrders);

      if (!initializedRef.current) {
        for (const o of orders) {
          seenOrderIdsRef.current.add(o.id);
          if (o.payment_status === "pending_verification" && o.latest_payment?.id) {
            seenPendingPaymentIdsRef.current.add(o.latest_payment.id);
          }
        }
        initializedRef.current = true;
        return;
      }

      let chimeKind: "slip" | "order" | null = null;

      for (const ord of orders) {
        // 1. New pending PromptPay slip waiting for shop check
        if (
          ord.payment_status === "pending_verification" &&
          ord.latest_payment?.id &&
          !seenPendingPaymentIdsRef.current.has(ord.latest_payment.id)
        ) {
          seenPendingPaymentIdsRef.current.add(ord.latest_payment.id);
          seenOrderIdsRef.current.add(ord.id);
          chimeKind = "slip";
          const source =
            ord.order_type === "online"
              ? "ออเดอร์ออนไลน์"
              : ord.table_code
                ? `โต๊ะ ${ord.table_code}`
                : "หน้าร้าน";
          pushAlert({
            id: `slip-${ord.latest_payment.id}`,
            kind: "slip",
            orderId: ord.id,
            title: `มีสลิปพร้อมเพย์รอตรวจสอบ! (${source})`,
            detail: `${ord.order_no} • ${ord.customer_name} • ยอด ฿${ord.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`,
          });
          continue;
        }

        // 2. New Online order OR Customer QR Table order
        if (!seenOrderIdsRef.current.has(ord.id)) {
          seenOrderIdsRef.current.add(ord.id);
          const isOnline = ord.order_type === "online";
          const isTableOrder =
            ord.order_type === "dine_in" &&
            (Boolean(ord.table_code) ||
              (ord.customer_name || "").includes("QR"));

          if (isOnline) {
            chimeKind = chimeKind || "order";
            pushAlert({
              id: `ord-${ord.id}`,
              kind: "online",
              orderId: ord.id,
              title: "ออเดอร์ออนไลน์ใหม่เข้ามา!",
              detail: `${ord.order_no} • ${ord.customer_name} • ฿${ord.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`,
            });
          } else if (isTableOrder) {
            chimeKind = chimeKind || "order";
            pushAlert({
              id: `ord-${ord.id}`,
              kind: "table",
              orderId: ord.id,
              title: `ออเดอร์ใหม่จากโต๊ะ ${ord.table_code || ""}`,
              detail: `${ord.order_no} • ${ord.items.length} รายการ • ฿${ord.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}`,
            });
          }
        }
      }

      if (chimeKind && soundEnabledRef.current) {
        playCafeChime(chimeKind);
      }
    } catch {
      // ignore transient network errors
    }
  }, [pushAlert]);

  useEffect(() => {
    pollOrders();
    const timer = setInterval(pollOrders, 5000);
    return () => clearInterval(timer);
  }, [pollOrders]);

  const handleReviewSlip = async (
    paymentId: number,
    action: "approve" | "reject"
  ) => {
    setReviewingId(paymentId);
    try {
      await fetch("/api/payments/verify-slip", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId, action }),
      });
      await pollOrders();
    } finally {
      setReviewingId(null);
    }
  };

  const openPopup = (tab: "slips" | "orders") => {
    setModalTab(tab);
    setShowCenterModal(true);
  };

  const badgeCount = canApproveSlip
    ? pendingOrders.length
    : recentChannelOrders.length;

  return (
    <>
      {/* Topbar Controls: Notification Popup Button + Sound Toggle */}
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <button
          type="button"
          id="topbar-pending-slips-btn"
          className={`btn btn-sm ${
            pendingOrders.length > 0 && canApproveSlip
              ? "btn-promptpay"
              : "btn-secondary"
          }`}
          onClick={() =>
            openPopup(
              canApproveSlip && pendingOrders.length > 0
                ? "slips"
                : canApproveSlip
                  ? "slips"
                  : "orders"
            )
          }
          title="เปิดป๊อบอัพแจ้งเตือนออเดอร์และตรวจสลิปพร้อมเพย์"
          style={{ position: "relative" }}
        >
          <Bell size={14} />
          <span>
            {canApproveSlip && pendingOrders.length > 0
              ? `แจ้งเตือน / สลิป (${pendingOrders.length})`
              : badgeCount > 0
                ? `แจ้งเตือน (${badgeCount})`
                : "แจ้งเตือน"}
          </span>
        </button>

        <button
          type="button"
          id="topbar-sound-toggle-btn"
          className="btn btn-ghost btn-sm"
          onClick={toggleSound}
          title={
            soundEnabled
              ? "เปิดเสียงแจ้งเตือนอยู่ (คลิกเพื่อปิดเสียง)"
              : "ปิดเสียงแจ้งเตือนอยู่ (คลิกเพื่อเปิดเสียง)"
          }
          style={{
            padding: "5px 8px",
            color: soundEnabled ? "var(--matcha)" : "var(--ink-muted)",
          }}
        >
          {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>

        <button
          type="button"
          id="topbar-wakelock-btn"
          className="btn btn-ghost btn-sm"
          onClick={toggleWakeLock}
          title={
            wakeLockEnabled
              ? wakeLockActive
                ? "กันจอดับ: เปิดอยู่ (หน้าจอจะไม่ดับเอง)"
                : "กันจอดับ: เปิดรอทำงาน"
              : "กันจอดับ: ปิด (คลิกเพื่อเปิดจอค้างไว้ไม่ให้ดับ)"
          }
          style={{
            padding: "5px 8px",
            color: wakeLockEnabled ? "var(--matcha)" : "var(--ink-muted)",
            background: wakeLockEnabled ? "var(--matcha-soft)" : undefined,
          }}
        >
          <Sun size={15} />
        </button>
      </div>

      {mounted &&
        createPortal(
          <>
            {/* Floating Real-Time Order / Slip Notification Banners (Click to open Popup) */}
            {alerts.length > 0 && (
        <div
          style={{
            position: "fixed",
            top: 70,
            right: 16,
            zIndex: 1200,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            maxWidth: 370,
            width: "calc(100vw - 32px)",
          }}
        >
          {alerts.map((al) => (
            <div
              key={al.id}
              className="card"
              onClick={() =>
                openPopup(al.kind === "slip" && canApproveSlip ? "slips" : "orders")
              }
              style={{
                padding: "12px 14px",
                borderLeft: `4px solid ${
                  al.kind === "slip"
                    ? "var(--promptpay-navy)"
                    : al.kind === "online"
                      ? "var(--accent)"
                      : "var(--matcha)"
                }`,
                boxShadow: "var(--shadow-lg)",
                background: "#fff",
                display: "flex",
                flexDirection: "column",
                gap: 6,
                cursor: "pointer",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    fontWeight: 700,
                    fontSize: 13.5,
                  }}
                >
                  <Bell size={15} color="var(--accent)" />
                  <span>{al.title}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: 2 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setAlerts((prev) => prev.filter((x) => x.id !== al.id));
                  }}
                >
                  <X size={14} />
                </button>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                {al.detail}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--promptpay-navy)", fontWeight: 600 }}>
                คลิกเพื่อเปิดป๊อบอัพตรวจสอบ →
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Notification & Pending Slips Popup Modal */}
      {showCenterModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowCenterModal(false)}
        >
          <div
            className="modal modal-wide"
            style={{ maxWidth: 720 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>ศูนย์แจ้งเตือนออเดอร์ & ตรวจสอบสลิปพร้อมเพย์</h2>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  ตรวจสอบสลิปที่ลูกค้าแนบก่อนอนุมัติส่งเข้าครัว และติดตามออเดอร์จากออนไลน์/โต๊ะ
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCenterModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ gap: 14 }}>
              <div className="segmented">
                {canApproveSlip && (
                  <button
                    type="button"
                    className={modalTab === "slips" ? "active" : ""}
                    onClick={() => setModalTab("slips")}
                  >
                    สลิปรอตรวจสอบ ({pendingOrders.length})
                  </button>
                )}
                <button
                  type="button"
                  className={modalTab === "orders" ? "active" : ""}
                  onClick={() => setModalTab("orders")}
                >
                  ออเดอร์ออนไลน์ / โต๊ะ ({recentChannelOrders.length})
                </button>
              </div>

              {modalTab === "slips" && canApproveSlip ? (
                pendingOrders.length === 0 ? (
                  <div
                    style={{
                      textAlign: "center",
                      padding: "28px 16px",
                      color: "var(--ink-muted)",
                      fontSize: 14,
                    }}
                  >
                    ไม่มีสลิปพร้อมเพย์ที่รอตรวจสอบในขณะนี้
                  </div>
                ) : (
                  pendingOrders.map((ord) => {
                    const pay = ord.latest_payment;
                    const slipUrl = normalizeSlipImageUrl(pay?.slip_image_path);
                    return (
                      <div
                        key={ord.id}
                        className="card card-pad"
                        style={{
                          display: "grid",
                          gridTemplateColumns: slipUrl ? "1fr 200px" : "1fr",
                          gap: 14,
                          borderColor: "var(--promptpay-navy)",
                        }}
                      >
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              flexWrap: "wrap",
                              gap: 6,
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span className="mono" style={{ fontWeight: 700, fontSize: 15 }}>
                                {ord.order_no}
                              </span>
                              <span
                                className={`badge ${
                                  ord.order_type === "online"
                                    ? "badge-navy"
                                    : "badge-amber"
                                }`}
                              >
                                {ord.order_type === "online"
                                  ? "ออเดอร์ออนไลน์"
                                  : ord.table_code
                                    ? `โต๊ะ ${ord.table_code}`
                                    : "หน้าร้าน"}
                              </span>
                            </div>
                            <span
                              className="mono"
                              style={{ fontSize: 11.5, color: "var(--ink-muted)" }}
                            >
                              {ord.created_at}
                            </span>
                          </div>

                          <div style={{ fontSize: 13, fontWeight: 600 }}>
                            {ord.customer_name}
                          </div>
                          {ord.note && (
                            <div
                              style={{
                                fontSize: 12,
                                color: "var(--ink-secondary)",
                                background: "var(--bg-subtle)",
                                padding: "6px 8px",
                                borderRadius: 6,
                              }}
                            >
                              {ord.note}
                            </div>
                          )}

                          <div
                            style={{
                              borderTop: "1px dashed var(--border-soft)",
                              paddingTop: 6,
                              display: "grid",
                              gap: 4,
                            }}
                          >
                            {ord.items.map((it) => (
                              <div
                                key={it.id}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  fontSize: 12.5,
                                }}
                              >
                                <span>
                                  <strong>{it.quantity}×</strong> {it.item_name}
                                  {it.options_summary ? ` (${it.options_summary})` : ""}
                                </span>
                                <span className="mono">฿{it.item_total.toFixed(0)}</span>
                              </div>
                            ))}
                          </div>

                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              borderTop: "1px solid var(--border-soft)",
                              paddingTop: 8,
                            }}
                          >
                            <span style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                              ยอดที่ต้องได้รับ
                            </span>
                            <span
                              className="mono"
                              style={{
                                fontWeight: 700,
                                fontSize: 18,
                                color: "var(--promptpay-navy)",
                              }}
                            >
                              ฿
                              {(pay?.amount || ord.total).toLocaleString("th-TH", {
                                minimumFractionDigits: 2,
                              })}
                            </span>
                          </div>

                          {pay && (
                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
                              <button
                                type="button"
                                className="btn btn-matcha btn-sm"
                                style={{ flex: 1 }}
                                disabled={reviewingId === pay.id}
                                onClick={() => handleReviewSlip(pay.id, "approve")}
                              >
                                <Check size={15} />
                                {reviewingId === pay.id
                                  ? "กำลังบันทึก..."
                                  : "ยอดตรง — อนุมัติ & ส่งเข้าครัว"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={reviewingId === pay.id}
                                onClick={() => handleReviewSlip(pay.id, "reject")}
                              >
                                ปฏิเสธสลิป
                              </button>
                            </div>
                          )}
                        </div>

                        {slipUrl && (
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            <img
                              src={slipUrl}
                              alt={`สลิป ${ord.order_no}`}
                              onClick={() => setZoomSlipUrl(slipUrl)}
                              style={{
                                width: "100%",
                                maxHeight: 240,
                                objectFit: "contain",
                                borderRadius: 8,
                                border: "1px solid var(--border-soft)",
                                background: "#faf7f2",
                                cursor: "zoom-in",
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ fontSize: 11.5 }}
                              onClick={() => setZoomSlipUrl(slipUrl)}
                            >
                              <ZoomIn size={13} />
                              ขยายดูสลิปเต็มจอ
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )
              ) : recentChannelOrders.length === 0 ? (
                <div
                  style={{
                    textAlign: "center",
                    padding: "28px 16px",
                    color: "var(--ink-muted)",
                    fontSize: 14,
                  }}
                >
                  ยังไม่มีออเดอร์จากออนไลน์หรือโต๊ะที่กำลังดำเนินการ
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {recentChannelOrders.map((ord) => (
                    <div
                      key={ord.id}
                      className="card card-pad"
                      style={{ display: "flex", flexDirection: "column", gap: 6 }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          flexWrap: "wrap",
                          gap: 6,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                            {ord.order_no}
                          </span>
                          <span
                            className={`badge ${
                              ord.order_type === "online" ? "badge-navy" : "badge-amber"
                            }`}
                          >
                            {ord.order_type === "online"
                              ? "ออนไลน์"
                              : `โต๊ะ ${ord.table_code}`}
                          </span>
                          <span
                            className={`badge ${
                              ord.payment_status === "paid"
                                ? "badge-matcha"
                                : ord.payment_status === "pending_verification"
                                  ? "badge-navy"
                                  : "badge-sand"
                            }`}
                          >
                            {ord.payment_status === "paid"
                              ? "ชำระแล้ว"
                              : ord.payment_status === "pending_verification"
                                ? "รอตรวจสลิป"
                                : "รอชำระเงิน"}
                          </span>
                        </div>
                        <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                          {ord.created_at}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                        {ord.customer_name} {ord.note ? `• ${ord.note}` : ""}
                      </div>
                      <div style={{ fontSize: 12.5 }}>
                        {ord.items.map((it) => `${it.quantity}× ${it.item_name}`).join(", ")}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          paddingTop: 4,
                          borderTop: "1px dashed var(--border-soft)",
                        }}
                      >
                        <span className="mono" style={{ fontWeight: 700, color: "var(--accent)" }}>
                          ฿{ord.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}
                        </span>
                        {ord.payment_status === "pending_verification" && canApproveSlip && (
                          <button
                            type="button"
                            className="btn btn-promptpay btn-sm"
                            onClick={() => setModalTab("slips")}
                          >
                            ไปตรวจสลิปนี้ →
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCenterModal(false)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Zoom Slip Popup */}
      {zoomSlipUrl && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 1400 }}
          onClick={() => setZoomSlipUrl(null)}
        >
          <div
            className="modal"
            style={{ maxWidth: 540 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>รูปสลิปโอนเงิน</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setZoomSlipUrl(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ alignItems: "center", textAlign: "center" }}>
              <img
                src={zoomSlipUrl}
                alt="รูปสลิปโอนเงิน"
                style={{
                  maxWidth: "100%",
                  maxHeight: "72vh",
                  objectFit: "contain",
                  borderRadius: 10,
                }}
              />
            </div>
          </div>
        </div>
      )}
          </>,
          document.body
        )}
    </>
  );
}
