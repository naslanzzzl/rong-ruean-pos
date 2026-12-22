"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Check,
  ExternalLink,
  Layers,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShoppingCart,
  Store,
  Trash2,
  Users,
  X,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import PaymentModal from "@/components/PaymentModal";
import ReceiptModal from "@/components/ReceiptModal";
import type { DiningTable, Order, ShopSettings } from "@/lib/types";

const DEFAULT_ZONES = ["ในร้าน", "ระเบียงสวน", "เคาน์เตอร์บาร์", "ห้องส่วนตัว"];

export default function TablesPage() {
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [zoneList, setZoneList] = useState<string[]>(DEFAULT_ZONES);
  const [qrModalTable, setQrModalTable] = useState<DiningTable | null>(null);
  const [tableQrImg, setTableQrImg] = useState<string>("");
  const [tableOrderUrl, setTableOrderUrl] = useState<string>("");

  // Add Table modal state
  const [showAddTable, setShowAddTable] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newZone, setNewZone] = useState("ในร้าน");
  const [newCap, setNewCap] = useState("4");
  const [newAllowPromptPay, setNewAllowPromptPay] = useState(false);

  // Edit Table modal state
  const [editingTable, setEditingTable] = useState<DiningTable | null>(null);
  const [editName, setEditName] = useState("");
  const [editZone, setEditZone] = useState("");
  const [editCap, setEditCap] = useState("4");
  const [editAllowPromptPay, setEditAllowPromptPay] = useState(false);

  // Zone Manager modal state
  const [showZoneManager, setShowZoneManager] = useState(false);
  const [newZoneInput, setNewZoneInput] = useState("");
  const [renamingZone, setRenamingZone] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const [checkoutOrder, setCheckoutOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const loadData = useCallback(async () => {
    const [sRes, tRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/tables"),
    ]);
    const [sData, tData] = await Promise.all([sRes.json(), tRes.json()]);
    if (sData.settings) setSettings(sData.settings);
    if (tData.tables) setTables(tData.tables);
    if (Array.isArray(tData.zones) && tData.zones.length > 0) {
      setZoneList(tData.zones);
    } else if (Array.isArray(sData.settings?.table_zones) && sData.settings.table_zones.length > 0) {
      setZoneList(sData.settings.table_zones);
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = setInterval(loadData, 8000);
    return () => clearInterval(timer);
  }, [loadData]);

  // Combine ordered zoneList with any zones found on tables
  const zones = useMemo(() => {
    const orderedZones = [...zoneList];
    for (const t of tables) {
      if (t.zone && !orderedZones.includes(t.zone)) {
        orderedZones.push(t.zone);
      }
    }
    return orderedZones.map((zoneName) => {
      const zoneTables = tables.filter((t) => t.zone === zoneName);
      return [zoneName, zoneTables] as const;
    });
  }, [tables, zoneList]);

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

  const toggleTablePromptPay = async (tbl: DiningTable) => {
    const nextVal = !tbl.allow_promptpay;
    await fetch(`/api/tables/${tbl.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allow_promptpay: nextVal }),
    });
    showToast(
      nextVal
        ? `เปิดรับชำระเงินพร้อมเพย์สำหรับโต๊ะ ${tbl.code} แล้ว`
        : `ปิดพร้อมเพย์ฝั่งลูกค้าโต๊ะ ${tbl.code} (ชำระที่เคาน์เตอร์)`
    );
    await loadData();
  };

  const toggleZonePromptPay = async (zoneName: string, allow: boolean) => {
    await fetch("/api/tables/zones", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ zone: zoneName, allow_promptpay: allow }),
    });
    showToast(
      allow
        ? `เปิดรับพร้อมเพย์ทุกโต๊ะในโซน "${zoneName}" แล้ว`
        : `ปิดพร้อมเพย์ทุกโต๊ะในโซน "${zoneName}" แล้ว`
    );
    await loadData();
  };

  const openEditTable = (tbl: DiningTable) => {
    setEditingTable(tbl);
    setEditName(tbl.name);
    setEditZone(tbl.zone);
    setEditCap(String(tbl.capacity));
    setEditAllowPromptPay(Boolean(tbl.allow_promptpay));
  };

  const handleSaveEditTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTable) return;
    const res = await fetch(`/api/tables/${editingTable.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName.trim() || editingTable.name,
        zone: editZone.trim() || editingTable.zone,
        capacity: Number(editCap || 4),
        allow_promptpay: editAllowPromptPay,
      }),
    });
    if (res.ok) {
      setEditingTable(null);
      showToast(`บันทึกการแก้ไขโต๊ะ ${editingTable.code} แล้ว`);
      await loadData();
    }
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
        zone: newZone || zoneList[0] || "ในร้าน",
        capacity: Number(newCap || 4),
        allow_promptpay: newAllowPromptPay,
      }),
    });
    if (res.ok) {
      setShowAddTable(false);
      setNewCode("");
      setNewName("");
      setNewAllowPromptPay(false);
      showToast("เพิ่มโต๊ะใหม่เรียบร้อยแล้ว");
      await loadData();
    }
  };

  // Zone CRUD handlers
  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newZoneInput.trim();
    if (!clean) return;
    const res = await fetch("/api/tables/zones", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: clean }),
    });
    const data = await res.json();
    if (res.ok) {
      setNewZoneInput("");
      showToast(`เพิ่มโซน "${clean}" แล้ว`);
      await loadData();
    } else {
      showToast(data.error || "เพิ่มโซนไม่สำเร็จ");
    }
  };

  const handleRenameZone = async (oldName: string) => {
    const clean = renameDraft.trim();
    if (!clean || clean === oldName) {
      setRenamingZone(null);
      return;
    }
    const res = await fetch("/api/tables/zones", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ oldName, newName: clean }),
    });
    if (res.ok) {
      setRenamingZone(null);
      setRenameDraft("");
      showToast(`เปลี่ยนชื่อโซน "${oldName}" → "${clean}" แล้ว`);
      await loadData();
    }
  };

  const handleDeleteZone = async (zoneName: string) => {
    if (zoneList.length <= 1) {
      showToast("ต้องมีโซนอย่างน้อย 1 โซนในระบบ");
      return;
    }
    const count = tables.filter((t) => t.zone === zoneName).length;
    const fallbackZone = zoneList.find((z) => z !== zoneName) || "ในร้าน";
    const msg =
      count > 0
        ? `ยืนยันลบโซน "${zoneName}" ใช่ไหม?\nโต๊ะทั้งหมด ${count} โต๊ะในโซนนี้จะถูกย้ายไปโซน "${fallbackZone}" อัตโนมัติ`
        : `ยืนยันลบโซน "${zoneName}" ใช่ไหม?`;
    if (typeof window !== "undefined" && !window.confirm(msg)) return;

    const res = await fetch("/api/tables/zones", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: zoneName, moveToZone: fallbackZone }),
    });
    if (res.ok) {
      showToast(`ลบโซน "${zoneName}" เรียบร้อยแล้ว`);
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
          <h1>จัดการโต๊ะ โซน & QR สั่งอาหาร</h1>
          <p>
            ปรับแต่งเพิ่ม/ลบโซนโต๊ะ พิมพ์ QR ประจำโต๊ะ และเปิด-ปิดการจ่ายเงินผ่านพร้อมเพย์ได้แยกแต่ละโต๊ะ
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-secondary" onClick={loadData}>
            <RefreshCw size={15} />
            รีเฟรช
          </button>
          <button
            type="button"
            id="manage-zones-btn"
            className="btn btn-secondary"
            onClick={() => setShowZoneManager(true)}
          >
            <Layers size={15} />
            จัดการโซน ({zoneList.length})
          </button>
          <button
            type="button"
            id="add-table-btn"
            className="btn btn-primary"
            onClick={() => {
              setNewZone(zoneList[0] || "ในร้าน");
              setShowAddTable(true);
            }}
          >
            <Plus size={16} />
            เพิ่มโต๊ะใหม่
          </button>
        </div>
      </div>

      {toast && (
        <div
          className="card"
          style={{
            padding: "10px 14px",
            marginBottom: 14,
            background: "rgba(42, 107, 74, 0.1)",
            borderColor: "var(--matcha)",
            color: "var(--matcha)",
            fontSize: 13.5,
            fontWeight: 500,
          }}
        >
          {toast}
        </div>
      )}

      {zones.map(([zoneName, zoneTables]) => {
        const allEnabled =
          zoneTables.length > 0 && zoneTables.every((t) => Boolean(t.allow_promptpay));
        return (
          <section key={zoneName} className="zone-section">
            <div
              className="zone-title"
              style={{
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span>โซน {zoneName}</span>
                <span className="badge badge-sand">{zoneTables.length} โต๊ะ</span>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {zoneTables.length > 0 && (
                  <button
                    type="button"
                    className={`btn btn-sm ${allEnabled ? "btn-promptpay" : "btn-ghost"}`}
                    style={{ fontSize: 12 }}
                    onClick={() => toggleZonePromptPay(zoneName, !allEnabled)}
                    title="สลับการเปิด/ปิดพร้อมเพย์ฝั่งลูกค้าทุกโต๊ะในโซนนี้"
                  >
                    <QrCode size={13} />
                    {allEnabled ? "ปิดพร้อมเพย์ทั้งโซน" : "เปิดพร้อมเพย์ทั้งโซน"}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ fontSize: 12 }}
                  onClick={() => {
                    setShowZoneManager(true);
                    setRenamingZone(zoneName);
                    setRenameDraft(zoneName);
                  }}
                  title="แก้ไขชื่อโซน"
                >
                  <Pencil size={13} />
                </button>
                {zoneList.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ fontSize: 12, color: "var(--crimson)" }}
                    onClick={() => handleDeleteZone(zoneName)}
                    title="ลบโซนนี้"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            {zoneTables.length === 0 ? (
              <div
                className="card card-pad"
                style={{
                  textAlign: "center",
                  color: "var(--ink-muted)",
                  fontSize: 13,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}
              >
                <span>ยังไม่มีโต๊ะในโซน &quot;{zoneName}&quot;</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setNewZone(zoneName);
                    setShowAddTable(true);
                  }}
                >
                  <Plus size={14} />
                  เพิ่มโต๊ะในโซนนี้
                </button>
              </div>
            ) : (
              <div className="table-grid">
                {zoneTables.map((tbl) => {
                  const meta = statusMeta(tbl.status);
                  const ppEnabled = Boolean(tbl.allow_promptpay);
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
                          gap: 6,
                        }}
                      >
                        <div>
                          <div className="table-code mono">{tbl.code}</div>
                          <div style={{ fontSize: 13, color: "var(--ink-secondary)" }}>
                            {tbl.name} • <Users size={12} style={{ verticalAlign: "middle" }} />{" "}
                            {tbl.capacity} ที่นั่ง
                          </div>
                        </div>
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                          <span className={`badge ${meta.cls}`}>{meta.label}</span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "4px 6px" }}
                            onClick={() => openEditTable(tbl)}
                            title={`แก้ไขโต๊ะ ${tbl.code}`}
                          >
                            <Pencil size={13} />
                          </button>
                        </div>
                      </div>

                      {/* Per-table Customer PromptPay Toggle */}
                      <button
                        type="button"
                        onClick={() => toggleTablePromptPay(tbl)}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "7px 10px",
                          borderRadius: 8,
                          border: `1px solid ${
                            ppEnabled ? "rgba(17, 53, 102, 0.35)" : "var(--border-soft)"
                          }`,
                          background: ppEnabled
                            ? "rgba(17, 53, 102, 0.08)"
                            : "rgba(31, 23, 19, 0.025)",
                          cursor: "pointer",
                          width: "100%",
                          textAlign: "left",
                        }}
                        title="คลิกเพื่อเปิด/ปิดให้ลูกค้าที่โต๊ะนี้เลือกจ่ายเงินผ่านพร้อมเพย์ได้"
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 12,
                            fontWeight: 600,
                            color: ppEnabled ? "var(--navy)" : "var(--ink-secondary)",
                          }}
                        >
                          {ppEnabled ? <QrCode size={13} /> : <Store size={13} />}
                          {ppEnabled ? "จ่ายพร้อมเพย์ที่โต๊ะ: เปิด" : "จ่ายพร้อมเพย์ที่โต๊ะ: ปิด"}
                        </span>
                        <span
                          className={`badge ${ppEnabled ? "badge-navy" : "badge-sand"}`}
                          style={{ fontSize: 11 }}
                        >
                          {ppEnabled ? "ON" : "OFF"}
                        </span>
                      </button>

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
            )}
          </section>
        );
      })}

      {/* Zone Manager Modal */}
      {showZoneManager && (
        <div className="modal-backdrop" onClick={() => setShowZoneManager(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h2>จัดการโซนโต๊ะ</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowZoneManager(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ gap: 14 }}>
              <form onSubmit={handleAddZone} style={{ display: "flex", gap: 8 }}>
                <input
                  id="new-zone-name-input"
                  className="input"
                  style={{ flex: 1 }}
                  value={newZoneInput}
                  onChange={(e) => setNewZoneInput(e.target.value)}
                  placeholder="ชื่อโซนใหม่ เช่น ชั้น 2, ดาดฟ้า, โซนสวนหลังบ้าน..."
                />
                <button type="submit" className="btn btn-primary">
                  <Plus size={15} />
                  เพิ่มโซน
                </button>
              </form>

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {zoneList.map((z) => {
                  const count = tables.filter((t) => t.zone === z).length;
                  const isEditing = renamingZone === z;
                  return (
                    <div
                      key={z}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "10px 12px",
                        borderRadius: 10,
                        border: "1px solid var(--border-soft)",
                        background: "var(--bg-soft)",
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: "flex", gap: 6, flex: 1 }}>
                          <input
                            className="input"
                            style={{ flex: 1 }}
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            autoFocus
                          />
                          <button
                            type="button"
                            className="btn btn-matcha btn-sm"
                            onClick={() => handleRenameZone(z)}
                          >
                            <Check size={14} />
                            บันทึก
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setRenamingZone(null)}
                          >
                            ยกเลิก
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <strong style={{ fontSize: 14 }}>{z}</strong>
                            <span className="badge badge-sand">{count} โต๊ะ</span>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setRenamingZone(z);
                                setRenameDraft(z);
                              }}
                            >
                              <Pencil size={13} />
                              เปลี่ยนชื่อ
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={zoneList.length <= 1}
                              onClick={() => handleDeleteZone(z)}
                              title="ลบโซน"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                * หากลบโซนที่ยังมีโต๊ะอยู่ โต๊ะในโซนนั้นจะถูกย้ายไปยังโซนอื่นโดยอัตโนมัติ (ไม่สูญหาย)
              </p>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowZoneManager(false)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}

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
                    {zoneList.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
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
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg-soft)",
                  cursor: "pointer",
                  fontSize: 13.5,
                }}
              >
                <input
                  type="checkbox"
                  checked={newAllowPromptPay}
                  onChange={(e) => setNewAllowPromptPay(e.target.checked)}
                />
                <span>เปิดให้ลูกค้าที่โต๊ะนี้เลือกจ่ายเงินผ่านพร้อมเพย์ (PromptPay QR) ได้</span>
              </label>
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

      {/* Edit Table Modal */}
      {editingTable && (
        <div className="modal-backdrop" onClick={() => setEditingTable(null)}>
          <form className="modal" onSubmit={handleSaveEditTable} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>แก้ไขโต๊ะ {editingTable.code}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setEditingTable(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="edit-table-name">ชื่อเรียกโต๊ะ</label>
                <input
                  id="edit-table-name"
                  className="input"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div className="field">
                  <label htmlFor="edit-table-zone">โซน</label>
                  <select
                    id="edit-table-zone"
                    className="select"
                    value={editZone}
                    onChange={(e) => setEditZone(e.target.value)}
                  >
                    {zoneList.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="edit-table-cap">จำนวนที่นั่ง</label>
                  <input
                    id="edit-table-cap"
                    type="number"
                    min="1"
                    className="input"
                    value={editCap}
                    onChange={(e) => setEditCap(e.target.value)}
                  />
                </div>
              </div>
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid var(--border-soft)",
                  background: "var(--bg-soft)",
                  cursor: "pointer",
                  fontSize: 13.5,
                }}
              >
                <input
                  type="checkbox"
                  checked={editAllowPromptPay}
                  onChange={(e) => setEditAllowPromptPay(e.target.checked)}
                />
                <span>เปิดให้ลูกค้าที่โต๊ะนี้เลือกจ่ายเงินผ่านพร้อมเพย์ (PromptPay QR) ได้</span>
              </label>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setEditingTable(null)}
              >
                ยกเลิก
              </button>
              <button type="submit" className="btn btn-primary">
                บันทึกการแก้ไข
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
