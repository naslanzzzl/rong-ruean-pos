"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Award,
  Check,
  ChefHat,
  Coffee,
  Eye,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  Search,
  Send,
  ShoppingBag,
  Split,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import EditOrderModal from "@/components/EditOrderModal";
import PaymentModal from "@/components/PaymentModal";
import ReceiptModal from "@/components/ReceiptModal";
import { normalizeSlipImageUrl, resolveAssetUrl } from "@/lib/cloud-config";
import type {
  Category,
  DiningTable,
  Member,
  MenuItem,
  Order,
  SelectedOption,
  ShopSettings,
} from "@/lib/types";

interface CartLine {
  key: string;
  menuItem: MenuItem;
  quantity: number;
  options: SelectedOption[];
  note: string;
  unitPrice: number;
}

function PosPageInner() {
  const searchParams = useSearchParams();
  const initialTableCode = searchParams.get("table");

  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [unpaidOrders, setUnpaidOrders] = useState<Order[]>([]);

  const [selectedCat, setSelectedCat] = useState<number | "all">("all");
  const [search, setSearch] = useState("");

  const [orderType, setOrderType] = useState<"dine_in" | "takeaway">("dine_in");
  const [selectedTableId, setSelectedTableId] = useState<string>("");
  const [discount, setDiscount] = useState<string>("0");
  const [orderNote, setOrderNote] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);

  // Loyalty Member state in POS Cart
  const [memberPhoneQuery, setMemberPhoneQuery] = useState("");
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState<string>("0");
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [regPhone, setRegPhone] = useState("");
  const [regName, setRegName] = useState("");

  const [customizing, setCustomizing] = useState<MenuItem | null>(null);
  const [editingCartKey, setEditingCartKey] = useState<string | null>(null);
  const [draftOptions, setDraftOptions] = useState<
    Record<string, SelectedOption[]>
  >({});
  const [draftQty, setDraftQty] = useState(1);
  const [draftNote, setDraftNote] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<Order | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [slipDetailOrder, setSlipDetailOrder] = useState<Order | null>(null);
  const [reviewingSlipId, setReviewingSlipId] = useState<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const loadAll = useCallback(async () => {
    const [setRes, menuRes, tblRes, ordRes] = await Promise.all([
      fetch("/api/settings"),
      fetch("/api/menu"),
      fetch("/api/tables"),
      fetch("/api/orders?scope=unpaid"),
    ]);
    const [setData, menuData, tblData, ordData] = await Promise.all([
      setRes.json(),
      menuRes.json(),
      tblRes.json(),
      ordRes.json(),
    ]);
    if (setData.settings) setSettings(setData.settings);
    if (menuData.categories) setCategories(menuData.categories);
    if (menuData.items) setMenuItems(menuData.items);
    if (tblData.tables) {
      setTables(tblData.tables);
      if (initialTableCode) {
        const match = (tblData.tables as DiningTable[]).find(
          (t) => t.code.toUpperCase() === initialTableCode.toUpperCase()
        );
        if (match) {
          setOrderType("dine_in");
          setSelectedTableId(String(match.id));
        }
      }
    }
    if (ordData.orders) setUnpaidOrders(ordData.orders);
  }, [initialTableCode]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredItems = useMemo(() => {
    return menuItems.filter((item) => {
      if (selectedCat !== "all" && item.category_id !== selectedCat)
        return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          item.name.toLowerCase().includes(q) ||
          item.name_en.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [menuItems, selectedCat, search]);

  const openCustomizer = (item: MenuItem) => {
    const defaults: Record<string, SelectedOption[]> = {};
    for (const g of item.option_groups || []) {
      if (g.required && g.choices.length > 0) {
        defaults[g.id] = [
          {
            groupName: g.name,
            choiceLabel: g.choices[0].label,
            priceDelta: g.choices[0].priceDelta,
          },
        ];
      } else {
        defaults[g.id] = [];
      }
    }
    setEditingCartKey(null);
    setDraftOptions(defaults);
    setDraftQty(1);
    setDraftNote("");
    setCustomizing(item);
  };

  const openEditCartLine = (line: CartLine) => {
    const grouped: Record<string, SelectedOption[]> = {};
    for (const g of line.menuItem.option_groups || []) {
      grouped[g.id] = line.options.filter((o) => o.groupName === g.name);
    }
    setEditingCartKey(line.key);
    setDraftOptions(grouped);
    setDraftQty(line.quantity);
    setDraftNote(line.note || "");
    setCustomizing(line.menuItem);
  };

  const addToCart = (
    item: MenuItem,
    qty: number,
    options: SelectedOption[],
    note: string,
    replaceKey?: string | null
  ) => {
    const optionDelta = options.reduce((s, o) => s + o.priceDelta, 0);
    const unitPrice = item.price + optionDelta;
    const key = `${item.id}-${options
      .map((o) => o.choiceLabel)
      .sort()
      .join("|")}-${note.trim()}`;

    setCart((prev) => {
      const base = replaceKey ? prev.filter((l) => l.key !== replaceKey) : prev;
      const idx = base.findIndex((l) => l.key === key);
      if (idx >= 0) {
        const next = [...base];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + qty };
        return next;
      }
      return [
        ...base,
        {
          key,
          menuItem: item,
          quantity: qty,
          options,
          note: note.trim(),
          unitPrice,
        },
      ];
    });
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((line) =>
          line.key === key ? { ...line, quantity: line.quantity + delta } : line
        )
        .filter((line) => line.quantity > 0)
    );
  };

  const handleLookupMember = async () => {
    const clean = memberPhoneQuery.replace(/[^0-9]/g, "");
    if (!clean) return;
    const res = await fetch(`/api/members?phone=${encodeURIComponent(clean)}`);
    if (!res.ok) {
      setRegPhone(clean);
      setRegName("");
      setShowRegisterModal(true);
      return;
    }
    const data = await res.json();
    if (data.member) {
      setSelectedMember(data.member);
      setPointsToRedeem("0");
      showToast(
        `พบสมาชิก ${data.member.name} (${data.member.points} แต้มสะสม)`
      );
    }
  };

  const handleRegisterMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: regPhone,
        name: regName,
        welcome_points: 10,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "สมัครสมาชิกไม่สำเร็จ");
      return;
    }
    setSelectedMember(data.member);
    setMemberPhoneQuery(data.member.phone);
    setPointsToRedeem("0");
    setShowRegisterModal(false);
    showToast(`สมัครสมาชิก ${data.member.name} สำเร็จ! รับฟรี +10 แต้มต้อนรับ`);
  };

  const subtotal = useMemo(
    () => cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0),
    [cart]
  );
  const discountVal = Math.min(subtotal, Math.max(0, Number(discount || 0)));

  const pointValueBaht = Math.max(0.1, settings?.point_value_baht ?? 1);
  const maxRedeemablePoints = useMemo(() => {
    if (!selectedMember) return 0;
    const maxByBill = Math.floor(
      Math.max(0, subtotal - discountVal) / pointValueBaht
    );
    return Math.min(selectedMember.points, maxByBill);
  }, [selectedMember, subtotal, discountVal, pointValueBaht]);

  const effectiveRedeemPoints = Math.min(
    maxRedeemablePoints,
    Math.max(0, Math.floor(Number(pointsToRedeem || 0)))
  );
  const pointsDiscountVal =
    Math.round(effectiveRedeemPoints * pointValueBaht * 100) / 100;

  const netAfterDiscounts = Math.max(
    0,
    subtotal - discountVal - pointsDiscountVal
  );
  const vatRate = settings?.vat_rate ?? 7;
  const serviceRate =
    orderType === "dine_in" ? (settings?.service_charge_rate ?? 0) : 0;
  const serviceCharge =
    Math.round(netAfterDiscounts * (serviceRate / 100) * 100) / 100;
  const vatAmount =
    Math.round((netAfterDiscounts + serviceCharge) * (vatRate / 100) * 100) /
    100;
  const grandTotal =
    Math.round((netAfterDiscounts + serviceCharge + vatAmount) * 100) / 100;

  const estimatedEarnPoints = Math.floor(
    grandTotal / Math.max(1, settings?.baht_per_point ?? 25)
  );

  const submitOrder = async (openCheckoutAfter: boolean) => {
    if (cart.length === 0) return;
    if (orderType === "dine_in" && !selectedTableId) {
      showToast("กรุณาเลือกโต๊ะ หรือเปลี่ยนเป็นสั่งกลับบ้าน");
      return;
    }
    setSubmitting(true);
    try {
      const tableObj = tables.find((t) => String(t.id) === selectedTableId);
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_type: orderType,
          table_id: orderType === "dine_in" ? Number(selectedTableId) : null,
          member_id: selectedMember?.id ?? null,
          points_redeemed: effectiveRedeemPoints,
          customer_name: selectedMember
            ? selectedMember.name
            : orderType === "dine_in" && tableObj
              ? `ลูกค้า ${tableObj.name}`
              : "ลูกค้ากลับบ้าน",
          discount: discountVal,
          note: orderNote,
          items: cart.map((l) => ({
            menu_item_id: l.menuItem.id,
            item_name: l.menuItem.name,
            station: l.menuItem.station,
            quantity: l.quantity,
            unit_price: l.menuItem.price,
            options: l.options,
            note: l.note,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "ไม่สามารถบันทึกออเดอร์ได้");
        return;
      }

      setCart([]);
      setDiscount("0");
      setPointsToRedeem("0");
      setSelectedMember(null);
      setMemberPhoneQuery("");
      setOrderNote("");
      await loadAll();

      if (openCheckoutAfter) {
        setCheckoutOrder(data.order);
      } else {
        showToast(
          `ส่งออเดอร์ ${data.order.order_no} ไปยังครัว/บาร์น้ำเรียบร้อย`
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const toggleDraftOption = (
    groupId: string,
    groupName: string,
    choice: { label: string; priceDelta: number },
    multi?: boolean
  ) => {
    setDraftOptions((prev) => {
      const current = prev[groupId] || [];
      if (multi) {
        const exists = current.some((c) => c.choiceLabel === choice.label);
        return {
          ...prev,
          [groupId]: exists
            ? current.filter((c) => c.choiceLabel !== choice.label)
            : [
                ...current,
                {
                  groupName,
                  choiceLabel: choice.label,
                  priceDelta: choice.priceDelta,
                },
              ],
        };
      }
      return {
        ...prev,
        [groupId]: [
          {
            groupName,
            choiceLabel: choice.label,
            priceDelta: choice.priceDelta,
          },
        ],
      };
    });
  };

  return (
    <AppShell
      shopName={settings?.shop_name}
      shopSubtitle={settings?.shop_subtitle}
      logoUrl={settings?.logo_url}
      promptpayDisplay={
        settings
          ? `PromptPay: ${settings.promptpay_id}`
          : "PromptPay พร้อมใช้งาน"
      }
    >
      {toast && (
        <div
          style={{
            position: "fixed",
            bottom: 20,
            right: 20,
            zIndex: 90,
            background: "var(--bg-espresso)",
            color: "#fff",
            padding: "12px 18px",
            borderRadius: 10,
            boxShadow: "var(--shadow-lg)",
            fontSize: 14,
          }}
        >
          {toast}
        </div>
      )}

      <div className="page-header">
        <div>
          <h1>POS หน้าเคาน์เตอร์ • {settings?.shop_name || "โรงเรือน"}</h1>
          <p>
            เลือกเมนู สะสม/แลกแต้มสมาชิก แยกบิลตามคน (Split Bill) ชำระพร้อมเพย์ และพิมพ์ใบเสร็จความร้อน ESC/POS
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <span className="badge badge-amber">
            บิลรอชำระ: {unpaidOrders.length} บิล
          </span>
        </div>
      </div>

      <div className="pos-grid">
        {/* Left: Menu Catalog & Unpaid Bills */}
        <div>
          <div className="pos-toolbar">
            <div className="category-pills">
              <button
                type="button"
                className={`cat-pill ${selectedCat === "all" ? "active" : ""}`}
                onClick={() => setSelectedCat("all")}
              >
                ทั้งหมด ({menuItems.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`cat-pill ${selectedCat === cat.id ? "active" : ""}`}
                  onClick={() => setSelectedCat(cat.id)}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            <div className="search-box">
              <Search size={16} />
              <input
                type="search"
                className="input"
                placeholder="ค้นหาเมนู..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="menu-grid">
            {filteredItems.map((item) => (
              <button
                key={item.id}
                type="button"
                id={`menu-card-${item.id}`}
                className="menu-card"
                onClick={() => openCustomizer(item)}
              >
                <div className="menu-thumb">
                  <img src={resolveAssetUrl(item.image_url)} alt={item.name} />
                  <span className="menu-station-tag">
                    {item.station === "kitchen"
                      ? "ครัวอาหาร"
                      : "บาร์เครื่องดื่ม"}
                  </span>
                </div>
                <div className="menu-body">
                  <div className="menu-title">{item.name}</div>
                  <div className="menu-desc">{item.description}</div>
                  <div className="menu-footer">
                    <span className="menu-price mono">
                      ฿{item.price.toLocaleString("th-TH")}
                    </span>
                    <span className="menu-add-icon">
                      <Plus size={16} />
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {/* Unpaid / Active Bills Strip */}
          {unpaidOrders.length > 0 && (
            <section className="card unpaid-strip">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <h2 style={{ fontSize: 15, fontWeight: 600 }}>
                  บิลเปิดอยู่ / รอชำระเงิน ({unpaidOrders.length})
                </h2>
                <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  กดเพื่อรับเงินพร้อมเพย์ แยกบิลตามคน หรือพิมพ์ใบแจ้งหนี้ ESC/POS
                </span>
              </div>
              <div className="unpaid-list">
                {unpaidOrders.map((ord) => (
                  <div key={ord.id} className="unpaid-chip">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <strong className="mono" style={{ fontSize: 13 }}>
                        {ord.table_code
                          ? `โต๊ะ ${ord.table_code}`
                          : ord.order_type === "online"
                            ? "ออนไลน์"
                            : "กลับบ้าน"}
                      </strong>
                      <span
                        className={`badge ${
                          ord.payment_status === "partial"
                            ? "badge-navy"
                            : ord.payment_status === "pending_verification"
                              ? "badge-navy"
                              : "badge-amber"
                        }`}
                      >
                        {ord.payment_status === "partial"
                          ? `แยกบิล (${ord.splits.filter((s) => s.status === "paid").length}/${ord.splits.length})`
                          : ord.payment_status === "pending_verification"
                            ? "รอตรวจสลิป"
                            : "รอชำระ"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      {ord.order_no} • {ord.items.length} รายการ
                      {ord.member_name
                        ? ` • ${ord.member_name}`
                        : ord.customer_name && ord.order_type === "online"
                          ? ` • ${ord.customer_name}`
                          : ""}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 4,
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <span
                          className="mono"
                          style={{ fontWeight: 700, fontSize: 15 }}
                        >
                          ฿
                          {(ord.remaining_amount > 0
                            ? ord.remaining_amount
                            : ord.total
                          ).toLocaleString("th-TH", {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                        {ord.payment_status === "partial" && (
                          <div
                            className="mono"
                            style={{ fontSize: 10.5, color: "var(--ink-muted)" }}
                          >
                            จาก ฿{ord.total.toFixed(2)}
                          </div>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {(ord.latest_payment?.slip_image_path ||
                          ord.payment_status === "pending_verification") && (
                          <button
                            type="button"
                            className="btn btn-matcha btn-sm"
                            onClick={() => setSlipDetailOrder(ord)}
                            title="ดูรูปสลิปและรายละเอียดการโอนของลูกค้า"
                          >
                            <Eye size={13} />
                            ดูสลิป
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setEditingOrder(ord)}
                          title="แก้ไขรายการบิลที่ส่งครัวแล้ว (เช่น วัตถุดิบหมด / เปลี่ยนเมนู)"
                        >
                          <Pencil size={13} />
                          แก้ไข
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setReceiptOrder(ord)}
                          title="ดู/พิมพ์ใบเสร็จ ESC/POS"
                        >
                          <Receipt size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-promptpay btn-sm"
                          onClick={() => setCheckoutOrder(ord)}
                        >
                          {ord.splits.length > 0 ? (
                            <Split size={13} />
                          ) : (
                            <QrCode size={14} />
                          )}
                          เช็คบิล
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right: Cart / Current Ticket */}
        <aside className="card cart-panel">
          <div className="cart-header">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontWeight: 600,
                }}
              >
                <ShoppingBag size={18} color="var(--accent)" />
                <span>
                  รายการสั่งซื้อ ({cart.reduce((s, l) => s + l.quantity, 0)})
                </span>
              </div>
              {cart.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setCart([])}
                >
                  <Trash2 size={14} />
                  ล้าง
                </button>
              )}
            </div>

            <div className="segmented">
              <button
                type="button"
                className={orderType === "dine_in" ? "active" : ""}
                onClick={() => setOrderType("dine_in")}
              >
                ทานที่ร้าน
              </button>
              <button
                type="button"
                className={orderType === "takeaway" ? "active" : ""}
                onClick={() => setOrderType("takeaway")}
              >
                สั่งกลับบ้าน
              </button>
            </div>

            {orderType === "dine_in" && (
              <select
                id="pos-table-select"
                className="select"
                value={selectedTableId}
                onChange={(e) => setSelectedTableId(e.target.value)}
              >
                <option value="">-- เลือกโต๊ะลูกค้า --</option>
                {tables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} • {t.name} ({t.zone}){" "}
                    {t.status === "occupied"
                      ? "[มีลูกค้า]"
                      : t.status === "billing"
                        ? "[รอเช็คบิล]"
                        : "[ว่าง]"}
                  </option>
                ))}
              </select>
            )}

            {/* Member Loyalty Card inside Cart */}
            <div
              style={{
                padding: "9px 10px",
                borderRadius: 10,
                background: selectedMember ? "var(--matcha-soft)" : "#faf7f2",
                border: "1px solid var(--border-soft)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              {!selectedMember ? (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 12,
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontWeight: 600,
                      }}
                    >
                      <Award size={14} color="var(--accent)" />
                      สมาชิกสะสมแต้ม
                    </span>
                    <button
                      type="button"
                      id="pos-new-member-btn"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 6px", fontSize: 11.5 }}
                      onClick={() => {
                        setRegPhone(memberPhoneQuery);
                        setRegName("");
                        setShowRegisterModal(true);
                      }}
                    >
                      <UserPlus size={12} />
                      สมัครใหม่ (+10 แต้ม)
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <input
                      id="pos-member-phone-input"
                      type="tel"
                      className="input mono"
                      style={{ padding: "6px 10px", fontSize: 13 }}
                      placeholder="เบอร์โทร เช่น 0891234567"
                      value={memberPhoneQuery}
                      onChange={(e) => setMemberPhoneQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleLookupMember();
                        }
                      }}
                    />
                    <button
                      type="button"
                      id="pos-member-lookup-btn"
                      className="btn btn-secondary btn-sm"
                      onClick={handleLookupMember}
                    >
                      ค้นหา
                    </button>
                  </div>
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
                    <div style={{ fontSize: 13 }}>
                      <strong style={{ color: "var(--matcha)" }}>
                        {selectedMember.name}
                      </strong>{" "}
                      <span className="badge badge-sand" style={{ fontSize: 10 }}>
                        {selectedMember.tier}
                      </span>
                      <div
                        className="mono"
                        style={{ fontSize: 11.5, color: "var(--ink-secondary)" }}
                      >
                        มี {selectedMember.points} แต้ม • บิลนี้รับ +
                        {estimatedEarnPoints} แต้ม
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setSelectedMember(null);
                        setPointsToRedeem("0");
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {selectedMember.points > 0 && subtotal > 0 && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        fontSize: 12,
                        paddingTop: 5,
                        borderTop: "1px dashed #b9decb",
                      }}
                    >
                      <span>
                        แลกแต้ม (1 แต้ม = ฿{pointValueBaht}):
                      </span>
                      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                        <input
                          id="pos-points-redeem-input"
                          type="number"
                          min="0"
                          max={maxRedeemablePoints}
                          className="input mono"
                          style={{ width: 68, padding: "3px 6px", fontSize: 12.5 }}
                          value={pointsToRedeem === "0" ? "" : pointsToRedeem}
                          placeholder="0"
                          onChange={(e) =>
                            setPointsToRedeem(e.target.value || "0")
                          }
                        />
                        <button
                          type="button"
                          id="pos-redeem-max-btn"
                          className="btn btn-matcha btn-sm"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() =>
                            setPointsToRedeem(String(maxRedeemablePoints))
                          }
                        >
                          ใช้สูงสุด
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="cart-items">
            {cart.length === 0 ? (
              <div
                style={{
                  textAlign: "center",
                  padding: "32px 12px",
                  color: "var(--ink-muted)",
                  fontSize: 13,
                }}
              >
                <Coffee size={28} style={{ marginBottom: 8, opacity: 0.45 }} />
                <div>กดเลือกเมนูทางซ้ายเพื่อเพิ่มลงตะกร้า</div>
              </div>
            ) : (
              cart.map((line) => (
                <div key={line.key} className="cart-item">
                  <div className="cart-item-top">
                    <div>
                      <div className="cart-item-name">{line.menuItem.name}</div>
                      {line.options.length > 0 && (
                        <div className="cart-item-opts">
                          {line.options.map((o) => o.choiceLabel).join(" • ")}
                        </div>
                      )}
                      {line.note && (
                        <div
                          className="cart-item-opts"
                          style={{ color: "var(--accent)" }}
                        >
                          หมายเหตุ: {line.note}
                        </div>
                      )}
                    </div>
                    <div
                      className="mono"
                      style={{ fontWeight: 600, fontSize: 14 }}
                    >
                      ฿{(line.unitPrice * line.quantity).toLocaleString("th-TH")}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span className="badge badge-sand" style={{ fontSize: 11 }}>
                        {line.menuItem.station === "kitchen" ? (
                          <>
                            <ChefHat size={11} /> ครัว
                          </>
                        ) : (
                          <>
                            <Coffee size={11} /> บาร์น้ำ
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: "2px 6px", fontSize: 11.5 }}
                        onClick={() => openEditCartLine(line)}
                        title="แก้ไขตัวเลือก คำบรรยาย หรือจำนวนของรายการนี้"
                      >
                        <Pencil size={11} />
                        ปรับแต่ง
                      </button>
                    </div>
                    <div className="qty-control">
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.key, -1)}
                        aria-label="ลดจำนวน"
                      >
                        <Minus size={13} />
                      </button>
                      <span
                        className="mono"
                        style={{
                          minWidth: 18,
                          textAlign: "center",
                          fontSize: 13,
                        }}
                      >
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(line.key, 1)}
                        aria-label="เพิ่มจำนวน"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="cart-summary">
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
              }}
            >
              <input
                type="number"
                min="0"
                className="input"
                placeholder="ส่วนลด (฿)"
                value={discount === "0" ? "" : discount}
                onChange={(e) => setDiscount(e.target.value || "0")}
              />
              <input
                type="text"
                className="input"
                placeholder="หมายเหตุบิล..."
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
              />
            </div>

            <div className="summary-row">
              <span>ยอดรวม</span>
              <span className="mono">฿{subtotal.toFixed(2)}</span>
            </div>
            {discountVal > 0 && (
              <div className="summary-row" style={{ color: "var(--matcha)" }}>
                <span>ส่วนลด</span>
                <span className="mono">-฿{discountVal.toFixed(2)}</span>
              </div>
            )}
            {pointsDiscountVal > 0 && (
              <div className="summary-row" style={{ color: "var(--matcha)" }}>
                <span>แลกแต้ม ({effectiveRedeemPoints} แต้ม)</span>
                <span className="mono">-฿{pointsDiscountVal.toFixed(2)}</span>
              </div>
            )}
            {serviceCharge > 0 && (
              <div className="summary-row">
                <span>Service Charge ({serviceRate}%)</span>
                <span className="mono">฿{serviceCharge.toFixed(2)}</span>
              </div>
            )}
            <div className="summary-row">
              <span>VAT ({vatRate}%)</span>
              <span className="mono">฿{vatAmount.toFixed(2)}</span>
            </div>
            <div className="summary-row total">
              <span>ยอดสุทธิ</span>
              <span className="mono" style={{ color: "var(--accent)" }}>
                ฿
                {grandTotal.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.3fr",
                gap: 8,
                marginTop: 4,
              }}
            >
              <button
                type="button"
                id="send-kitchen-btn"
                className="btn btn-secondary"
                disabled={cart.length === 0 || submitting}
                onClick={() => submitOrder(false)}
              >
                <Send size={15} />
                ส่งครัวก่อน
              </button>
              <button
                type="button"
                id="checkout-now-btn"
                className="btn btn-promptpay"
                disabled={cart.length === 0 || submitting}
                onClick={() => submitOrder(true)}
              >
                <QrCode size={16} />
                คิดเงิน / แยกบิล
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Quick New Member Registration Modal */}
      {showRegisterModal && (
        <div
          className="modal-backdrop"
          onClick={() => setShowRegisterModal(false)}
        >
          <form
            className="modal"
            onSubmit={handleRegisterMember}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>สมัครสมาชิกใหม่ • {settings?.shop_name || "โรงเรือน"}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowRegisterModal(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="slip-result ok">
                สิทธิพิเศษสมาชิกใหม่: รับคะแนนต้อนรับทันที <strong>+10 แต้ม</strong>{" "}
                และสะสมทุก {settings?.baht_per_point ?? 25} บาท = 1 แต้ม
              </div>
              <div className="field">
                <label htmlFor="reg-member-phone">เบอร์โทรศัพท์มือถือ *</label>
                <input
                  id="reg-member-phone"
                  required
                  type="tel"
                  className="input mono"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="0891234567"
                />
              </div>
              <div className="field">
                <label htmlFor="reg-member-name">ชื่อ-นามสกุล / ชื่อเล่น *</label>
                <input
                  id="reg-member-name"
                  required
                  className="input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="เช่น คุณมินตรา"
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowRegisterModal(false)}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="confirm-register-member-btn"
                className="btn btn-matcha"
              >
                <UserPlus size={15} />
                ยืนยันสมัครสมาชิก
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Menu Item Customizer Modal */}
      {customizing && (
        <div className="modal-backdrop" onClick={() => setCustomizing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2>{customizing.name}</h2>
                <div
                  className="mono"
                  style={{ fontSize: 13, color: "var(--accent)" }}
                >
                  เริ่มต้น ฿{customizing.price}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCustomizing(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="modal-body">
              {customizing.option_groups.map((group) => (
                <div
                  key={group.id}
                  style={{ display: "flex", flexDirection: "column", gap: 8 }}
                >
                  <div style={{ fontWeight: 600, fontSize: 14 }}>
                    {group.name}{" "}
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 400,
                        color: "var(--ink-muted)",
                      }}
                    >
                      ({group.multi ? "เลือกได้หลายอย่าง" : "เลือก 1 อย่าง"})
                    </span>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {group.choices.map((ch) => {
                      const active = (draftOptions[group.id] || []).some(
                        (s) => s.choiceLabel === ch.label
                      );
                      return (
                        <button
                          key={ch.label}
                          type="button"
                          className={`cat-pill ${active ? "active" : ""}`}
                          onClick={() =>
                            toggleDraftOption(
                              group.id,
                              group.name,
                              ch,
                              group.multi
                            )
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

              <div className="field">
                <label htmlFor="custom-item-note">
                  คำบรรยาย / หมายเหตุเพิ่มเติมตามต้องการ (เช่น แยกน้ำแข็ง, หวานน้อย, ไม่ใส่ผัก)
                </label>
                <textarea
                  id="custom-item-note"
                  rows={2}
                  className="input"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="พิมพ์คำบรรยายหรือคำขอพิเศษได้ตามต้องการ..."
                />
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span style={{ fontWeight: 500 }}>จำนวน</span>
                <div className="qty-control">
                  <button
                    type="button"
                    onClick={() => setDraftQty((q) => Math.max(1, q - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <span
                    className="mono"
                    style={{ minWidth: 26, textAlign: "center" }}
                  >
                    {draftQty}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftQty((q) => q + 1)}
                  >
                    <Plus size={14} />
                  </button>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setCustomizing(null);
                  setEditingCartKey(null);
                }}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                id="confirm-add-item-btn"
                className="btn btn-primary"
                onClick={() => {
                  const flat = Object.values(draftOptions).flat();
                  addToCart(customizing, draftQty, flat, draftNote, editingCartKey);
                  setCustomizing(null);
                  setEditingCartKey(null);
                }}
              >
                {editingCartKey ? "บันทึกการปรับแต่ง" : "เพิ่มลงตะกร้า"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout & Split Bill Modal */}
      {checkoutOrder && (
        <PaymentModal
          order={checkoutOrder}
          settings={settings}
          onClose={() => {
            setCheckoutOrder(null);
            loadAll();
          }}
          onOrderUpdated={() => {
            loadAll();
          }}
          onPaid={async (paidOrder) => {
            setCheckoutOrder(null);
            setReceiptOrder(paidOrder);
            showToast(
              `ชำระเงินบิล ${paidOrder.order_no} เรียบร้อย${
                paidOrder.points_earned > 0
                  ? ` (สมาชิกได้รับ +${paidOrder.points_earned} แต้ม)`
                  : ""
              }`
            );
            await loadAll();
          }}
        />
      )}

      {/* Edit Unpaid Sent Order Modal (e.g. out-of-stock ingredients) */}
      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          settings={settings}
          menuItems={menuItems}
          onClose={() => setEditingOrder(null)}
          onSaved={async (updated) => {
            setEditingOrder(null);
            showToast(
              updated.status === "cancelled"
                ? `ยกเลิกบิล ${updated.order_no} เรียบร้อยแล้ว`
                : `อัปเดตรายการบิล ${updated.order_no} (ยอดใหม่ ฿${updated.total.toFixed(2)}) เรียบร้อยแล้ว`
            );
            await loadAll();
          }}
        />
      )}

      {/* Printable ESC/POS Receipt Modal */}
      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={settings}
          onClose={() => setReceiptOrder(null)}
        />
      )}

      {/* Customer Slip Detail & Approve Popup Modal on POS */}
      {slipDetailOrder && (
        <div
          className="modal-backdrop"
          onClick={() => setSlipDetailOrder(null)}
        >
          <div
            className="modal modal-wide"
            style={{ maxWidth: 660 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>รายละเอียดสลิปโอนเงิน — {slipDetailOrder.order_no}</h2>
                <div style={{ fontSize: 12.5, color: "var(--ink-muted)" }}>
                  {slipDetailOrder.table_code
                    ? `โต๊ะ ${slipDetailOrder.table_code}`
                    : slipDetailOrder.order_type === "online"
                      ? "ออเดอร์ออนไลน์"
                      : "หน้าร้าน"}{" "}
                  • {slipDetailOrder.customer_name} • {slipDetailOrder.created_at}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSlipDetailOrder(null)}
              >
                <X size={18} />
              </button>
            </div>

            {(() => {
              const pay = slipDetailOrder.latest_payment;
              const slipUrl = normalizeSlipImageUrl(pay?.slip_image_path);
              return (
                <>
                  <div
                    className="modal-body"
                    style={{
                      display: "grid",
                      gridTemplateColumns: slipUrl ? "1fr 240px" : "1fr",
                      gap: 16,
                    }}
                  >
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {slipDetailOrder.note && (
                        <div
                          style={{
                            fontSize: 12.5,
                            background: "var(--bg-subtle)",
                            padding: "8px 10px",
                            borderRadius: 8,
                            color: "var(--ink-secondary)",
                          }}
                        >
                          {slipDetailOrder.note}
                        </div>
                      )}

                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                        รายการที่สั่ง ({slipDetailOrder.items.length} รายการ)
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gap: 6,
                          borderTop: "1px dashed var(--border-soft)",
                          paddingTop: 8,
                        }}
                      >
                        {slipDetailOrder.items.map((it) => (
                          <div
                            key={it.id}
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: 13,
                            }}
                          >
                            <div>
                              <strong>{it.quantity}×</strong> {it.item_name}
                              {it.options_summary && (
                                <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                                  {it.options_summary}
                                </div>
                              )}
                              {it.note && (
                                <div style={{ fontSize: 11.5, color: "var(--accent)" }}>
                                  หมายเหตุ: {it.note}
                                </div>
                              )}
                            </div>
                            <span className="mono">฿{it.item_total.toFixed(2)}</span>
                          </div>
                        ))}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          borderTop: "1px solid var(--border-soft)",
                          paddingTop: 10,
                          marginTop: 4,
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>ยอดที่ต้องได้รับ</span>
                        <span
                          className="mono"
                          style={{
                            fontWeight: 700,
                            fontSize: 19,
                            color: "var(--promptpay-navy)",
                          }}
                        >
                          ฿
                          {(pay?.amount || slipDetailOrder.total).toLocaleString(
                            "th-TH",
                            { minimumFractionDigits: 2 }
                          )}
                        </span>
                      </div>

                      {pay && (
                        <div
                          style={{
                            fontSize: 12,
                            color: "var(--ink-secondary)",
                            background: "var(--bg-subtle)",
                            padding: "8px 10px",
                            borderRadius: 8,
                            display: "grid",
                            gap: 4,
                          }}
                        >
                          <div>
                            สถานะสลิป:{" "}
                            <strong>
                              {pay.verification_status === "pending"
                                ? "รอทางร้านตรวจสอบ"
                                : pay.verification_status === "manual_approved" ||
                                    pay.verification_status === "verified"
                                  ? "อนุมัติแล้ว"
                                  : "ถูกปฏิเสธ"}
                            </strong>
                          </div>
                          <div>เวลาที่ส่งสลิป: {pay.created_at}</div>
                          {pay.verification_message && (
                            <div>{pay.verification_message}</div>
                          )}
                        </div>
                      )}
                    </div>

                    {slipUrl ? (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <img
                          src={slipUrl}
                          alt={`สลิป ${slipDetailOrder.order_no}`}
                          style={{
                            width: "100%",
                            maxHeight: 360,
                            objectFit: "contain",
                            borderRadius: 10,
                            border: "1px solid var(--border-soft)",
                            background: "#faf7f2",
                          }}
                        />
                      </div>
                    ) : (
                      <div
                        style={{
                          padding: 20,
                          textAlign: "center",
                          color: "var(--ink-muted)",
                          fontSize: 13,
                          border: "1px dashed var(--border-soft)",
                          borderRadius: 10,
                        }}
                      >
                        ยังไม่มีรูปสลิปแนบในบิลนี้
                      </div>
                    )}
                  </div>

                  <div className="modal-footer">
                    {pay && pay.verification_status === "pending" && (
                      <>
                        <button
                          type="button"
                          className="btn btn-matcha"
                          disabled={reviewingSlipId === pay.id}
                          onClick={async () => {
                            setReviewingSlipId(pay.id);
                            try {
                              await fetch("/api/payments/verify-slip", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  paymentId: pay.id,
                                  action: "approve",
                                }),
                              });
                              showToast(
                                `อนุมัติสลิปบิล ${slipDetailOrder.order_no} และส่งเข้าครัวแล้ว!`
                              );
                              setSlipDetailOrder(null);
                              await loadAll();
                            } finally {
                              setReviewingSlipId(null);
                            }
                          }}
                        >
                          <Check size={15} />
                          {reviewingSlipId === pay.id
                            ? "กำลังบันทึก..."
                            : "ยอดตรง — อนุมัติ & ส่งเข้าครัว"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={reviewingSlipId === pay.id}
                          onClick={async () => {
                            setReviewingSlipId(pay.id);
                            try {
                              await fetch("/api/payments/verify-slip", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  paymentId: pay.id,
                                  action: "reject",
                                }),
                              });
                              showToast(
                                `ปฏิเสธสลิปบิล ${slipDetailOrder.order_no} แล้ว`
                              );
                              setSlipDetailOrder(null);
                              await loadAll();
                            } finally {
                              setReviewingSlipId(null);
                            }
                          }}
                        >
                          ปฏิเสธสลิป
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setSlipDetailOrder(null)}
                    >
                      ปิดหน้าต่าง
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </AppShell>
  );
}

export default function PosPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24 }}>กำลังโหลดระบบ POS...</div>}>
      <PosPageInner />
    </Suspense>
  );
}
