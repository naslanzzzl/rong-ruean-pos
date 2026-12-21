"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Minus,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type {
  MenuItem,
  OptionChoice,
  OptionGroup,
  Order,
  OrderItem,
  SelectedOption,
  ShopSettings,
} from "@/lib/types";

interface EditOrderModalProps {
  order: Order;
  settings: ShopSettings | null;
  menuItems?: MenuItem[];
  onClose: () => void;
  onSaved: (updatedOrder: Order) => Promise<void> | void;
}

interface EditableItem {
  id?: number;
  menu_item_id: number | null;
  item_name: string;
  station: "bar" | "kitchen";
  quantity: number;
  unit_price: number;
  options: SelectedOption[];
  options_summary: string;
  status: OrderItem["status"];
  note: string;
}

export default function EditOrderModal({
  order,
  settings,
  menuItems: providedMenuItems,
  onClose,
  onSaved,
}: EditOrderModalProps) {
  const [items, setItems] = useState<EditableItem[]>(() =>
    order.items.map((it) => ({
      id: it.id,
      menu_item_id: it.menu_item_id,
      item_name: it.item_name,
      station: it.station,
      quantity: it.quantity,
      unit_price: it.unit_price,
      options: it.options || [],
      options_summary: it.options_summary || "",
      status: it.status,
      note: it.note || "",
    }))
  );
  const [orderNote, setOrderNote] = useState(order.note || "");
  const [catalog, setCatalog] = useState<MenuItem[]>(providedMenuItems || []);
  const [selectedAddMenuId, setSelectedAddMenuId] = useState<string>("");
  const [addItemNote, setAddItemNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (providedMenuItems && providedMenuItems.length > 0) {
      setCatalog(providedMenuItems);
      setSelectedAddMenuId((prev) => prev || String(providedMenuItems[0].id));
      return;
    }
    let mounted = true;
    fetch("/api/menu?all=1")
      .then((r) => r.json())
      .then((d) => {
        if (mounted && Array.isArray(d.items)) {
          setCatalog(d.items);
          if (d.items.length > 0) {
            setSelectedAddMenuId(String(d.items[0].id));
          }
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [providedMenuItems]);

  const findMenuForItem = (it: EditableItem): MenuItem | undefined => {
    if (it.menu_item_id) {
      const byId = catalog.find((m) => m.id === it.menu_item_id);
      if (byId) return byId;
    }
    return catalog.find((m) => m.name === it.item_name);
  };

  const totals = useMemo(() => {
    const subtotal = items.reduce(
      (sum, it) => sum + Number(it.unit_price || 0) * Math.max(1, it.quantity),
      0
    );
    const afterDisc = Math.max(
      0,
      subtotal - (order.discount || 0) - (order.points_discount || 0)
    );
    const scRate =
      order.order_type === "dine_in"
        ? Number(settings?.service_charge_rate || 0)
        : 0;
    const serviceCharge = Number(((afterDisc * scRate) / 100).toFixed(2));
    const vatRate = Number(settings?.vat_rate || 0);
    const vat = Number(
      (((afterDisc + serviceCharge) * vatRate) / 100).toFixed(2)
    );
    const total = Number((afterDisc + serviceCharge + vat).toFixed(2));
    return { subtotal, serviceCharge, vat, total };
  }, [items, order.discount, order.points_discount, order.order_type, settings]);

  const updateItem = (idx: number, patch: Partial<EditableItem>) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, ...patch } : it))
    );
  };

  const toggleItemOption = (
    idx: number,
    menu: MenuItem,
    group: OptionGroup,
    choice: OptionChoice
  ) => {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        const currentOpts = it.options || [];
        let nextOpts: SelectedOption[];

        if (group.multi) {
          const exists = currentOpts.some(
            (o) =>
              o.groupName === group.name && o.choiceLabel === choice.label
          );
          if (exists) {
            nextOpts = currentOpts.filter(
              (o) =>
                !(o.groupName === group.name && o.choiceLabel === choice.label)
            );
          } else {
            nextOpts = [
              ...currentOpts,
              {
                groupName: group.name,
                choiceLabel: choice.label,
                priceDelta: choice.priceDelta,
              },
            ];
          }
        } else {
          // Single-select group: replace any choice from this group
          const others = currentOpts.filter((o) => o.groupName !== group.name);
          nextOpts = [
            ...others,
            {
              groupName: group.name,
              choiceLabel: choice.label,
              priceDelta: choice.priceDelta,
            },
          ];
        }

        const nextDelta = nextOpts.reduce((s, o) => s + Number(o.priceDelta || 0), 0);
        const nextUnitPrice = Number((menu.price + nextDelta).toFixed(2));
        const nextSummary = nextOpts.map((o) => o.choiceLabel).join(", ");

        return {
          ...it,
          options: nextOpts,
          options_summary: nextSummary,
          unit_price: nextUnitPrice,
        };
      })
    );
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleAddReplacementMenu = () => {
    const found = catalog.find((m) => String(m.id) === selectedAddMenuId);
    if (!found) return;
    const defaultOpts: SelectedOption[] = [];
    for (const g of found.option_groups || []) {
      if (g.required && g.choices.length > 0) {
        defaultOpts.push({
          groupName: g.name,
          choiceLabel: g.choices[0].label,
          priceDelta: g.choices[0].priceDelta,
        });
      }
    }
    const delta = defaultOpts.reduce((s, o) => s + o.priceDelta, 0);
    setItems((prev) => [
      ...prev,
      {
        menu_item_id: found.id,
        item_name: found.name,
        station: found.station,
        quantity: 1,
        unit_price: found.price + delta,
        options: defaultOpts,
        options_summary: defaultOpts.map((o) => o.choiceLabel).join(", "),
        status: "pending",
        note: addItemNote.trim(),
      },
    ]);
    setAddItemNote("");
  };

  const handleSave = async () => {
    if (items.length === 0) {
      if (
        typeof window !== "undefined" &&
        !window.confirm(
          `ลบรายการทั้งหมดในบิล ${order.order_no} แล้ว ระบบจะยกเลิกบิลนี้ ยืนยันหรือไม่?`
        )
      ) {
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replace_items: items,
          note: orderNote,
          allow_paid_edit: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "บันทึกการแก้ไขบิลไม่สำเร็จ");
        return;
      }
      await onSaved(data.order);
    } catch {
      setError("ไม่สามารถเชื่อมต่อเพื่อบันทึกการแก้ไขบิลได้");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelOrder = async () => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `ยืนยันยกเลิกบิล ${order.order_no} ทั้งหมดใช่ไหม? (เช่น วัตถุดิบหมดและลูกค้าขอยกเลิก)`
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replace_items: [],
          note: orderNote || "ยกเลิกบิล (วัตถุดิบหมด)",
          allow_paid_edit: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "ยกเลิกบิลไม่สำเร็จ");
        return;
      }
      await onSaved(data.order);
    } catch {
      setError("ยกเลิกบิลไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        style={{ maxWidth: 660 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2>
              แก้ไขบิลก่อนจ่ายเงิน •{" "}
              <span className="mono">{order.order_no}</span>
            </h2>
            <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
              {order.table_code ? `โต๊ะ ${order.table_code}` : "สั่งกลับบ้าน"} •
              สลับตัวเลือกเมนู (เช่น นมโอ๊ต → นมสด) ลบเมนูที่วัตถุดิบหมด หรือเพิ่มเมนูทดแทนได้ทันที
            </div>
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

        <div className="modal-body" style={{ gap: 14 }}>
          {error && <div className="slip-result fail">{error}</div>}

          {/* Current items in the sent order */}
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ fontWeight: 600, fontSize: 13.5 }}>
              รายการในบิล ({items.length} รายการ)
            </div>
            {items.length === 0 ? (
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  background: "var(--crimson-soft)",
                  color: "var(--crimson)",
                  fontSize: 13,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <AlertTriangle size={16} />
                <span>
                  ไม่มีรายการเหลือในบิล — หากกดบันทึก ระบบจะทำการยกเลิกบิลนี้ หรือเพิ่มเมนูทดแทนด้านล่างได้
                </span>
              </div>
            ) : (
              items.map((it, idx) => {
                const matchedMenu = findMenuForItem(it);
                const optionGroups = matchedMenu?.option_groups || [];

                return (
                  <div
                    key={`${it.id || "new"}-${idx}`}
                    style={{
                      border: "1px solid var(--border-soft)",
                      borderRadius: 10,
                      padding: 11,
                      background: "#ffffff",
                      display: "grid",
                      gap: 9,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>
                          {it.item_name}
                        </div>
                        {it.options_summary && (
                          <div style={{ fontSize: 11.5, color: "var(--accent)", fontWeight: 500 }}>
                            ตัวเลือกปัจจุบัน: {it.options_summary}
                          </div>
                        )}
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div className="qty-control">
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(idx, {
                                quantity: Math.max(1, it.quantity - 1),
                              })
                            }
                            aria-label="ลดจำนวน"
                          >
                            <Minus size={12} />
                          </button>
                          <span
                            className="mono"
                            style={{ minWidth: 20, textAlign: "center" }}
                          >
                            {it.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateItem(idx, { quantity: it.quantity + 1 })
                            }
                            aria-label="เพิ่มจำนวน"
                          >
                            <Plus size={12} />
                          </button>
                        </div>

                        <input
                          type="number"
                          min="0"
                          step="1"
                          className="input mono"
                          style={{ width: 78, padding: "4px 7px", fontSize: 12.5 }}
                          value={it.unit_price}
                          onChange={(e) =>
                            updateItem(idx, {
                              unit_price: Math.max(0, Number(e.target.value)),
                            })
                          }
                          title="ราคาต่อหน่วย (บาท)"
                        />

                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => removeItem(idx)}
                          title="ลบรายการนี้ (เช่น วัตถุดิบหมด)"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {/* Interactive Option Pills for swapping choices (e.g. นมโอ๊ต -> นมสดปกติ) */}
                    {matchedMenu && optionGroups.length > 0 && (
                      <div
                        style={{
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "#faf6f0",
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 11.5,
                            fontWeight: 600,
                            color: "var(--ink-secondary)",
                            display: "flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <SlidersHorizontal size={12} />
                          ปรับแต่งตัวเลือกเมนู (ราคาต่อหน่วยคำนวณใหม่อัตโนมัติ)
                        </div>
                        {optionGroups.map((group) => (
                          <div key={group.id} style={{ display: "grid", gap: 4 }}>
                            <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                              {group.name} {group.multi ? "(เลือกได้หลายข้อ)" : ""}
                            </div>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                              {group.choices.map((ch) => {
                                const active = (it.options || []).some(
                                  (o) =>
                                    o.groupName === group.name &&
                                    o.choiceLabel === ch.label
                                );
                                return (
                                  <button
                                    key={ch.label}
                                    type="button"
                                    className={`cat-pill ${active ? "active" : ""}`}
                                    style={{ padding: "3px 10px", fontSize: 12 }}
                                    onClick={() =>
                                      toggleItemOption(idx, matchedMenu, group, ch)
                                    }
                                  >
                                    {ch.label}
                                    {ch.priceDelta > 0 ? ` (+฿${ch.priceDelta})` : ""}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <input
                      className="input"
                      style={{ padding: "5px 9px", fontSize: 12.5 }}
                      value={it.note}
                      onChange={(e) => updateItem(idx, { note: e.target.value })}
                      placeholder="คำบรรยาย / หมายเหตุครัว (เช่น เปลี่ยนเป็นนมสดแทน, ไม่ใส่ผัก)"
                    />
                  </div>
                );
              })
            )}
          </div>

          {/* Quick-add replacement menu item */}
          {catalog.length > 0 && (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "#faf6f0",
                border: "1px dashed var(--border-strong)",
                display: "grid",
                gap: 8,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 13 }}>
                เพิ่มเมนูทดแทน / สั่งเพิ่มเข้าบิลนี้
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr auto",
                  gap: 8,
                  alignItems: "center",
                }}
              >
                <select
                  className="select"
                  style={{ fontSize: 12.5, padding: "6px 8px" }}
                  value={selectedAddMenuId}
                  onChange={(e) => setSelectedAddMenuId(e.target.value)}
                >
                  {catalog.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (฿{m.price})
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  style={{ fontSize: 12.5, padding: "6px 8px" }}
                  value={addItemNote}
                  onChange={(e) => setAddItemNote(e.target.value)}
                  placeholder="คำบรรยาย / หมายเหตุเพิ่มเติม..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleAddReplacementMenu}
                >
                  <Plus size={14} />
                  เพิ่มเข้าบิล
                </button>
              </div>
            </div>
          )}

          {/* Overall order note */}
          <div className="field">
            <label>หมายเหตุรวมของบิล (แจ้งครัว / แคชเชียร์)</label>
            <input
              className="input"
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
              placeholder="เช่น นมโอ๊ตหมด เปลี่ยนเป็นนมสดปกติ"
            />
          </div>

          {/* Live recalculated total */}
          <div
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              background: "#fcfaf6",
              border: "1px solid var(--border-soft)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: 13.5,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                ยอดเดิม ฿
                {order.total.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </div>
              <div style={{ fontWeight: 600 }}>
                ยอดสุทธิใหม่ (คำนวณ VAT/SC อัตโนมัติ)
              </div>
            </div>
            <div
              className="mono"
              style={{ fontWeight: 700, fontSize: 20, color: "var(--accent)" }}
            >
              ฿
              {totals.total.toLocaleString("th-TH", {
                minimumFractionDigits: 2,
              })}
            </div>
          </div>
        </div>

        <div
          className="modal-footer"
          style={{ justifyContent: "space-between", flexWrap: "wrap" }}
        >
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={saving}
            onClick={handleCancelOrder}
          >
            <Trash2 size={14} />
            ยกเลิกบิลทั้งหมด
          </button>

          <div style={{ display: "flex", gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={saving}
              onClick={onClose}
            >
              ปิด
            </button>
            <button
              type="button"
              id="save-edited-order-btn"
              className="btn btn-primary"
              disabled={saving}
              onClick={handleSave}
            >
              <Save size={15} />
              {saving ? "กำลังบันทึก..." : "บันทึกการแก้ไขบิล"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
