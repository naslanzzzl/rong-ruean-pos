"use client";

import { useState } from "react";
import {
  Award,
  CheckCircle2,
  Download,
  Loader2,
  Printer,
  Usb,
  Wifi,
  X,
} from "lucide-react";
import {
  canvasToEscPosRaster,
  printViaWebSerial,
  printViaWebUsb,
  renderReceiptCanvas,
} from "@/lib/escpos-client";
import type { Order, OrderSplit, ShopSettings } from "@/lib/types";

interface ReceiptModalProps {
  order: Order;
  settings: ShopSettings | null;
  initialSplitId?: number | null;
  onClose: () => void;
}

export default function ReceiptModal({
  order,
  settings,
  initialSplitId = null,
  onClose,
}: ReceiptModalProps) {
  const [selectedSplitId, setSelectedSplitId] = useState<number | "full">(
    initialSplitId ?? "full"
  );
  const [printingEscPos, setPrintingEscPos] = useState(false);
  const [printStatus, setPrintStatus] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  const activeSplit: OrderSplit | null =
    selectedSplitId === "full"
      ? null
      : order.splits.find((s) => s.id === selectedSplitId) || null;

  const effectiveMethod = activeSplit
    ? activeSplit.payment_method
    : order.payment_method;

  const paymentLabel =
    effectiveMethod === "promptpay"
      ? "พร้อมเพย์ (PromptPay)"
      : effectiveMethod === "card"
        ? "บัตรเครดิต/เดบิต"
        : effectiveMethod === "cash"
          ? "เงินสด"
          : order.payment_status === "partial"
            ? "ชำระแยกบิลบางส่วน"
            : "รอชำระเงิน";

  const paperWidthMm = settings?.printer_paper_width === 58 ? 58 : 80;
  const printerMode = settings?.printer_mode || "webusb";

  const handleEscPosPrint = async () => {
    if (!settings) {
      window.print();
      return;
    }
    setPrintingEscPos(true);
    setPrintStatus(null);

    try {
      const openDrawer =
        Boolean(settings.printer_cash_drawer) && effectiveMethod === "cash";
      const autoCut = Boolean(settings.printer_auto_cut);

      if (printerMode === "browser") {
        window.print();
        setPrintStatus({
          ok: true,
          msg: `เปิดหน้าต่างพิมพ์ใบเสร็จขนาด ${paperWidthMm}mm แล้ว`,
        });
        return;
      }

      const canvas = renderReceiptCanvas({
        order,
        split: activeSplit,
        settings,
      });
      const rasterPayload = canvasToEscPosRaster(canvas, autoCut, openDrawer);

      if (printerMode === "webusb") {
        await printViaWebUsb(rasterPayload);
        setPrintStatus({
          ok: true,
          msg: `ส่งคำสั่งพิมพ์ ESC/POS ผ่าน USB (${rasterPayload.length.toLocaleString()} bytes) สำเร็จ`,
        });
      } else if (printerMode === "webserial") {
        await printViaWebSerial(rasterPayload);
        setPrintStatus({
          ok: true,
          msg: `ส่งคำสั่งพิมพ์ ESC/POS ผ่าน Serial/Bluetooth (${rasterPayload.length.toLocaleString()} bytes) สำเร็จ`,
        });
      } else if (printerMode === "network") {
        // Convert Uint8Array to base64
        let binary = "";
        for (let i = 0; i < rasterPayload.length; i++) {
          binary += String.fromCharCode(rasterPayload[i]);
        }
        const rawBase64 = btoa(binary);

        const res = await fetch("/api/printer/escpos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_network",
            orderId: order.id,
            splitId: activeSplit?.id ?? null,
            rawBase64,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "ส่งคำสั่งพิมพ์เครือข่ายไม่สำเร็จ");
        }
        setPrintStatus({ ok: true, msg: data.message });
      }
    } catch (err) {
      setPrintStatus({
        ok: false,
        msg:
          err instanceof Error
            ? err.message
            : "ไม่พบเครื่องพิมพ์ความร้อน — สามารถกด 'พิมพ์ผ่านเบราว์เซอร์' หรือ 'ดาวน์โหลด .bin' แทนได้",
      });
    } finally {
      setPrintingEscPos(false);
    }
  };

  const handleDownloadEscPosBin = async () => {
    try {
      const res = await fetch("/api/printer/escpos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          orderId: order.id,
          splitId: activeSplit?.id ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.base64) {
        throw new Error(data.error || "สร้างไฟล์ ESC/POS ไม่สำเร็จ");
      }
      const binStr = atob(data.base64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${order.order_no}${activeSplit ? `-split-${activeSplit.split_no}` : ""}.escpos.bin`;
      a.click();
      URL.revokeObjectURL(url);
      setPrintStatus({
        ok: true,
        msg: `ดาวน์โหลดชุดคำสั่ง ESC/POS (${data.byteLength} bytes, TIS-620 + Cut) เรียบร้อย`,
      });
    } catch (err) {
      setPrintStatus({
        ok: false,
        msg: err instanceof Error ? err.message : "ดาวน์โหลดไม่สำเร็จ",
      });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>ใบเสร็จรับเงิน • {settings?.shop_name || "โรงเรือน"}</h2>
            <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
              รองรับเครื่องพิมพ์ความร้อน ESC/POS ({paperWidthMm}mm •{" "}
              {printerMode === "network"
                ? `LAN ${settings?.printer_ip}:${settings?.printer_port}`
                : printerMode.toUpperCase()}
              )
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

        <div className="modal-body" style={{ background: "#f4efe8" }}>
          {/* Split receipt selector if bill was split */}
          {order.splits && order.splits.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`cat-pill ${selectedSplitId === "full" ? "active" : ""}`}
                onClick={() => setSelectedSplitId("full")}
              >
                ใบเสร็จรวมทั้งบิล
              </button>
              {order.splits.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  className={`cat-pill ${selectedSplitId === sp.id ? "active" : ""}`}
                  onClick={() => setSelectedSplitId(sp.id)}
                >
                  {sp.label} (฿{sp.amount.toFixed(2)})
                </button>
              ))}
            </div>
          )}

          {printStatus && (
            <div className={`slip-result ${printStatus.ok ? "ok" : "pending"}`}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                {printStatus.ok && <CheckCircle2 size={15} />}
                <span>{printStatus.msg}</span>
              </div>
            </div>
          )}

          <div
            className="receipt-paper printable-area"
            style={{ maxWidth: paperWidthMm === 58 ? 250 : 320 }}
          >
            <div style={{ textAlign: "center", marginBottom: 8 }}>
              {settings?.logo_url && (
                <div style={{ marginBottom: 6 }}>
                  <img
                    src={settings.logo_url}
                    alt={settings.shop_name || "โลโก้ร้าน"}
                    style={{
                      width: 56,
                      height: 56,
                      objectFit: "contain",
                      borderRadius: 10,
                      margin: "0 auto",
                    }}
                  />
                </div>
              )}
              <div style={{ fontWeight: 700, fontSize: 17 }}>
                {settings?.shop_name || "โรงเรือน"}
              </div>
              {settings?.shop_subtitle && (
                <div style={{ fontSize: 11, color: "#555" }}>
                  {settings.shop_subtitle}
                </div>
              )}
              {settings?.address && (
                <div style={{ fontSize: 11, color: "#555" }}>
                  {settings.address}
                </div>
              )}
              <div style={{ fontSize: 11, color: "#555" }}>
                โทร {settings?.phone || "-"}
                {settings?.tax_id ? ` | TAX ID: ${settings.tax_id}` : ""}
              </div>
              {settings?.opening_hours && (
                <div style={{ fontSize: 10.5, color: "#666", marginTop: 2 }}>
                  {settings.opening_hours}
                </div>
              )}
              {settings?.social_contact && (
                <div style={{ fontSize: 10.5, color: "#666" }}>
                  {settings.social_contact}
                </div>
              )}
              <div style={{ fontWeight: 600, fontSize: 12, marginTop: 6 }}>
                {activeSplit
                  ? `ใบเสร็จแยกบิล (${activeSplit.label})`
                  : "ใบเสร็จรับเงินอย่างย่อ (ABB)"}
              </div>
            </div>

            <div className="receipt-divider" />

            <div style={{ fontSize: 12, display: "grid", gap: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>เลขที่บิล</span>
                <span className="mono">{order.order_no}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>วันที่/เวลา</span>
                <span className="mono">{order.paid_at || order.created_at}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>ประเภท</span>
                <span>
                  {order.table_code
                    ? `ทานที่ร้าน (${order.table_name || order.table_code})`
                    : "สั่งกลับบ้าน"}
                </span>
              </div>
              {order.member_name && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>สมาชิก</span>
                  <span>
                    {order.member_name} ({order.member_phone})
                  </span>
                </div>
              )}
            </div>

            <div className="receipt-divider" />

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {activeSplit && activeSplit.items.length > 0
                ? activeSplit.items.map((sItem, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontWeight: 500,
                      }}
                    >
                      <span>
                        {sItem.quantity}x {sItem.item_name}
                      </span>
                      <span className="mono">฿{sItem.amount.toFixed(2)}</span>
                    </div>
                  ))
                : order.items.map((item) => (
                    <div key={item.id}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          fontWeight: 500,
                        }}
                      >
                        <span>
                          {item.quantity}x {item.item_name}
                        </span>
                        <span className="mono">
                          ฿
                          {item.item_total.toLocaleString("th-TH", {
                            minimumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                      {item.options_summary && (
                        <div
                          style={{ fontSize: 11, color: "#666", paddingLeft: 14 }}
                        >
                          {item.options_summary}
                        </div>
                      )}
                    </div>
                  ))}
            </div>

            <div className="receipt-divider" />

            {activeSplit ? (
              <div style={{ display: "grid", gap: 3, fontSize: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>ยอดรวมทั้งบิล</span>
                  <span className="mono">฿{order.total.toFixed(2)}</span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 15,
                    fontWeight: 700,
                    marginTop: 4,
                    paddingTop: 6,
                    borderTop: "1px solid #ccc",
                  }}
                >
                  <span>ยอดชำระ ({activeSplit.label})</span>
                  <span className="mono">
                    ฿
                    {activeSplit.amount.toLocaleString("th-TH", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>
            ) : (
              <div style={{ display: "grid", gap: 3, fontSize: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>ยอดรวมสินค้า</span>
                  <span className="mono">
                    ฿
                    {order.subtotal.toLocaleString("th-TH", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
                {order.discount > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>ส่วนลด</span>
                    <span className="mono">-฿{order.discount.toFixed(2)}</span>
                  </div>
                )}
                {order.points_discount > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>แลกแต้มสมาชิก ({order.points_redeemed} แต้ม)</span>
                    <span className="mono">
                      -฿{order.points_discount.toFixed(2)}
                    </span>
                  </div>
                )}
                {order.service_charge > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Service Charge</span>
                    <span className="mono">
                      ฿{order.service_charge.toFixed(2)}
                    </span>
                  </div>
                )}
                {order.vat > 0 && (
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>VAT {settings?.vat_rate ?? 7}%</span>
                    <span className="mono">฿{order.vat.toFixed(2)}</span>
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 15,
                    fontWeight: 700,
                    marginTop: 4,
                    paddingTop: 6,
                    borderTop: "1px solid #ccc",
                  }}
                >
                  <span>ยอดสุทธิ</span>
                  <span className="mono">
                    ฿
                    {order.total.toLocaleString("th-TH", {
                      minimumFractionDigits: 2,
                    })}
                  </span>
                </div>
              </div>
            )}

            <div className="receipt-divider" />

            <div style={{ fontSize: 12, display: "grid", gap: 2 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>ชำระโดย</span>
                <strong>{paymentLabel}</strong>
              </div>
              {!activeSplit && order.splits.length > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>รูปแบบบิล</span>
                  <span>แยกบิล ({order.splits.length} ส่วน)</span>
                </div>
              )}
              {!activeSplit && order.latest_payment?.cash_received != null && (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>รับเงินสด</span>
                    <span className="mono">
                      ฿{Number(order.latest_payment.cash_received).toFixed(2)}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>เงินทอน</span>
                    <span className="mono">
                      ฿{Number(order.latest_payment.change_amount || 0).toFixed(2)}
                    </span>
                  </div>
                </>
              )}
              {(activeSplit?.slip_ref || order.latest_payment?.slip_ref) && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Ref สลิป</span>
                  <span className="mono">
                    {activeSplit?.slip_ref || order.latest_payment?.slip_ref}
                  </span>
                </div>
              )}
            </div>

            {order.member_id && !activeSplit && (
              <>
                <div className="receipt-divider" />
                <div
                  style={{
                    fontSize: 11.5,
                    display: "grid",
                    gap: 2,
                    background: "#faf6f0",
                    padding: "6px 8px",
                    borderRadius: 6,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      fontWeight: 600,
                    }}
                  >
                    <Award size={13} />
                    <span>รายการแต้มสมาชิก โรงเรือน</span>
                  </div>
                  {order.points_redeemed > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span>ใช้แต้มบิลนี้</span>
                      <span className="mono">-{order.points_redeemed} แต้ม</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>แต้มได้รับใหม่</span>
                    <span className="mono">+{order.points_earned} แต้ม</span>
                  </div>
                  {order.member_points != null && (
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontWeight: 700,
                      }}
                    >
                      <span>แต้มสะสมคงเหลือ</span>
                      <span className="mono">{order.member_points} แต้ม</span>
                    </div>
                  )}
                </div>
              </>
            )}

            <div
              style={{
                textAlign: "center",
                fontSize: 11,
                color: "#555",
                marginTop: 14,
                whiteSpace: "pre-line",
              }}
            >
              {settings?.receipt_footer ||
                `ขอบคุณที่แวะมา ${settings?.shop_name || "โรงเรือน"}`}
            </div>
          </div>
        </div>

        <div
          className="modal-footer"
          style={{ flexWrap: "wrap", justifyContent: "space-between" }}
        >
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              id="download-escpos-btn"
              className="btn btn-secondary btn-sm"
              onClick={handleDownloadEscPosBin}
              title="ดาวน์โหลดไฟล์คำสั่งดิบ ESC/POS (.bin)"
            >
              <Download size={14} />
              <span>ESC/POS .bin</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => window.print()}
            >
              <Printer size={14} />
              <span>พิมพ์เบราว์เซอร์</span>
            </button>
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              ปิดหน้าต่าง
            </button>
            <button
              type="button"
              id="escpos-print-btn"
              className="btn btn-espresso"
              disabled={printingEscPos}
              onClick={handleEscPosPrint}
            >
              {printingEscPos ? (
                <Loader2 size={16} />
              ) : printerMode === "network" ? (
                <Wifi size={16} />
              ) : (
                <Usb size={16} />
              )}
              <span>พิมพ์ใบเสร็จความร้อน (ESC/POS)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
