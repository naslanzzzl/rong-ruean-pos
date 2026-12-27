"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Award,
  BarChart3,
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  ImagePlus,
  KeyRound,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UserPlus,
  UtensilsCrossed,
  X,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import ReceiptModal from "@/components/ReceiptModal";
import {
  compressLogoFileToDataUrl,
  compressMenuImageToDataUrl,
  getConfiguredGasUrl,
  normalizeSlipImageUrl,
  resolveAssetUrl,
  setConfiguredGasUrl,
} from "@/lib/cloud-config";
import {
  canvasToEscPosRaster,
  printViaWebSerial,
  printViaWebUsb,
  renderReceiptCanvas,
} from "@/lib/escpos-client";
import { GAS_CODE_SOURCE } from "@/lib/gas-script-source";
import {
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  DEFAULT_PERMISSIONS_BY_ROLE,
  hasAnyAdminPermission,
  hasPermission,
} from "@/lib/permissions";
import { decodeMerchantQrFromImageFile } from "@/lib/qr-decoder";
import { normalizeThaiPhone } from "@/lib/phone";
import type {
  Category,
  Ingredient,
  Member,
  MenuItem,
  OptionGroup,
  Order,
  PaymentRecord,
  PointTransaction,
  ShopSettings,
  StaffPermission,
  StaffRole,
  StaffUser,
} from "@/lib/types";

interface ReportPayload {
  todayDate: string;
  today: {
    order_count: number;
    revenue: number;
    promptpay_total: number;
    cash_total: number;
    card_total: number;
  };
  allTime: {
    order_count: number;
    revenue: number;
    promptpay_total: number;
    cash_total: number;
  };
  members?: {
    member_count: number;
    total_active_points: number;
  };
  dailySeries: Array<{
    day: string;
    orders: number;
    revenue: number;
    promptpay: number;
  }>;
  topItems: Array<{
    item_name: string;
    station: string;
    total_qty: number;
    total_sales: number;
  }>;
  lowStock: Ingredient[];
  recentPayments: Array<
    PaymentRecord & { order_no: string; table_code?: string | null }
  >;
  pendingVerificationCount: number;
}

const IMAGE_PRESETS = [
  { label: "ไอซ์ ลาเต้", url: "/images/menu/iced-latte.jpg" },
  { label: "ยูซุ เอสเพรสโซ่", url: "/images/menu/yuzu-espresso.jpg" },
  { label: "มัทฉะ ลาเต้", url: "/images/menu/matcha-latte.jpg" },
  { label: "ชาไทย", url: "/images/menu/thai-tea.jpg" },
  { label: "ครัวซองต์", url: "/images/menu/croissant.jpg" },
  { label: "บาสก์ ชีสเค้ก", url: "/images/menu/basque-cheesecake.jpg" },
  { label: "ข้าวกะเพรา", url: "/images/menu/pad-krapow.jpg" },
  { label: "ข้าวหน้าแซลมอน", url: "/images/menu/salmon-rice.jpg" },
  { label: "พาสต้าทรัฟเฟิล", url: "/images/menu/truffle-pasta.jpg" },
  { label: "ต้มยำกุ้ง", url: "/images/menu/tom-yum-shrimp.jpg" },
];

export default function AdminPage() {
  const [tab, setTab] = useState<
    "reports" | "members" | "staff" | "menu" | "inventory" | "settings"
  >("reports");

  const [report, setReport] = useState<ReportPayload | null>(null);
  const [orderHistory, setOrderHistory] = useState<Order[]>([]);
  const [historyQuery, setHistoryQuery] = useState("");
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    "all" | "paid" | "unpaid" | "cancelled"
  >("all");
  const [viewingReceiptOrder, setViewingReceiptOrder] = useState<Order | null>(
    null
  );
  const [viewingSlip, setViewingSlip] = useState<{
    paymentId: number;
    orderNo: string;
    amount: number;
    url: string;
    status: string;
  } | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [pointHistory, setPointHistory] = useState<PointTransaction[]>([]);
  const [staffUsers, setStaffUsers] = useState<StaffUser[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [previewQr, setPreviewQr] = useState<{
    qrDataUrl: string;
    promptpayDisplay: string;
  } | null>(null);
  const [previewTestAmount, setPreviewTestAmount] = useState<number>(1);
  const [decodingMerchantQr, setDecodingMerchantQr] = useState(false);
  const [testingNotify, setTestingNotify] = useState(false);
  const [notifyTestResult, setNotifyTestResult] = useState<{
    telegram?: { sent: boolean; message: string };
    line?: { sent: boolean; message: string };
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [printerTestPreview, setPrinterTestPreview] = useState<string | null>(
    null
  );

  // Export date filter state
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");

  // Staff PIN management state
  const [mySession, setMySession] = useState<{
    staffId: number;
    name: string;
    role: StaffRole;
    permissions?: StaffPermission[];
  } | null>(null);
  const [stName, setStName] = useState("");
  const [stRole, setStRole] = useState<StaffRole>("cashier");
  const [stPin, setStPin] = useState("");
  const [stPerms, setStPerms] = useState<StaffPermission[]>([
    ...DEFAULT_PERMISSIONS_BY_ROLE.cashier,
  ]);
  const [pinDrafts, setPinDrafts] = useState<Record<number, string>>({});
  const [deleteStaffTarget, setDeleteStaffTarget] = useState<StaffUser | null>(null);
  const [deleteStaffPin, setDeleteStaffPin] = useState("");
  const [deletingStaff, setDeletingStaff] = useState(false);
  const [deleteStaffError, setDeleteStaffError] = useState("");
  const [editPermStaff, setEditPermStaff] = useState<StaffUser | null>(null);
  const [editPermName, setEditPermName] = useState("");
  const [editPermRole, setEditPermRole] = useState<StaffRole>("cashier");
  const [editPermList, setEditPermList] = useState<StaffPermission[]>([]);
  const [savingPerm, setSavingPerm] = useState(false);

  // Member form state
  const [memPhone, setMemPhone] = useState("");
  const [memName, setMemName] = useState("");
  const [memWelcome, setMemWelcome] = useState("10");

  // Add / Edit menu modal state
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [editingMenuId, setEditingMenuId] = useState<number | null>(null);
  const [mName, setMName] = useState("");
  const [mNameEn, setMNameEn] = useState("");
  const [mDesc, setMDesc] = useState("");
  const [mPrice, setMPrice] = useState("95");
  const [mCat, setMCat] = useState("1");
  const [mStation, setMStation] = useState<"bar" | "kitchen">("bar");
  const [mImage, setMImage] = useState(IMAGE_PRESETS[0].url);
  const [uploadingMenuImg, setUploadingMenuImg] = useState(false);
  const [mOptionGroups, setMOptionGroups] = useState<OptionGroup[]>([]);

  // Category quick add state
  const [newCatName, setNewCatName] = useState("");
  const [newCatStation, setNewCatStation] = useState<"bar" | "kitchen">("bar");

  // New ingredient form & custom stock draft state
  const [iName, setIName] = useState("");
  const [iUnit, setIUnit] = useState("กรัม");
  const [iQty, setIQty] = useState("1000");
  const [iMin, setIMin] = useState("200");
  const [iCost, setICost] = useState("0.5");
  const [iCat, setICat] = useState("บาร์กาแฟ");
  const [stockDrafts, setStockDrafts] = useState<Record<number, string>>({});

  // Shop logo & Google Apps Script Cloud connection state
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [gasUrlDraft, setGasUrlDraft] = useState("");
  const [testingGas, setTestingGas] = useState(false);
  const [gasStatus, setGasStatus] = useState<{
    ok: boolean;
    message: string;
    sheetUrl?: string;
  } | null>(null);

  useEffect(() => {
    setGasUrlDraft(getConfiguredGasUrl());
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const loadAll = useCallback(async () => {
    let sess: {
      staffId: number;
      name: string;
      role: StaffRole;
      permissions?: StaffPermission[];
    } | null = null;
    try {
      const authRes = await fetch("/api/auth/login");
      const authData = await authRes.json();
      if (!authData?.session || !hasAnyAdminPermission(authData.session)) {
        return;
      }
      sess = authData.session;
      setMySession(sess);
      const tabPermMap: Array<{
        key: "reports" | "members" | "staff" | "menu" | "inventory" | "settings";
        perm: StaffPermission;
      }> = [
        { key: "reports", perm: "admin_reports" },
        { key: "members", perm: "admin_members" },
        { key: "staff", perm: "admin_staff" },
        { key: "menu", perm: "admin_menu" },
        { key: "inventory", perm: "admin_inventory" },
        { key: "settings", perm: "admin_settings" },
      ];
      setTab((prev) => {
        const current = tabPermMap.find((t) => t.key === prev);
        if (current && hasPermission(sess, current.perm)) return prev;
        const firstAllowed = tabPermMap.find((t) => hasPermission(sess, t.perm));
        return firstAllowed ? firstAllowed.key : prev;
      });
    } catch {
      return;
    }

    const safeJson = async (p: Promise<Response>) => {
      try {
        const r = await p;
        return r.ok ? await r.json() : {};
      } catch {
        return {};
      }
    };

    const [rData, oData, memData, stData, mData, iData, sData] =
      await Promise.all([
        hasPermission(sess, "admin_reports") ? safeJson(fetch("/api/reports")) : Promise.resolve({}),
        hasPermission(sess, "admin_reports") ? safeJson(fetch("/api/orders")) : Promise.resolve({}),
        hasPermission(sess, "admin_members") ? safeJson(fetch("/api/members?history=1")) : Promise.resolve({}),
        hasPermission(sess, "admin_staff") ? safeJson(fetch("/api/staff")) : Promise.resolve({}),
        hasPermission(sess, "admin_menu") ? safeJson(fetch("/api/menu?all=1")) : Promise.resolve({}),
        hasPermission(sess, "admin_inventory") ? safeJson(fetch("/api/inventory")) : Promise.resolve({}),
        safeJson(fetch("/api/settings")),
      ]);
    if (rData.today) setReport(rData);
    if (oData.orders) setOrderHistory(oData.orders);
    if (memData.members) setMembers(memData.members);
    if (memData.transactions) setPointHistory(memData.transactions);
    if (stData.staff) setStaffUsers(stData.staff);
    if (mData.categories) {
      setCategories(mData.categories);
      if (mData.categories.length > 0) setMCat(String(mData.categories[0].id));
    }
    if (mData.items) setMenuItems(mData.items);
    if (iData.ingredients) setIngredients(iData.ingredients);
    if (sData.settings) setSettings(sData.settings);
  }, []);

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !settings) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await compressLogoFileToDataUrl(file);
      setSettings({ ...settings, logo_url: dataUrl });
      showToast("โหลดรูปโลโก้เรียบร้อย กดปุ่ม 'บันทึกการตั้งค่าร้านทั้งหมด' เพื่อใช้งาน");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "อัปโหลดโลโก้ไม่สำเร็จ");
    } finally {
      setUploadingLogo(false);
      e.target.value = "";
    }
  };

  const handleSaveGasConnection = async () => {
    const clean = gasUrlDraft.trim();
    if (!clean) {
      setConfiguredGasUrl("");
      setGasStatus({
        ok: true,
        message: "สลับกลับเป็นโหมดฐานข้อมูลในเครื่องเรียบร้อย",
      });
      await loadAll();
      return;
    }
    if (!clean.startsWith("https://script.google.com/macros/s/")) {
      setGasStatus({
        ok: false,
        message:
          "ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/... และลงท้ายด้วย /exec",
      });
      return;
    }
    setTestingGas(true);
    setGasStatus(null);
    try {
      const rawFetch = window.__rrOriginalFetch || window.fetch.bind(window);
      const pingRes = await rawFetch(`${clean}?action=ping`, { method: "GET" });
      const pingJson = await pingRes.json();
      if (!pingRes.ok || !pingJson.ok) {
        throw new Error(pingJson.error || "เชื่อมต่อ Google Apps Script ไม่สำเร็จ");
      }
      setConfiguredGasUrl(clean);
      setGasStatus({
        ok: true,
        message: `เชื่อมต่อ Google Sheets สำเร็จ! (ร้าน: ${pingJson.shopName || "โรงเรือน"} — กรุณาล็อกอิน PIN ใหม่หากระบบถามสิทธิ์)`,
        sheetUrl: pingJson.spreadsheetUrl || "",
      });
      showToast("เชื่อมต่อฐานข้อมูล Google Sheets สำเร็จ!");
      await loadAll();
    } catch (err) {
      setGasStatus({
        ok: false,
        message:
          err instanceof Error
            ? `เชื่อมต่อไม่สำเร็จ: ${err.message} (ตรวจสอบว่าตั้งค่า Who has access เป็น Anyone แล้ว)`
            : "เชื่อมต่อ Google Apps Script ไม่สำเร็จ",
      });
    } finally {
      setTestingGas(false);
    }
  };

  const handleCopyGasScript = async () => {
    try {
      await navigator.clipboard.writeText(GAS_CODE_SOURCE);
      showToast("คัดลอกโค้ด Google Apps Script (Code.gs) ลงคลิปบอร์ดแล้ว!");
    } catch {
      handleDownloadGasScript();
    }
  };

  const handleDownloadGasScript = () => {
    const blob = new Blob([GAS_CODE_SOURCE], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Code.gs";
    a.click();
    URL.revokeObjectURL(url);
    showToast("ดาวน์โหลดไฟล์ Code.gs เรียบร้อย");
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (stPerms.length === 0) {
      showToast("กรุณาเลือกสิทธิ์อย่างน้อย 1 รายการ");
      return;
    }
    const res = await fetch("/api/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: stName,
        role: stRole,
        pin: stPin,
        permissions: stPerms,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "เพิ่มพนักงานไม่สำเร็จ");
      return;
    }
    setStName("");
    setStPin("");
    setStRole("cashier");
    setStPerms([...DEFAULT_PERMISSIONS_BY_ROLE.cashier]);
    showToast("เพิ่มบัญชีพนักงานและกำหนดสิทธิ์เรียบร้อย");
    await loadAll();
  };

  const openEditPermModal = (st: StaffUser) => {
    setEditPermStaff(st);
    setEditPermName(st.name);
    setEditPermRole(st.role);
    setEditPermList(
      Array.isArray(st.permissions) && st.permissions.length > 0
        ? [...st.permissions]
        : [...(DEFAULT_PERMISSIONS_BY_ROLE[st.role] || DEFAULT_PERMISSIONS_BY_ROLE.cashier)]
    );
  };

  const handleSaveStaffPermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPermStaff) return;
    if (editPermList.length === 0) {
      showToast("กรุณาเลือกสิทธิ์อย่างน้อย 1 รายการ");
      return;
    }
    setSavingPerm(true);
    try {
      const res = await fetch(`/api/staff/${editPermStaff.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editPermName.trim() || editPermStaff.name,
          role: editPermRole,
          permissions: editPermList,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "บันทึกสิทธิ์ไม่สำเร็จ");
        return;
      }
      setEditPermStaff(null);
      showToast("บันทึกสิทธิ์การเข้าถึงเรียบร้อยแล้ว");
      await loadAll();
    } catch {
      showToast("เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setSavingPerm(false);
    }
  };

  const handleResetStaffPin = async (staffId: number) => {
    const newPin = (pinDrafts[staffId] || "").trim();
    if (newPin.length < 4) {
      showToast("กรุณากรอกรหัส PIN ใหม่อย่างน้อย 4 หลัก");
      return;
    }
    const res = await fetch(`/api/staff/${staffId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: newPin }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "เปลี่ยน PIN ไม่สำเร็จ");
      return;
    }
    setPinDrafts((prev) => ({ ...prev, [staffId]: "" }));
    showToast("เปลี่ยนรหัส PIN เรียบร้อยแล้ว");
    await loadAll();
  };

  const handleToggleStaffActive = async (st: StaffUser) => {
    const res = await fetch(`/api/staff/${st.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: !st.is_active }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "เปลี่ยนสถานะไม่สำเร็จ");
      return;
    }
    await loadAll();
  };

  const openDeleteStaffModal = (st: StaffUser) => {
    setDeleteStaffTarget(st);
    setDeleteStaffPin("");
    setDeleteStaffError("");
  };

  const handleConfirmDeleteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteStaffTarget) return;
    const pin = deleteStaffPin.trim();
    if (!pin) {
      setDeleteStaffError("กรุณากรอกรหัส PIN ของเจ้าของร้าน (Admin) เพื่อยืนยันการลบ");
      return;
    }
    setDeletingStaff(true);
    setDeleteStaffError("");
    try {
      const res = await fetch(`/api/staff/${deleteStaffTarget.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ adminPin: pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteStaffError(data.error || "ลบพนักงานไม่สำเร็จ");
        return;
      }
      setDeleteStaffTarget(null);
      setDeleteStaffPin("");
      showToast("ลบบัญชีพนักงานแล้ว");
      await loadAll();
    } catch {
      setDeleteStaffError("เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setDeletingStaff(false);
    }
  };

  const buildExportUrl = (type: "orders" | "items" | "members") => {
    const params = new URLSearchParams({ type });
    if (exportFrom) params.set("from", exportFrom);
    if (exportTo) params.set("to", exportTo);
    return `/api/admin/export?${params.toString()}`;
  };

  const handleDownloadExport = async (type: "orders" | "items" | "members") => {
    try {
      const res = await fetch(buildExportUrl(type));
      if (!res.ok) {
        showToast("ส่งออกรายงานไม่สำเร็จ");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `rong-ruean-${type}-${dateStr}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("ดาวน์โหลดไฟล์ CSV เรียบร้อยแล้ว");
    } catch {
      showToast("ดาวน์โหลดไฟล์ CSV ไม่สำเร็จ");
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const res = await fetch("/api/admin/backup");
      if (!res.ok) {
        showToast("สำรองฐานข้อมูลไม่สำเร็จ");
        return;
      }
      const ct = res.headers.get("content-type") || "";
      const ext = ct.includes("json") ? "json" : "sqlite";
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `rong-ruean-backup-${dateStr}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`ดาวน์โหลดไฟล์สำรองฐานข้อมูล (.${ext}) เรียบร้อยแล้ว`);
    } catch {
      showToast("สำรองฐานข้อมูลไม่สำเร็จ");
    }
  };

  const handleClearSales = async (mode: "today" | "all") => {
    const promptMsg =
      mode === "today"
        ? "ยืนยันล้างยอดขายและบิลทั้งหมดของวันนี้ใช่ไหม? (ข้อมูลที่ลบไม่สามารถกู้คืนได้)"
        : "ยืนยันล้างยอดขายและประวัติบิลทั้งหมดในระบบใช่ไหม? (แนะนำให้กด Backup ก่อนลบ)";
    if (typeof window !== "undefined" && !window.confirm(promptMsg)) return;
    const res = await fetch("/api/admin/clear-sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "ล้างยอดขายไม่สำเร็จ");
      return;
    }
    showToast(data.message || "ล้างยอดขายเรียบร้อยแล้ว");
    await loadAll();
  };

  const handleDeleteOrderSale = async (orderId: number, orderNo: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`ยืนยันลบบิลและยอดขายของ ${orderNo} ออกใช่ไหม?`)
    ) {
      return;
    }
    const res = await fetch("/api/admin/clear-sales", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "single", orderId }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "ลบยอดขายไม่สำเร็จ");
      return;
    }
    showToast(data.message || `ลบยอดขายบิล ${orderNo} แล้ว`);
    await loadAll();
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Live PromptPay QR preview whenever settings promptpay fields change
  useEffect(() => {
    if (!settings?.promptpay_id) return;
    let active = true;
    fetch("/api/promptpay/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        promptpayId: settings.promptpay_id,
        promptpayType: settings.promptpay_type,
        accountName: settings.promptpay_name,
        amount: previewTestAmount,
      }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data.qrDataUrl) setPreviewQr(data);
        else setPreviewQr(null);
      })
      .catch(() => {
        if (active) setPreviewQr(null);
      });
    return () => {
      active = false;
    };
  }, [
    settings?.promptpay_id,
    settings?.promptpay_type,
    settings?.promptpay_name,
    previewTestAmount,
  ]);

  const handleMerchantQrFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !settings) return;
    setDecodingMerchantQr(true);
    try {
      const decoded = await decodeMerchantQrFromImageFile(file);
      setSettings({
        ...settings,
        promptpay_type: "merchant_qr",
        promptpay_id: decoded.payload,
        promptpay_name: decoded.merchantName || settings.promptpay_name,
      });
      setPreviewTestAmount(1);
      showToast(
        decoded.merchantName
          ? `อ่าน QR ร้านค้า "${decoded.merchantName}" สำเร็จ! ลองสแกนทดสอบ ฿1.00 แล้วกดบันทึกการตั้งค่า`
          : "อ่าน QR ร้านค้าสำเร็จ! ลองสแกนทดสอบ ฿1.00 แล้วกดบันทึกการตั้งค่า"
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : "ไม่สามารถอ่าน QR Code จากรูปนี้ได้"
      );
    } finally {
      setDecodingMerchantQr(false);
      e.target.value = "";
    }
  };

  const handleTestExternalNotify = async () => {
    if (!settings) return;
    setTestingNotify(true);
    setNotifyTestResult(null);
    try {
      const res = await fetch("/api/notifications/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegram_bot_token: settings.telegram_bot_token || "",
          telegram_chat_id: settings.telegram_chat_id || "",
          line_channel_access_token: settings.line_channel_access_token || "",
          line_target_id: settings.line_target_id || "",
        }),
      });
      const data = await res.json();
      if (data.result) {
        setNotifyTestResult(data.result);
      } else {
        const errMsg = String(data.error || "ทดสอบส่งแจ้งเตือนไม่สำเร็จ");
        const hint =
          errMsg.includes("ไม่พบ") || res.status === 404
            ? "Google Apps Script ของร้านยังเป็นเวอร์ชันเก่า กรุณาคัดลอก Code.gs ล่าสุดไปวางแล้วกด Deploy → Manage deployments → New version และกด Run setup() 1 ครั้งเพื่ออนุญาตสิทธิ์ UrlFetchApp"
            : errMsg;
        setNotifyTestResult({
          telegram: { sent: false, message: hint },
        });
        showToast(errMsg);
      }
    } catch {
      setNotifyTestResult({
        telegram: {
          sent: false,
          message: "เชื่อมต่อระบบทดสอบแจ้งเตือนไม่สำเร็จ กรุณาตรวจสอบลิงก์ Google Apps Script และการ Deploy เวอร์ชันล่าสุด",
        },
      });
      showToast("เชื่อมต่อระบบทดสอบแจ้งเตือนไม่สำเร็จ");
    } finally {
      setTestingNotify(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) {
      const data = await res.json();
      setSettings(data.settings);
      showToast(
        "บันทึกการตั้งค่าร้าน โรงเรือน พร้อมเพย์ สมาชิก และเครื่องพิมพ์ ESC/POS แล้ว"
      );
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: memPhone,
        name: memName,
        welcome_points: Number(memWelcome || 0),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "เพิ่มสมาชิกไม่สำเร็จ");
      return;
    }
    setMemPhone("");
    setMemName("");
    showToast(`เพิ่มสมาชิก ${data.member.name} เรียบร้อย`);
    await loadAll();
  };

  const handleDeletePointHistory = async (txId?: number) => {
    const confirmMsg = txId
      ? "ยืนยันลบประวัติรายการแต้มนี้และปรับยอดคงเหลือของสมาชิกอัตโนมัติ?"
      : "ยืนยันลบประวัติการเพิ่มแต้มล่าสุด 1 รายการ?";
    if (typeof window !== "undefined" && !window.confirm(confirmMsg)) return;
    const url = txId ? `/api/members/points?id=${txId}` : "/api/members/points";
    const res = await fetch(url, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "ลบประวัติแต้มไม่สำเร็จ");
      return;
    }
    showToast("ลบประวัติการเพิ่มแต้มเรียบร้อยแล้ว");
    await loadAll();
  };

  const handleDeleteMember = async (memberId: number) => {
    await fetch(`/api/members/${memberId}`, { method: "DELETE" });
    showToast("ลบข้อมูลสมาชิกแล้ว");
    await loadAll();
  };

  const handleTestEscPosPrinter = async () => {
    if (!settings) return;
    const canvas = renderReceiptCanvas({ settings, isTestPrint: true });
    setPrinterTestPreview(canvas.toDataURL("image/png"));

    const raster = canvasToEscPosRaster(
      canvas,
      Boolean(settings.printer_auto_cut),
      Boolean(settings.printer_cash_drawer)
    );

    try {
      if (settings.printer_mode === "browser") {
        window.print();
        showToast("เปิดหน้าต่างพิมพ์ทดสอบผ่านเบราว์เซอร์แล้ว");
      } else if (settings.printer_mode === "webusb") {
        await printViaWebUsb(raster);
        showToast(`ส่งคำสั่งทดสอบ WebUSB (${raster.length} bytes) สำเร็จ`);
      } else if (settings.printer_mode === "webserial") {
        await printViaWebSerial(raster);
        showToast(`ส่งคำสั่งทดสอบ WebSerial (${raster.length} bytes) สำเร็จ`);
      } else if (settings.printer_mode === "network") {
        let bin = "";
        for (let i = 0; i < raster.length; i++) {
          bin += String.fromCharCode(raster[i]);
        }
        const res = await fetch("/api/printer/escpos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_network",
            testPrint: true,
            printer_ip: settings.printer_ip,
            printer_port: settings.printer_port,
            printer_paper_width: settings.printer_paper_width,
            rawBase64: btoa(bin),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        showToast(data.message);
      }
    } catch (err) {
      showToast(
        `สร้างพรีวิว ESC/POS (${raster.length.toLocaleString()} bytes) แล้ว — ${
          err instanceof Error ? err.message : "ยังไม่ได้ต่อเครื่องพิมพ์"
        }`
      );
    }
  };

  const handleDownloadTestEscPosBin = async () => {
    if (!settings) return;
    const res = await fetch("/api/printer/escpos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "generate",
        testPrint: true,
        printer_paper_width: settings.printer_paper_width,
      }),
    });
    const data = await res.json();
    if (res.ok && data.base64) {
      const binStr = atob(data.base64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `rong-ruean-test-${settings.printer_paper_width}mm.escpos.bin`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`ดาวน์โหลดไฟล์ทดสอบ ESC/POS (${data.byteLength} bytes) แล้ว`);
    }
  };

  const openAddMenuModal = () => {
    setEditingMenuId(null);
    setMName("");
    setMNameEn("");
    setMDesc("");
    setMPrice("95");
    setMCat(categories.length > 0 ? String(categories[0].id) : "1");
    setMStation("bar");
    setMImage(IMAGE_PRESETS[0].url);
    setMOptionGroups([]);
    setShowAddMenu(true);
  };

  const openEditMenuModal = (item: MenuItem) => {
    setEditingMenuId(item.id);
    setMName(item.name);
    setMNameEn(item.name_en || "");
    setMDesc(item.description || "");
    setMPrice(String(item.price));
    setMCat(String(item.category_id));
    setMStation(item.station);
    setMImage(item.image_url || IMAGE_PRESETS[0].url);
    setMOptionGroups(
      (item.option_groups || []).map((g) => ({
        ...g,
        choices: (g.choices || []).map((c) => ({ ...c })),
      }))
    );
    setShowAddMenu(true);
  };

  const handleMenuImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingMenuImg(true);
    try {
      const dataUrl = await compressMenuImageToDataUrl(file);
      setMImage(dataUrl);
      showToast("อัปโหลดรูปภาพเมนูเรียบร้อยแล้ว");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "อัปโหลดรูปเมนูไม่สำเร็จ");
    } finally {
      setUploadingMenuImg(false);
      e.target.value = "";
    }
  };

  const addOptionGroup = () => {
    setMOptionGroups((prev) => [
      ...prev,
      {
        id: `opt-${Date.now()}-${prev.length + 1}`,
        name: "ตัวเลือกเพิ่มเติม",
        required: false,
        multi: false,
        choices: [
          { label: "ตัวเลือกที่ 1", priceDelta: 0 },
          { label: "ตัวเลือกที่ 2", priceDelta: 10 },
        ],
      },
    ]);
  };

  const appendOptionTemplate = (kind: "drink" | "food") => {
    const templates: OptionGroup[] =
      kind === "drink"
        ? [
            {
              id: `sweetness-${Date.now()}`,
              name: "ระดับความหวาน",
              required: true,
              multi: false,
              choices: [
                { label: "หวานปกติ 100%", priceDelta: 0 },
                { label: "หวานน้อย 50%", priceDelta: 0 },
                { label: "หวาน 25%", priceDelta: 0 },
                { label: "ไม่หวาน 0%", priceDelta: 0 },
              ],
            },
            {
              id: `milk-${Date.now() + 1}`,
              name: "เปลี่ยนชนิดนม / ท็อปปิ้ง",
              required: false,
              multi: true,
              choices: [
                { label: "นมสดปกติ", priceDelta: 0 },
                { label: "นมโอ๊ต (Oat Milk)", priceDelta: 25 },
                { label: "เพิ่มช็อตกาแฟ", priceDelta: 20 },
              ],
            },
          ]
        : [
            {
              id: `spicy-${Date.now()}`,
              name: "ระดับความเผ็ด",
              required: true,
              multi: false,
              choices: [
                { label: "เผ็ดปกติ", priceDelta: 0 },
                { label: "เผ็ดน้อย", priceDelta: 0 },
                { label: "เผ็ดจัดจ้าน", priceDelta: 0 },
              ],
            },
            {
              id: `topping-${Date.now() + 1}`,
              name: "ท็อปปิ้งเพิ่มเติม",
              required: false,
              multi: true,
              choices: [
                { label: "ไข่ดาวกรอบ", priceDelta: 15 },
                { label: "ไข่ออนเซ็น", priceDelta: 20 },
                { label: "พิเศษเพิ่มข้าว", priceDelta: 15 },
              ],
            },
          ];
    setMOptionGroups((prev) => [...prev, ...templates]);
  };

  const updateOptionGroupField = (
    groupIdx: number,
    patch: Partial<OptionGroup>
  ) => {
    setMOptionGroups((prev) =>
      prev.map((g, i) => (i === groupIdx ? { ...g, ...patch } : g))
    );
  };

  const removeOptionGroup = (groupIdx: number) => {
    setMOptionGroups((prev) => prev.filter((_, i) => i !== groupIdx));
  };

  const addOptionChoice = (groupIdx: number) => {
    setMOptionGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx
          ? {
              ...g,
              choices: [...g.choices, { label: "", priceDelta: 0 }],
            }
          : g
      )
    );
  };

  const updateOptionChoice = (
    groupIdx: number,
    choiceIdx: number,
    patch: { label?: string; priceDelta?: number }
  ) => {
    setMOptionGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx
          ? {
              ...g,
              choices: g.choices.map((c, j) =>
                j === choiceIdx ? { ...c, ...patch } : c
              ),
            }
          : g
      )
    );
  };

  const removeOptionChoice = (groupIdx: number, choiceIdx: number) => {
    setMOptionGroups((prev) =>
      prev.map((g, i) =>
        i === groupIdx
          ? { ...g, choices: g.choices.filter((_, j) => j !== choiceIdx) }
          : g
      )
    );
  };

  const handleSaveMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedGroups: OptionGroup[] = mOptionGroups
      .map((g, idx) => ({
        id: g.id || `opt-${idx + 1}`,
        name: g.name.trim() || `ตัวเลือก ${idx + 1}`,
        required: Boolean(g.required && !g.multi),
        multi: Boolean(g.multi),
        choices: g.choices
          .map((c) => ({
            label: c.label.trim(),
            priceDelta: Number(c.priceDelta || 0),
          }))
          .filter((c) => c.label.length > 0),
      }))
      .filter((g) => g.choices.length > 0);

    const payload = {
      name: mName,
      name_en: mNameEn,
      description: mDesc,
      price: Number(mPrice),
      category_id: Number(mCat),
      station: mStation,
      image_url: mImage || IMAGE_PRESETS[0].url,
      option_groups: cleanedGroups,
    };
    const res = editingMenuId
      ? await fetch(`/api/menu/${editingMenuId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
      : await fetch("/api/menu", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
    if (res.ok) {
      setShowAddMenu(false);
      setEditingMenuId(null);
      setMName("");
      setMNameEn("");
      setMDesc("");
      setMOptionGroups([]);
      showToast(editingMenuId ? "บันทึกการแก้ไขเมนูเรียบร้อย" : "เพิ่มเมนูใหม่เรียบร้อย");
      await loadAll();
    } else {
      showToast("บันทึกเมนูไม่สำเร็จ");
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    const res = await fetch("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newCatName.trim(), station: newCatStation }),
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "เพิ่มหมวดหมู่ไม่สำเร็จ");
      return;
    }
    setNewCatName("");
    showToast(`เพิ่มหมวดหมู่ "${newCatName.trim()}" เรียบร้อยแล้ว`);
    await loadAll();
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`ยืนยันลบหมวดหมู่ "${cat.name}" ใช่ไหม?`)
    ) {
      return;
    }
    const res = await fetch(`/api/categories/${cat.id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "ลบหมวดหมู่ไม่สำเร็จ");
      return;
    }
    showToast(`ลบหมวดหมู่ "${cat.name}" แล้ว`);
    await loadAll();
  };

  const toggleMenuAvailability = async (item: MenuItem) => {
    await fetch(`/api/menu/${item.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_available: !item.is_available }),
    });
    await loadAll();
  };

  const deleteMenuItem = async (id: number) => {
    await fetch(`/api/menu/${id}`, { method: "DELETE" });
    showToast("ลบเมนูแล้ว");
    await loadAll();
  };

  const adjustStock = async (id: number, delta: number) => {
    await fetch(`/api/inventory/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ delta }),
    });
    await loadAll();
  };

  const setExactStock = async (id: number) => {
    const raw = stockDrafts[id];
    if (raw === undefined || raw.trim() === "") return;
    const qty = Math.max(0, Number(raw));
    if (Number.isNaN(qty)) return;
    await fetch(`/api/inventory/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stock_qty: qty }),
    });
    setStockDrafts((prev) => ({ ...prev, [id]: "" }));
    showToast("อัปเดตจำนวนสต็อกเรียบร้อยแล้ว");
    await loadAll();
  };

  const deleteIngredient = async (id: number, name: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`ยืนยันลบวัตถุดิบ "${name}" ออกจากคลังสต็อกใช่ไหม?`)
    ) {
      return;
    }
    const res = await fetch(`/api/inventory/${id}`, { method: "DELETE" });
    if (res.ok) {
      showToast(`ลบวัตถุดิบ "${name}" เรียบร้อยแล้ว`);
      await loadAll();
    } else {
      showToast("ลบวัตถุดิบไม่สำเร็จ");
    }
  };

  const handleAddIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!iName.trim()) return;
    const res = await fetch("/api/inventory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: iName,
        unit: iUnit,
        stock_qty: Number(iQty),
        min_stock_qty: Number(iMin),
        cost_per_unit: Number(iCost),
        category: iCat,
      }),
    });
    if (res.ok) {
      setIName("");
      showToast("เพิ่มวัตถุดิบเข้าคลังแล้ว");
      await loadAll();
    }
  };

  const handleSlipReview = async (
    paymentId: number,
    action: "approve" | "reject"
  ) => {
    await fetch("/api/payments/verify-slip", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ paymentId, action }),
    });
    showToast(
      action === "approve" ? "อนุมัติสลิปและปิดบิลแล้ว" : "ปฏิเสธสลิปแล้ว"
    );
    await loadAll();
  };

  const maxDailyRev = Math.max(
    1,
    ...(report?.dailySeries.map((d) => d.revenue) || [1])
  );

  return (
    <AppShell
      shopName={settings?.shop_name}
      shopSubtitle={settings?.shop_subtitle}
      logoUrl={settings?.logo_url}
      promptpayDisplay={
        settings ? `PromptPay: ${settings.promptpay_id}` : undefined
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
          <h1>หลังบ้านจัดการร้าน • {settings?.shop_name || "โรงเรือน"}</h1>
          <p>
            ยอดขายรายวัน โลโก้และข้อมูลร้าน เชื่อมต่อ Google Sheets สมาชิกสะสมแต้ม พร้อมเพย์ และเครื่องพิมพ์ ESC/POS
          </p>
        </div>

        <div className="category-pills">
          {(!mySession || hasPermission(mySession, "admin_reports")) && (
            <button
              type="button"
              id="admin-tab-reports"
              className={`cat-pill ${tab === "reports" ? "active" : ""}`}
              onClick={() => setTab("reports")}
            >
              <BarChart3
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              รายงานยอดขาย
            </button>
          )}
          {(!mySession || hasPermission(mySession, "admin_members")) && (
            <button
              type="button"
              id="admin-tab-members"
              className={`cat-pill ${tab === "members" ? "active" : ""}`}
              onClick={() => setTab("members")}
            >
              <Award
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              สมาชิกสะสมแต้ม ({members.length})
            </button>
          )}
          {(!mySession || hasPermission(mySession, "admin_staff")) && (
            <button
              type="button"
              id="admin-tab-staff"
              className={`cat-pill ${tab === "staff" ? "active" : ""}`}
              onClick={() => setTab("staff")}
            >
              <KeyRound
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              พนักงาน & รหัส PIN ({staffUsers.length})
            </button>
          )}
          {(!mySession || hasPermission(mySession, "admin_menu")) && (
            <button
              type="button"
              id="admin-tab-menu"
              className={`cat-pill ${tab === "menu" ? "active" : ""}`}
              onClick={() => setTab("menu")}
            >
              <UtensilsCrossed
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              จัดการเมนู ({menuItems.length})
            </button>
          )}
          {(!mySession || hasPermission(mySession, "admin_inventory")) && (
            <button
              type="button"
              id="admin-tab-inventory"
              className={`cat-pill ${tab === "inventory" ? "active" : ""}`}
              onClick={() => setTab("inventory")}
            >
              <Package
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              สต็อกวัตถุดิบ
              {report && report.lowStock.length > 0
                ? ` (${report.lowStock.length} ใกล้หมด)`
                : ""}
            </button>
          )}
          {(!mySession || hasPermission(mySession, "admin_settings")) && (
            <button
              type="button"
              id="admin-tab-settings"
              className={`cat-pill ${tab === "settings" ? "active" : ""}`}
              onClick={() => setTab("settings")}
            >
              <Settings
                size={14}
                style={{ verticalAlign: "middle", marginRight: 5 }}
              />
              โลโก้ ข้อมูลร้าน & ตั้งค่าระบบ
            </button>
          )}
        </div>
      </div>

      {/* ==================== TAB 1: REPORTS ==================== */}
      {tab === "reports" && report && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {/* Export Excel/CSV & Database Backup Toolbar */}
          <div
            className="card card-pad"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 14,
              background: "#fcfaf6",
            }}
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
              <div className="field" style={{ width: 155 }}>
                <label>ตั้งแต่วันที่ (ตัวเลือก)</label>
                <input
                  type="date"
                  className="input mono"
                  value={exportFrom}
                  onChange={(e) => setExportFrom(e.target.value)}
                />
              </div>
              <div className="field" style={{ width: 155 }}>
                <label>ถึงวันที่ (ตัวเลือก)</label>
                <input
                  type="date"
                  className="input mono"
                  value={exportTo}
                  onChange={(e) => setExportTo(e.target.value)}
                />
              </div>
              <button
                type="button"
                id="export-orders-csv-btn"
                onClick={() => handleDownloadExport("orders")}
                className="btn btn-matcha"
              >
                <FileSpreadsheet size={15} />
                Export ยอดขายรายบิล (Excel/CSV)
              </button>
              <button
                type="button"
                id="export-items-csv-btn"
                onClick={() => handleDownloadExport("items")}
                className="btn btn-secondary"
              >
                <FileSpreadsheet size={15} />
                Export ยอดขายรายเมนู (CSV)
              </button>
              <button
                type="button"
                id="export-members-csv-btn"
                onClick={() => handleDownloadExport("members")}
                className="btn btn-secondary"
              >
                <Download size={15} />
                Export สมาชิก (CSV)
              </button>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <button
                type="button"
                id="download-db-backup-btn"
                onClick={handleDownloadBackup}
                className="btn btn-espresso"
                title="สำรองข้อมูลทั้งหมดของร้านเก็บไว้ในคอมพิวเตอร์"
              >
                <Database size={15} />
                ดาวน์โหลด Backup
              </button>
              <button
                type="button"
                id="clear-today-sales-btn"
                onClick={() => handleClearSales("today")}
                className="btn btn-secondary"
                style={{ color: "var(--crimson)", borderColor: "var(--crimson)" }}
                title="ลบยอดขายและบิลทั้งหมดของวันนี้"
              >
                <Trash2 size={14} />
                ล้างยอดวันนี้
              </button>
              <button
                type="button"
                id="clear-all-sales-btn"
                onClick={() => handleClearSales("all")}
                className="btn btn-danger"
                title="ล้างยอดขายและประวัติบิลทั้งหมดในระบบ"
              >
                <Trash2 size={14} />
                ล้างยอดขายทั้งหมด
              </button>
            </div>
          </div>

          <div className="kpi-grid">
            <div className="card kpi-card">
              <div className="kpi-label">ยอดขายวันนี้ ({report.todayDate})</div>
              <div
                className="kpi-value mono"
                style={{ color: "var(--accent)" }}
              >
                ฿
                {report.today.revenue.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                {report.today.order_count} บิลที่ชำระแล้ว
              </div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-label">รับเงินพร้อมเพย์วันนี้</div>
              <div
                className="kpi-value mono"
                style={{ color: "var(--promptpay-navy)" }}
              >
                ฿
                {report.today.promptpay_total.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                เงินสดวันนี้ ฿
                {report.today.cash_total.toLocaleString("th-TH", {
                  minimumFractionDigits: 2,
                })}
              </div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-label">สมาชิกสะสมแต้ม โรงเรือน</div>
              <div
                className="kpi-value mono"
                style={{ color: "var(--matcha)" }}
              >
                {(report.members?.member_count ?? members.length).toLocaleString(
                  "th-TH"
                )}{" "}
                ท่าน
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                แต้มคงเหลือในระบบ{" "}
                {(report.members?.total_active_points ?? 0).toLocaleString(
                  "th-TH"
                )}{" "}
                แต้ม
              </div>
            </div>

            <div className="card kpi-card">
              <div className="kpi-label">แจ้งเตือนสต็อกใกล้หมด</div>
              <div
                className="kpi-value mono"
                style={{
                  color:
                    report.lowStock.length > 0
                      ? "var(--crimson)"
                      : "var(--matcha)",
                }}
              >
                {report.lowStock.length} รายการ
              </div>
              <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                {report.lowStock.length > 0
                  ? report.lowStock
                      .map((i) => i.name)
                      .slice(0, 2)
                      .join(", ")
                  : "วัตถุดิบเพียงพอทุกรายการ"}
              </div>
            </div>
          </div>

          <div className="admin-grid-2">
            <div className="card card-pad">
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>
                แนวโน้มยอดขายรายวัน (ล่าสุด 7 วัน)
              </h2>
              <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                อัปเดตอัตโนมัติจากบิลที่ปิดการชำระเงินแล้ว
              </p>
              <div className="bar-chart">
                {report.dailySeries.map((d) => {
                  const pct = Math.max(
                    8,
                    Math.round((d.revenue / maxDailyRev) * 100)
                  );
                  return (
                    <div key={d.day} className="bar-col">
                      <span
                        className="mono"
                        style={{ fontSize: 11, color: "var(--ink-secondary)" }}
                      >
                        ฿{Math.round(d.revenue).toLocaleString("th-TH")}
                      </span>
                      <div className="bar-fill" style={{ height: `${pct}%` }} />
                      <span
                        className="mono"
                        style={{ fontSize: 11, color: "var(--ink-muted)" }}
                      >
                        {d.day.slice(5)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card card-pad">
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
                เมนูขายดีอันดับต้นๆ
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {report.topItems.map((it, idx) => (
                  <div
                    key={it.item_name}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingBottom: 8,
                      borderBottom: "1px dashed var(--border-soft)",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>
                        {idx + 1}. {it.item_name}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                        ขายแล้ว {it.total_qty} รายการ (
                        {it.station === "kitchen" ? "ครัว" : "บาร์น้ำ"})
                      </div>
                    </div>
                    <span
                      className="mono"
                      style={{ fontWeight: 700, color: "var(--accent)" }}
                    >
                      ฿{it.total_sales.toLocaleString("th-TH")}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Payment & PromptPay Slip Audit Table */}
          <div className="card card-pad">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                ประวัติการรับเงิน & ตรวจสลิปพร้อมเพย์ล่าสุด (รวมรายการแยกบิล)
              </h2>
              {report.pendingVerificationCount > 0 && (
                <span className="badge badge-amber">
                  รอพนักงานตรวจสลิป {report.pendingVerificationCount} รายการ
                </span>
              )}
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>เวลา</th>
                    <th>เลขที่บิล</th>
                    <th>ช่องทาง</th>
                    <th>ยอดเงิน</th>
                    <th>ผู้โอน / Ref</th>
                    <th>สถานะตรวจสลิป</th>
                    <th>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {report.recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {p.created_at}
                      </td>
                      <td className="mono">
                        {p.order_no} {p.table_code ? `(${p.table_code})` : ""}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            p.method === "promptpay"
                              ? "badge-navy"
                              : "badge-sand"
                          }`}
                        >
                          {p.method === "promptpay"
                            ? "PromptPay"
                            : p.method === "cash"
                              ? "เงินสด"
                              : "บัตร"}
                        </span>
                      </td>
                      <td className="mono" style={{ fontWeight: 600 }}>
                        ฿
                        {p.amount.toLocaleString("th-TH", {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {p.verified_sender || "-"}
                        {p.slip_ref && (
                          <div
                            className="mono"
                            style={{ fontSize: 11, color: "var(--ink-muted)" }}
                          >
                            {p.slip_ref}
                          </div>
                        )}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            p.verification_status === "verified" ||
                            p.verification_status === "manual_approved"
                              ? "badge-matcha"
                              : p.verification_status === "pending"
                                ? "badge-amber"
                                : "badge-crimson"
                          }`}
                        >
                          {p.verification_status === "verified"
                            ? "ตรวจผ่านอัตโนมัติ"
                            : p.verification_status === "manual_approved"
                              ? "ยืนยันโดยพนักงาน"
                              : p.verification_status === "pending"
                                ? "รอตรวจสอบ"
                                : "ไม่ผ่าน"}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {p.verification_status === "pending" && (
                            <>
                              <button
                                type="button"
                                className="btn btn-matcha btn-sm"
                                onClick={() => handleSlipReview(p.id, "approve")}
                              >
                                <Check size={13} />
                                อนุมัติ
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => handleSlipReview(p.id, "reject")}
                              >
                                ปฏิเสธ
                              </button>
                            </>
                          )}
                          {p.slip_image_path && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() =>
                                setViewingSlip({
                                  paymentId: p.id,
                                  orderNo: p.order_no,
                                  amount: p.amount,
                                  url: normalizeSlipImageUrl(p.slip_image_path),
                                  status: p.verification_status,
                                })
                              }
                            >
                              ดูสลิป
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteOrderSale(p.order_id, p.order_no)}
                            title={`ลบยอดขายบิล ${p.order_no}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Order History with full itemized menu details */}
          {(() => {
            const q = historyQuery.trim().toLowerCase();
            const filteredOrders = orderHistory.filter((ord) => {
              if (historyStatusFilter === "paid" && ord.payment_status !== "paid") {
                return false;
              }
              if (
                historyStatusFilter === "unpaid" &&
                (ord.payment_status === "paid" || ord.status === "cancelled")
              ) {
                return false;
              }
              if (historyStatusFilter === "cancelled" && ord.status !== "cancelled") {
                return false;
              }
              const dayStr = (ord.created_at || "").slice(0, 10);
              if (exportFrom && dayStr && dayStr < exportFrom) return false;
              if (exportTo && dayStr && dayStr > exportTo) return false;
              if (!q) return true;
              const matchOrder =
                ord.order_no.toLowerCase().includes(q) ||
                (ord.table_code || "").toLowerCase().includes(q) ||
                (ord.customer_name || "").toLowerCase().includes(q) ||
                (ord.member_name || "").toLowerCase().includes(q) ||
                (ord.member_phone || "").toLowerCase().includes(q) ||
                (ord.note || "").toLowerCase().includes(q);
              const matchItem = (ord.items || []).some(
                (it) =>
                  it.item_name.toLowerCase().includes(q) ||
                  (it.options_summary || "").toLowerCase().includes(q) ||
                  (it.note || "").toLowerCase().includes(q)
              );
              return matchOrder || matchItem;
            });

            const filteredRevenue = filteredOrders
              .filter((o) => o.status !== "cancelled")
              .reduce((sum, o) => sum + (o.total || 0), 0);

            return (
              <div className="card card-pad" id="report-order-history-card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    marginBottom: 14,
                  }}
                >
                  <div>
                    <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                      ประวัติบิลและรายการอาหารที่สั่งทั้งหมด
                    </h2>
                    <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                      ตรวจสอบย้อนหลังได้ว่าแต่ละบิลสั่งเมนูอะไรบ้าง ตัวเลือก/หมายเหตุอะไร
                      {(exportFrom || exportTo) &&
                        ` • กรองช่วงวันที่ ${exportFrom || "เริ่มต้น"} ถึง ${exportTo || "ปัจจุบัน"}`}
                    </p>
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span className="badge badge-sand mono">
                      {filteredOrders.length} บิล
                    </span>
                    <span className="badge badge-matcha mono">
                      ยอดรวม ฿
                      {filteredRevenue.toLocaleString("th-TH", {
                        minimumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </div>

                {/* Filter pills + search */}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 10,
                    marginBottom: 14,
                  }}
                >
                  <div className="pill-row">
                    {(
                      [
                        { id: "all", label: `ทั้งหมด (${orderHistory.length})` },
                        {
                          id: "paid",
                          label: `ชำระแล้ว (${orderHistory.filter((o) => o.payment_status === "paid").length})`,
                        },
                        {
                          id: "unpaid",
                          label: `รอชำระ (${orderHistory.filter((o) => o.payment_status !== "paid" && o.status !== "cancelled").length})`,
                        },
                        {
                          id: "cancelled",
                          label: `ยกเลิก (${orderHistory.filter((o) => o.status === "cancelled").length})`,
                        },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`pill ${historyStatusFilter === f.id ? "active" : ""}`}
                        onClick={() => setHistoryStatusFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div style={{ position: "relative", minWidth: 260, flex: "1 1 260px", maxWidth: 380 }}>
                    <Search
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
                      id="report-history-search"
                      className="input"
                      style={{ paddingLeft: 32, width: "100%" }}
                      placeholder="ค้นหาเลขบิล, โต๊ะ, ชื่อลูกค้า, หรือชื่อเมนูที่สั่ง..."
                      value={historyQuery}
                      onChange={(e) => setHistoryQuery(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ overflowX: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: 130 }}>เลขที่บิล / เวลา</th>
                        <th style={{ minWidth: 110 }}>โต๊ะ / ลูกค้า</th>
                        <th style={{ minWidth: 280 }}>รายการอาหารที่สั่ง</th>
                        <th style={{ minWidth: 120 }}>การชำระ / สถานะ</th>
                        <th style={{ minWidth: 100 }}>ยอดสุทธิ</th>
                        <th style={{ minWidth: 120 }}>จัดการ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredOrders.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            style={{
                              textAlign: "center",
                              color: "var(--ink-muted)",
                              padding: 28,
                            }}
                          >
                            ไม่พบประวัติบิลตามเงื่อนไขที่ค้นหา
                          </td>
                        </tr>
                      ) : (
                        filteredOrders.map((ord) => (
                          <tr key={ord.id}>
                            <td>
                              <div className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                                {ord.order_no}
                              </div>
                              <div
                                className="mono"
                                style={{ fontSize: 11, color: "var(--ink-muted)", marginTop: 2 }}
                              >
                                {ord.created_at}
                              </div>
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, fontSize: 13 }}>
                                {ord.table_code
                                  ? `โต๊ะ ${ord.table_code}`
                                  : ord.order_type === "online"
                                    ? "ออเดอร์ออนไลน์"
                                    : ord.order_type === "takeaway"
                                      ? "สั่งกลับบ้าน"
                                      : "หน้าร้าน"}
                              </div>
                              {(ord.member_name || ord.customer_name) && (
                                <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                                  {ord.member_name || ord.customer_name}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                                {(ord.items || []).length === 0 ? (
                                  <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                                    (ไม่มีรายการอาหาร)
                                  </span>
                                ) : (
                                  ord.items.map((it) => (
                                    <div
                                      key={it.id}
                                      style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        gap: 8,
                                        fontSize: 12.5,
                                        paddingBottom: 3,
                                        borderBottom: "1px dashed var(--line)",
                                      }}
                                    >
                                      <div>
                                        <span style={{ fontWeight: 600 }}>
                                          {it.quantity}× {it.item_name}
                                        </span>
                                        {it.options_summary && (
                                          <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>
                                            • {it.options_summary}
                                          </div>
                                        )}
                                        {it.note && (
                                          <div style={{ fontSize: 11, color: "var(--terracotta)" }}>
                                            หมายเหตุ: {it.note}
                                          </div>
                                        )}
                                      </div>
                                      <span
                                        className="mono"
                                        style={{ whiteSpace: "nowrap", color: "var(--ink-soft)" }}
                                      >
                                        ฿{it.item_total.toFixed(0)}
                                      </span>
                                    </div>
                                  ))
                                )}
                                {ord.note && (
                                  <div
                                    style={{
                                      fontSize: 11,
                                      color: "var(--amber)",
                                      marginTop: 2,
                                    }}
                                  >
                                    หมายเหตุบิล: {ord.note}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                                <span
                                  className={`badge ${
                                    ord.payment_method === "promptpay"
                                      ? "badge-navy"
                                      : "badge-sand"
                                  }`}
                                >
                                  {ord.payment_method === "promptpay"
                                    ? "PromptPay"
                                    : ord.payment_method === "cash"
                                      ? "เงินสด"
                                      : ord.payment_method === "card"
                                        ? "บัตร"
                                        : "ยังไม่ระบุ"}
                                </span>
                                <span
                                  className={`badge ${
                                    ord.status === "cancelled"
                                      ? "badge-crimson"
                                      : ord.payment_status === "paid"
                                        ? "badge-matcha"
                                        : "badge-amber"
                                  }`}
                                >
                                  {ord.status === "cancelled"
                                    ? "ยกเลิกบิล"
                                    : ord.payment_status === "paid"
                                      ? "ชำระแล้ว"
                                      : ord.payment_status === "partial"
                                        ? "ชำระบางส่วน"
                                        : "รอชำระเงิน"}
                                </span>
                              </div>
                            </td>
                            <td>
                              <div className="mono" style={{ fontWeight: 700, fontSize: 13.5 }}>
                                ฿
                                {ord.total.toLocaleString("th-TH", {
                                  minimumFractionDigits: 2,
                                })}
                              </div>
                              {ord.discount > 0 && (
                                <div style={{ fontSize: 11, color: "var(--matcha)" }}>
                                  ลด -฿{ord.discount.toFixed(0)}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => setViewingReceiptOrder(ord)}
                                  title={`ดูใบเสร็จบิล ${ord.order_no}`}
                                >
                                  <Receipt size={13} />
                                  ใบเสร็จ
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-danger btn-sm"
                                  onClick={() => handleDeleteOrderSale(ord.id, ord.order_no)}
                                  title={`ลบบิล ${ord.order_no}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ==================== TAB 2: MEMBERS LOYALTY ==================== */}
      {tab === "members" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {settings && (
            <form
              className="card card-pad"
              onSubmit={handleSaveSettings}
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 14,
                alignItems: "flex-end",
                justifyContent: "space-between",
              }}
            >
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 600 }}>
                  กติกาการสะสมแต้ม & แลกส่วนลด • โรงเรือน
                </h2>
                <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  เลื่อนระดับอัตโนมัติ: Member (&lt;฿2,000) • Gold (≥฿2,000) • VIP (≥฿5,000) • แต้มที่ได้รับมีอายุ <strong>1 ปี</strong> นับจากวันที่ได้รับ
                </p>
              </div>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
                <div className="field" style={{ width: 170 }}>
                  <label>ยอดซื้อต่อ 1 แต้ม (บาท)</label>
                  <input
                    type="number"
                    min="1"
                    className="input mono"
                    value={settings.baht_per_point}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        baht_per_point: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="field" style={{ width: 170 }}>
                  <label>มูลค่าส่วนลดต่อ 1 แต้ม (บาท)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    className="input mono"
                    value={settings.point_value_baht}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        point_value_baht: Number(e.target.value),
                      })
                    }
                  />
                </div>
                <button type="submit" className="btn btn-espresso">
                  <Save size={15} />
                  บันทึกกติกาแต้ม
                </button>
              </div>
            </form>
          )}

          <form className="card card-pad" onSubmit={handleCreateMember}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
              ลงทะเบียนสมาชิกใหม่
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 10,
                alignItems: "end",
              }}
            >
              <div className="field">
                <label>เบอร์โทรศัพท์ *</label>
                <input
                  required
                  className="input mono"
                  value={memPhone}
                  onChange={(e) => setMemPhone(e.target.value)}
                  placeholder="0891234567"
                />
              </div>
              <div className="field">
                <label>ชื่อสมาชิก *</label>
                <input
                  required
                  className="input"
                  value={memName}
                  onChange={(e) => setMemName(e.target.value)}
                  placeholder="เช่น คุณกานต์พิชชา"
                />
              </div>
              <div className="field">
                <label>แต้มต้อนรับเริ่มต้น</label>
                <input
                  type="number"
                  min="0"
                  className="input mono"
                  value={memWelcome}
                  onChange={(e) => setMemWelcome(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-matcha">
                <UserPlus size={15} />
                สมัครสมาชิกใหม่
              </button>
            </div>
          </form>

          <div className="admin-grid-2">
            <div className="card card-pad">
              <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
                รายชื่อสมาชิกทั้งหมด ({members.length})
              </h2>
              <div className="data-table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>สมาชิก</th>
                      <th>ระดับ</th>
                      <th>แต้มคงเหลือ</th>
                      <th>ยอดซื้อสะสม</th>
                      <th>ลบ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.map((mem) => (
                      <tr key={mem.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{mem.name}</div>
                          <div
                            className="mono"
                            style={{ fontSize: 12, color: "var(--ink-muted)" }}
                          >
                            {normalizeThaiPhone(mem.phone)} • มา {mem.visit_count} ครั้ง
                          </div>
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              mem.tier === "VIP"
                                ? "badge-crimson"
                                : mem.tier === "Gold"
                                  ? "badge-amber"
                                  : "badge-sand"
                            }`}
                          >
                            {mem.tier}
                          </span>
                        </td>
                        <td
                          className="mono"
                          style={{
                            fontWeight: 700,
                            color: "var(--matcha)",
                            fontSize: 15,
                          }}
                        >
                          {mem.points.toLocaleString("th-TH")} แต้ม
                        </td>
                        <td className="mono">
                          ฿
                          {mem.total_spent.toLocaleString("th-TH", {
                            minimumFractionDigits: 2,
                          })}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            title="ลบสมาชิก"
                            onClick={() => handleDeleteMember(mem.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card card-pad">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 12,
                }}
              >
                <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                  ความเคลื่อนไหวแต้มล่าสุด
                </h2>
                {pointHistory.some((pt) => pt.points > 0) && (
                  <button
                    type="button"
                    id="delete-latest-point-btn"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeletePointHistory()}
                  >
                    <Trash2 size={13} />
                    ลบประวัติเพิ่มแต้มล่าสุด
                  </button>
                )}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {pointHistory.length === 0 ? (
                  <div style={{ fontSize: 13, color: "var(--ink-muted)", padding: "12px 0" }}>
                    ยังไม่มีประวัติความเคลื่อนไหวแต้ม
                  </div>
                ) : (
                  pointHistory.map((pt) => (
                    <div
                      key={pt.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        paddingBottom: 8,
                        borderBottom: "1px dashed var(--border-soft)",
                        fontSize: 13,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>
                          {pt.member_name} ({normalizeThaiPhone(pt.member_phone)})
                        </div>
                        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                          {pt.note}
                        </div>
                        <div
                          className="mono"
                          style={{
                            fontSize: 11,
                            color: "var(--ink-muted)",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: 6,
                            alignItems: "center",
                          }}
                        >
                          <span>ได้รับ: {pt.created_at}</span>
                          {pt.points > 0 && pt.expires_at && (
                            <span
                              style={{
                                color: pt.is_expired ? "var(--crimson)" : "var(--ink-secondary)",
                                fontWeight: pt.is_expired ? 700 : 500,
                              }}
                            >
                              • หมดอายุ: {pt.expires_at}
                              {pt.is_expired ? " (หมดอายุแล้ว)" : ""}
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                        <span
                          className="mono"
                          style={{
                            fontWeight: 700,
                            color:
                              pt.points >= 0 ? "var(--matcha)" : "var(--crimson)",
                          }}
                        >
                          {pt.points >= 0 ? `+${pt.points}` : pt.points} แต้ม
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="ลบรายการนี้"
                          style={{ color: "var(--crimson)", padding: "4px 6px" }}
                          onClick={() => handleDeletePointHistory(pt.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: MENU MANAGEMENT ==================== */}
      {tab === "menu" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Category Management Bar */}
          <div className="card card-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <h2 style={{ fontSize: 15, fontWeight: 600 }}>หมวดหมู่เมนู (เพิ่ม / ลบได้อิสระ)</h2>
                <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                  หมวดหมู่จะแสดงเป็นแท็บตัวกรองบนหน้า POS และหน้าสั่งอาหาร QR
                </div>
              </div>
              <form onSubmit={handleCreateCategory} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  className="input"
                  style={{ width: 190, padding: "6px 10px", fontSize: 13 }}
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="ชื่อหมวดใหม่ เช่น ของทานเล่น"
                />
                <select
                  className="select"
                  style={{ width: 130, padding: "6px 8px", fontSize: 13 }}
                  value={newCatStation}
                  onChange={(e) => setNewCatStation(e.target.value as "bar" | "kitchen")}
                >
                  <option value="bar">บาร์เครื่องดื่ม</option>
                  <option value="kitchen">ครัวอาหาร</option>
                </select>
                <button type="submit" className="btn btn-secondary btn-sm">
                  <Plus size={14} />
                  เพิ่มหมวดหมู่
                </button>
              </form>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {categories.map((cat) => (
                <span
                  key={cat.id}
                  className="badge badge-sand"
                  style={{ padding: "5px 10px", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 6 }}
                >
                  <span>{cat.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(cat)}
                    title={`ลบหมวดหมู่ ${cat.name}`}
                    style={{
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      color: "var(--crimson)",
                      display: "inline-flex",
                      padding: 0,
                    }}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="card card-pad">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 14,
              }}
            >
              <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                รายการอาหารและเครื่องดื่มทั้งหมด
              </h2>
              <button
                type="button"
                id="open-add-menu-btn"
                className="btn btn-primary"
                onClick={openAddMenuModal}
              >
                <Plus size={16} />
                เพิ่มเมนูใหม่
              </button>
            </div>

          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>รูป</th>
                  <th>ชื่อเมนู & คำบรรยาย</th>
                  <th>หมวดหมู่</th>
                  <th>สเตชั่น</th>
                  <th>ราคา</th>
                  <th>สถานะขาย</th>
                  <th>จัดการ</th>
                </tr>
              </thead>
              <tbody>
                {menuItems.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <img
                        src={resolveAssetUrl(m.image_url)}
                        alt={m.name}
                        style={{
                          width: 52,
                          height: 40,
                          objectFit: "cover",
                          borderRadius: 6,
                        }}
                      />
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{m.name}</div>
                      {m.name_en && (
                        <div style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                          {m.name_en}
                        </div>
                      )}
                      {m.description && (
                        <div
                          style={{
                            fontSize: 11.5,
                            color: "var(--ink-secondary)",
                            maxWidth: 280,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {m.description}
                        </div>
                      )}
                    </td>
                    <td>{m.category_name}</td>
                    <td>
                      <span className="badge badge-sand">
                        {m.station === "kitchen"
                          ? "ครัวอาหาร"
                          : "บาร์เครื่องดื่ม"}
                      </span>
                    </td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      ฿{m.price.toLocaleString("th-TH")}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          m.is_available ? "btn-matcha" : "btn-secondary"
                        }`}
                        onClick={() => toggleMenuAvailability(m)}
                      >
                        {m.is_available ? "พร้อมขาย" : "หมดชั่วคราว"}
                      </button>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditMenuModal(m)}
                          aria-label={`แก้ไขเมนู ${m.name}`}
                          title="แก้ไขรูป คำบรรยาย ราคา หรือตัวเลือกเมนู"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => deleteMenuItem(m.id)}
                          aria-label="ลบเมนู"
                          title="ลบเมนูนี้"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: INVENTORY ==================== */}
      {tab === "inventory" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <form className="card card-pad" onSubmit={handleAddIngredient}>
            <h2 style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>
              เพิ่มวัตถุดิบเข้าคลัง (ตัดสต็อกอัตโนมัติเมื่อมีการสั่งเมนูที่ผูกสูตร)
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: 10,
                alignItems: "end",
              }}
            >
              <div className="field">
                <label>ชื่อวัตถุดิบ</label>
                <input
                  required
                  className="input"
                  value={iName}
                  onChange={(e) => setIName(e.target.value)}
                  placeholder="เช่น นมโอ๊ต Oatside"
                />
              </div>
              <div className="field">
                <label>หมวด</label>
                <select
                  className="select"
                  value={iCat}
                  onChange={(e) => setICat(e.target.value)}
                >
                  <option value="บาร์กาแฟ">บาร์กาแฟ</option>
                  <option value="วัตถุดิบครัว">วัตถุดิบครัว</option>
                  <option value="เบเกอรี่">เบเกอรี่</option>
                </select>
              </div>
              <div className="field">
                <label>คงเหลือ</label>
                <input
                  type="number"
                  className="input mono"
                  value={iQty}
                  onChange={(e) => setIQty(e.target.value)}
                />
              </div>
              <div className="field">
                <label>แจ้งเตือนเมื่อต่ำกว่า</label>
                <input
                  type="number"
                  className="input mono"
                  value={iMin}
                  onChange={(e) => setIMin(e.target.value)}
                />
              </div>
              <div className="field">
                <label>หน่วย</label>
                <input
                  className="input"
                  value={iUnit}
                  onChange={(e) => setIUnit(e.target.value)}
                />
              </div>
              <div className="field">
                <label>ต้นทุน/หน่วย (฿)</label>
                <input
                  type="number"
                  step="0.01"
                  className="input mono"
                  value={iCost}
                  onChange={(e) => setICost(e.target.value)}
                />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={15} />
                เพิ่มรายการ
              </button>
            </div>
          </form>

          <div className="card card-pad">
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>วัตถุดิบ</th>
                    <th>หมวด</th>
                    <th>คงเหลือ</th>
                    <th>จุดสั่งซื้อขั้นต่ำ</th>
                    <th>สถานะ</th>
                    <th>เติม / ปรับสต็อกด่วน</th>
                    <th>ลบ</th>
                  </tr>
                </thead>
                <tbody>
                  {ingredients.map((ing) => {
                    const isLow = ing.stock_qty <= ing.min_stock_qty;
                    return (
                      <tr key={ing.id}>
                        <td style={{ fontWeight: 600 }}>{ing.name}</td>
                        <td>{ing.category}</td>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {ing.stock_qty.toLocaleString("th-TH")} {ing.unit}
                        </td>
                        <td className="mono">
                          {ing.min_stock_qty.toLocaleString("th-TH")} {ing.unit}
                        </td>
                        <td>
                          {isLow ? (
                            <span className="badge badge-crimson">
                              <AlertTriangle size={12} />
                              ใกล้หมด
                            </span>
                          ) : (
                            <span className="badge badge-matcha">ปกติ</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm mono"
                              onClick={() => adjustStock(ing.id, -10)}
                            >
                              -10
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm mono"
                              onClick={() => adjustStock(ing.id, 10)}
                            >
                              +10
                            </button>
                            <button
                              type="button"
                              className="btn btn-matcha btn-sm mono"
                              onClick={() => adjustStock(ing.id, 100)}
                            >
                              +100
                            </button>
                            <input
                              type="number"
                              min="0"
                              className="input mono"
                              style={{ width: 78, padding: "4px 7px", fontSize: 12 }}
                              placeholder="ตั้งค่า..."
                              value={stockDrafts[ing.id] ?? ""}
                              onChange={(e) =>
                                setStockDrafts((prev) => ({
                                  ...prev,
                                  [ing.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  setExactStock(ing.id);
                                }
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setExactStock(ing.id)}
                            >
                              ปรับ
                            </button>
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            id={`delete-ingredient-${ing.id}`}
                            className="btn btn-danger btn-sm"
                            onClick={() => deleteIngredient(ing.id, ing.name)}
                            aria-label={`ลบวัตถุดิบ ${ing.name}`}
                            title="ลบรายการวัตถุดิบนี้"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: LOGO, SHOP DETAILS, GOOGLE SHEETS, PROMPTPAY & ESC/POS ==================== */}
      {tab === "settings" && settings && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          {/* Google Sheets + Google Apps Script Cloud Connection Card */}
          <div
            className="card card-pad"
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 12,
              background: "#faf8f4",
              border: "1px solid var(--border-strong)",
            }}
          >
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Cloud size={20} color="var(--matcha)" />
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 700 }}>
                    เชื่อมต่อฐานข้อมูล Google Sheets + Google Apps Script (ฟรี 100% ตลอดชีพ)
                  </h2>
                  <div style={{ fontSize: 12.5, color: "var(--ink-secondary)" }}>
                    เหมาะสำหรับเว็บ GitHub Pages — ข้อมูลเมนู ออเดอร์ สมาชิก และโลโก้ร้านจะบันทึกเข้า Google Sheets ส่วนตัวของคุณโดยตรง และรูปสลิปเก็บเข้า Google Drive อัตโนมัติ
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  id="copy-gas-code-btn"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCopyGasScript}
                >
                  <Copy size={14} />
                  คัดลอกโค้ด Code.gs
                </button>
                <button
                  type="button"
                  id="download-gas-code-btn"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownloadGasScript}
                >
                  <Download size={14} />
                  ดาวน์โหลด Code.gs
                </button>
              </div>
            </div>

            <div
              style={{
                fontSize: 12.5,
                color: "var(--ink-secondary)",
                background: "#fff",
                padding: "10px 14px",
                borderRadius: 10,
                border: "1px dashed var(--border-soft)",
                lineHeight: 1.6,
              }}
            >
              <strong>วิธีผูก Google Sheets (ทำครั้งเดียว 2 นาที):</strong> 1) เปิด{" "}
              <a
                href="https://sheets.new"
                target="_blank"
                rel="noreferrer"
                style={{ color: "var(--accent)", fontWeight: 600 }}
              >
                sheets.new
              </a>{" "}
              สร้างชีตใหม่ → 2) ไปที่เมนู <strong>ส่วนขยาย (Extensions) → Apps Script</strong> →
              3) กดปุ่ม <em>“คัดลอกโค้ด Code.gs”</em> ด้านขวาบนไปวางทับทั้งหมดแล้วกดบันทึก → 4) กด{" "}
              <strong>Deploy → New deployment → Web app</strong> (เลือก{" "}
              <em>Execute as: Me</em> และ <em>Who has access: Anyone</em>) แล้วนำลิงก์{" "}
              <code>https://script.google.com/macros/s/.../exec</code> มาวางด้านล่างนี้
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr auto",
                gap: 10,
                alignItems: "end",
              }}
            >
              <div className="field">
                <label htmlFor="gas-webapp-url-input">
                  Google Apps Script Web App URL (ลงท้ายด้วย /exec)
                </label>
                <input
                  id="gas-webapp-url-input"
                  className="input mono"
                  value={gasUrlDraft}
                  onChange={(e) => setGasUrlDraft(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                />
              </div>
              <button
                type="button"
                id="save-gas-url-btn"
                className="btn btn-matcha"
                disabled={testingGas}
                onClick={handleSaveGasConnection}
              >
                <Check size={15} />
                {testingGas ? "กำลังทดสอบเชื่อมต่อ..." : "บันทึก & ทดสอบ Google Sheets"}
              </button>
            </div>

            {gasStatus && (
              <div className={`slip-result ${gasStatus.ok ? "ok" : "fail"}`}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{gasStatus.message}</div>
                {gasStatus.sheetUrl && (
                  <a
                    href={gasStatus.sheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontSize: 12,
                      color: "var(--accent)",
                      textDecoration: "underline",
                      marginTop: 4,
                      display: "inline-block",
                    }}
                  >
                    เปิดไฟล์ Google Sheets ของร้านในแท็บใหม่
                  </a>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSaveSettings} className="admin-grid-2">
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div
                className="card card-pad"
                style={{ display: "flex", flexDirection: "column", gap: 14 }}
              >
                <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                  โลโก้ร้าน & รายละเอียดหน้าร้าน
                </h2>

                {/* Shop Logo Uploader & Preview */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 14,
                    padding: 12,
                    borderRadius: 12,
                    background: "#faf6f0",
                    border: "1px solid var(--border-soft)",
                  }}
                >
                  <div
                    style={{
                      width: 72,
                      height: 72,
                      borderRadius: 14,
                      background: "#ffffff",
                      border: "1px solid var(--border-strong)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      overflow: "hidden",
                      flexShrink: 0,
                    }}
                  >
                    {settings.logo_url ? (
                      <img
                        src={resolveAssetUrl(settings.logo_url)}
                        alt="โลโก้ร้าน"
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: "contain",
                        }}
                      />
                    ) : (
                      <ImagePlus size={26} color="var(--ink-muted)" />
                    )}
                  </div>

                  <div style={{ flex: 1, display: "grid", gap: 8 }}>
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: 8,
                        alignItems: "center",
                      }}
                    >
                      <label
                        htmlFor="shop-logo-file-input"
                        className="btn btn-primary btn-sm"
                        style={{ cursor: "pointer" }}
                      >
                        <ImagePlus size={14} />
                        {uploadingLogo ? "กำลังย่อรูป..." : "อัปโหลดรูปโลโก้ร้าน"}
                      </label>
                      <input
                        id="shop-logo-file-input"
                        type="file"
                        accept="image/*"
                        onChange={handleLogoFileChange}
                        style={{ display: "none" }}
                      />
                      {settings.logo_url && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSettings({ ...settings, logo_url: "" })}
                        >
                          ล้างโลโก้
                        </button>
                      )}
                    </div>
                    <input
                      id="shop-logo-url-input"
                      className="input"
                      style={{ fontSize: 12.5, padding: "6px 10px" }}
                      value={
                        settings.logo_url?.startsWith("data:")
                          ? ""
                          : settings.logo_url || ""
                      }
                      onChange={(e) =>
                        setSettings({ ...settings, logo_url: e.target.value })
                      }
                      placeholder={
                        settings.logo_url?.startsWith("data:")
                          ? "อัปโหลดรูปโลโก้จากเครื่องแล้ว (หรือวาง URL รูปภาพใหม่ทับได้)"
                          : "หรือวางลิงก์รูปภาพโลโก้ (https://...)"
                      }
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label htmlFor="shop-name-input">
                      ชื่อร้าน (หัวเว็บ / ป้าย QR / ใบเสร็จ)
                    </label>
                    <input
                      id="shop-name-input"
                      className="input"
                      value={settings.shop_name}
                      onChange={(e) =>
                        setSettings({ ...settings, shop_name: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="shop-subtitle-input">
                      สโลแกน / คำโปรยใต้ชื่อร้าน
                    </label>
                    <input
                      id="shop-subtitle-input"
                      className="input"
                      value={settings.shop_subtitle || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          shop_subtitle: e.target.value,
                        })
                      }
                      placeholder="เช่น Specialty Coffee & Thai Bistro"
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="shop-desc-input">
                    รายละเอียดแนะนำร้าน (แสดงต้อนรับลูกค้าเมื่อสแกน QR โต๊ะ)
                  </label>
                  <textarea
                    id="shop-desc-input"
                    className="input"
                    rows={2}
                    value={settings.shop_description || ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        shop_description: e.target.value,
                      })
                    }
                    placeholder="เช่น คาเฟ่โฮมเมด บรรยากาศอบอุ่น เมล็ดกาแฟคั่วสดและอาหารปรุงจานต่อจาน"
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label htmlFor="shop-hours-input">เวลาเปิด–ปิดร้าน</label>
                    <input
                      id="shop-hours-input"
                      className="input"
                      value={settings.opening_hours || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          opening_hours: e.target.value,
                        })
                      }
                      placeholder="เปิดทุกวัน 08:30 – 21:00 น."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="shop-social-input">
                      LINE / เพจร้าน / รหัส Wi-Fi ลูกค้า
                    </label>
                    <input
                      id="shop-social-input"
                      className="input"
                      value={settings.social_contact || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          social_contact: e.target.value,
                        })
                      }
                      placeholder="LINE: @rongruean • Wi-Fi: 12345678"
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="shop-address-input">ที่อยู่ร้าน</label>
                  <input
                    id="shop-address-input"
                    className="input"
                    value={settings.address}
                    onChange={(e) =>
                      setSettings({ ...settings, address: e.target.value })
                    }
                  />
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label htmlFor="shop-phone-input">เบอร์โทรร้าน</label>
                    <input
                      id="shop-phone-input"
                      className="input"
                      value={settings.phone}
                      onChange={(e) =>
                        setSettings({ ...settings, phone: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="shop-tax-input">
                      เลขประจำตัวผู้เสียภาษี (Tax ID)
                    </label>
                    <input
                      id="shop-tax-input"
                      className="input mono"
                      value={settings.tax_id}
                      onChange={(e) =>
                        setSettings({ ...settings, tax_id: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="shop-receipt-footer-input">
                    ข้อความท้ายใบเสร็จรับเงิน
                  </label>
                  <textarea
                    id="shop-receipt-footer-input"
                    className="input"
                    rows={2}
                    value={settings.receipt_footer || ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        receipt_footer: e.target.value,
                      })
                    }
                    placeholder="ขอบคุณที่แวะมาอุดหนุน โรงเรือน โอกาสหน้าเชิญใหม่นะครับ"
                  />
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label>VAT (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      className="input mono"
                      value={settings.vat_rate}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          vat_rate: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Service Charge ทานที่ร้าน (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      className="input mono"
                      value={settings.service_charge_rate}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          service_charge_rate: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              </div>

            {/* ESC/POS Thermal Printer Configuration Card */}
            <div
              className="card card-pad"
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Printer size={18} color="var(--accent)" />
                <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                  เครื่องพิมพ์ใบเสร็จความร้อน (ESC/POS Thermal Printer)
                </h2>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1.4fr 1fr",
                  gap: 12,
                }}
              >
                <div className="field">
                  <label>รูปแบบการเชื่อมต่อเครื่องพิมพ์</label>
                  <select
                    id="printer-mode-select"
                    className="select"
                    value={settings.printer_mode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        printer_mode: e.target
                          .value as ShopSettings["printer_mode"],
                      })
                    }
                  >
                    <option value="webusb">
                      USB Direct (WebUSB — Epson / Xprinter / Sunmi)
                    </option>
                    <option value="webserial">
                      Serial / Bluetooth SPP (Web Serial COM Port)
                    </option>
                    <option value="network">
                      LAN / Wi-Fi Network Printer (TCP Raw Port 9100)
                    </option>
                    <option value="browser">
                      พิมพ์ผ่านหน้าต่างเบราว์เซอร์มาตรฐาน
                    </option>
                  </select>
                </div>

                <div className="field">
                  <label>หน้ากว้างกระดาษความร้อน</label>
                  <select
                    id="printer-width-select"
                    className="select"
                    value={settings.printer_paper_width}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        printer_paper_width:
                          Number(e.target.value) === 58 ? 58 : 80,
                      })
                    }
                  >
                    <option value={80}>80 มม. (576 dots • มาตรฐานคาเฟ่)</option>
                    <option value={58}>58 มม. (384 dots • เครื่องพกพา)</option>
                  </select>
                </div>
              </div>

              {settings.printer_mode === "network" && (
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1.5fr 1fr",
                    gap: 12,
                  }}
                >
                  <div className="field">
                    <label>IP Address เครื่องพิมพ์ในวง LAN</label>
                    <input
                      className="input mono"
                      value={settings.printer_ip}
                      onChange={(e) =>
                        setSettings({ ...settings, printer_ip: e.target.value })
                      }
                      placeholder="192.168.1.200"
                    />
                  </div>
                  <div className="field">
                    <label>TCP Port (มาตรฐาน 9100)</label>
                    <input
                      type="number"
                      className="input mono"
                      value={settings.printer_port}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          printer_port: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              <div style={{ display: "grid", gap: 8, fontSize: 13.5 }}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(settings.printer_auto_cut)}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        printer_auto_cut: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>ส่งคำสั่งตัดกระดาษอัตโนมัติ (ESC/POS GS V Auto-Cut)</span>
                </label>

                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(settings.printer_cash_drawer)}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        printer_cash_drawer: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>
                    ส่งสัญญาณเปิดลิ้นชักเก็บเงินอัตโนมัติเมื่อรับเงินสด (RJ11 ESC p)
                  </span>
                </label>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  id="test-escpos-btn"
                  className="btn btn-secondary btn-sm"
                  onClick={handleTestEscPosPrinter}
                >
                  <Printer size={14} />
                  พิมพ์ทดสอบ ESC/POS & ดูตัวอย่าง Raster
                </button>
                <button
                  type="button"
                  id="test-escpos-bin-btn"
                  className="btn btn-secondary btn-sm"
                  onClick={handleDownloadTestEscPosBin}
                >
                  <Download size={14} />
                  ดาวน์โหลดไฟล์ทดสอบ .escpos.bin
                </button>
              </div>

              {printerTestPreview && (
                <div
                  style={{
                    padding: 12,
                    background: "#f4efe8",
                    borderRadius: 10,
                    textAlign: "center",
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--ink-secondary)",
                      marginBottom: 8,
                    }}
                  >
                    ตัวอย่างภาพบิตแมป ESC/POS Raster ({settings.printer_paper_width}
                    mm) ที่ส่งเข้าหัวพิมพ์ความร้อน:
                  </div>
                  <img
                    src={printerTestPreview}
                    alt="ESC/POS Raster Preview"
                    style={{
                      maxWidth: 270,
                      width: "100%",
                      border: "1px solid var(--border-soft)",
                      borderRadius: 6,
                    }}
                  />
                </div>
              )}
            </div>

            {/* Online Ordering (Pay-First) Settings Card */}
            <div
              className="card card-pad"
              id="admin-online-order-settings-card"
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <QrCode size={18} color="var(--promptpay-navy)" />
                <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                  ตั้งค่ารับออเดอร์ออนไลน์ (สั่งล่วงหน้า / เดลิเวอรี)
                </h2>
              </div>

              <div style={{ display: "grid", gap: 10, fontSize: 13.5 }}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <input
                    id="online-order-enabled-checkbox"
                    type="checkbox"
                    checked={(settings.online_order_enabled ?? 1) === 1}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        online_order_enabled: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>
                    <strong>เปิดรับออเดอร์ออนไลน์</strong> (สามารถปิดชั่วคราวได้เวลาร้านยุ่งหรือนอกเวลาทำการ)
                  </span>
                </label>

                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <input
                    id="online-require-prepay-checkbox"
                    type="checkbox"
                    checked={(settings.online_require_prepay ?? 1) === 1}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        online_require_prepay: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>
                    <strong>บังคับชำระเงินผ่านพร้อมเพย์ก่อนส่งเข้าครัว</strong> (ลูกค้าต้องโอนเงินและแนบสลิปให้ผ่านก่อน ออเดอร์ถึงจะเด้งเข้าจอครัว KDS)
                  </span>
                </label>
              </div>

              {(() => {
                const origin =
                  typeof window !== "undefined" ? window.location.origin : "";
                const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
                const gasUrl = gasUrlDraft.trim();
                const qs = new URLSearchParams({ mode: "online" });
                if (gasUrl) qs.set("gas", gasUrl);
                const onlineUrl = `${origin}${basePath}/order/?${qs.toString()}`;
                return (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      background: "var(--bg-soft)",
                      border: "1px solid var(--border-soft)",
                      display: "grid",
                      gap: 8,
                    }}
                  >
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      ลิงก์หน้าร้านสั่งอาหารออนไลน์ (นำไปวางใน LINE OA / Facebook / IG)
                    </div>
                    <input
                      readOnly
                      className="input mono"
                      style={{ fontSize: 12 }}
                      value={onlineUrl}
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          if (typeof navigator !== "undefined" && navigator.clipboard) {
                            await navigator.clipboard.writeText(onlineUrl);
                            showToast("คัดลอกลิงก์หน้าร้านออนไลน์แล้ว");
                          }
                        }}
                      >
                        <Copy size={14} />
                        คัดลอกลิงก์หน้าร้านออนไลน์
                      </button>
                      <a
                        href={onlineUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-promptpay btn-sm"
                      >
                        เปิดทดสอบหน้าร้านออนไลน์
                      </a>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Telegram & LINE OA 24/7 Push Notification Card */}
            <div
              className="card card-pad"
              id="admin-chat-notify-card"
              style={{ display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={18} color="var(--matcha)" />
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                    แจ้งเตือนออเดอร์ & สลิปเข้ามือถือ 24 ชม. (Telegram / LINE OA)
                  </h2>
                  <p style={{ fontSize: 12, color: "var(--ink-muted)" }}>
                    แจ้งเตือนดังแม้ดับหน้าจอหรือปิดเว็บ POS ไว้ (ทำงานผ่าน Google Apps Script อัตโนมัติ)
                  </p>
                </div>
              </div>

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={(settings.notify_on_order ?? 1) === 1}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      notify_on_order: e.target.checked ? 1 : 0,
                    })
                  }
                />
                <span>
                  <strong>เปิดแจ้งเตือนอัตโนมัติ</strong> เมื่อมีออเดอร์ใหม่ (หน้าร้าน POS / ซื้อกลับ / โต๊ะ QR / ออนไลน์) หรือลูกค้าแนบสลิปพร้อมเพย์
                </span>
              </label>

              {/* Telegram Bot Section */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-soft)",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  1. Telegram Bot (ฟรีไม่จำกัดข้อความ + ส่งรูปสลิปเข้าแชทได้ทันที)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div className="field">
                    <label>Telegram Bot Token</label>
                    <input
                      type="password"
                      className="input mono"
                      value={settings.telegram_bot_token || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          telegram_bot_token: e.target.value,
                        })
                      }
                      placeholder="123456789:AAH..."
                    />
                  </div>
                  <div className="field">
                    <label>Telegram Chat ID / Group ID</label>
                    <input
                      className="input mono"
                      value={settings.telegram_chat_id || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          telegram_chat_id: e.target.value,
                        })
                      }
                      placeholder="เช่น 987654321 หรือ -100..."
                    />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                  วิธีตั้งค่า: ทัก <strong>@BotFather</strong> พิมพ์ <code>/newbot</code> เพื่อรับ Token → กด Start บอทตัวเอง → ทัก <strong>@userinfobot</strong> เพื่อดู Chat ID
                </div>
              </div>

              {/* LINE OA Section */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-subtle)",
                  border: "1px solid var(--border-soft)",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                  2. LINE OA (LINE Messaging API — ฟรี 300 ข้อความ/เดือน)
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div className="field">
                    <label>Channel Access Token</label>
                    <input
                      type="password"
                      className="input mono"
                      value={settings.line_channel_access_token || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          line_channel_access_token: e.target.value,
                        })
                      }
                      placeholder="วาง Long-lived Channel Access Token..."
                    />
                  </div>
                  <div className="field">
                    <label>LINE User ID / Group ID</label>
                    <input
                      className="input mono"
                      value={settings.line_target_id || ""}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          line_target_id: e.target.value,
                        })
                      }
                      placeholder="Uxxxxxxxxxxxxxxxx..."
                    />
                  </div>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                  วิธีตั้งค่า: เปิด <strong>developers.line.biz</strong> → Messaging API → คัดลอก <strong>Channel access token</strong> และ <strong>Your user ID</strong> (อย่าลืมแอดเพื่อน LINE OA ของร้านตัวเองด้วยนะครับ)
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  id="test-notify-btn"
                  className="btn btn-secondary btn-sm"
                  disabled={testingNotify}
                  onClick={handleTestExternalNotify}
                >
                  {testingNotify
                    ? "กำลังส่งข้อความทดสอบ..."
                    : "ส่งข้อความทดสอบ (Telegram / LINE OA)"}
                </button>
              </div>

              {notifyTestResult && (
                <div
                  style={{
                    padding: 10,
                    borderRadius: 8,
                    background: "#faf7f2",
                    border: "1px solid var(--border-soft)",
                    fontSize: 12.5,
                    display: "grid",
                    gap: 4,
                  }}
                >
                  {notifyTestResult.telegram && (
                    <div
                      style={{
                        color: notifyTestResult.telegram.sent
                          ? "var(--matcha)"
                          : "var(--crimson)",
                        fontWeight: 500,
                      }}
                    >
                      <strong>Telegram:</strong> {notifyTestResult.telegram.message}
                    </div>
                  )}
                  {notifyTestResult.line && (
                    <div
                      style={{
                        color: notifyTestResult.line.sent
                          ? "var(--matcha)"
                          : "var(--crimson)",
                        fontWeight: 500,
                      }}
                    >
                      <strong>LINE OA:</strong> {notifyTestResult.line.message}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="submit"
              id="save-settings-btn"
              className="btn btn-espresso btn-lg"
            >
              <Save size={16} />
              บันทึกการตั้งค่าทั้งหมด
            </button>
          </div>

          {/* Right: PromptPay Account & Live QR Preview */}
          <div
            className="card card-pad"
            style={{ display: "flex", flexDirection: "column", gap: 14 }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <QrCode size={18} color="var(--promptpay-navy)" />
              <h2 style={{ fontSize: 16, fontWeight: 600 }}>
                บัญชีรับเงินพร้อมเพย์ (EMVCo Dynamic QR)
              </h2>
            </div>

            <div className="field">
              <label>ประเภทบัญชีพร้อมเพย์</label>
              <select
                className="select"
                value={settings.promptpay_type}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    promptpay_type: e.target
                      .value as ShopSettings["promptpay_type"],
                  })
                }
              >
                <option value="phone">เบอร์โทรศัพท์มือถือ (10 หลัก)</option>
                <option value="national_id">
                  เลขประจำตัวประชาชน / นิติบุคคล (13 หลัก)
                </option>
                <option value="ewallet">e-Wallet ID (15 หลัก)</option>
                <option value="merchant_qr">
                  QR ร้านค้า (K SHOP / แม่มณี / ถุงเงิน — ทำ Dynamic QR ล็อกยอด)
                </option>
              </select>
            </div>

            {settings.promptpay_type === "merchant_qr" ? (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 10,
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--promptpay-sky)",
                  border: "1px solid rgba(17, 53, 102, 0.2)",
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--promptpay-navy)" }}>
                  อัปโหลดรูป QR ร้านค้า (เช่น K SHOP / แม่มณี / ถุงเงิน)
                </div>
                <p style={{ fontSize: 12, color: "var(--ink-secondary)", lineHeight: 1.45 }}>
                  ระบบจะอ่านโค้ด EMVCo จากรูป QR ร้านค้าของคุณ แล้วนำไปสร้าง Dynamic QR ที่ล็อกยอดเงินตามบิลให้อัตโนมัติทุกออเดอร์
                </p>
                <label
                  className="btn btn-promptpay btn-sm"
                  style={{ cursor: "pointer", alignSelf: "flex-start" }}
                >
                  <ImagePlus size={15} />
                  {decodingMerchantQr
                    ? "กำลังอ่าน QR จากรูป..."
                    : "เลือกรูป QR ร้านค้า (.jpg / .png)"}
                  <input
                    id="merchant-qr-file-input"
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={handleMerchantQrFileChange}
                    disabled={decodingMerchantQr}
                  />
                </label>

                <div className="field">
                  <label style={{ fontSize: 11.5 }}>
                    โค้ด EMVCo QR ร้านค้า (ระบบถอดรหัสให้อัตโนมัติ หรือวางเองได้)
                  </label>
                  <textarea
                    className="input mono"
                    rows={3}
                    style={{ fontSize: 11 }}
                    value={settings.promptpay_id}
                    onChange={(e) =>
                      setSettings({ ...settings, promptpay_id: e.target.value })
                    }
                    placeholder="00020101021130..."
                  />
                </div>
              </div>
            ) : (
              <div className="field">
                <label>หมายเลขพร้อมเพย์รับเงิน</label>
                <input
                  className="input mono"
                  value={settings.promptpay_id}
                  onChange={(e) =>
                    setSettings({ ...settings, promptpay_id: e.target.value })
                  }
                  placeholder="0812345678"
                />
              </div>
            )}

            <div className="field">
              <label>ชื่อบัญชีที่แสดงให้ลูกค้าเห็น</label>
              <input
                className="input"
                value={settings.promptpay_name}
                onChange={(e) =>
                  setSettings({ ...settings, promptpay_name: e.target.value })
                }
              />
            </div>

            <div className="promptpay-box" style={{ marginTop: 6 }}>
              <div className="promptpay-banner">
                <div>
                  <div className="promptpay-banner-title">
                    ตัวอย่าง Dynamic QR พร้อมเพย์จริง
                  </div>
                  <div className="promptpay-banner-sub">
                    ทดลองยอด ฿{previewTestAmount.toFixed(2)} (ลองสแกนด้วยแอปธนาคารเพื่อยืนยัน)
                  </div>
                </div>
                <QrCode size={20} />
              </div>
              <div className="promptpay-content">
                <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                  {[1, 100].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      className={`pill ${previewTestAmount === amt ? "active" : ""}`}
                      onClick={() => setPreviewTestAmount(amt)}
                    >
                      ทดลอง ฿{amt.toFixed(2)}
                    </button>
                  ))}
                </div>
                {previewQr ? (
                  <>
                    <img
                      src={previewQr.qrDataUrl}
                      alt="PromptPay Preview"
                      className="promptpay-qr-img"
                    />
                    <div style={{ fontWeight: 600 }}>
                      {settings.promptpay_name}
                    </div>
                    <div
                      className="mono"
                      style={{ fontSize: 12, color: "var(--ink-muted)" }}
                    >
                      {previewQr.promptpayDisplay}
                    </div>
                  </>
                ) : (
                  <div style={{ padding: 40, color: "var(--ink-muted)" }}>
                    {settings.promptpay_type === "merchant_qr"
                      ? "กรุณาอัปโหลดรูป QR ร้านค้า (K SHOP / แม่มณี) เพื่อสร้างตัวอย่าง Dynamic QR"
                      : "กรอกหมายเลขพร้อมเพย์เพื่อดูตัวอย่าง QR"}
                  </div>
                )}
              </div>
            </div>
          </div>
          </form>
        </div>
      )}

      {/* ==================== TAB: STAFF & PIN MANAGEMENT ==================== */}
      {tab === "staff" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <form className="card card-pad" onSubmit={handleCreateStaff}>
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>
              เพิ่มบัญชีพนักงาน & กำหนดสิทธิ์ได้อย่างอิสระ
            </h2>
            <p style={{ fontSize: 12.5, color: "var(--ink-muted)", marginBottom: 12 }}>
              เลือกตำแหน่งตั้งต้นแล้วติ๊กเลือก/ยกเลิกสิทธิ์แต่ละหน้าได้อย่างอิสระ เช่น ให้แคชเชียร์ดูรายงานหรือจัดการสต็อคได้ หรือให้หัวหน้าครัวแก้เมนูได้โดยไม่เห็นตั้งค่าร้าน
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 10,
                alignItems: "end",
              }}
            >
              <div className="field">
                <label>ชื่อพนักงาน *</label>
                <input
                  required
                  className="input"
                  value={stName}
                  onChange={(e) => setStName(e.target.value)}
                  placeholder="เช่น คุณบีม (แคชเชียร์กะเช้า)"
                />
              </div>
              <div className="field">
                <label>ตำแหน่งตั้งต้น (Preset)</label>
                <select
                  className="select"
                  value={stRole}
                  onChange={(e) => {
                    const nextRole = e.target.value as StaffRole;
                    setStRole(nextRole);
                    setStPerms([...DEFAULT_PERMISSIONS_BY_ROLE[nextRole]]);
                  }}
                >
                  <option value="cashier">แคชเชียร์ (POS + โต๊ะ + ครัว + สลิป)</option>
                  <option value="kitchen">ครัว & บาร์น้ำ (เฉพาะจอ KDS)</option>
                  <option value="admin">เจ้าของร้าน / ผู้จัดการ (สิทธิ์ครบทุกหน้า)</option>
                </select>
              </div>
              <div className="field">
                <label>รหัส PIN (ตัวเลข 4–8 หลัก) *</label>
                <input
                  required
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]{4,8}"
                  className="input mono"
                  value={stPin}
                  onChange={(e) => setStPin(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="เช่น 5678"
                />
              </div>
              <button type="submit" className="btn btn-primary">
                <UserPlus size={15} />
                เพิ่มพนักงานใหม่
              </button>
            </div>

            {/* Flexible Permission Checklist for New Staff */}
            <div
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: "var(--radius-md)",
                border: "1px solid var(--border-soft)",
                background: "var(--surface-muted)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <strong style={{ fontSize: 13 }}>
                  กำหนดสิทธิ์การเข้าถึง ({stPerms.length}/{ALL_PERMISSION_KEYS.length} รายการ)
                </strong>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setStPerms([...ALL_PERMISSION_KEYS])}
                  >
                    เลือกทั้งหมด
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setStPerms([])}
                  >
                    ล้างทั้งหมด
                  </button>
                </div>
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
                  gap: 8,
                }}
              >
                {ALL_PERMISSIONS.map((perm) => {
                  const checked = stPerms.includes(perm.key);
                  return (
                    <label
                      key={perm.key}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: 8,
                        padding: "8px 10px",
                        borderRadius: "var(--radius-sm)",
                        border: `1px solid ${checked ? "var(--matcha)" : "var(--border-soft)"}`,
                        background: checked ? "var(--matcha-soft)" : "#fff",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setStPerms((prev) =>
                            prev.includes(perm.key)
                              ? prev.filter((p) => p !== perm.key)
                              : [...prev, perm.key]
                          )
                        }
                        style={{ marginTop: 3 }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                          {perm.label}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--ink-muted)", lineHeight: 1.35 }}>
                          {perm.description}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </form>

          <div className="card card-pad">
            <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
              รายชื่อพนักงานและสิทธิ์รหัส PIN ทั้งหมด ({staffUsers.length})
            </h2>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ชื่อพนักงาน</th>
                    <th>ตำแหน่ง & สิทธิ์ที่ได้รับ</th>
                    <th>เข้าใช้ล่าสุด</th>
                    <th>สถานะบัญชี</th>
                    <th>ตั้งรหัส PIN ใหม่</th>
                    <th>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  {staffUsers.map((st) => {
                    const perms =
                      Array.isArray(st.permissions) && st.permissions.length > 0
                        ? st.permissions
                        : DEFAULT_PERMISSIONS_BY_ROLE[st.role] || [];
                    return (
                    <tr key={st.id}>
                      <td style={{ fontWeight: 600 }}>{st.name}</td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          <div>
                            <span
                              className={`badge ${
                                st.role === "admin"
                                  ? "badge-crimson"
                                  : st.role === "kitchen"
                                    ? "badge-amber"
                                    : "badge-matcha"
                              }`}
                            >
                              {st.role === "admin"
                                ? "เจ้าของร้าน (Admin)"
                                : st.role === "kitchen"
                                  ? "ครัว & บาร์น้ำ (KDS)"
                                  : "แคชเชียร์ (POS)"}
                            </span>
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, maxWidth: 320 }}>
                            {perms.length === ALL_PERMISSION_KEYS.length ? (
                              <span className="badge badge-matcha" style={{ fontSize: 11 }}>
                                สิทธิ์ครบทุกหน้า ({perms.length})
                              </span>
                            ) : (
                              perms.map((pKey) => {
                                const def = ALL_PERMISSIONS.find((d) => d.key === pKey);
                                return (
                                  <span
                                    key={pKey}
                                    style={{
                                      fontSize: 11,
                                      padding: "2px 7px",
                                      borderRadius: 999,
                                      background: "var(--surface-muted)",
                                      border: "1px solid var(--border-soft)",
                                      color: "var(--ink-secondary)",
                                    }}
                                  >
                                    {def ? def.shortLabel : pKey}
                                  </span>
                                );
                              })
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {st.last_login_at || "ยังไม่เคยล็อกอิน"}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`btn btn-sm ${
                            st.is_active ? "btn-matcha" : "btn-secondary"
                          }`}
                          onClick={() => handleToggleStaffActive(st)}
                        >
                          {st.is_active ? "เปิดใช้งาน" : "ระงับชั่วคราว"}
                        </button>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <input
                            type="password"
                            inputMode="numeric"
                            className="input mono"
                            style={{ width: 110, padding: "5px 8px", fontSize: 12.5 }}
                            placeholder="PIN ใหม่..."
                            value={pinDrafts[st.id] || ""}
                            onChange={(e) =>
                              setPinDrafts((prev) => ({
                                ...prev,
                                [st.id]: e.target.value.replace(/[^0-9]/g, ""),
                              }))
                            }
                          />
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleResetStaffPin(st.id)}
                          >
                            <KeyRound size={13} />
                            บันทึก PIN
                          </button>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            title="แก้ไขชื่อและกำหนดสิทธิ์ได้อย่างอิสระ"
                            onClick={() => openEditPermModal(st)}
                          >
                            <Settings size={13} />
                            กำหนดสิทธิ์
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            title="ลบบัญชี (ต้องกรอกรหัส PIN เดิม)"
                            onClick={() => openDeleteStaffModal(st)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Edit Staff Permissions Modal */}
      {editPermStaff && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!savingPerm) setEditPermStaff(null);
          }}
        >
          <form
            className="modal"
            style={{ maxWidth: 640 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveStaffPermissions}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
                  <Settings size={18} style={{ color: "var(--accent)" }} />
                  กำหนดสิทธิ์การใช้งานอิสระ
                </h3>
                <p style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 2 }}>
                  ปรับแต่งชื่อ ตำแหน่ง และเลือกสิทธิ์แต่ละหน้าให้บัญชีนี้ได้ตามต้องการ
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={savingPerm}
                onClick={() => setEditPermStaff(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                  gap: 10,
                }}
              >
                <div className="field">
                  <label className="label">ชื่อพนักงาน</label>
                  <input
                    required
                    className="input"
                    value={editPermName}
                    onChange={(e) => setEditPermName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label className="label">ป้ายตำแหน่ง (Role)</label>
                  <select
                    className="select"
                    value={editPermRole}
                    onChange={(e) => setEditPermRole(e.target.value as StaffRole)}
                  >
                    <option value="cashier">แคชเชียร์ (POS)</option>
                    <option value="kitchen">ครัว & บาร์น้ำ (KDS)</option>
                    <option value="admin">เจ้าของร้าน / Admin</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: "var(--ink-muted)" }}>ทางลัด Preset:</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditPermList([...DEFAULT_PERMISSIONS_BY_ROLE.admin])}
                >
                  สิทธิ์เต็ม Admin
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditPermList([...DEFAULT_PERMISSIONS_BY_ROLE.cashier])}
                >
                  แคชเชียร์มาตรฐาน
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditPermList([...DEFAULT_PERMISSIONS_BY_ROLE.kitchen])}
                >
                  ครัวเท่านั้น
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditPermList([])}
                >
                  ล้างทั้งหมด
                </button>
              </div>

              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8, color: "var(--ink-secondary)" }}>
                  หน้าร้าน & ปฏิบัติการ
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                    gap: 8,
                    marginBottom: 14,
                  }}
                >
                  {ALL_PERMISSIONS.filter((p) => p.group === "front").map((perm) => {
                    const checked = editPermList.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 8,
                          padding: "8px 10px",
                          borderRadius: "var(--radius-sm)",
                          border: `1px solid ${checked ? "var(--matcha)" : "var(--border-soft)"}`,
                          background: checked ? "var(--matcha-soft)" : "#fff",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditPermList((prev) =>
                              prev.includes(perm.key)
                                ? prev.filter((p) => p !== perm.key)
                                : [...prev, perm.key]
                            )
                          }
                          style={{ marginTop: 3 }}
                        />
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{perm.label}</div>
                          <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{perm.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8, color: "var(--ink-secondary)" }}>
                  หลังบ้าน & จัดการระบบ (Admin)
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))",
                    gap: 8,
                  }}
                >
                  {ALL_PERMISSIONS.filter((p) => p.group === "admin").map((perm) => {
                    const checked = editPermList.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: 8,
                          padding: "8px 10px",
                          borderRadius: "var(--radius-sm)",
                          border: `1px solid ${checked ? "var(--accent)" : "var(--border-soft)"}`,
                          background: checked ? "var(--accent-soft)" : "#fff",
                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditPermList((prev) =>
                              prev.includes(perm.key)
                                ? prev.filter((p) => p !== perm.key)
                                : [...prev, perm.key]
                            )
                          }
                          style={{ marginTop: 3 }}
                        />
                        <div>
                          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{perm.label}</div>
                          <div style={{ fontSize: 11, color: "var(--ink-muted)" }}>{perm.description}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={savingPerm}
                onClick={() => setEditPermStaff(null)}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="save-staff-permissions-btn"
                className="btn btn-primary"
                disabled={savingPerm || editPermList.length === 0}
              >
                <Save size={14} />
                {savingPerm ? "กำลังบันทึก..." : `บันทึกสิทธิ์ (${editPermList.length} รายการ)`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Staff / Admin Confirmation Modal (Requires Current PIN) */}
      {deleteStaffTarget && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!deletingStaff) {
              setDeleteStaffTarget(null);
              setDeleteStaffPin("");
              setDeleteStaffError("");
            }
          }}
        >
          <form
            className="modal"
            style={{ maxWidth: 420 }}
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmDeleteStaff}
          >
            <div className="modal-header">
              <div>
                <h3 style={{ fontSize: 17, display: "flex", alignItems: "center", gap: 8 }}>
                  <Trash2 size={18} style={{ color: "var(--danger)" }} />
                  ยืนยันการลบบัญชี
                </h3>
                <p style={{ fontSize: 12.5, color: "var(--ink-muted)", marginTop: 2 }}>
                  {deleteStaffTarget.name} ({deleteStaffTarget.role === "admin" ? "เจ้าของร้าน / Admin" : deleteStaffTarget.role === "cashier" ? "แคชเชียร์" : "ครัว / บาร์น้ำ"})
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={deletingStaff}
                onClick={() => {
                  setDeleteStaffTarget(null);
                  setDeleteStaffPin("");
                  setDeleteStaffError("");
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div
                style={{
                  fontSize: 13,
                  color: "var(--ink-soft)",
                  background: "var(--danger-soft)",
                  padding: "10px 12px",
                  borderRadius: "var(--radius-sm)",
                  lineHeight: 1.5,
                }}
              >
                เพื่อความปลอดภัย กรุณากรอก <strong>รหัส PIN ของเจ้าของร้าน (Admin)</strong> เพื่อยืนยันก่อนลบบัญชีนี้ออกจากระบบ
              </div>

              <div className="field">
                <label className="label">รหัส PIN ของเจ้าของร้าน (Admin)</label>
                <input
                  id="delete-staff-pin-input"
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  required
                  className="input mono"
                  placeholder="กรอกรหัส PIN ของ Admin (4–8 หลัก)"
                  value={deleteStaffPin}
                  onChange={(e) => {
                    setDeleteStaffPin(e.target.value.replace(/[^0-9]/g, ""));
                    if (deleteStaffError) setDeleteStaffError("");
                  }}
                />
              </div>

              {deleteStaffError && (
                <div
                  style={{
                    fontSize: 12.5,
                    color: "var(--danger)",
                    fontWeight: 600,
                  }}
                >
                  {deleteStaffError}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={deletingStaff}
                onClick={() => {
                  setDeleteStaffTarget(null);
                  setDeleteStaffPin("");
                  setDeleteStaffError("");
                }}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="confirm-delete-staff-btn"
                className="btn btn-danger"
                disabled={deletingStaff || !deleteStaffPin.trim()}
              >
                <Trash2 size={14} />
                {deletingStaff ? "กำลังตรวจสอบ..." : "ยืนยันลบบัญชี"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Menu Modal */}
      {showAddMenu && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setShowAddMenu(false);
            setEditingMenuId(null);
          }}
        >
          <form
            className="modal"
            style={{ maxWidth: 560 }}
            onSubmit={handleSaveMenu}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>
                {editingMenuId
                  ? "แก้ไขรายละเอียดเมนู"
                  : "เพิ่มเมนูอาหาร / เครื่องดื่มใหม่"}
              </h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setShowAddMenu(false);
                  setEditingMenuId(null);
                }}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {/* Menu Photo Upload & Preview */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 14,
                  padding: 12,
                  borderRadius: 12,
                  background: "#faf6f0",
                  border: "1px solid var(--border-soft)",
                }}
              >
                <div
                  style={{
                    width: 96,
                    height: 76,
                    borderRadius: 10,
                    background: "#ffffff",
                    border: "1px solid var(--border-strong)",
                    overflow: "hidden",
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {mImage ? (
                    <img
                      src={resolveAssetUrl(mImage)}
                      alt="ตัวอย่างรูปเมนู"
                      style={{ width: "100%", height: "100%", objectFit: "cover" }}
                    />
                  ) : (
                    <ImagePlus size={24} color="var(--ink-muted)" />
                  )}
                </div>

                <div style={{ flex: 1, display: "grid", gap: 8 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <label
                      htmlFor="menu-image-file-input"
                      className="btn btn-primary btn-sm"
                      style={{ cursor: "pointer" }}
                    >
                      <ImagePlus size={14} />
                      {uploadingMenuImg ? "กำลังย่อรูป..." : "อัปโหลดรูปเมนู"}
                    </label>
                    <input
                      id="menu-image-file-input"
                      type="file"
                      accept="image/*"
                      onChange={handleMenuImageFileChange}
                      style={{ display: "none" }}
                    />
                    <select
                      aria-label="เลือกรูปสำเร็จรูป"
                      className="select"
                      style={{ width: "auto", padding: "5px 10px", fontSize: 12.5 }}
                      value={
                        IMAGE_PRESETS.some((p) => p.url === mImage)
                          ? mImage
                          : "__custom__"
                      }
                      onChange={(e) => {
                        if (e.target.value !== "__custom__") {
                          setMImage(e.target.value);
                        }
                      }}
                    >
                      <option value="__custom__">-- รูปที่อัปโหลด / กำหนดเอง --</option>
                      {IMAGE_PRESETS.map((p) => (
                        <option key={p.url} value={p.url}>
                          รูปตัวอย่าง: {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    id="menu-image-url-input"
                    className="input"
                    style={{ fontSize: 12, padding: "6px 10px" }}
                    value={mImage.startsWith("data:") ? "" : mImage}
                    onChange={(e) => setMImage(e.target.value)}
                    placeholder={
                      mImage.startsWith("data:")
                        ? "อัปโหลดรูปเมนูจากเครื่องแล้ว (หรือวางลิงก์รูปใหม่ทับได้)"
                        : "หรือวางลิงก์รูปภาพเมนู (https://...)"
                    }
                  />
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div className="field">
                  <label>ชื่อเมนูภาษาไทย *</label>
                  <input
                    id="menu-name-input"
                    required
                    className="input"
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    placeholder="เช่น คาราเมล มัคคิอาโต้"
                  />
                </div>
                <div className="field">
                  <label>ชื่อเมนูภาษาอังกฤษ</label>
                  <input
                    className="input"
                    value={mNameEn}
                    onChange={(e) => setMNameEn(e.target.value)}
                    placeholder="Caramel Macchiato"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="menu-desc-input">
                  คำบรรยายเมนู (ใส่รายละเอียดส่วนผสม / รสชาติได้ตามต้องการ)
                </label>
                <textarea
                  id="menu-desc-input"
                  rows={2}
                  className="input"
                  value={mDesc}
                  onChange={(e) => setMDesc(e.target.value)}
                  placeholder="เช่น เอสเพรสโซ่คั่วกลางราดซอสคาราเมลโฮมเมด หอมนุ่มละมุน เสิร์ฟพร้อมฟองนมสด..."
                />
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr 1fr",
                  gap: 10,
                }}
              >
                <div className="field">
                  <label>ราคา (฿) *</label>
                  <input
                    id="menu-price-input"
                    required
                    type="number"
                    className="input mono"
                    value={mPrice}
                    onChange={(e) => setMPrice(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>หมวดหมู่</label>
                  <select
                    className="select"
                    value={mCat}
                    onChange={(e) => setMCat(e.target.value)}
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>สเตชั่นผลิต</label>
                  <select
                    className="select"
                    value={mStation}
                    onChange={(e) =>
                      setMStation(e.target.value as "bar" | "kitchen")
                    }
                  >
                    <option value="bar">บาร์เครื่องดื่ม</option>
                    <option value="kitchen">ครัวอาหาร</option>
                  </select>
                </div>
              </div>

              {/* Unlimited Multi-Group Dynamic Option Builder */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "#fcfaf6",
                  border: "1px dashed var(--border-strong)",
                  display: "grid",
                  gap: 10,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                      ตัวเลือกปรับแต่งของเมนู ({mOptionGroups.length} กลุ่ม)
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-muted)" }}>
                      เพิ่ม/ลบกลุ่มตัวเลือกและรายการย่อยพร้อมราคาบวกเพิ่ม (+฿) ได้อิสระไม่จำกัด
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => appendOptionTemplate("drink")}
                    >
                      + ชุดเครื่องดื่ม
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => appendOptionTemplate("food")}
                    >
                      + ชุดอาหาร
                    </button>
                    <button
                      type="button"
                      id="add-option-group-btn"
                      className="btn btn-primary btn-sm"
                      onClick={addOptionGroup}
                    >
                      <Plus size={13} />
                      เพิ่มกลุ่มตัวเลือก
                    </button>
                  </div>
                </div>

                {mOptionGroups.length === 0 ? (
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--ink-muted)",
                      textAlign: "center",
                      padding: "8px 0",
                    }}
                  >
                    ยังไม่มีกลุ่มตัวเลือก — กดปุ่มด้านบนเพื่อเพิ่มกลุ่มตัวเลือก (และทุกเมนูยังคงมีช่องพิมพ์คำบรรยาย/หมายเหตุเพิ่มเติมเสมอ)
                  </div>
                ) : (
                  <div style={{ display: "grid", gap: 10 }}>
                    {mOptionGroups.map((group, gIdx) => (
                      <div
                        key={group.id || gIdx}
                        style={{
                          background: "#ffffff",
                          border: "1px solid var(--border-soft)",
                          borderRadius: 10,
                          padding: 10,
                          display: "grid",
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr auto auto",
                            gap: 8,
                            alignItems: "center",
                          }}
                        >
                          <input
                            className="input"
                            style={{ padding: "5px 9px", fontSize: 13, fontWeight: 600 }}
                            value={group.name}
                            onChange={(e) =>
                              updateOptionGroupField(gIdx, { name: e.target.value })
                            }
                            placeholder="ชื่อกลุ่ม เช่น ระดับความหวาน / ท็อปปิ้ง"
                          />
                          <label
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              fontSize: 12,
                              cursor: "pointer",
                              whiteSpace: "nowrap",
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(group.multi)}
                              onChange={(e) =>
                                updateOptionGroupField(gIdx, {
                                  multi: e.target.checked,
                                })
                              }
                            />
                            เลือกได้หลายข้อ
                          </label>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => removeOptionGroup(gIdx)}
                            title="ลบกลุ่มตัวเลือกนี้"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>

                        <div style={{ display: "grid", gap: 6 }}>
                          {group.choices.map((ch, cIdx) => (
                            <div
                              key={cIdx}
                              style={{
                                display: "grid",
                                gridTemplateColumns: "1fr 92px auto",
                                gap: 6,
                                alignItems: "center",
                              }}
                            >
                              <input
                                className="input"
                                style={{ padding: "4px 8px", fontSize: 12.5 }}
                                value={ch.label}
                                onChange={(e) =>
                                  updateOptionChoice(gIdx, cIdx, {
                                    label: e.target.value,
                                  })
                                }
                                placeholder="ชื่อตัวเลือก เช่น เย็น / ไข่มุก / ไข่ดาว"
                              />
                              <input
                                type="number"
                                className="input mono"
                                style={{ padding: "4px 8px", fontSize: 12.5 }}
                                value={ch.priceDelta}
                                onChange={(e) =>
                                  updateOptionChoice(gIdx, cIdx, {
                                    priceDelta: Number(e.target.value),
                                  })
                                }
                                placeholder="+฿"
                                title="ราคาบวกเพิ่ม (บาท)"
                              />
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => removeOptionChoice(gIdx, cIdx)}
                                title="ลบตัวเลือกนี้"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ fontSize: 12, padding: "4px 10px" }}
                            onClick={() => addOptionChoice(gIdx)}
                          >
                            <Plus size={12} />
                            เพิ่มรายการตัวเลือกย่อย
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowAddMenu(false);
                  setEditingMenuId(null);
                }}
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                id="save-menu-submit-btn"
                className="btn btn-primary"
                disabled={uploadingMenuImg}
              >
                {editingMenuId ? "บันทึกการแก้ไขเมนู" : "บันทึกเมนูใหม่"}
              </button>
            </div>
          </form>
        </div>
      )}

      {viewingReceiptOrder && (
        <ReceiptModal
          order={viewingReceiptOrder}
          settings={settings}
          onClose={() => setViewingReceiptOrder(null)}
        />
      )}

      {viewingSlip && (
        <div
          className="modal-backdrop"
          onClick={() => setViewingSlip(null)}
        >
          <div
            className="modal"
            style={{ maxWidth: 480 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h2>สลิปโอนเงิน — {viewingSlip.orderNo}</h2>
                <div className="mono" style={{ fontSize: 13, color: "var(--ink-muted)" }}>
                  ยอดโอน ฿
                  {viewingSlip.amount.toLocaleString("th-TH", {
                    minimumFractionDigits: 2,
                  })}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setViewingSlip(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ alignItems: "center", textAlign: "center" }}>
              <img
                src={viewingSlip.url}
                alt={`สลิป ${viewingSlip.orderNo}`}
                style={{
                  maxWidth: "100%",
                  maxHeight: 460,
                  objectFit: "contain",
                  borderRadius: 10,
                  border: "1px solid var(--border-soft)",
                  background: "#faf7f2",
                }}
              />
            </div>
            <div className="modal-footer">
              {viewingSlip.status === "pending" && (
                <>
                  <button
                    type="button"
                    className="btn btn-matcha"
                    onClick={async () => {
                      await handleSlipReview(viewingSlip.paymentId, "approve");
                      setViewingSlip(null);
                    }}
                  >
                    <Check size={15} />
                    อนุมัติยอดโอน & ส่งเข้าครัว
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={async () => {
                      await handleSlipReview(viewingSlip.paymentId, "reject");
                      setViewingSlip(null);
                    }}
                  >
                    ปฏิเสธสลิป
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setViewingSlip(null)}
              >
                ปิดหน้าต่าง
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
