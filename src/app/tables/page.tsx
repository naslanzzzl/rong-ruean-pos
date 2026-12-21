"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ExternalLink,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShoppingCart,
  Trash2,
  Users,
  X,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import PaymentModal from "@/components/PaymentModal";
import ReceiptModal from "@/components/ReceiptModal";
import type { DiningTable, Order, ShopSettings } from "@/lib/types";

export default function TablesPage() {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [qrModalTable, setQrModalTable] = useState<DiningTable | null>(null);
  const [tableQrImg, setTableQrImg] = useState<string>("");
  const [tableOrderUrl, setTableOrderUrl] = useState<string>("");

  const [showAddTable, setShowAddTable] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newZone, setNewZone] = useState("ในร้าน");
  const [newCap, setNewCap] = useState("4");

  const [checkoutOrder, setCheckoutOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const loadData = useCallback(async () => {
    const [sRes, tRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/tables"),
    ]);
    const [sData, tData] = await Promise.all([sRes.json(), tRes.json()]);
    if (sData.settings) setSettings(sData.settings);
    if (tData.tables) setTables(tData.tables);
  }, []);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 8000);
    return () => clearInterval(timer);
  }, [loadData]);

  const zones = useMemo(() => {
    const map = new Map<string, DiningTable[]>();
    for (const t of tables) {
      const list = map.get(t.zone) || [];
      list.push(t);
      map.set(t.zone, list);
    }
    return Array.from(map.entries());
  }, [tables]);

  const openQrModal = async (tbl: DiningTable) => {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
    const gasUrl =
      typeof window !== "undefined"
        ? window.localStorage.getItem("rr_pos_gas_webapp_url") || ""
        : "";
    const qs = new URLSearchParams({ table: tbl.code });
    if (gasUrl) qs.set("gas", gasUrl);
    const url = `${origin}${basePath}/order/?${qs.toString()}`;
    setQrModalTable(tbl);
    setTableOrderUrl(url);
    setTableQrImg("");
    const res = await fetch(`/api/tables/qr?url=${encodeURIComponent(url)}`);
    const data = await res.json();
    if (data.qrDataUrl) setTableQrImg(data.qrDataUrl);
  };

  const openTableCheckout = async (tbl: DiningTable) => {
    if (!tbl.latest_order_id) return;
    const res = await fetch(`/api/orders/${tbl.latest_order_id}`);
    const data = await res.json();
    if (data.order) setCheckoutOrder(data.order);
  };

  const updateTableStatus = async (tbl: DiningTable, status: string) => {
    await fetch(`/api/tables/${tbl.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    await loadData();
  };

  const deleteTable = async (tbl: DiningTable) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`ยืนยันลบโต๊ะ "${tbl.code} (${tbl.name})" ใช่ไหม?`)
    ) {
      return;
    }
    await fetch(`/api/tables/${tbl.id}`, { method: "DELETE" });
    await loadData();
  };

  const handleAddTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim()) return;
    const res = await fetch("/api/tables", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: newCode,
        name: newName || `โต๊ะ ${newCode.toUpperCase()}`,
        zone: newZone,
        capacity: Number(newCap || 4),
      }),
    });
    if (res.ok) {
      setShowAddTable(false);
      setNewCode("");
      setNewName("");
      await loadData();
    }
  };

  const statusMeta = (status: DiningTable["status"]) => {
    if (status === "occupied") return { label: "กำลังทาน", cls: "badge-amber" };
    if (status === "billing") return { label: "รอเช็คบิล", cls: "badge-navy" };
    return { label: "โต๊ะว่าง", cls: "badge-matcha" };
  };

  return (
    <AppShell
      shopName={settings?.shop_name}
      promptpayDisplay={settings ? `PromptPay: ${settings.promptpay_id}` : undefined}
    >
      <div className="page-header">
        <div>
          <h1>จัดการโต๊ะ & QR สั่งอาหาร</h1>
          <p>
            ตรวจสอบสถานะโต๊ะ พิมพ์ QR ประจำโต๊ะให้ลูกค้าสแกนสั่งอาหารจากโต๊ะได้ทันที (รับชำระเงินที่เคาน์เตอร์)
          </p>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={loadData}>
            <RefreshCw size={15} />
            รีเฟรช
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAddTable(true)}
          >
            <Plus size={16} />
            เพิ่มโต๊ะใหม่
          </button>
        </div>
      </div>

      {zones.map(([zoneName, zoneTables]) => (
        <section key={zoneName} className="zone-section">
          <div className="zone-title">
            <span>โซน {zoneName}</span>
            <span className="badge badge-sand">{zoneTables.length} โต๊ะ</span>
          </div>

          <div className="table-grid">
            {zoneTables.map((tbl) => {
              const meta = statusMeta(tbl.status);
              return (
                <div
                  key={tbl.id}
                  className={`card table-card status-${tbl.status}`}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                    }}
                  >
                    <div>
                      <div className="table-code mono">{tbl.code}</div>
                      <div style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                        {tbl.name} • <Users size={12} style={{ verticalAlign: "middle" }} />{" "}
                        {tbl.capacity} ที่นั่ง
                      </div>
                    </div>
                    <span className={`badge ${meta.cls}`}>{meta.label}</span>
                  </div>

                  <div
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: "rgba(31, 23, 19, 0.035)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <span style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                      ยอดค้างชำระ ({tbl.active_order_count || 0} บิล)
                    </span>
                    <span className="mono" style={{ fontWeight: 700, fontSize: 15 }}>
                      ฿
                      {Number(tbl.unpaid_total || 0).toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openQrModal(tbl)}
                    >
                      <QrCode size={14} />
                      QR สั่งอาหาร
                    </button>
                    <Link
                      href={`/?table=${tbl.code}`}
                      className="btn btn-secondary btn-sm"
                    >
                      <ShoppingCart size={14} />
                      สั่งที่ POS
                    </Link>
                  </div>

                  <div style={{ display: "flex", gap: 8 }}>
                    {tbl.latest_order_id ? (
                      <button
                        type="button"
                        className="btn btn-promptpay btn-sm btn-block"
                        onClick={() => openTableCheckout(tbl)}
                      >
                        เช็คบิลพร้อมเพย์
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-block"
                          onClick={() =>
                            updateTableStatus(
                              tbl,
                              tbl.status === "available" ? "occupied" : "available"
                            )
                          }
                        >
                          {tbl.status === "available" ? "เปิดโต๊ะรับลูกค้า" : "เคลียร์โต๊ะว่าง"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => deleteTable(tbl)}
                          aria-label={`ลบโต๊ะ ${tbl.code}`}
                          title="ลบโต๊ะนี้"
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      {/* Printable Table QR Modal */}
      {qrModalTable && (
        <div className="modal-backdrop" onClick={() => setQrModalTable(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>QR Code สั่งอาหาร — {qrModalTable.name}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setQrModalTable(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ alignItems: "center", textAlign: "center" }}>
              <div
                className="printable-area"
                style={{
                  border: "1px solid var(--border-soft)",
                  borderRadius: 16,
                  padding: "24px 28px",
                  background: "#fff",
                  maxWidth: 340,
                  width: "100%",
                }}
              >
                {settings?.logo_url && (
                  <img
                    src={settings.logo_url}
                    alt={settings.shop_name || "โลโก้ร้าน"}
                    style={{
                      width: 54,
                      height: 54,
                      objectFit: "contain",
                      borderRadius: 12,
                      margin: "0 auto 8px",
                    }}
                  />
                )}
                <div style={{ fontWeight: 700, fontSize: 18 }}>
                  {settings?.shop_name || "โรงเรือน"}
                </div>
                {settings?.shop_subtitle && (
                  <div style={{ fontSize: 11.5, color: "var(--ink-muted)", marginBottom: 4 }}>
                    {settings.shop_subtitle}
                  </div>
                )}
                <div style={{ fontSize: 13, color: "var(--ink-secondary)", marginBottom: 14 }}>
                  สแกนเพื่อสั่งอาหารและเครื่องดื่มจากโต๊ะ
                </div>
                <div
                  className="mono"
                  style={{
                    display: "inline-block",
                    padding: "4px 14px",
                    borderRadius: 999,
                    background: "var(--bg-espresso)",
                    color: "#fff",
                    fontWeight: 700,
                    fontSize: 16,
                    marginBottom: 14,
                  }}
                >
                  {qrModalTable.code} • {qrModalTable.name}
                </div>
                <div>
                  {tableQrImg ? (
                    <img
                      src={tableQrImg}
                      alt={`QR ${qrModalTable.code}`}
                      style={{ width: 220, height: 220, margin: "0 auto" }}
                    />
                  ) : (
                    <div style={{ padding: 60, color: "var(--ink-muted)" }}>
                      กำลังสร้าง QR...
                    </div>
                  )}
                </div>
                {settings?.social_contact && (
                  <div style={{ fontSize: 11.5, color: "var(--ink-secondary)", marginTop: 8 }}>
                    {settings.social_contact}
                  </div>
                )}
                <div
                  className="mono"
                  style={{
                    fontSize: 10.5,
                    color: "var(--ink-muted)",
                    marginTop: 8,
                    wordBreak: "break-all",
                  }}
                >
                  {tableOrderUrl}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <Link
                href={`/order?table=${encodeURIComponent(qrModalTable.code)}`}
                target="_blank"
                className="btn btn-secondary"
              >
                <ExternalLink size={15} />
                เปิดหน้าลูกค้าทดสอบ
              </Link>
              <button
                type="button"
                className="btn btn-espresso"
                onClick={() => window.print()}
              >
                <Printer size={15} />
                พิมพ์ป้าย QR โต๊ะ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Table Modal */}
      {showAddTable && (
        <div className="modal-backdrop" onClick={() => setShowAddTable(false)}>
          <form className="modal" onSubmit={handleAddTable} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>เพิ่มโต๊ะใหม่</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowAddTable(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="new-table-code">รหัสโต๊ะ (เช่น T07, VIP1)</label>
                <input
                  id="new-table-code"
                  required
                  className="input mono"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder="T07"
                />
              </div>
              <div className="field">
                <label htmlFor="new-table-name">ชื่อเรียกโต๊ะ</label>
                <input
                  id="new-table-name"
                  className="input"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="โต๊ะ 7"
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label htmlFor="new-table-zone">โซน</label>
                  <select
                    id="new-table-zone"
                    className="select"
                    value={newZone}
                    onChange={(e) => setNewZone(e.target.value)}
                  >
                    <option value="ในร้าน">ในร้าน</option>
                    <option value="ระเบียงสวน">ระเบียงสวน</option>
                    <option value="เคาน์เตอร์บาร์">เคาน์เตอร์บาร์</option>
                    <option value="ห้องส่วนตัว">ห้องส่วนตัว</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="new-table-cap">จำนวนที่นั่ง</label>
                  <input
                    id="new-table-cap"
                    type="number"
                    min="1"
                    className="input"
                    value={newCap}
                    onChange={(e) => setNewCap(e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowAddTable(false)}
              >
                ยกเลิก
              </button>
              <button type="submit" className="btn btn-primary">
                บันทึกโต๊ะใหม่
              </button>
            </div>
          </form>
        </div>
      )}

      {checkoutOrder && (
        <PaymentModal
          order={checkoutOrder}
          settings={settings}
          onClose={() => setCheckoutOrder(null)}
          onPaid={async (paid) => {
            setCheckoutOrder(null);
            setReceiptOrder(paid);
            await loadData();
          }}
        />
      )}

      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={settings}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </AppShell>
  );
}
