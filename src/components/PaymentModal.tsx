"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  Banknote,
  CheckCircle2,
  Copy,
  CreditCard,
  Loader2,
  Minus,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  Split,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { Member, Order, OrderSplit, ShopSettings } from "@/lib/types";

interface PaymentModalProps {
  order: Order;
  settings: ShopSettings | null;
  customerMode?: boolean;
  onClose: () => void;
  onPaid: (updatedOrder: Order) => void;
  onOrderUpdated?: (updatedOrder: Order) => void;
}

interface QrData {
  payload: string;
  qrDataUrl: string;
  accountName: string;
  promptpayDisplay: string;
  amount: number;
}

interface SlipVerificationResponse {
  provider: string;
  verified: boolean;
  status: "verified" | "failed" | "pending" | "manual_approved";
  message: string;
  transRef?: string | null;
  amount?: number | null;
  senderName?: string | null;
  senderBank?: string | null;
  receiverName?: string | null;
}

export default function PaymentModal({
  order: initialOrder,
  settings,
  customerMode = false,
  onClose,
  onPaid,
  onOrderUpdated,
}: PaymentModalProps) {
  const [order, setOrder] = useState<Order>(initialOrder);
  const [billMode, setBillMode] = useState<"full" | "split">(
    initialOrder.splits.length > 0 ? "split" : "full"
  );
  const [tab, setTab] = useState<"promptpay" | "cash" | "card">("promptpay");

  // Split Bill configuration state
  const [splitMethod, setSplitMethod] = useState<"equal" | "items">("equal");
  const [peopleCount, setPeopleCount] = useState<number>(2);
  const [itemGroups, setItemGroups] = useState<
    Array<{ label: string; qtys: Record<number, number> }>
  >([
    { label: "คนที่ 1", qtys: {} },
    { label: "คนที่ 2", qtys: {} },
  ]);
  const [creatingSplit, setCreatingSplit] = useState(false);
  const [activeSplitId, setActiveSplitId] = useState<number | null>(() => {
    const firstUnpaid = initialOrder.splits.find((s) => s.status !== "paid");
    return firstUnpaid ? firstUnpaid.id : null;
  });

  // Loyalty member attachment inside checkout (for dine-in bills that didn't link member yet)
  const [memberPhone, setMemberPhone] = useState("");
  const [foundMember, setFoundMember] = useState<Member | null>(null);
  const [redeemInput, setRedeemInput] = useState("0");
  const [linkingMember, setLinkingMember] = useState(false);

  // PromptPay QR & Slip verification state
  const [qr, setQr] = useState<QrData | null>(null);
  const [loadingQr, setLoadingQr] = useState(false);
  const [copied, setCopied] = useState(false);

  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<SlipVerificationResponse | null>(null);

  const activeSplit: OrderSplit | null = useMemo(() => {
    if (billMode !== "split" || order.splits.length === 0) return null;
    return (
      order.splits.find((s) => s.id === activeSplitId) ||
      order.splits.find((s) => s.status !== "paid") ||
      order.splits[0]
    );
  }, [billMode, order.splits, activeSplitId]);

  const currentDueAmount = useMemo(() => {
    if (activeSplit) return activeSplit.amount;
    return order.remaining_amount > 0 ? order.remaining_amount : order.total;
  }, [activeSplit, order.remaining_amount, order.total]);

  const [cashReceived, setCashReceived] = useState<string>(
    String(Math.ceil(currentDueAmount))
  );
  const [submittingCash, setSubmittingCash] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCashReceived(String(Math.ceil(currentDueAmount)));
  }, [currentDueAmount]);

  useEffect(() => {
    let active = true;
    async function loadQr() {
      if (currentDueAmount <= 0) return;
      setLoadingQr(true);
      try {
        const res = await fetch("/api/promptpay/qr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: currentDueAmount,
            ...(settings?.promptpay_id
              ? {
                  promptpayId: settings.promptpay_id,
                  promptpayType: settings.promptpay_type,
                  accountName: settings.promptpay_name,
                }
              : {}),
          }),
        });
        const data = await res.json();
        if (active && res.ok) {
          setQr(data);
        }
      } finally {
        if (active) setLoadingQr(false);
      }
    }
    loadQr();
    return () => {
      active = false;
    };
  }, [
    currentDueAmount,
    settings?.promptpay_id,
    settings?.promptpay_type,
    settings?.promptpay_name,
  ]);

  const syncUpdatedOrder = (nextOrd: Order, fullyPaid?: boolean) => {
    setOrder(nextOrd);
    onOrderUpdated?.(nextOrd);
    setSlipFile(null);
    setSlipPreview(null);

    if (fullyPaid || nextOrd.payment_status === "paid") {
      setTimeout(() => onPaid(nextOrd), 550);
    } else if (nextOrd.splits.length > 0) {
      const nextUnpaid = nextOrd.splits.find((s) => s.status !== "paid");
      if (nextUnpaid) {
        setActiveSplitId(nextUnpaid.id);
      }
    }
  };

  // Lookup loyalty member inside checkout
  const handleLookupMember = async () => {
    if (!memberPhone.trim()) return;
    setError(null);
    const res = await fetch(
      `/api/members?phone=${encodeURIComponent(memberPhone.trim())}`
    );
    if (!res.ok) {
      setFoundMember(null);
      setError("ไม่พบเบอร์สมาชิกนี้ (สามารถสมัครใหม่ที่หน้า POS หรือหลังบ้าน)");
      return;
    }
    const data = await res.json();
    setFoundMember(data.member);
    setRedeemInput("0");
  };

  const handleApplyMemberToOrder = async (memberId: number, pointsToRedeem: number) => {
    setLinkingMember(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          member_id: memberId,
          points_redeemed: pointsToRedeem,
        }),
      });
      const data = await res.json();
      if (res.ok && data.order) {
        setOrder(data.order);
        onOrderUpdated?.(data.order);
        setFoundMember(null);
      } else {
        setError(data.error || "ผูกสมาชิกไม่สำเร็จ");
      }
    } finally {
      setLinkingMember(false);
    }
  };

  // Generate Equal or Item-based Split Bills
  const handleCreateSplits = async () => {
    setCreatingSplit(true);
    setError(null);
    try {
      const payload =
        splitMethod === "equal"
          ? { mode: "equal", peopleCount }
          : {
              mode: "items",
              groups: itemGroups.map((g) => ({
                label: g.label,
                items: Object.entries(g.qtys)
                  .filter(([, q]) => q > 0)
                  .map(([itemId, quantity]) => ({
                    order_item_id: Number(itemId),
                    quantity,
                  })),
              })),
            };

      const res = await fetch(`/api/orders/${order.id}/splits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "ไม่สามารถแยกบิลได้");
        return;
      }
      setOrder(data.order);
      onOrderUpdated?.(data.order);
      const firstUnpaid = (data.order as Order).splits.find(
        (s) => s.status !== "paid"
      );
      setActiveSplitId(firstUnpaid ? firstUnpaid.id : null);
      setVerifyResult(null);
    } finally {
      setCreatingSplit(false);
    }
  };

  const handleResetSplits = async () => {
    setError(null);
    const res = await fetch(`/api/orders/${order.id}/splits`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (res.ok && data.order) {
      setOrder(data.order);
      onOrderUpdated?.(data.order);
      setActiveSplitId(null);
      setBillMode("full");
    } else {
      setError(data.error || "ไม่สามารถยกเลิกแยกบิลได้");
    }
  };

  const adjustGroupItemQty = (groupIdx: number, itemId: number, maxTotal: number, delta: number) => {
    setItemGroups((prev) => {
      const usedOther = prev.reduce(
        (sum, g, idx) => (idx === groupIdx ? sum : sum + (g.qtys[itemId] || 0)),
        0
      );
      const maxForThis = Math.max(0, maxTotal - usedOther);
      return prev.map((g, idx) => {
        if (idx !== groupIdx) return g;
        const cur = g.qtys[itemId] || 0;
        const next = Math.min(maxForThis, Math.max(0, cur + delta));
        return { ...g, qtys: { ...g.qtys, [itemId]: next } };
      });
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    setSlipFile(f);
    setVerifyResult(null);
    setError(null);
    if (f) {
      const reader = new FileReader();
      reader.onload = () => setSlipPreview(String(reader.result));
      reader.readAsDataURL(f);
    } else {
      setSlipPreview(null);
    }
  };

  const handleVerifySlip = async (manualApprove = false) => {
    setVerifying(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("orderId", String(order.id));
      if (activeSplit) form.append("splitId", String(activeSplit.id));
      if (slipFile) form.append("file", slipFile);
      if (manualApprove) form.append("manualApprove", "true");

      const res = await fetch("/api/payments/verify-slip", {
        method: "POST",
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "ตรวจสลิปไม่สำเร็จ");
        return;
      }

      setVerifyResult(data.verification);
      if (data.order) {
        syncUpdatedOrder(data.order, data.fullyPaid);
      }
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setVerifying(false);
    }
  };

  const handleCashOrCard = async (method: "cash" | "card") => {
    setSubmittingCash(true);
    setError(null);
    try {
      const res = await fetch("/api/payments/cash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          splitId: activeSplit?.id ?? null,
          method,
          cashReceived:
            method === "cash" ? Number(cashReceived) : currentDueAmount,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "บันทึกการชำระเงินไม่สำเร็จ");
        return;
      }
      setVerifyResult(null);
      syncUpdatedOrder(data.order, data.fullyPaid);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้");
    } finally {
      setSubmittingCash(false);
    }
  };

  const changeAmount = Math.max(0, Number(cashReceived || 0) - currentDueAmount);

  const estimatedEarnPoints = Math.floor(
    order.total / Math.max(1, settings?.baht_per_point || 25)
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal modal-wide"
        style={{ maxWidth: 820 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2>ชำระเงินบิล {order.order_no}</h2>
            <div style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
              {order.table_code
                ? `โต๊ะ ${order.table_code} • ${order.items.length} รายการ`
                : order.order_type === "online"
                  ? `ออเดอร์ออนไลน์ • ${order.items.length} รายการ`
                  : `กลับบ้าน • ${order.items.length} รายการ`}
              {order.splits.length > 0 &&
                ` • ชำระแล้ว ฿${order.paid_amount.toFixed(2)} / ฿${order.total.toFixed(2)}`}
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="segmented" style={{ minWidth: 230 }}>
              <button
                type="button"
                id="mode-full-bill-btn"
                className={billMode === "full" ? "active" : ""}
                disabled={order.splits.some((s) => s.status === "paid")}
                onClick={() => setBillMode("full")}
              >
                จ่ายรวมทั้งบิล
              </button>
              <button
                type="button"
                id="mode-split-bill-btn"
                className={billMode === "split" ? "active" : ""}
                onClick={() => setBillMode("split")}
              >
                <Split size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                แยกบิลตามคน
              </button>
            </div>

            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClose}
              aria-label="ปิด"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body">
          {/* Member Loyalty Bar in Checkout */}
          {order.member_id ? (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
                padding: "10px 14px",
                borderRadius: 10,
                background: "var(--matcha-soft)",
                color: "var(--matcha)",
                fontSize: 13,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                <Award size={16} />
                <span>
                  สมาชิก: {order.member_name} ({order.member_phone}) • คงเหลือ{" "}
                  {order.member_points ?? 0} แต้ม
                </span>
              </div>
              <div className="mono" style={{ fontWeight: 600 }}>
                {order.points_discount > 0 &&
                  `ใช้แต้มลด -฿${order.points_discount.toFixed(2)} • `}
                รับเพิ่มเมื่อปิดบิล +{estimatedEarnPoints} แต้ม
              </div>
            </div>
          ) : (
            order.payment_status === "unpaid" &&
            order.splits.length === 0 && (
              <div
                style={{
                  padding: "10px 14px",
                  borderRadius: 10,
                  border: "1px dashed var(--border-strong)",
                  background: "#fcfaf6",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <Award size={16} color="var(--accent)" />
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    สะสมแต้มสมาชิก โรงเรือน (+{estimatedEarnPoints} แต้ม)
                  </span>
                  <div style={{ display: "flex", gap: 6, marginLeft: "auto" }}>
                    <input
                      type="tel"
                      className="input mono"
                      style={{ width: 155, padding: "5px 10px", fontSize: 13 }}
                      placeholder="เบอร์โทรสมาชิก..."
                      value={memberPhone}
                      onChange={(e) => setMemberPhone(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleLookupMember}
                    >
                      <Search size={13} />
                      ค้นหา
                    </button>
                  </div>
                </div>

                {foundMember && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                      paddingTop: 6,
                      borderTop: "1px dashed var(--border-soft)",
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <strong>{foundMember.name}</strong> ({foundMember.tier}) • มี{" "}
                      <strong className="mono">{foundMember.points}</strong> แต้ม
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span>แลกแต้ม:</span>
                      <input
                        type="number"
                        min="0"
                        max={foundMember.points}
                        className="input mono"
                        style={{ width: 76, padding: "4px 8px", fontSize: 13 }}
                        value={redeemInput}
                        onChange={(e) => setRedeemInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-matcha btn-sm"
                        disabled={linkingMember}
                        onClick={() =>
                          handleApplyMemberToOrder(
                            foundMember.id,
                            Number(redeemInput || 0)
                          )
                        }
                      >
                        ผูกบิล & ใช้สิทธิ์
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          )}

          {/* ==================== SPLIT BILL BUILDER & SELECTOR ==================== */}
          {billMode === "split" && (
            <div
              className="card"
              style={{
                padding: 14,
                background: "#fcfaf6",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              {order.splits.length === 0 ? (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      เลือกรูปแบบการแยกบิลตามคน (ยอดรวม ฿{order.total.toFixed(2)})
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button
                        type="button"
                        className={`cat-pill ${splitMethod === "equal" ? "active" : ""}`}
                        onClick={() => setSplitMethod("equal")}
                      >
                        <Users size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                        หารเท่ากันตามจำนวนคน
                      </button>
                      <button
                        type="button"
                        className={`cat-pill ${splitMethod === "items" ? "active" : ""}`}
                        onClick={() => setSplitMethod("items")}
                      >
                        แยกจ่ายตามรายการอาหาร
                      </button>
                    </div>
                  </div>

                  {splitMethod === "equal" ? (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {[2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            id={`split-equal-${n}-btn`}
                            className={`btn btn-sm ${
                              peopleCount === n ? "btn-espresso" : "btn-secondary"
                            }`}
                            onClick={() => setPeopleCount(n)}
                          >
                            {n} คน (฿{(order.total / n).toFixed(2)}/คน)
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        id="confirm-create-splits-btn"
                        className="btn btn-primary btn-sm"
                        disabled={creatingSplit}
                        onClick={handleCreateSplits}
                      >
                        สร้าง QR แยก {peopleCount} บิล
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                        เลือกจำนวนเมนูของแต่ละคน (รายการที่ยังไม่ถูกเลือกจะถูกรวมเป็นบิลส่วนที่เหลือให้อัตโนมัติ)
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                          gap: 10,
                        }}
                      >
                        {itemGroups.map((grp, gIdx) => (
                          <div
                            key={gIdx}
                            className="card"
                            style={{ padding: 10, display: "grid", gap: 6 }}
                          >
                            <input
                              className="input"
                              style={{ padding: "5px 8px", fontWeight: 600, fontSize: 13 }}
                              value={grp.label}
                              onChange={(e) =>
                                setItemGroups((prev) =>
                                  prev.map((x, i) =>
                                    i === gIdx ? { ...x, label: e.target.value } : x
                                  )
                                )
                              }
                            />
                            {order.items.map((it) => {
                              const cur = grp.qtys[it.id] || 0;
                              return (
                                <div
                                  key={it.id}
                                  style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    fontSize: 12,
                                  }}
                                >
                                  <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                                    {it.item_name} (สูงสุด {it.quantity})
                                  </span>
                                  <div className="qty-control">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        adjustGroupItemQty(gIdx, it.id, it.quantity, -1)
                                      }
                                    >
                                      <Minus size={11} />
                                    </button>
                                    <span className="mono" style={{ minWidth: 16, textAlign: "center" }}>
                                      {cur}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        adjustGroupItemQty(gIdx, it.id, it.quantity, 1)
                                      }
                                    >
                                      <Plus size={11} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            setItemGroups((prev) => [
                              ...prev,
                              { label: `คนที่ ${prev.length + 1}`, qtys: {} },
                            ])
                          }
                        >
                          <Plus size={13} /> เพิ่มคนแยกจ่าย
                        </button>
                        <button
                          type="button"
                          id="confirm-create-item-splits-btn"
                          className="btn btn-primary btn-sm"
                          disabled={creatingSplit}
                          onClick={handleCreateSplits}
                        >
                          คำนวณยอดแยกตามรายการ
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      เลือกคนที่ต้องการชำระเงิน ({order.splits.filter((s) => s.status === "paid").length}/
                      {order.splits.length} คนชำระแล้ว)
                    </div>
                    {!order.splits.some((s) => s.status === "paid") && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={handleResetSplits}
                      >
                        <RotateCcw size={13} />
                        ตั้งค่าแยกบิลใหม่
                      </button>
                    )}
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))",
                      gap: 8,
                    }}
                  >
                    {order.splits.map((sp) => {
                      const isSelected = activeSplit?.id === sp.id;
                      const isPaid = sp.status === "paid";
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          id={`split-share-card-${sp.split_no}`}
                          onClick={() => {
                            setActiveSplitId(sp.id);
                            setVerifyResult(null);
                          }}
                          style={{
                            padding: "10px 12px",
                            borderRadius: 10,
                            textAlign: "left",
                            border: isSelected
                              ? "2px solid var(--promptpay-navy)"
                              : "1px solid var(--border-soft)",
                            background: isPaid
                              ? "var(--matcha-soft)"
                              : isSelected
                                ? "#ffffff"
                                : "#f7f3ec",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              fontSize: 12.5,
                              fontWeight: 600,
                            }}
                          >
                            <span>{sp.label}</span>
                            {isPaid && <CheckCircle2 size={14} color="var(--matcha)" />}
                          </div>
                          <div
                            className="mono"
                            style={{
                              fontSize: 16,
                              fontWeight: 700,
                              marginTop: 4,
                              color: isPaid ? "var(--matcha)" : "var(--promptpay-navy)",
                            }}
                          >
                            ฿{sp.amount.toFixed(2)}
                          </div>
                          <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                            {isPaid
                              ? `ชำระแล้ว (${sp.payment_method})`
                              : sp.items.length > 0
                                ? sp.items.map((i) => `${i.quantity}x ${i.item_name}`).join(", ")
                                : "คลิกเพื่อสแกนจ่ายส่วนนี้"}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Amount Summary Banner */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
              padding: "12px 16px",
              borderRadius: 10,
              background: "var(--bg-subtle)",
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                {activeSplit
                  ? `ยอดที่ต้องชำระสำหรับ: ${activeSplit.label}`
                  : "ยอดสุทธิที่ต้องชำระ"}
              </div>
              <div
                className="mono"
                style={{ fontSize: 26, fontWeight: 700, color: "var(--accent)" }}
              >
                ฿
                {currentDueAmount.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </div>
            </div>
            {!customerMode && (
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    tab === "promptpay" ? "btn-promptpay" : "btn-secondary"
                  }`}
                  onClick={() => setTab("promptpay")}
                >
                  <QrCode size={15} />
                  พร้อมเพย์
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    tab === "cash" ? "btn-espresso" : "btn-secondary"
                  }`}
                  onClick={() => setTab("cash")}
                >
                  <Banknote size={15} />
                  เงินสด
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${
                    tab === "card" ? "btn-espresso" : "btn-secondary"
                  }`}
                  onClick={() => setTab("card")}
                >
                  <CreditCard size={15} />
                  บัตร
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="slip-result fail">
              <strong>เกิดข้อผิดพลาด:</strong> {error}
            </div>
          )}

          {activeSplit?.status === "paid" ? (
            <div className="slip-result ok" style={{ textAlign: "center", padding: 20 }}>
              <CheckCircle2 size={24} style={{ margin: "0 auto 6px" }} />
              <div style={{ fontWeight: 700, fontSize: 15 }}>
                {activeSplit.label} ชำระเงินเรียบร้อยแล้ว (฿{activeSplit.amount.toFixed(2)})
              </div>
              <div style={{ fontSize: 13 }}>
                กรุณาเลือกบิลย่อยของคนถัดไปด้านบนเพื่อรับชำระส่วนที่เหลือ
              </div>
            </div>
          ) : (
            <>
              {tab === "promptpay" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    gap: 16,
                    alignItems: "start",
                  }}
                >
                  {/* Left: Official EMVCo PromptPay QR */}
                  <div className="promptpay-box">
                    <div className="promptpay-banner">
                      <div>
                        <div className="promptpay-banner-title">THAI QR PAYMENT</div>
                        <div className="promptpay-banner-sub">
                          {activeSplit
                            ? `แยกบิล: ${activeSplit.label}`
                            : "พร้อมเพย์ • PromptPay EMVCo"}
                        </div>
                      </div>
                      <QrCode size={22} />
                    </div>
                    <div className="promptpay-content">
                      {loadingQr || !qr ? (
                        <div
                          style={{
                            width: 224,
                            height: 224,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Loader2 size={28} />
                        </div>
                      ) : (
                        <>
                          <img
                            src={qr.qrDataUrl}
                            alt="PromptPay QR Code"
                            className="promptpay-qr-img"
                          />
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 14 }}>
                              {qr.accountName}
                            </div>
                            <div
                              className="mono"
                              style={{ fontSize: 12, color: "var(--ink-muted)" }}
                            >
                              PromptPay: {qr.promptpayDisplay}
                            </div>
                            <div
                              className="mono"
                              style={{
                                fontSize: 18,
                                fontWeight: 700,
                                color: "var(--promptpay-navy)",
                                marginTop: 4,
                              }}
                            >
                              ฿
                              {currentDueAmount.toLocaleString("th-TH", {
                                minimumFractionDigits: 2,
                              })}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              navigator.clipboard?.writeText(qr.payload);
                              setCopied(true);
                              setTimeout(() => setCopied(false), 1800);
                            }}
                          >
                            <Copy size={13} />
                            {copied ? "คัดลอก Payload แล้ว" : "คัดลอก EMVCo Payload"}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Slip Upload & Shop Manual Check */}
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {customerMode
                          ? "แนบสลิปโอนเงินให้ทางร้านตรวจสอบ"
                          : "แนบสลิป (ไม่บังคับ) & ตรวจสอบยอดโอน"}
                      </div>
                      <span className="badge badge-navy">
                        <ShieldCheck size={12} />
                        ทางร้านตรวจสอบยอด
                      </span>
                    </div>

                    <label className="slip-dropzone" style={{ cursor: "pointer" }}>
                      <input
                        id="slip-file-input"
                        type="file"
                        accept="image/*"
                        onChange={handleFileChange}
                        style={{ display: "none" }}
                      />
                      {slipPreview ? (
                        <img
                          src={slipPreview}
                          alt="ตัวอย่างสลิป"
                          style={{
                            maxHeight: 150,
                            borderRadius: 8,
                            objectFit: "contain",
                          }}
                        />
                      ) : (
                        <>
                          <Upload size={24} color="var(--accent)" />
                          <div style={{ fontSize: 13, fontWeight: 500 }}>
                            คลิกเพื่อเลือกรูปสลิปโอนเงิน (.jpg / .png)
                          </div>
                          <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                            ยอดโอน ฿{currentDueAmount.toFixed(2)} • ทางร้านตรวจสอบสลิปก่อนส่งเข้าครัว
                          </div>
                        </>
                      )}
                    </label>

                    {verifyResult && (
                      <div
                        className={`slip-result ${
                          verifyResult.verified ||
                          verifyResult.status === "manual_approved"
                            ? "ok"
                            : verifyResult.status === "pending"
                              ? "pending"
                              : "fail"
                        }`}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontWeight: 600,
                          }}
                        >
                          {verifyResult.verified ||
                          verifyResult.status === "manual_approved" ? (
                            <CheckCircle2 size={16} />
                          ) : (
                            <AlertTriangle size={16} />
                          )}
                          <span>{verifyResult.message}</span>
                        </div>
                      </div>
                    )}

                    {customerMode ? (
                      <button
                        type="button"
                        id="verify-slip-btn"
                        className="btn btn-promptpay btn-lg btn-block"
                        disabled={!slipFile || verifying}
                        onClick={() => handleVerifySlip(false)}
                      >
                        {verifying ? (
                          <>
                            <Loader2 size={17} />
                            กำลังส่งสลิป...
                          </>
                        ) : (
                          <>
                            <Upload size={17} />
                            ส่งสลิปให้ทางร้านตรวจสอบ
                            {activeSplit ? ` (${activeSplit.label})` : ""}
                          </>
                        )}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          id="manual-confirm-promptpay-btn"
                          className="btn btn-promptpay btn-lg btn-block"
                          disabled={verifying}
                          onClick={() => handleVerifySlip(true)}
                        >
                          {verifying ? (
                            <>
                              <Loader2 size={17} />
                              กำลังบันทึก...
                            </>
                          ) : (
                            <>
                              <CheckCircle2 size={17} />
                              ตรวจสลิป/ยอดเข้าแล้ว — ยืนยันรับเงิน
                              {activeSplit ? ` (${activeSplit.label})` : ""}
                            </>
                          )}
                        </button>
                        {slipFile && (
                          <button
                            type="button"
                            id="verify-slip-btn"
                            className="btn btn-secondary btn-block"
                            disabled={verifying}
                            onClick={() => handleVerifySlip(false)}
                          >
                            <Upload size={15} />
                            แนบสลิปรอตรวจสอบ (ยังไม่ส่งเข้าครัว)
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {tab === "cash" && !customerMode && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <div className="field">
                    <label htmlFor="cash-received-input">
                      จำนวนเงินสดที่รับมา {activeSplit ? `(${activeSplit.label})` : ""} (บาท)
                    </label>
                    <input
                      id="cash-received-input"
                      type="number"
                      step="0.01"
                      className="input mono"
                      style={{ fontSize: 20, fontWeight: 600 }}
                      value={cashReceived}
                      onChange={(e) => setCashReceived(e.target.value)}
                    />
                  </div>

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {[Math.ceil(currentDueAmount), 100, 200, 500, 1000]
                      .filter(
                        (v, i, arr) =>
                          v >= currentDueAmount && arr.indexOf(v) === i
                      )
                      .map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          className="btn btn-secondary btn-sm mono"
                          onClick={() => setCashReceived(String(amt))}
                        >
                          ฿{amt.toLocaleString("th-TH")}
                        </button>
                      ))}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      borderRadius: 10,
                      background: "var(--matcha-soft)",
                      color: "var(--matcha)",
                      fontWeight: 600,
                    }}
                  >
                    <span>เงินทอน</span>
                    <span className="mono" style={{ fontSize: 20 }}>
                      ฿
                      {changeAmount.toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  <button
                    type="button"
                    id="confirm-cash-btn"
                    className="btn btn-matcha btn-lg btn-block"
                    disabled={
                      submittingCash ||
                      Number(cashReceived) + 0.001 < currentDueAmount
                    }
                    onClick={() => handleCashOrCard("cash")}
                  >
                    {submittingCash
                      ? "กำลังบันทึก..."
                      : activeSplit
                        ? `ยืนยันรับเงินสด (${activeSplit.label})`
                        : "ยืนยันรับเงินสด & ปิดบิล"}
                  </button>
                </div>
              )}

              {tab === "card" && !customerMode && (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  <p style={{ fontSize: 14, color: "var(--ink-secondary)" }}>
                    รูด/แตะบัตรผ่านเครื่อง EDC จำนวน{" "}
                    <strong className="mono">
                      ฿
                      {currentDueAmount.toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                      })}
                    </strong>{" "}
                    แล้วกดยืนยันด้านล่าง
                  </p>
                  <button
                    type="button"
                    className="btn btn-espresso btn-lg btn-block"
                    disabled={submittingCash}
                    onClick={() => handleCashOrCard("card")}
                  >
                    {submittingCash
                      ? "กำลังบันทึก..."
                      : "ยืนยันชำระผ่านบัตรเครดิต/เดบิต"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
