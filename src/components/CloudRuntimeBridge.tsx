"use client";

import { useEffect } from "react";
import QRCode from "qrcode";
import { handleBrowserStoreRequest } from "@/lib/browser-pos-store";
import {
  GAS_SESSION_TOKEN_KEY,
  getBasePath,
  getConfiguredGasUrl,
  isStaticPagesBuild,
  loadRepoCloudConfig,
  resolveAssetUrl,
} from "@/lib/cloud-config";
import { buildEscPosReceiptBuffer } from "@/lib/escpos";
import {
  formatPromptPayDisplay,
  generatePromptPayQrDataUrl,
  isEmvCoQrPayload,
} from "@/lib/promptpay";
import type { Member, Order, PromptPayType, ShopSettings } from "@/lib/types";

const MERCHANT_QR_CACHE_KEY = "rr_pos_merchant_qr_cache_v1";

function saveMerchantQrCache(payload: string, name?: string) {
  if (typeof window === "undefined") return;
  try {
    if (payload && isEmvCoQrPayload(payload)) {
      window.localStorage.setItem(
        MERCHANT_QR_CACHE_KEY,
        JSON.stringify({ payload: payload.trim(), name: name || "" })
      );
    } else {
      window.localStorage.removeItem(MERCHANT_QR_CACHE_KEY);
    }
  } catch {
    // ignore
  }
}

function readMerchantQrCache(): { payload: string; name: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MERCHANT_QR_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { payload?: string; name?: string };
    if (parsed?.payload && isEmvCoQrPayload(parsed.payload)) {
      return { payload: parsed.payload, name: parsed.name || "" };
    }
  } catch {
    // ignore
  }
  return null;
}

function healSettingsMerchantQr(st: ShopSettings | undefined): ShopSettings | undefined {
  if (!st) return st;
  if (st.promptpay_type === "merchant_qr" && !isEmvCoQrPayload(String(st.promptpay_id || ""))) {
    const cached = readMerchantQrCache();
    if (cached) {
      return {
        ...st,
        promptpay_id: cached.payload,
        promptpay_name: st.promptpay_name || cached.name,
      };
    }
  }
  return st;
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("อ่านไฟล์สลิปไม่สำเร็จ"));
    reader.onload = () => resolve(String(reader.result || ""));
    reader.readAsDataURL(file);
  });
}

async function parseIncomingBody(
  init?: RequestInit
): Promise<Record<string, unknown>> {
  const rawBody = init?.body;
  if (!rawBody) return {};
  if (typeof rawBody === "string") {
    try {
      return JSON.parse(rawBody);
    } catch {
      return {};
    }
  }
  if (typeof FormData !== "undefined" && rawBody instanceof FormData) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of rawBody.entries()) {
      if (typeof File !== "undefined" && v instanceof File) {
        if (v.size > 0) {
          out.fileBase64 = await fileToBase64(v);
          out.fileName = v.name || "slip.jpg";
          out.mimeType = v.type || "image/jpeg";
        }
      } else {
        out[k] = String(v);
      }
    }
    return out;
  }
  return {};
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function csvEscape(val: unknown): string {
  const str = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvResponse(
  type: string,
  from: string,
  to: string,
  orders: Order[],
  members: Member[]
): Response {
  const filteredOrders = orders.filter((o) => {
    const day = (o.paid_at || o.created_at || "").slice(0, 10);
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });

  const rows: string[][] = [];
  if (type === "members") {
    rows.push([
      "รหัสสมาชิก",
      "ชื่อสมาชิก",
      "เบอร์โทร",
      "ระดับ",
      "แต้มคงเหลือ",
      "ยอดใช้จ่ายสะสม",
      "จำนวนครั้งที่มา",
      "เข้าใช้ล่าสุด",
    ]);
    for (const m of members) {
      rows.push([
        String(m.id),
        m.name,
        m.phone,
        m.tier,
        String(m.points),
        m.total_spent.toFixed(2),
        String(m.visit_count),
        m.last_visit_at || m.created_at,
      ]);
    }
  } else if (type === "items") {
    rows.push([
      "เลขที่บิล",
      "วันที่เวลา",
      "โต๊ะ",
      "ชื่อเมนู",
      "สเตชั่น",
      "จำนวน",
      "ราคาต่อหน่วย",
      "รวมเป็นเงิน",
      "สถานะชำระ",
    ]);
    for (const o of filteredOrders) {
      for (const it of o.items || []) {
        rows.push([
          o.order_no,
          o.paid_at || o.created_at,
          o.table_code || "สั่งกลับบ้าน",
          it.item_name,
          it.station,
          String(it.quantity),
          it.unit_price.toFixed(2),
          it.item_total.toFixed(2),
          o.payment_status,
        ]);
      }
    }
  } else {
    rows.push([
      "เลขที่บิล",
      "วันที่สร้าง",
      "วันที่ชำระ",
      "ประเภท",
      "โต๊ะ",
      "ลูกค้า/สมาชิก",
      "ยอดก่อนลด",
      "ส่วนลด",
      "ส่วนลดแต้ม",
      "VAT",
      "ยอดสุทธิ",
      "วิธีชำระเงิน",
      "สถานะชำระ",
    ]);
    for (const o of filteredOrders) {
      rows.push([
        o.order_no,
        o.created_at,
        o.paid_at || "",
        o.order_type,
        o.table_code || "-",
        o.member_name || o.customer_name,
        o.subtotal.toFixed(2),
        o.discount.toFixed(2),
        o.points_discount.toFixed(2),
        o.vat.toFixed(2),
        o.total.toFixed(2),
        o.payment_method || "-",
        o.payment_status,
      ]);
    }
  }

  const csvContent =
    "\uFEFF" + rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
  return new Response(csvContent, {
    status: 200,
    headers: { "Content-Type": "text/csv; charset=utf-8" },
  });
}

async function callBackendJson(
  origFetch: typeof window.fetch,
  gasUrl: string,
  method: string,
  route: string,
  query: Record<string, string>,
  body: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> }> {
  if (gasUrl) {
    const sessionToken =
      window.localStorage.getItem(GAS_SESSION_TOKEN_KEY) || "";
    const res = await origFetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        method,
        route,
        query,
        body,
        sessionToken,
      }),
      redirect: "follow",
    });
    const data = (await res.json()) as Record<string, unknown>;
    if (typeof data.sessionToken === "string" && data.sessionToken) {
      window.localStorage.setItem(GAS_SESSION_TOKEN_KEY, data.sessionToken);
    }
    if (data.clearSession) {
      window.localStorage.removeItem(GAS_SESSION_TOKEN_KEY);
    }
    const status = typeof data.__status === "number" ? data.__status : 200;
    return { status, data };
  }

  const localRes = handleBrowserStoreRequest(method, route, query, body);
  return {
    status: localRes.status,
    data: (localRes.data || {}) as Record<string, unknown>,
  };
}

function installFetchBridge() {
  if (typeof window === "undefined") return;
  if (window.__rrOriginalFetch) return;

  const origFetch = window.fetch.bind(window);
  window.__rrOriginalFetch = origFetch;

  // Kick off background check for public/cloud-config.json
  loadRepoCloudConfig().catch(() => {});

  window.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit
  ): Promise<Response> => {
    const rawUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    const base = getBasePath();
    let urlObj: URL;
    try {
      urlObj = new URL(rawUrl, window.location.origin);
    } catch {
      return origFetch(input, init);
    }

    if (urlObj.origin !== window.location.origin) {
      return origFetch(input, init);
    }

    let pathname = urlObj.pathname;
    if (base && pathname.startsWith(`${base}/api/`)) {
      pathname = pathname.slice(base.length);
    }
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }

    if (!pathname.startsWith("/api/")) {
      return origFetch(input, init);
    }

    let gasUrl = getConfiguredGasUrl();
    const staticMode = isStaticPagesBuild();

    if (!gasUrl && staticMode) {
      await loadRepoCloudConfig();
      gasUrl = getConfiguredGasUrl();
    }

    // If running on real Node/Docker server without GAS override, pass through to SQLite backend
    if (!gasUrl && !staticMode) {
      return origFetch(input, init);
    }

    const method = String(init?.method || "GET").toUpperCase();
    const query: Record<string, string> = {};
    urlObj.searchParams.forEach((v, k) => {
      query[k] = v;
    });
    const body = await parseIncomingBody(init);

    // 1. Instant client-side Table QR Generator
    if (pathname === "/api/tables/qr" && method === "GET") {
      const targetUrl = query.url || window.location.origin;
      const qrDataUrl = await QRCode.toDataURL(targetUrl, {
        width: 320,
        margin: 1,
      });
      return jsonResponse({ url: targetUrl, qrDataUrl });
    }

    // 2. Instant client-side PromptPay EMVCo QR Generator
    if (pathname === "/api/promptpay/qr" && method === "POST") {
      try {
        let promptpayId = String(body.promptpayId || "");
        let promptpayType = (body.promptpayType || "phone") as PromptPayType;
        let accountName = String(body.accountName || "โรงเรือน");

        if (!promptpayId) {
          const sRes = await callBackendJson(
            origFetch,
            gasUrl,
            "GET",
            "/api/settings",
            {},
            {}
          );
          const st = healSettingsMerchantQr(
            sRes.data.settings as ShopSettings | undefined
          );
          if (st) {
            promptpayId = st.promptpay_id;
            promptpayType = st.promptpay_type;
            accountName = st.promptpay_name;
          }
        } else if (
          promptpayType === "merchant_qr" &&
          !isEmvCoQrPayload(promptpayId)
        ) {
          const cached = readMerchantQrCache();
          if (cached) {
            promptpayId = cached.payload;
          }
        }
        const amount =
          body.amount !== undefined ? Number(body.amount) : undefined;
        const { payload, qrDataUrl } = await generatePromptPayQrDataUrl(
          promptpayId || "0812345678",
          amount,
          promptpayType
        );
        return jsonResponse({
          payload,
          qrDataUrl,
          accountName,
          promptpayDisplay: formatPromptPayDisplay(
            promptpayId || "0812345678",
            promptpayType
          ),
          promptpayType,
          amount: amount ?? null,
        });
      } catch (err) {
        return jsonResponse(
          {
            error:
              err instanceof Error
                ? err.message
                : "สร้าง PromptPay QR ไม่สำเร็จ",
          },
          400
        );
      }
    }

    // 3. Client-side ESC/POS Binary Generator
    if (pathname === "/api/printer/escpos" && method === "POST") {
      if (body.action === "send_network") {
        return jsonResponse(
          {
            error:
              "เว็บออนไลน์บน GitHub Pages ไม่สามารถยิง TCP Port 9100 ข้ามอินเทอร์เน็ตเข้าวง LAN ได้ กรุณาเลือกโหมด 'พิมพ์ผ่านหน้าต่างเบราว์เซอร์' หรือ 'USB Direct (WebUSB)'",
          },
          400
        );
      }
      const sRes = await callBackendJson(
        origFetch,
        gasUrl,
        "GET",
        "/api/settings",
        {},
        {}
      );
      const settings = sRes.data.settings as ShopSettings;
      let order: Order | null = null;
      if (body.orderId) {
        const oRes = await callBackendJson(
          origFetch,
          gasUrl,
          "GET",
          `/api/orders/${Number(body.orderId)}`,
          {},
          {}
        );
        order = (oRes.data.order as Order) || null;
      }
      const split =
        order && body.splitId
          ? order.splits.find((s) => s.id === Number(body.splitId)) || null
          : null;
      const buf = buildEscPosReceiptBuffer({
        order,
        split,
        settings,
        isTestPrint: Boolean(body.testPrint),
      });
      return jsonResponse({
        base64: uint8ToBase64(buf),
        byteLength: buf.length,
      });
    }

    // 4. Client-side Excel/CSV Export from Google Sheets or Local Store
    if (pathname === "/api/admin/export" && method === "GET") {
      const [oRes, mRes] = await Promise.all([
        callBackendJson(origFetch, gasUrl, "GET", "/api/orders", {}, {}),
        callBackendJson(origFetch, gasUrl, "GET", "/api/members", {}, {}),
      ]);
      const orders = (oRes.data.orders as Order[]) || [];
      const members = (mRes.data.members as Member[]) || [];
      return buildCsvResponse(
        query.type || "orders",
        query.from || "",
        query.to || "",
        orders,
        members
      );
    }

    // 5. Client-side JSON Backup Download
    if (pathname === "/api/admin/backup" && method === "GET") {
      const bRes = await callBackendJson(
        origFetch,
        gasUrl,
        "GET",
        "/api/admin/backup",
        {},
        {}
      );
      return new Response(JSON.stringify(bRes.data, null, 2), {
        status: bRes.status,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    // 6. Standard Data & Auth Routes -> GAS or Browser Fallback Store
    if (pathname === "/api/settings" && method === "PUT") {
      if (
        body.promptpay_type === "merchant_qr" &&
        typeof body.promptpay_id === "string" &&
        isEmvCoQrPayload(body.promptpay_id)
      ) {
        saveMerchantQrCache(
          body.promptpay_id,
          typeof body.promptpay_name === "string" ? body.promptpay_name : ""
        );
      } else if (body.promptpay_type && body.promptpay_type !== "merchant_qr") {
        saveMerchantQrCache("");
      }
    }

    const { status, data } = await callBackendJson(
      origFetch,
      gasUrl,
      method,
      pathname,
      query,
      body
    );

    if (pathname === "/api/settings" && data.settings) {
      data.settings = healSettingsMerchantQr(data.settings as ShopSettings);
    }

    // Normalize relative menu images under GitHub Pages basePath
    if (pathname === "/api/menu" && Array.isArray(data.items)) {
      data.items = (data.items as Array<Record<string, unknown>>).map((it) => ({
        ...it,
        image_url: resolveAssetUrl(String(it.image_url || "")),
      }));
    }

    return jsonResponse(data, status);
  };
}

if (typeof window !== "undefined") {
  installFetchBridge();
}

export default function CloudRuntimeBridge() {
  useEffect(() => {
    installFetchBridge();
  }, []);
  return null;
}
