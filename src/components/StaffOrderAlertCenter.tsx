"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Order, StaffRole } from "@/lib/types";

const SOUND_PREF_KEY = "rr_pos_alert_sound_v1";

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
        ? [880, 1174.66, 1318.51, 1760] // A5 -> D6 -> E6 -> A6 (distinct payment bell)
        : [783.99, 1046.5, 1318.51]; // G5 -> C6 -> E6 (friendly order chime)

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

export default function StaffOrderAlertCenter({ role }: { role: StaffRole }) {
  const canApproveSlip = role === "admin" || role === "cashier";
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pendingOrders, setPendingOrders] = useState<Order[]>([]);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [showSlipModal, setShowSlipModal] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);

  const initializedRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<number>>(new Set());
  const seenPendingPaymentIdsRef = useRef<Set<number>>(new Set());
  const soundEnabledRef = useRef(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SOUND_PREF_KEY);
      if (saved === "0") {
        setSoundEnabled(false);
        soundEnabledRef.current = false;
      }
    } catch {
      // ignore
    }
  }, []);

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

  return (
    <>
      {/* Topbar Controls: Pending Slip Review Badge + Sound Toggle */}
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        {canApproveSlip && (
          <button
            type="button"
            id="topbar-pending-slips-btn"
            className={`btn btn-sm ${
              pendingOrders.length > 0 ? "btn-promptpay" : "btn-ghost"
            }`}
            onClick={() => setShowSlipModal(true)}
            title="ตรวจสลิปพร้อมเพย์ที่รอร้านอนุมัติก่อนส่งเข้าครัว"
            style={{ position: "relative" }}
          >
            <Bell size={14} />
            <span>
              {pendingOrders.length > 0
                ? `ตรวจสลิป (${pendingOrders.length})`
                : "สลิปรอตรวจ"}
            </span>
          </button>
        )}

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
      </div>

      {/* Floating Real-Time Order / Slip Notification Banners */}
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
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 700, fontSize: 13.5 }}>
                  <Bell size={15} color="var(--accent)" />
                  <span>{al.title}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: 2 }}
                  onClick={() =>
                    setAlerts((prev) => prev.filter((x) => x.id !== al.id))
                  }
                >
                  <X size={14} />
                </button>
              </div>
              <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                {al.detail}
              </div>
              {al.kind === "slip" && canApproveSlip && (
                <div>
                  <button
                    type="button"
                    className="btn btn-promptpay btn-sm"
                    onClick={() => setShowSlipModal(true)}
                  >
                    เปิดดูสลิป & อนุมัติส่งเข้าครัว
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Pending Slips Review Modal */}
      {showSlipModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowSlipModal(false)}
        >
          <div
            className="modal modal-wide"
            style={{ maxWidth: 680 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>ตรวจสอบสลิปพร้อมเพย์ก่อนส่งเข้าครัว</h2>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  เช็คยอดเงินจากรูปสลิปที่ลูกค้าแนบ เมื่อถูกต้องกดอนุมัติแล้วออเดอร์จะส่งเข้าจอครัว KDS ทันที
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowSlipModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body" style={{ gap: 14 }}>
              {pendingOrders.length === 0 ? (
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
                  const slipUrl = pay?.slip_image_path || "";
                  return (
                    <div
                      key={ord.id}
                      className="card card-pad"
                      style={{
                        display: "grid",
                        gridTemplateColumns: slipUrl ? "1fr 190px" : "1fr",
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
                          <span className="mono" style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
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
                            style={{
                              width: "100%",
                              maxHeight: 240,
                              objectFit: "contain",
                              borderRadius: 8,
                              border: "1px solid var(--border-soft)",
                              background: "#faf7f2",
                            }}
                          />
                          <a
                            href={slipUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-ghost btn-sm"
                            style={{ fontSize: 11.5 }}
                          >
                            <ExternalLink size={12} />
                            เปิดดูรูปสลิปเต็ม
                          </a>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowSlipModal(false)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
