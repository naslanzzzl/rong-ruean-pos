"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Coffee,
  Flame,
  History,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import EditOrderModal from "@/components/EditOrderModal";
import type { Order, ShopSettings } from "@/lib/types";

export default function KdsPage() {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [viewMode, setViewMode] = useState<"active" | "history">("active");
  const [stationFilter, setStationFilter] = useState<"all" | "bar" | "kitchen">("all");
  const [historySearch, setHistorySearch] = useState("");
  const [lastUpdated, setLastUpdated] = useState<string>("");
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const loadKds = useCallback(async () => {
    const [sRes, oRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/orders"),
    ]);
    const [sData, oData] = await Promise.all([sRes.json(), oRes.json()]);
    if (sData.settings) setSettings(sData.settings);
    if (oData.orders) setOrders(oData.orders);
    setLastUpdated(
      new Date().toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    );
  }, []);

  useEffect(() => {
    loadKds();
    const timer = setInterval(loadKds, 5000);
    return () => clearInterval(timer);
  }, [loadKds]);

  const filterByStation = useCallback(
    (list: Order[]) => {
      if (stationFilter === "all") return list;
      return list
        .map((ord) => ({
          ...ord,
          items: ord.items.filter((it) => it.station === stationFilter),
        }))
        .filter((ord) => ord.items.length > 0);
    },
    [stationFilter]
  );

  const visibleOrders = useMemo(() => {
    const requirePrepay = (settings?.online_require_prepay ?? 1) === 1;
    const active = orders.filter((ord) => {
      if (!["pending", "preparing", "ready"].includes(ord.status)) return false;
      if (ord.payment_status === "pending_verification") return false;
      if (requirePrepay && ord.order_type === "online" && ord.payment_status !== "paid") {
        return false;
      }
      return true;
    });
    return filterByStation(active).sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
  }, [orders, filterByStation, settings?.online_require_prepay]);

  const historyOrders = useMemo(() => {
    const past = orders.filter((ord) =>
      ["served", "completed", "cancelled"].includes(ord.status)
    );
    const byStation =
      stationFilter === "all"
        ? past
        : past.filter(
            (ord) =>
              ord.items.length === 0 ||
              ord.items.some((it) => it.station === stationFilter)
          );
    const q = historySearch.trim().toLowerCase();
    if (!q) return byStation;
    return byStation.filter(
      (ord) =>
        ord.order_no.toLowerCase().includes(q) ||
        (ord.table_code || "").toLowerCase().includes(q) ||
        (ord.customer_name || "").toLowerCase().includes(q) ||
        ord.items.some((it) => it.item_name.toLowerCase().includes(q))
    );
  }, [orders, stationFilter, historySearch]);

  const updateOrderStatus = async (orderId: number, status: string) => {
    await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        station: stationFilter === "all" ? undefined : stationFilter,
      }),
    });
    await loadKds();
  };

  const toggleItemReady = async (orderId: number, itemId: number, current: string) => {
    const next = current === "ready" ? "preparing" : "ready";
    await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id: itemId, item_status: next }),
    });
    await loadKds();
  };

  const removeItemFromKds = async (ord: Order, itemId: number, itemName: string) => {
    const fullOrder = orders.find((o) => o.id === ord.id) || ord;
    const remaining = fullOrder.items.filter((i) => i.id !== itemId);
    const msg =
      remaining.length === 0
        ? `ลบ "${itemName}" ซึ่งเป็นรายการสุดท้าย ระบบจะเคลียร์/ยกเลิกบิล ${ord.order_no} ออกจากจอครัว ยืนยันไหม?`
        : `ยืนยันลบรายการ "${itemName}" ออกจากบิล ${ord.order_no} ใช่ไหม?`;
    if (typeof window !== "undefined" && !window.confirm(msg)) return;
    await fetch(`/api/orders/${ord.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        replace_items: remaining,
        allow_paid_edit: true,
      }),
    });
    await loadKds();
  };

  const removeTicketFromKds = async (ord: Order) => {
    const msg =
      ord.payment_status === "paid"
        ? `ยืนยันเคลียร์บิล ${ord.order_no} ออกจากจอครัวใช่ไหม?`
        : `ยืนยันลบ/ยกเลิกบิล ${ord.order_no} ออกจากจอครัวใช่ไหม?`;
    if (typeof window !== "undefined" && !window.confirm(msg)) return;
    await fetch(`/api/orders/${ord.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        ord.payment_status === "paid"
          ? { status: "served" }
          : { replace_items: [], note: ord.note || "ยกเลิกจากจอครัว", allow_paid_edit: true }
      ),
    });
    await loadKds();
  };

  const clearAllKds = async () => {
    if (visibleOrders.length === 0) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `ยืนยันล้าง/เคลียร์ออเดอร์ทั้งหมดบนหน้าจอครัว (${visibleOrders.length} บิล) ใช่ไหม?`
      )
    ) {
      return;
    }
    await Promise.all(
      visibleOrders.map((ord) =>
        fetch(`/api/orders/${ord.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            ord.payment_status === "paid"
              ? { status: "served" }
              : {
                  replace_items: [],
                  note: ord.note || "ล้างรายการจากจอครัว",
                  allow_paid_edit: true,
                }
          ),
        })
      )
    );
    await loadKds();
  };

  const counts = useMemo(() => {
    const pending = visibleOrders.filter((o) => o.status === "pending").length;
    const preparing = visibleOrders.filter((o) => o.status === "preparing").length;
    const ready = visibleOrders.filter((o) => o.status === "ready").length;
    return { pending, preparing, ready };
  }, [visibleOrders]);

  return (
    <AppShell
      shopName={settings?.shop_name}
      shopSubtitle={settings?.shop_subtitle}
      logoUrl={settings?.logo_url}
      promptpayDisplay={settings ? `PromptPay: ${settings.promptpay_id}` : undefined}
    >
      <div className="page-header">
        <div>
          <h1>หน้าจอครัว & บาร์น้ำ (KDS)</h1>
          <p>
            ติดตามคิวออเดอร์แบบเรียลไทม์ ปรับแต่งหรือลบรายการที่วัตถุดิบหมด และเช็กประวัติออเดอร์ย้อนหลังได้ทันที
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <div className="category-pills">
            <button
              type="button"
              id="kds-tab-active"
              className={`cat-pill ${viewMode === "active" ? "active" : ""}`}
              onClick={() => setViewMode("active")}
            >
              <Flame size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
              คิวกำลังทำ ({visibleOrders.length})
            </button>
            <button
              type="button"
              id="kds-tab-history"
              className={`cat-pill ${viewMode === "history" ? "active" : ""}`}
              onClick={() => setViewMode("history")}
            >
              <History size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
              ประวัติออเดอร์ครัว ({historyOrders.length})
            </button>
          </div>

          <div className="category-pills">
            <button
              type="button"
              className={`cat-pill ${stationFilter === "all" ? "active" : ""}`}
              onClick={() => setStationFilter("all")}
            >
              ทุกสเตชั่น
            </button>
            <button
              type="button"
              className={`cat-pill ${stationFilter === "bar" ? "active" : ""}`}
              onClick={() => setStationFilter("bar")}
            >
              <Coffee size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
              บาร์น้ำ
            </button>
            <button
              type="button"
              className={`cat-pill ${stationFilter === "kitchen" ? "active" : ""}`}
              onClick={() => setStationFilter("kitchen")}
            >
              <ChefHat size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
              ครัวอาหาร
            </button>
          </div>

          <button type="button" className="btn btn-secondary btn-sm" onClick={loadKds}>
            <RefreshCw size={14} />
            {lastUpdated || "รีเฟรช"}
          </button>

          {viewMode === "active" && visibleOrders.length > 0 && (
            <button
              type="button"
              id="clear-all-kds-btn"
              className="btn btn-danger btn-sm"
              onClick={clearAllKds}
              title="เคลียร์/ล้างออเดอร์ที่แสดงอยู่ทั้งหมดออกจากจอครัว"
            >
              <Trash2 size={14} />
              ล้างจอครัว ({visibleOrders.length})
            </button>
          )}
        </div>
      </div>

      {viewMode === "active" ? (
        <>
          {/* Status Summary Bar */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}>
            <span className="badge badge-amber">รอรับออเดอร์: {counts.pending}</span>
            <span className="badge badge-crimson">กำลังทำ: {counts.preparing}</span>
            <span className="badge badge-matcha">พร้อมเสิร์ฟ: {counts.ready}</span>
          </div>

          {visibleOrders.length === 0 ? (
            <div
              className="card card-pad"
              style={{ textAlign: "center", padding: "56px 20px", color: "var(--ink-muted)" }}
            >
              <CheckCircle2 size={36} style={{ marginBottom: 10, color: "var(--matcha)" }} />
              <div style={{ fontSize: 16, fontWeight: 600, color: "var(--ink-primary)" }}>
                ไม่มีคิวออเดอร์ค้างในสเตชั่นนี้
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>
                เมื่อมีออเดอร์ใหม่จากหน้า POS หรือลูกค้าสแกน QR ที่โต๊ะ คิวจะแสดงขึ้นที่นี่ทันที
              </div>
            </div>
          ) : (
            <div className="kds-grid">
              {visibleOrders.map((ord) => (
                <article key={ord.id} className="card kds-card">
                  <div className={`kds-head ${ord.status}`}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 16 }}>
                          {ord.table_code ? `โต๊ะ ${ord.table_code}` : "สั่งกลับบ้าน"}
                        </span>
                        <span
                          className={`badge ${
                            ord.payment_status === "paid" ? "badge-matcha" : "badge-sand"
                          }`}
                        >
                          {ord.payment_status === "paid" ? "ชำระแล้ว" : "ยังไม่ชำระ"}
                        </span>
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: 11.5, color: "var(--ink-secondary)", marginTop: 2 }}
                      >
                        {ord.order_no} • {ord.customer_name}
                      </div>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <span
                        className={`badge ${
                          ord.status === "ready"
                            ? "badge-matcha"
                            : ord.status === "preparing"
                              ? "badge-crimson"
                              : "badge-amber"
                        }`}
                      >
                        {ord.status === "pending"
                          ? "ออเดอร์ใหม่"
                          : ord.status === "preparing"
                            ? "กำลังทำ"
                            : "พร้อมเสิร์ฟ"}
                      </span>
                      <div style={{ fontSize: 11, color: "var(--ink-secondary)", marginTop: 3 }}>
                        <Clock size={11} style={{ verticalAlign: "middle" }} />{" "}
                        {ord.created_at.slice(11, 16)}
                      </div>
                    </div>
                  </div>

                  <div className="kds-items">
                    {ord.items.map((it) => (
                      <div
                        key={it.id}
                        className={`kds-item-row ${it.status === "ready" ? "ready" : ""}`}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>
                            <span className="mono" style={{ color: "var(--accent)", marginRight: 6 }}>
                              {it.quantity}x
                            </span>
                            {it.item_name}
                          </div>
                          {it.options_summary && (
                            <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                              {it.options_summary}
                            </div>
                          )}
                          {it.note && (
                            <div style={{ fontSize: 12, color: "var(--crimson)", fontWeight: 500 }}>
                              * {it.note}
                            </div>
                          )}
                          <span
                            className="badge badge-sand"
                            style={{ fontSize: 10, marginTop: 4 }}
                          >
                            {it.station === "kitchen" ? "ครัว" : "บาร์น้ำ"}
                          </span>
                        </div>

                        <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "5px 7px" }}
                            onClick={() =>
                              setEditingOrder(orders.find((o) => o.id === ord.id) || ord)
                            }
                            title="ปรับแต่งรายการนี้ (เช่น เปลี่ยนตัวเลือก / หมายเหตุ)"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            style={{ padding: "5px 7px" }}
                            onClick={() => removeItemFromKds(ord, it.id, it.item_name)}
                            title="ลบรายการนี้ออกจากบิล (เช่น วัตถุดิบหมด)"
                          >
                            <Trash2 size={13} />
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              it.status === "ready" ? "btn-matcha" : "btn-secondary"
                            }`}
                            onClick={() => toggleItemReady(ord.id, it.id, it.status)}
                            title="ทำเครื่องหมายรายการนี้เสร็จแล้ว"
                          >
                            <Check size={14} />
                          </button>
                        </div>
                      </div>
                    ))}

                    {ord.note && (
                      <div
                        style={{
                          fontSize: 12,
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "var(--amber-soft)",
                          color: "#7c4904",
                        }}
                      >
                        หมายเหตุบิล: {ord.note}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      padding: "12px 15px",
                      borderTop: "1px solid var(--border-soft)",
                      display: "flex",
                      gap: 8,
                    }}
                  >
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => removeTicketFromKds(ord)}
                      title="ลบ/เคลียร์ออเดอร์นี้ออกจากจอครัว"
                      style={{ flexShrink: 0 }}
                    >
                      <Trash2 size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setEditingOrder(orders.find((o) => o.id === ord.id) || ord)
                      }
                      title="แก้ไขรายการ / สลับตัวเลือก / ลบเมนูที่วัตถุดิบหมด"
                      style={{ flexShrink: 0 }}
                    >
                      <Pencil size={14} />
                      แก้ไขบิล
                    </button>
                    {ord.status === "pending" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        onClick={() => updateOrderStatus(ord.id, "preparing")}
                      >
                        <Flame size={15} />
                        รับออเดอร์ & เริ่มทำ
                      </button>
                    )}
                    {ord.status === "preparing" && (
                      <button
                        type="button"
                        className="btn btn-matcha btn-block"
                        onClick={() => updateOrderStatus(ord.id, "ready")}
                      >
                        <CheckCircle2 size={15} />
                        ทำเสร็จพร้อมเสิร์ฟ
                      </button>
                    )}
                    {ord.status === "ready" && (
                      <button
                        type="button"
                        className="btn btn-espresso btn-block"
                        onClick={() => updateOrderStatus(ord.id, "served")}
                      >
                        <Check size={15} />
                        เสิร์ฟลูกค้าเรียบร้อย
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        /* ==================== KITCHEN ORDER HISTORY VIEW ==================== */
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div
            className="card card-pad"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div>
              <h2 style={{ fontSize: 15.5, fontWeight: 600 }}>
                ประวัติออเดอร์ที่เสิร์ฟแล้ว / ยกเลิก ({historyOrders.length} บิล)
              </h2>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                ตรวจสอบย้อนหลังได้ว่าแต่ละโต๊ะสั่งอะไรบ้าง หรือเรียกคืนบิลกลับเข้าคิวทำหากกดเสิร์ฟพลาด
              </div>
            </div>
            <div className="search-box" style={{ maxWidth: 280 }}>
              <Search size={15} />
              <input
                type="search"
                className="input"
                placeholder="ค้นหาเลขบิล, โต๊ะ, ชื่อเมนู..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
          </div>

          {historyOrders.length === 0 ? (
            <div
              className="card card-pad"
              style={{ textAlign: "center", padding: "48px 20px", color: "var(--ink-muted)" }}
            >
              ยังไม่มีประวัติออเดอร์ที่เสร็จสิ้นหรือยกเลิก
            </div>
          ) : (
            <div className="kds-grid">
              {historyOrders.map((ord) => (
                <article key={ord.id} className="card kds-card" style={{ opacity: ord.status === "cancelled" ? 0.78 : 1 }}>
                  <div
                    className="kds-head"
                    style={{
                      background:
                        ord.status === "cancelled" ? "var(--crimson-soft)" : "#f6f3ee",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 15 }}>
                          {ord.table_code ? `โต๊ะ ${ord.table_code}` : "สั่งกลับบ้าน"}
                        </span>
                        <span
                          className={`badge ${
                            ord.payment_status === "paid" ? "badge-matcha" : "badge-sand"
                          }`}
                        >
                          {ord.payment_status === "paid" ? "ชำระแล้ว" : "ยังไม่ชำระ"}
                        </span>
                      </div>
                      <div
                        className="mono"
                        style={{ fontSize: 11.5, color: "var(--ink-secondary)", marginTop: 2 }}
                      >
                        {ord.order_no} • {ord.created_at}
                      </div>
                    </div>

                    <span
                      className={`badge ${
                        ord.status === "cancelled" ? "badge-crimson" : "badge-matcha"
                      }`}
                    >
                      {ord.status === "cancelled" ? "ยกเลิกแล้ว" : "เสิร์ฟแล้ว"}
                    </span>
                  </div>

                  <div className="kds-items">
                    {ord.items.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                        ไม่มีรายการในบิล (ถูกยกเลิก/ลบออกทั้งหมด)
                      </div>
                    ) : (
                      ord.items.map((it) => (
                        <div key={it.id} className="kds-item-row">
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                              <span className="mono" style={{ color: "var(--accent)", marginRight: 6 }}>
                                {it.quantity}x
                              </span>
                              {it.item_name}
                            </div>
                            {it.options_summary && (
                              <div style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}>
                                {it.options_summary}
                              </div>
                            )}
                            {it.note && (
                              <div style={{ fontSize: 11.5, color: "var(--crimson)" }}>
                                * {it.note}
                              </div>
                            )}
                          </div>
                          <span className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                            ฿{it.item_total.toLocaleString("th-TH")}
                          </span>
                        </div>
                      ))
                    )}

                    {ord.note && (
                      <div
                        style={{
                          fontSize: 12,
                          padding: "6px 9px",
                          borderRadius: 8,
                          background: "var(--amber-soft)",
                          color: "#7c4904",
                        }}
                      >
                        หมายเหตุบิล: {ord.note}
                      </div>
                    )}
                  </div>

                  <div
                    style={{
                      padding: "10px 15px",
                      borderTop: "1px solid var(--border-soft)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                      รวม ฿{ord.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}
                    </span>
                    {ord.status !== "cancelled" && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => updateOrderStatus(ord.id, "preparing")}
                        title="ดึงบิลนี้กลับเข้าคิวกำลังทำ"
                      >
                        <RotateCcw size={13} />
                        เรียกคืนเข้าคิวทำ
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          settings={settings}
          onClose={() => setEditingOrder(null)}
          onSaved={async () => {
            setEditingOrder(null);
            await loadKds();
          }}
        />
      )}
    </AppShell>
  );
}
