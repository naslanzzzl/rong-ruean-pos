"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  Clock,
  Coffee,
  History,
  Minus,
  Phone,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Wifi,
  X,
} from "lucide-react";
import PaymentModal from "@/components/PaymentModal";
import { resolveAssetUrl } from "@/lib/cloud-config";
import type {
  Category,
  DiningTable,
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

const LEGACY_ONLINE_ORDERS_KEY = "rr_online_order_nos_v1";
const ONLINE_ACTIVE_ORDER_KEY = "rr_online_active_order_no_v1";

function readActiveOnlineOrderNo(): string | null {
  if (typeof window === "undefined") return null;
  try {
    // Clear legacy multi-order history so previous orders never appear
    window.localStorage.removeItem(LEGACY_ONLINE_ORDERS_KEY);
    const val = window.sessionStorage.getItem(ONLINE_ACTIVE_ORDER_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function setActiveOnlineOrderNo(orderNo: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_ONLINE_ORDERS_KEY);
    if (orderNo && orderNo.trim()) {
      window.sessionStorage.setItem(ONLINE_ACTIVE_ORDER_KEY, orderNo.trim());
    } else {
      window.sessionStorage.removeItem(ONLINE_ACTIVE_ORDER_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function CustomerTableOrderInner({ tableCodeProp }: { tableCodeProp?: string }) {
  const params = useParams();
  const searchParams = useSearchParams();
  const modeParam = searchParams.get("mode");
  const tableFromQuery = searchParams.get("table");
  const isOnlineMode = modeParam === "online";
  const tableCode = String(
    tableCodeProp || tableFromQuery || params?.tableCode || "T01"
  ).toUpperCase();

  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [tableInfo, setTableInfo] = useState<DiningTable | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [tableOrders, setTableOrders] = useState<Order[]>([]);
  const [payingOrder, setPayingOrder] = useState<Order | null>(null);

  const [activeTab, setActiveTab] = useState<"menu" | "orders">("menu");
  const [selectedCat, setSelectedCat] = useState<number | "all">("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [showCartSheet, setShowCartSheet] = useState(false);

  // Online order customer details
  const [onlineName, setOnlineName] = useState("");
  const [onlinePhone, setOnlinePhone] = useState("");
  const [onlineFulfillment, setOnlineFulfillment] = useState<"pickup" | "delivery">("pickup");
  const [onlineAddress, setOnlineAddress] = useState("");
  const [onlineNote, setOnlineNote] = useState("");
  const [onlineError, setOnlineError] = useState<string | null>(null);

  // Phone-based read-only order history lookup (online mode)
  const [phoneQuery, setPhoneQuery] = useState("");
  const [phoneHistory, setPhoneHistory] = useState<Order[] | null>(null);
  const [phoneSearching, setPhoneSearching] = useState(false);
  const [phoneLookupError, setPhoneLookupError] = useState<string | null>(null);

  const handleSearchPhoneHistory = async (e: React.FormEvent) => {
    e.preventDefault();
    setPhoneLookupError(null);
    const digits = phoneQuery.replace(/[^0-9]/g, "");
    if (digits.length < 9) {
      setPhoneLookupError("กรุณากรอกเบอร์โทรให้ครบอย่างน้อย 9 หลัก");
      return;
    }
    setPhoneSearching(true);
    try {
      const res = await fetch(`/api/orders?phone=${encodeURIComponent(digits)}`);
      const data = await res.json();
      if (!res.ok) {
        setPhoneLookupError(data.error || "ค้นหาประวัติไม่สำเร็จ");
        return;
      }
      setPhoneHistory(Array.isArray(data.orders) ? data.orders : []);
    } catch {
      setPhoneLookupError("เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setPhoneSearching(false);
    }
  };

  const [customizing, setCustomizing] = useState<MenuItem | null>(null);
  const [draftOptions, setDraftOptions] = useState<
    Record<string, SelectedOption[]>
  >({});
  const [draftQty, setDraftQty] = useState(1);
  const [draftNote, setDraftNote] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const onlineOrderEnabled = (settings?.online_order_enabled ?? 1) === 1;
  const onlineRequirePrepay = (settings?.online_require_prepay ?? 1) === 1;

  const loadAll = useCallback(async () => {
    if (isOnlineMode) {
      const activeNo = readActiveOnlineOrderNo();
      const [sRes, mRes, oRes] = await Promise.all([
        fetch("/api/settings"),
        fetch("/api/menu"),
        activeNo
          ? fetch(`/api/orders?orderNos=${encodeURIComponent(activeNo)}`)
          : Promise.resolve(null),
      ]);
      const [sData, mData, oData] = await Promise.all([
        sRes.json(),
        mRes.json(),
        oRes ? oRes.json() : Promise.resolve({ orders: [] }),
      ]);
      if (sData.settings) setSettings(sData.settings);
      if (mData.categories) setCategories(mData.categories);
      if (mData.items) setMenuItems(mData.items);
      if (activeNo && Array.isArray(oData.orders)) {
        setTableOrders(
          oData.orders.filter(
            (o: Order) => o.order_no === activeNo && o.status !== "cancelled"
          )
        );
      } else {
        setTableOrders([]);
      }
      return;
    }

    const [sRes, tRes, mRes, oRes] = await Promise.all([
      fetch("/api/settings"),
      fetch(`/api/tables?code=${encodeURIComponent(tableCode)}`),
      fetch("/api/menu"),
      fetch(`/api/orders?tableCode=${encodeURIComponent(tableCode)}`),
    ]);
    const [sData, tData, mData, oData] = await Promise.all([
      sRes.json(),
      tRes.json(),
      mRes.json(),
      oRes.json(),
    ]);
    if (sData.settings) setSettings(sData.settings);
    if (tData.table !== undefined) setTableInfo(tData.table);
    if (mData.categories) setCategories(mData.categories);
    if (mData.items) setMenuItems(mData.items);
    if (oData.orders) setTableOrders(oData.orders);
  }, [isOnlineMode, tableCode]);

  useEffect(() => {
    loadAll();
    const timer = setInterval(loadAll, 7000);
    return () => clearInterval(timer);
  }, [loadAll]);

  const filteredMenu = useMemo(
    () =>
      selectedCat === "all"
        ? menuItems
        : menuItems.filter((m) => m.category_id === selectedCat),
    [menuItems, selectedCat]
  );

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
    setDraftOptions(defaults);
    setDraftQty(1);
    setDraftNote("");
    setCustomizing(item);
  };

  const addLine = (
    item: MenuItem,
    qty: number,
    options: SelectedOption[],
    note: string
  ) => {
    const delta = options.reduce((s, o) => s + o.priceDelta, 0);
    const unitPrice = item.price + delta;
    const key = `${item.id}-${options
      .map((o) => o.choiceLabel)
      .sort()
      .join("|")}-${note}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + qty };
        return next;
      }
      return [
        ...prev,
        { key, menuItem: item, quantity: qty, options, note, unitPrice },
      ];
    });
  };

  const cartTotal = cart.reduce((s, l) => s + l.unitPrice * l.quantity, 0);
  const cartCount = cart.reduce((s, l) => s + l.quantity, 0);
  const unpaidOrders = tableOrders.filter((o) => o.payment_status !== "paid");

  const placeOrder = async () => {
    if (cart.length === 0) return;
    setOnlineError(null);

    if (isOnlineMode) {
      if (!onlineOrderEnabled) {
        setOnlineError("ขณะนี้ร้านปิดรับออเดอร์ออนไลน์ชั่วคราว");
        return;
      }
      if (!onlineName.trim() || !onlinePhone.trim()) {
        setOnlineError("กรุณากรอกชื่อและเบอร์โทรติดต่อก่อนชำระเงิน");
        return;
      }
      if (onlineFulfillment === "delivery" && !onlineAddress.trim()) {
        setOnlineError("กรุณากรอกที่อยู่จัดส่งให้ครบถ้วน");
        return;
      }
    }

    setSubmitting(true);
    try {
      const fulfillmentSummary =
        onlineFulfillment === "delivery"
          ? `จัดส่ง: ${onlineAddress.trim()}`
          : "รับเองที่ร้าน";
      const composedOnlineNote = [
        `[ออนไลน์ • ${fulfillmentSummary}]`,
        `โทร: ${onlinePhone.trim()}`,
        onlineNote.trim() ? `หมายเหตุ: ${onlineNote.trim()}` : "",
      ]
        .filter(Boolean)
        .join(" | ");

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isOnlineMode
            ? {
                order_type: "online",
                customer_name: `${onlineName.trim()} (ออนไลน์)`,
                member_phone: onlinePhone.trim(),
                note: composedOnlineNote,
                items: cart.map((l) => ({
                  menu_item_id: l.menuItem.id,
                  item_name: l.menuItem.name,
                  station: l.menuItem.station,
                  quantity: l.quantity,
                  unit_price: l.menuItem.price,
                  options: l.options,
                  note: l.note,
                })),
              }
            : {
                order_type: "dine_in",
                table_code: tableCode,
                customer_name: `ลูกค้า QR โต๊ะ ${tableCode}`,
                items: cart.map((l) => ({
                  menu_item_id: l.menuItem.id,
                  item_name: l.menuItem.name,
                  station: l.menuItem.station,
                  quantity: l.quantity,
                  unit_price: l.menuItem.price,
                  options: l.options,
                  note: l.note,
                })),
              }
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setOnlineError(data.error || "ไม่สามารถสร้างออเดอร์ได้");
        return;
      }

      setCart([]);
      setShowCartSheet(false);
      setActiveTab("orders");

      if (isOnlineMode && data.order) {
        setActiveOnlineOrderNo(data.order.order_no);
        setTableOrders([data.order]);
        if (onlineRequirePrepay) {
          setPayingOrder(data.order);
          setBannerMsg(
            "สร้างรายการแล้ว กรุณาชำระเงินผ่านพร้อมเพย์เพื่อยืนยันออเดอร์เข้าครัว"
          );
        } else {
          setBannerMsg("ส่งออเดอร์ออนไลน์เข้าครัวแล้ว!");
        }
        setTimeout(() => setBannerMsg(null), 6000);
        await loadAll();
      } else {
        setBannerMsg("ส่งออเดอร์เข้าครัวและบาร์น้ำแล้ว! รอเสิร์ฟสักครู่");
        setTimeout(() => setBannerMsg(null), 4000);
        await loadAll();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const statusText = (s: Order["status"]) => {
    switch (s) {
      case "pending":
        return "รอรับออเดอร์";
      case "preparing":
        return "กำลังปรุง / ชงเครื่องดื่ม";
      case "ready":
        return "พร้อมเสิร์ฟ";
      case "served":
      case "completed":
        return "เสิร์ฟแล้ว";
      default:
        return s;
    }
  };

  const resolvedLogo = resolveAssetUrl(settings?.logo_url);

  return (
    <div className="customer-shell">
      <header className="customer-hero">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 11,
                background: resolvedLogo ? "#ffffff" : "rgba(255,255,255,0.14)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                flexShrink: 0,
              }}
            >
              {resolvedLogo ? (
                <img
                  src={resolvedLogo}
                  alt={settings?.shop_name || "โรงเรือน"}
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <Coffee size={20} />
              )}
            </div>
            <div>
              <h1 style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.2 }}>
                {settings?.shop_name || "โรงเรือน"}
              </h1>
              <div style={{ fontSize: 12, opacity: 0.85 }}>
                {isOnlineMode
                  ? "สั่งอาหารและเครื่องดื่มออนไลน์"
                  : settings?.shop_subtitle || "สแกนสั่งอาหารและเครื่องดื่มจากโต๊ะ"}
              </div>
            </div>
          </div>
          <span
            className="mono"
            style={{
              padding: "5px 12px",
              borderRadius: 999,
              background: isOnlineMode ? "#113566" : "var(--accent)",
              color: "#fff",
              fontWeight: 700,
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            {isOnlineMode ? "สั่งออนไลน์" : `โต๊ะ ${tableCode}`}
          </span>
        </div>

        {(settings?.shop_description ||
          settings?.opening_hours ||
          settings?.social_contact) && (
          <div
            style={{
              marginTop: 10,
              padding: "8px 11px",
              borderRadius: 10,
              background: "rgba(255,255,255,0.09)",
              fontSize: 11.5,
              lineHeight: 1.45,
              color: "rgba(253,248,242,0.9)",
              display: "grid",
              gap: 3,
            }}
          >
            {settings?.shop_description && <div>{settings.shop_description}</div>}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "4px 12px",
                opacity: 0.85,
                fontSize: 11,
              }}
            >
              {settings?.opening_hours && (
                <span>
                  <Clock size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  {settings.opening_hours}
                </span>
              )}
              {settings?.social_contact && (
                <span>
                  <Wifi size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  {settings.social_contact}
                </span>
              )}
            </div>
          </div>
        )}

        <div
          className="segmented"
          style={{ marginTop: 14, background: "rgba(255,255,255,0.12)" }}
        >
          <button
            type="button"
            className={activeTab === "menu" ? "active" : ""}
            style={activeTab !== "menu" ? { color: "#e8ddd1" } : undefined}
            onClick={() => setActiveTab("menu")}
          >
            เมนูอาหาร & กาแฟ
          </button>
          <button
            type="button"
            className={activeTab === "orders" ? "active" : ""}
            style={activeTab !== "orders" ? { color: "#e8ddd1" } : undefined}
            onClick={() => setActiveTab("orders")}
          >
            {isOnlineMode ? "ออเดอร์ของฉัน" : "สถานะออเดอร์"} ({unpaidOrders.length})
          </button>
        </div>
      </header>

      <div style={{ padding: 14 }}>
        {isOnlineMode && onlineRequirePrepay && onlineOrderEnabled && (
          <div
            className="card"
            style={{
              padding: "10px 12px",
              marginBottom: 12,
              background: "rgba(17, 53, 102, 0.08)",
              borderColor: "rgba(17, 53, 102, 0.25)",
              fontSize: 12.5,
              color: "#113566",
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <QrCode size={16} style={{ flexShrink: 0 }} />
            <span>
              <strong>โหมดออเดอร์ออนไลน์:</strong> กรุณาชำระเงินผ่าน PromptPay และแนบสลิปให้เรียบร้อยก่อน ออเดอร์จึงจะส่งเข้าครัว
            </span>
          </div>
        )}

        {isOnlineMode && settings && !onlineOrderEnabled && (
          <div
            className="card card-pad"
            style={{
              textAlign: "center",
              marginBottom: 14,
              borderColor: "var(--crimson)",
              background: "rgba(181, 56, 42, 0.06)",
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 15, color: "var(--crimson)", marginBottom: 4 }}>
              ขณะนี้ร้านปิดรับออเดอร์ออนไลน์ชั่วคราว
            </div>
            <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
              {settings.opening_hours || "กรุณาลองใหม่อีกครั้งในเวลาทำการ หรือติดต่อทางร้านโดยตรง"}
            </div>
          </div>
        )}

        {bannerMsg && (
          <div className="slip-result ok" style={{ marginBottom: 14 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontWeight: 600,
              }}
            >
              <CheckCircle2 size={16} />
              <span>{bannerMsg}</span>
            </div>
          </div>
        )}

        {activeTab === "menu" ? (
          <>
            <div
              className="category-pills"
              style={{
                marginBottom: 14,
                flexWrap: "nowrap",
                overflowX: "auto",
                paddingBottom: 4,
              }}
            >
              <button
                type="button"
                className={`cat-pill ${selectedCat === "all" ? "active" : ""}`}
                onClick={() => setSelectedCat("all")}
              >
                แนะนำทั้งหมด
              </button>
              {categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`cat-pill ${selectedCat === c.id ? "active" : ""}`}
                  onClick={() => setSelectedCat(c.id)}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {filteredMenu.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="card"
                  onClick={() => openCustomizer(item)}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "104px 1fr",
                    gap: 12,
                    padding: 10,
                    textAlign: "left",
                    alignItems: "center",
                  }}
                >
                  <img
                    src={resolveAssetUrl(item.image_url)}
                    alt={item.name}
                    style={{
                      width: 104,
                      height: 84,
                      objectFit: "cover",
                      borderRadius: 10,
                    }}
                  />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>
                      {item.name}
                    </div>
                    <div
                      style={{
                        fontSize: 12,
                        color: "var(--ink-muted)",
                        marginTop: 2,
                        lineHeight: 1.35,
                      }}
                    >
                      {item.description}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 8,
                      }}
                    >
                      <span
                        className="mono"
                        style={{ fontWeight: 700, color: "var(--accent)" }}
                      >
                        ฿{item.price.toLocaleString("th-TH")}
                      </span>
                      <span className="menu-add-icon">
                        <Plus size={15} />
                      </span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {tableOrders.length === 0 ? (
              <div
                className="card card-pad"
                style={{ textAlign: "center", color: "var(--ink-muted)" }}
              >
                {isOnlineMode
                  ? "ยังไม่มีออเดอร์ในรอบนี้ กรุณาเลือกเมนูและกดสั่งอาหาร"
                  : `ยังไม่มีรายการสั่งอาหารสำหรับโต๊ะ ${tableCode}`}
              </div>
            ) : (
              tableOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="card card-pad"
                  style={{ display: "flex", flexDirection: "column", gap: 10 }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div
                        className="mono"
                        style={{ fontWeight: 700, fontSize: 14 }}
                      >
                        {ord.order_no}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                        <Clock size={11} style={{ verticalAlign: "middle" }} />{" "}
                        {ord.created_at}
                      </div>
                    </div>
                    <span
                      className={`badge ${
                        ord.payment_status === "paid"
                          ? "badge-matcha"
                          : ord.payment_status === "pending_verification"
                            ? "badge-navy"
                            : "badge-amber"
                      }`}
                    >
                      {ord.payment_status === "paid"
                        ? "ชำระแล้ว"
                        : ord.payment_status === "pending_verification"
                          ? "กำลังตรวจสลิป"
                          : statusText(ord.status)}
                    </span>
                  </div>

                  <div
                    style={{
                      borderTop: "1px dashed var(--border-soft)",
                      paddingTop: 8,
                      display: "grid",
                      gap: 6,
                    }}
                  >
                    {ord.items.map((it) => (
                      <div
                        key={it.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 13,
                        }}
                      >
                        <div>
                          <strong>{it.quantity}x</strong> {it.item_name}
                          {it.options_summary && (
                            <div
                              style={{ fontSize: 11, color: "var(--ink-muted)" }}
                            >
                              {it.options_summary}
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
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                        ยอดรวมสุทธิ (รวม VAT)
                      </div>
                      <div
                        className="mono"
                        style={{
                          fontWeight: 700,
                          fontSize: 18,
                          color: "var(--accent)",
                        }}
                      >
                        ฿
                        {ord.total.toLocaleString("th-TH", {
                          minimumFractionDigits: 2,
                        })}
                      </div>
                    </div>

                    {ord.payment_status !== "paid" ? (
                      isOnlineMode || tableInfo?.allow_promptpay ? (
                        <button
                          type="button"
                          className="btn btn-promptpay btn-sm"
                          onClick={() => setPayingOrder(ord)}
                        >
                          <QrCode size={14} />
                          {ord.payment_status === "pending_verification"
                            ? "ดูสถานะ / แนบสลิปใหม่"
                            : "ชำระเงินพร้อมเพย์"}
                        </button>
                      ) : (
                        <span
                          className="badge badge-sand"
                          style={{ padding: "6px 12px", fontSize: 12.5 }}
                        >
                          <Store size={14} />
                          ชำระเงินที่เคาน์เตอร์
                        </span>
                      )
                    ) : (
                      <span className="badge badge-matcha">
                        <CheckCircle2 size={14} />
                        ชำระเงินสมบูรณ์
                      </span>
                    )}
                  </div>
                  {isOnlineMode && onlineRequirePrepay && ord.payment_status !== "paid" && (
                    <div
                      style={{
                        fontSize: 12,
                        padding: "7px 10px",
                        borderRadius: 8,
                        background:
                          ord.payment_status === "pending_verification"
                            ? "rgba(17, 53, 102, 0.08)"
                            : "rgba(196, 127, 23, 0.12)",
                        color:
                          ord.payment_status === "pending_verification"
                            ? "#113566"
                            : "#8c5708",
                      }}
                    >
                      {ord.payment_status === "pending_verification"
                        ? "ส่งสลิปแล้ว — รอทางร้านตรวจสอบสลิปก่อนเริ่มปรุงออเดอร์ครับ"
                        : "ยังไม่ส่งเข้าครัว — กรุณากดปุ่ม 'ชำระเงินพร้อมเพย์' และแนบสลิปเพื่อยืนยันออเดอร์"}
                    </div>
                  )}
                  {isOnlineMode && ord.payment_status === "paid" && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm btn-block"
                      onClick={() => {
                        setActiveOnlineOrderNo(null);
                        setTableOrders([]);
                        setActiveTab("menu");
                      }}
                    >
                      สั่งออเดอร์ใหม่
                    </button>
                  )}
                </div>
              ))
            )}

            {/* Phone-based Read-Only Order History Lookup (Online Mode) */}
            {isOnlineMode && (
              <div
                className="card card-pad"
                id="online-phone-history-card"
                style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 4 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <History size={16} color="var(--accent)" />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      เช็คประวัติ & ติดตามออเดอร์ด้วยเบอร์โทร
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      แสดงเฉพาะออเดอร์ที่ชำระเงินหรือส่งสลิปแล้ว (โหมดดูประวัติเท่านั้น)
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleSearchPhoneHistory}
                  style={{ display: "flex", gap: 8 }}
                >
                  <div style={{ position: "relative", flex: 1 }}>
                    <Phone
                      size={14}
                      style={{
                        position: "absolute",
                        left: 10,
                        top: "50%",
                        transform: "translateY(-50%)",
                        color: "var(--ink-muted)",
                      }}
                    />
                    <input
                      id="online-phone-history-input"
                      className="input mono"
                      style={{ paddingLeft: 32, width: "100%" }}
                      placeholder="กรอกเบอร์โทร เช่น 0812345678"
                      value={phoneQuery}
                      onChange={(e) => setPhoneQuery(e.target.value)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={phoneSearching}
                  >
                    <Search size={14} />
                    {phoneSearching ? "กำลังค้นหา..." : "ค้นหา"}
                  </button>
                </form>

                {phoneLookupError && (
                  <div style={{ fontSize: 12, color: "var(--crimson)", fontWeight: 500 }}>
                    {phoneLookupError}
                  </div>
                )}

                {phoneHistory !== null && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 12,
                        color: "var(--ink-muted)",
                      }}
                    >
                      <span>พบประวัติ {phoneHistory.length} รายการ</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ fontSize: 11.5, padding: "2px 8px" }}
                        onClick={() => {
                          setPhoneHistory(null);
                          setPhoneQuery("");
                        }}
                      >
                        ซ่อนประวัติ
                      </button>
                    </div>

                    {phoneHistory.length === 0 ? (
                      <div
                        style={{
                          textAlign: "center",
                          fontSize: 12.5,
                          color: "var(--ink-muted)",
                          padding: "12px 0",
                        }}
                      >
                        ไม่พบประวัติออเดอร์ที่ชำระเงินแล้วสำหรับเบอร์นี้
                      </div>
                    ) : (
                      phoneHistory.map((hist) => (
                        <div
                          key={hist.id}
                          style={{
                            padding: 12,
                            borderRadius: 10,
                            border: "1px solid var(--border-soft)",
                            background: "var(--bg-subtle)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 8,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: 8,
                            }}
                          >
                            <div>
                              <div className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                                {hist.order_no}
                              </div>
                              <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                {hist.created_at}
                              </div>
                            </div>
                            <span
                              className={`badge ${
                                hist.payment_status === "paid"
                                  ? "badge-matcha"
                                  : "badge-navy"
                              }`}
                            >
                              {hist.payment_status === "pending_verification"
                                ? "รอตรวจสอบสลิป"
                                : `ชำระแล้ว • ${statusText(hist.status)}`}
                            </span>
                          </div>

                          <div
                            style={{
                              borderTop: "1px dashed var(--border-soft)",
                              paddingTop: 6,
                              display: "grid",
                              gap: 4,
                            }}
                          >
                            {hist.items.map((it) => (
                              <div
                                key={it.id}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  fontSize: 12.5,
                                }}
                              >
                                <div>
                                  <strong>{it.quantity}×</strong> {it.item_name}
                                  {it.options_summary && (
                                    <span style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                      {" "}
                                      ({it.options_summary})
                                    </span>
                                  )}
                                </div>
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
                              paddingTop: 6,
                              fontSize: 12.5,
                            }}
                          >
                            <span style={{ color: "var(--ink-muted)" }}>ยอดสุทธิ</span>
                            <strong className="mono" style={{ color: "var(--accent)" }}>
                              ฿
                              {hist.total.toLocaleString("th-TH", {
                                minimumFractionDigits: 2,
                              })}
                            </strong>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating Cart Bar */}
      {cartCount > 0 && activeTab === "menu" && (
        <div className="customer-floating-bar">
          <button
            type="button"
            className="btn btn-espresso btn-lg btn-block"
            style={{
              justifyContent: "space-between",
              borderRadius: 14,
              boxShadow: "var(--shadow-lg)",
            }}
            onClick={() => setShowCartSheet(true)}
          >
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
            >
              <ShoppingBag size={18} />
              ดูตะกร้า ({cartCount} รายการ)
            </span>
            <span className="mono">฿{cartTotal.toLocaleString("th-TH")}</span>
          </button>
        </div>
      )}

      {/* Customizer Modal */}
      {customizing && (
        <div className="modal-backdrop" onClick={() => setCustomizing(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>{customizing.name}</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setCustomizing(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {customizing.option_groups.map((g) => (
                <div key={g.id} style={{ display: "grid", gap: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{g.name}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {g.choices.map((ch) => {
                      const active = (draftOptions[g.id] || []).some(
                        (s) => s.choiceLabel === ch.label
                      );
                      return (
                        <button
                          key={ch.label}
                          type="button"
                          className={`cat-pill ${active ? "active" : ""}`}
                          onClick={() => {
                            setDraftOptions((prev) => {
                              const cur = prev[g.id] || [];
                              if (g.multi) {
                                const has = cur.some(
                                  (x) => x.choiceLabel === ch.label
                                );
                                return {
                                  ...prev,
                                  [g.id]: has
                                    ? cur.filter(
                                        (x) => x.choiceLabel !== ch.label
                                      )
                                    : [
                                        ...cur,
                                        {
                                          groupName: g.name,
                                          choiceLabel: ch.label,
                                          priceDelta: ch.priceDelta,
                                        },
                                      ],
                                };
                              }
                              return {
                                ...prev,
                                [g.id]: [
                                  {
                                    groupName: g.name,
                                    choiceLabel: ch.label,
                                    priceDelta: ch.priceDelta,
                                  },
                                ],
                              };
                            });
                          }}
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
                <label>คำบรรยาย / หมายเหตุถึงครัวหรือบาร์น้ำตามต้องการ</label>
                <textarea
                  rows={2}
                  className="input"
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  placeholder="พิมพ์คำบรรยายหรือคำขอพิเศษ เช่น ไม่ใส่ผักชี, แยกน้ำแข็ง, หวานน้อย..."
                />
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <span>จำนวน</span>
                <div className="qty-control">
                  <button
                    type="button"
                    onClick={() => setDraftQty((q) => Math.max(1, q - 1))}
                  >
                    <Minus size={14} />
                  </button>
                  <span className="mono">{draftQty}</span>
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
                className="btn btn-primary btn-block"
                onClick={() => {
                  addLine(
                    customizing,
                    draftQty,
                    Object.values(draftOptions).flat(),
                    draftNote
                  );
                  setCustomizing(null);
                }}
              >
                เพิ่มลงตะกร้า
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cart Review Sheet */}
      {showCartSheet && (
        <div className="modal-backdrop" onClick={() => setShowCartSheet(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>
                {isOnlineMode
                  ? "ยืนยันออเดอร์ออนไลน์ & ชำระเงิน"
                  : `ยืนยันรายการสั่ง โต๊ะ ${tableCode}`}
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowCartSheet(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ gap: 12 }}>
              {cart.map((l) => (
                <div
                  key={l.key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingBottom: 10,
                    borderBottom: "1px dashed var(--border-soft)",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{l.menuItem.name}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      {l.options.map((o) => o.choiceLabel).join(" • ")}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div className="qty-control">
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev
                              .map((x) =>
                                x.key === l.key
                                  ? { ...x, quantity: x.quantity - 1 }
                                  : x
                              )
                              .filter((x) => x.quantity > 0)
                          )
                        }
                      >
                        <Minus size={12} />
                      </button>
                      <span className="mono">{l.quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.map((x) =>
                              x.key === l.key
                                ? { ...x, quantity: x.quantity + 1 }
                                : x
                            )
                          )
                        }
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="mono" style={{ fontWeight: 600 }}>
                      ฿{(l.unitPrice * l.quantity).toLocaleString("th-TH")}
                    </span>
                  </div>
                </div>
              ))}

              {isOnlineMode && (
                <div
                  style={{
                    display: "grid",
                    gap: 10,
                    paddingTop: 6,
                    borderTop: "1px solid var(--border-soft)",
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    ข้อมูลผู้สั่ง & วิธีรับสินค้า
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    <div className="field">
                      <label htmlFor="online-name">ชื่อผู้สั่ง *</label>
                      <input
                        id="online-name"
                        className="input"
                        value={onlineName}
                        onChange={(e) => setOnlineName(e.target.value)}
                        placeholder="เช่น คุณเมย์"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="online-phone">เบอร์โทร *</label>
                      <input
                        id="online-phone"
                        className="input mono"
                        value={onlinePhone}
                        onChange={(e) => setOnlinePhone(e.target.value)}
                        placeholder="08x-xxx-xxxx"
                      />
                    </div>
                  </div>
                  <div className="segmented">
                    <button
                      type="button"
                      className={onlineFulfillment === "pickup" ? "active" : ""}
                      onClick={() => setOnlineFulfillment("pickup")}
                    >
                      มารับเองที่ร้าน (Pickup)
                    </button>
                    <button
                      type="button"
                      className={onlineFulfillment === "delivery" ? "active" : ""}
                      onClick={() => setOnlineFulfillment("delivery")}
                    >
                      จัดส่ง (Delivery)
                    </button>
                  </div>
                  {onlineFulfillment === "delivery" && (
                    <div className="field">
                      <label htmlFor="online-address">ที่อยู่จัดส่ง / จุดสังเกต *</label>
                      <textarea
                        id="online-address"
                        className="input"
                        rows={2}
                        value={onlineAddress}
                        onChange={(e) => setOnlineAddress(e.target.value)}
                        placeholder="บ้านเลขที่ ซอย อาคาร หรือลิงก์ Google Maps..."
                      />
                    </div>
                  )}
                  <div className="field">
                    <label htmlFor="online-note">หมายเหตุเพิ่มเติม (ถ้ามี)</label>
                    <input
                      id="online-note"
                      className="input"
                      value={onlineNote}
                      onChange={(e) => setOnlineNote(e.target.value)}
                      placeholder="เช่น แยกน้ำแข็ง, รับช้อนส้อม, มารับเวลา 12:30..."
                    />
                  </div>
                  {onlineError && (
                    <div
                      style={{
                        color: "var(--crimson)",
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}
                    >
                      {onlineError}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className={`btn ${
                  isOnlineMode && onlineRequirePrepay ? "btn-promptpay" : "btn-primary"
                } btn-lg btn-block`}
                disabled={submitting || (isOnlineMode && !onlineOrderEnabled)}
                onClick={placeOrder}
              >
                {isOnlineMode && onlineRequirePrepay ? (
                  <QrCode size={16} />
                ) : (
                  <Sparkles size={16} />
                )}
                {submitting
                  ? "กำลังสร้างรายการ..."
                  : isOnlineMode && onlineRequirePrepay
                    ? `ชำระเงินพร้อมเพย์ก่อนสั่ง (฿${cartTotal.toLocaleString("th-TH")})`
                    : `ส่งออเดอร์เข้าครัว (฿${cartTotal.toLocaleString("th-TH")})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {payingOrder && (
        <PaymentModal
          order={payingOrder}
          settings={settings}
          customerMode
          onClose={() => setPayingOrder(null)}
          onPaid={async () => {
            setPayingOrder(null);
            setBannerMsg("ชำระเงินพร้อมเพย์เรียบร้อยแล้ว ขอบคุณครับ!");
            setTimeout(() => setBannerMsg(null), 5000);
            await loadAll();
          }}
          onOrderUpdated={async () => {
            await loadAll();
          }}
        />
      )}
    </div>
  );
}

export default function CustomerTableOrderView({
  tableCodeProp,
}: {
  tableCodeProp?: string;
}) {
  return (
    <Suspense
      fallback={
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "var(--ink-secondary)",
          }}
        >
          กำลังโหลดเมนู...
        </div>
      }
    >
      <CustomerTableOrderInner tableCodeProp={tableCodeProp} />
    </Suspense>
  );
}
