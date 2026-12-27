"use client";

import {
  DEFAULT_PERMISSIONS_BY_ROLE,
  defaultHomeForSession,
  hasPermission,
  normalizePermissions,
} from "./permissions";
import { computePointExpiry, isPointExpired } from "./points";
import type {
  Category,
  DiningTable,
  Ingredient,
  Member,
  MenuItem,
  Order,
  OrderItem,
  OrderSplit,
  PaymentRecord,
  PointTransaction,
  ShopSettings,
  StaffPermission,
  StaffRole,
  StaffUser,
} from "./types";

const STORE_KEY = "rr_pos_browser_store_v1";
const LOCAL_SESSION_KEY = "rr_pos_browser_session_v1";

interface StaffAccount extends StaffUser {
  pin: string;
}

interface StoredOrder extends Order {
  __payments: PaymentRecord[];
}

interface BrowserStoreState {
  settings: ShopSettings;
  staff: StaffAccount[];
  categories: Category[];
  menu: MenuItem[];
  tables: DiningTable[];
  members: Member[];
  points: PointTransaction[];
  inventory: Ingredient[];
  orders: StoredOrder[];
}

function bkkTimestamp(): string {
  const now = new Date();
  const bkk = new Date(now.getTime() + 7 * 3600 * 1000);
  return bkk.toISOString().replace("T", " ").slice(0, 19);
}

function createInitialState(): BrowserStoreState {
  const now = bkkTimestamp();
  const sweetOpts = [
    {
      id: "sweetness",
      name: "ระดับความหวาน",
      required: true,
      choices: [
        { label: "หวานปกติ 100%", priceDelta: 0 },
        { label: "หวานน้อย 50%", priceDelta: 0 },
        { label: "หวาน 25%", priceDelta: 0 },
        { label: "ไม่หวาน 0%", priceDelta: 0 },
      ],
    },
    {
      id: "milk",
      name: "เปลี่ยนชนิดนม",
      choices: [
        { label: "นมสดปกติ", priceDelta: 0 },
        { label: "นมโอ๊ต (Oat Milk)", priceDelta: 25 },
      ],
    },
  ];
  const foodOpts = [
    {
      id: "spicy",
      name: "ระดับความเผ็ด",
      required: true,
      choices: [
        { label: "เผ็ดปกติ", priceDelta: 0 },
        { label: "เผ็ดน้อย", priceDelta: 0 },
        { label: "เผ็ดจัดจ้าน", priceDelta: 0 },
      ],
    },
    {
      id: "topping",
      name: "ท็อปปิ้งเพิ่มเติม",
      multi: true,
      choices: [
        { label: "ไข่ดาวกรอบ", priceDelta: 15 },
        { label: "ไข่ออนเซ็น", priceDelta: 20 },
      ],
    },
  ];

  return {
    settings: {
      id: 1,
      shop_name: "โรงเรือน",
      shop_subtitle: "Specialty Coffee & Thai Craft Bistro",
      shop_description:
        "คาเฟ่และร้านอาหารโฮมเมด บรรยากาศอบอุ่น คัดสรรเมล็ดกาแฟคั่วสดและวัตถุดิบคุณภาพทุกวัน",
      logo_url: "",
      opening_hours: "เปิดบริการทุกวัน 08:30 – 21:00 น.",
      social_contact: "LINE: @rongruean • Free Wi-Fi: RongRuean_Guest",
      receipt_footer: "ขอบคุณที่แวะมาอุดหนุน โรงเรือน โอกาสหน้าเชิญใหม่นะครับ",
      address: "128 ถนนสุขุมวิท แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพฯ 10110",
      phone: "02-123-4567",
      tax_id: "0105567012345",
      vat_rate: 7,
      service_charge_rate: 0,
      promptpay_type: "phone",
      promptpay_id: "0812345678",
      promptpay_name: "ร้านโรงเรือน (Rong Ruean)",
      slip_provider: "mock",
      slipok_branch_id: "",
      slipok_api_key: "",
      easyslip_api_key: "",
      auto_approve_verified_slip: 1,
      baht_per_point: 25,
      point_value_baht: 1,
      printer_mode: "browser",
      printer_paper_width: 80,
      printer_ip: "192.168.1.200",
      printer_port: 9100,
      printer_auto_cut: 1,
      printer_cash_drawer: 1,
    },
    staff: [
      {
        id: 1,
        name: "เจ้าของร้าน (Admin)",
        role: "admin",
        permissions: [...DEFAULT_PERMISSIONS_BY_ROLE.admin],
        pin: "9999",
        is_active: true,
        created_at: now,
        last_login_at: null,
      },
      {
        id: 2,
        name: "แคชเชียร์หน้าร้าน",
        role: "cashier",
        permissions: [...DEFAULT_PERMISSIONS_BY_ROLE.cashier],
        pin: "1111",
        is_active: true,
        created_at: now,
        last_login_at: null,
      },
      {
        id: 3,
        name: "ทีมครัว & บาร์น้ำ",
        role: "kitchen",
        permissions: [...DEFAULT_PERMISSIONS_BY_ROLE.kitchen],
        pin: "2222",
        is_active: true,
        created_at: now,
        last_login_at: null,
      },
    ],
    categories: [
      { id: 1, name: "กาแฟพิเศษ", name_en: "Specialty Coffee", station: "bar", sort_order: 1 },
      { id: 2, name: "ชา & นมสด", name_en: "Tea & Craft Milk", station: "bar", sort_order: 2 },
      { id: 3, name: "อาหารจานหลัก", name_en: "Main Dishes", station: "kitchen", sort_order: 3 },
      { id: 4, name: "เบเกอรี่ & ขนม", name_en: "Bakery & Dessert", station: "bar", sort_order: 4 },
    ],
    menu: [
      {
        id: 1,
        category_id: 1,
        category_name: "กาแฟพิเศษ",
        name: "ไอซ์ คาเฟ่ลาเต้ เฮาส์เบลนด์",
        name_en: "Iced House Blend Latte",
        description: "เอสเพรสโซ่คั่วกลางหอมคาราเมล ผสมนมสดเย็นละมุน",
        price: 95,
        station: "bar",
        image_url: "/images/menu/iced-latte.jpg",
        option_groups: sweetOpts,
        is_available: true,
        is_featured: true,
      },
      {
        id: 2,
        category_id: 1,
        category_name: "กาแฟพิเศษ",
        name: "ยูซุ เอสเพรสโซ่ โทนิค",
        name_en: "Yuzu Espresso Sparkling",
        description: "ส้มยูซุแท้จากญี่ปุ่น ท็อปช็อตเอสเพรสโซ่สดชื่น",
        price: 125,
        station: "bar",
        image_url: "/images/menu/yuzu-espresso.jpg",
        option_groups: [],
        is_available: true,
        is_featured: true,
      },
      {
        id: 3,
        category_id: 2,
        category_name: "ชา & นมสด",
        name: "อูจิ มัทฉะ ลาเต้เย็น",
        name_en: "Uji Ceremonial Matcha Latte",
        description: "มัทฉะเกรดพิธีการจากเกียวโต ตีสดทุกแก้ว",
        price: 135,
        station: "bar",
        image_url: "/images/menu/matcha-latte.jpg",
        option_groups: sweetOpts,
        is_available: true,
        is_featured: true,
      },
      {
        id: 4,
        category_id: 2,
        category_name: "ชา & นมสด",
        name: "ชาไทยโบราณครีมชีส",
        name_en: "Signature Thai Tea",
        description: "ชาไทยเบลนด์พิเศษเข้มข้น หอมใบชาแท้",
        price: 85,
        station: "bar",
        image_url: "/images/menu/thai-tea.jpg",
        option_groups: sweetOpts,
        is_available: true,
        is_featured: false,
      },
      {
        id: 5,
        category_id: 3,
        category_name: "อาหารจานหลัก",
        name: "ข้าวกะเพราหมูกรอบคั่วพริกแห้ง",
        name_en: "Crispy Pork Holy Basil Rice",
        description: "หมูกรอบทอดหนังฟู ผัดพริกแห้งใบกะเพราแดงหอมกระทะ",
        price: 165,
        station: "kitchen",
        image_url: "/images/menu/pad-krapow.jpg",
        option_groups: foodOpts,
        is_available: true,
        is_featured: true,
      },
      {
        id: 6,
        category_id: 3,
        category_name: "อาหารจานหลัก",
        name: "ข้าวหน้าแซลมอนย่างเทอริยากิ",
        name_en: "Seared Salmon Teriyaki Don",
        description: "แซลมอนนอร์เวย์ย่างหนังกรอบ ราดซอสเทอริยากิโฮมเมด เสิร์ฟพร้อมไข่ออนเซ็น",
        price: 245,
        station: "kitchen",
        image_url: "/images/menu/salmon-rice.jpg",
        option_groups: [],
        is_available: true,
        is_featured: true,
      },
      {
        id: 7,
        category_id: 3,
        category_name: "อาหารจานหลัก",
        name: "พาสต้าครีมเห็ดทรัฟเฟิล",
        name_en: "Creamy Truffle Mushroom Pasta",
        description: "เส้นเฟตตูชินี่คลุกครีมเห็ดหอมและทรัฟเฟิลดำ ท็อปพาเมซานชีส",
        price: 235,
        station: "kitchen",
        image_url: "/images/menu/truffle-pasta.jpg",
        option_groups: [],
        is_available: true,
        is_featured: false,
      },
      {
        id: 8,
        category_id: 3,
        category_name: "อาหารจานหลัก",
        name: "ต้มยำกุ้งแม่น้ำน้ำข้น",
        name_en: "Creamy Tom Yum River Prawns",
        description: "ต้มยำกุ้งแม่น้ำตัวโต หอมสมุนไพรสดและมันกุ้ง รสชาติจัดจ้านถึงเครื่อง",
        price: 265,
        station: "kitchen",
        image_url: "/images/menu/tom-yum-shrimp.jpg",
        option_groups: foodOpts,
        is_available: true,
        is_featured: false,
      },
      {
        id: 9,
        category_id: 4,
        category_name: "เบเกอรี่ & ขนม",
        name: "ครัวซองต์เนยสดฝรั่งเศส",
        name_en: "French Butter Croissant",
        description: "อบสดใหม่ทุกเช้า กรอบนอกนุ่มใน หอมเนย AOP แท้",
        price: 95,
        station: "bar",
        image_url: "/images/menu/croissant.jpg",
        option_groups: [],
        is_available: true,
        is_featured: false,
      },
      {
        id: 10,
        category_id: 4,
        category_name: "เบเกอรี่ & ขนม",
        name: "บาสก์ เบิร์น ชีสเค้ก เบอร์รี่สด",
        name_en: "Burnt Basque Cheesecake",
        description: "ชีสเค้กหน้าไหม้เนื้อครีมมี่ละลายในปาก เสิร์ฟพร้อมเบอร์รี่สด",
        price: 155,
        station: "bar",
        image_url: "/images/menu/basque-cheesecake.jpg",
        option_groups: [],
        is_available: true,
        is_featured: true,
      },
    ],
    tables: [
      { id: 1, code: "T01", name: "โต๊ะริมหน้าต่าง 1", zone: "ในร้าน", capacity: 2, status: "available", qr_token: "qr-t01" },
      { id: 2, code: "T02", name: "โต๊ะกลางร้าน 2", zone: "ในร้าน", capacity: 4, status: "available", qr_token: "qr-t02" },
      { id: 3, code: "T03", name: "โต๊ะโซฟา 3", zone: "ในร้าน", capacity: 4, status: "available", qr_token: "qr-t03" },
      { id: 4, code: "T04", name: "โต๊ะสวนไม้ 4", zone: "ระเบียงสวน", capacity: 4, status: "available", qr_token: "qr-t04" },
      { id: 5, code: "T05", name: "โต๊ะครอบครัว 5", zone: "ระเบียงสวน", capacity: 6, status: "available", qr_token: "qr-t05" },
      { id: 6, code: "B01", name: "เคาน์เตอร์บาร์ 1", zone: "เคาน์เตอร์บาร์", capacity: 2, status: "available", qr_token: "qr-b01" },
    ],
    members: [
      { id: 1, phone: "0891234567", name: "คุณพิมพ์ชนก ศรีสุข", tier: "VIP", points: 240, total_spent: 6850, visit_count: 18, created_at: now, last_visit_at: now },
      { id: 2, phone: "0819876543", name: "คุณธนกร วัฒนากูล", tier: "Gold", points: 95, total_spent: 2940, visit_count: 9, created_at: now, last_visit_at: now },
      { id: 3, phone: "0865554321", name: "คุณณัฐธิดา รุ่งเรือง", tier: "Member", points: 38, total_spent: 950, visit_count: 4, created_at: now, last_visit_at: now },
    ],
    points: [
      { id: 1, member_id: 1, member_name: "คุณพิมพ์ชนก ศรีสุข", member_phone: "0891234567", order_id: null, type: "earn", points: 40, note: "คะแนนสะสมเริ่มต้น", created_at: now },
    ],
    inventory: [
      { id: 1, name: "เมล็ดกาแฟเฮาส์เบลนด์", unit: "กรัม", stock_qty: 2400, min_stock_qty: 500, cost_per_unit: 0.85, category: "บาร์กาแฟ", updated_at: now },
      { id: 2, name: "นมสดพาสเจอร์ไรส์", unit: "มล.", stock_qty: 8500, min_stock_qty: 2000, cost_per_unit: 0.06, category: "บาร์กาแฟ", updated_at: now },
      { id: 3, name: "ผงมัทฉะอูจิเกรดพิธีการ", unit: "กรัม", stock_qty: 180, min_stock_qty: 100, cost_per_unit: 4.5, category: "บาร์กาแฟ", updated_at: now },
      { id: 4, name: "เนื้อหมูกรอบ", unit: "กรัม", stock_qty: 3200, min_stock_qty: 1000, cost_per_unit: 0.32, category: "วัตถุดิบครัว", updated_at: now },
      { id: 5, name: "เนื้อปลาแซลมอนนอร์เวย์", unit: "ชิ้น", stock_qty: 14, min_stock_qty: 6, cost_per_unit: 85, category: "วัตถุดิบครัว", updated_at: now },
    ],
    orders: [],
  };
}

function loadStore(): BrowserStoreState {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BrowserStoreState;
      if (parsed && parsed.settings && Array.isArray(parsed.menu)) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt state
  }
  const initial = createInitialState();
  saveStore(initial);
  return initial;
}

function saveStore(state: BrowserStoreState): void {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota error
  }
}

function getLocalSession(): {
  staffId: number;
  name: string;
  role: StaffRole;
  permissions?: StaffPermission[];
} | null {
  try {
    const raw = window.localStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function syncTableStatusInStore(state: BrowserStoreState, tableCode?: string | null) {
  if (!tableCode) return;
  const hasUnpaid = state.orders.some(
    (o) =>
      o.table_code?.toUpperCase() === tableCode.toUpperCase() &&
      o.payment_status !== "paid" &&
      o.status !== "cancelled"
  );
  for (const t of state.tables) {
    if (t.code.toUpperCase() === tableCode.toUpperCase()) {
      t.status = hasUnpaid ? "occupied" : "available";
    }
  }
}

function awardPointsInStore(state: BrowserStoreState, ord: StoredOrder): number {
  if (!ord.member_id || ord.points_earned > 0) return 0;
  const mem = state.members.find((m) => m.id === ord.member_id);
  if (!mem) return 0;
  const earned = Math.floor(ord.total / Math.max(1, state.settings.baht_per_point || 25));
  if (earned <= 0) return 0;
  const now = bkkTimestamp();
  mem.points += earned;
  mem.total_spent += ord.total;
  mem.visit_count += 1;
  mem.tier = mem.total_spent >= 5000 ? "VIP" : mem.total_spent >= 2000 ? "Gold" : "Member";
  mem.last_visit_at = now;
  ord.points_earned = earned;
  ord.member_points = mem.points;
  state.points.unshift({
    id: Date.now(),
    member_id: mem.id,
    member_name: mem.name,
    member_phone: mem.phone,
    order_id: ord.id,
    order_no: ord.order_no,
    type: "earn",
    points: earned,
    note: `รับแต้มจากบิล ${ord.order_no}`,
    created_at: now,
  });
  return earned;
}

export function handleBrowserStoreRequest(
  method: string,
  route: string,
  query: Record<string, string>,
  body: Record<string, unknown>
): { status: number; data: unknown } {
  const state = loadStore();
  const session = getLocalSession();

  if (route === "/api/health") {
    return { status: 200, data: { ok: true, mode: "browser-local" } };
  }

  // Auth
  if (route === "/api/auth/login") {
    if (method === "GET") {
      let liveSession = session;
      if (session) {
        const liveUser = state.staff.find((s) => s.id === session.staffId && s.is_active);
        if (liveUser) {
          liveSession = {
            staffId: liveUser.id,
            name: liveUser.name,
            role: liveUser.role,
            permissions: normalizePermissions(liveUser.permissions, liveUser.role),
          };
        }
      }
      return {
        status: 200,
        data: {
          session: liveSession,
          staff: state.staff
            .filter((s) => s.is_active)
            .map((s) => ({
              id: s.id,
              name: s.name,
              role: s.role,
              permissions: normalizePermissions(s.permissions, s.role),
            })),
          shopName: state.settings.shop_name,
          shopSubtitle: state.settings.shop_subtitle,
          logoUrl: state.settings.logo_url || "",
        },
      };
    }
    if (method === "POST") {
      const pin = String(body.pin || "").trim();
      const staffId = body.staffId ? Number(body.staffId) : null;
      const matched = state.staff.find(
        (s) => s.is_active && (!staffId || s.id === staffId) && s.pin === pin
      );
      if (!matched) {
        return { status: 401, data: { error: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" } };
      }
      matched.last_login_at = bkkTimestamp();
      const perms = normalizePermissions(matched.permissions, matched.role);
      matched.permissions = perms;
      saveStore(state);
      const user = {
        staffId: matched.id,
        name: matched.name,
        role: matched.role,
        permissions: perms,
      };
      window.localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
      return {
        status: 200,
        data: {
          ok: true,
          user,
          redirectTo: defaultHomeForSession(user),
        },
      };
    }
  }

  if (route === "/api/auth/logout") {
    window.localStorage.removeItem(LOCAL_SESSION_KEY);
    return { status: 200, data: { ok: true } };
  }

  // Settings
  if (route === "/api/settings") {
    if (method === "GET") {
      return { status: 200, data: { settings: state.settings } };
    }
    if (method === "PUT") {
      if (!session || !hasPermission(session, "admin_settings")) {
        return { status: 403, data: { error: "คุณไม่มีสิทธิ์แก้ไขตั้งค่าร้าน" } };
      }
      const nextPpType = (body.promptpay_type ?? state.settings.promptpay_type) as ShopSettings["promptpay_type"];
      const rawPpId = String(body.promptpay_id ?? state.settings.promptpay_id).trim();
      state.settings = {
        ...state.settings,
        ...(body as Partial<ShopSettings>),
        promptpay_id:
          nextPpType === "merchant_qr" || rawPpId.startsWith("000201")
            ? rawPpId
            : rawPpId.replace(/[^0-9]/g, ""),
        printer_paper_width: Number(body.printer_paper_width) === 58 ? 58 : 80,
      };
      saveStore(state);
      return { status: 200, data: { settings: state.settings } };
    }
  }

  // Test Telegram / LINE OA notification (requires Google Apps Script or Node backend)
  if (route === "/api/notifications/test" && method === "POST") {
    return {
      status: 200,
      data: {
        ok: true,
        result: {
          telegram: {
            sent: false,
            message:
              "โหมด LocalStorage ในเบราว์เซอร์ไม่สามารถยิงแจ้งเตือนตอนปิดเว็บได้ กรุณาเชื่อมต่อ Google Sheets + Apps Script ในแท็บตั้งค่าเพื่อให้แจ้งเตือนเข้ามือถือ 24 ชม.",
          },
          line: {
            sent: false,
            message:
              "ต้องเชื่อมต่อ Google Sheets + Apps Script เพื่อให้แจ้งเตือนเข้า LINE OA ตอนดับจอ/ปิดเว็บได้ครับ",
          },
        },
      },
    };
  }

  // Staff
  if (route === "/api/staff") {
    if (method === "GET") {
      return {
        status: 200,
        data: {
          staff: state.staff.map(({ pin: _p, ...rest }) => ({
            ...rest,
            permissions: normalizePermissions(rest.permissions, rest.role),
          })),
        },
      };
    }
    if (method === "POST") {
      const pin = String(body.pin || "").trim();
      if (pin.length < 4) {
        return { status: 400, data: { error: "รหัส PIN ต้องมีอย่างน้อย 4 หลัก" } };
      }
      const role = (body.role as StaffRole) || "cashier";
      const permissions = normalizePermissions(body.permissions, role);
      const id = state.staff.reduce((m, s) => Math.max(m, s.id), 0) + 1;
      state.staff.push({
        id,
        name: String(body.name || "พนักงาน"),
        role,
        permissions,
        pin,
        is_active: true,
        created_at: bkkTimestamp(),
        last_login_at: null,
      });
      saveStore(state);
      return { status: 200, data: { ok: true, id } };
    }
  }
  const staffMatch = route.match(/^\/api\/staff\/(\d+)$/);
  if (staffMatch) {
    const id = Number(staffMatch[1]);
    const target = state.staff.find((s) => s.id === id);
    if (method === "PATCH" && target) {
      const nextRole = (body.role !== undefined ? String(body.role) : target.role) as StaffRole;
      const nextPerms: StaffPermission[] =
        body.permissions !== undefined
          ? normalizePermissions(body.permissions, nextRole)
          : normalizePermissions(target.permissions, nextRole);
      if (
        target.role === "admin" &&
        (nextRole !== "admin" || body.is_active === false || !nextPerms.includes("admin_staff"))
      ) {
        const activeAdmins = state.staff.filter(
          (s) => s.role === "admin" && s.is_active
        ).length;
        if (activeAdmins <= 1) {
          return {
            status: 400,
            data: { error: "ต้องมีบัญชีเจ้าของร้าน (Admin) ที่เปิดใช้งานและจัดการสิทธิ์ได้อย่างน้อย 1 บัญชีเสมอ" },
          };
        }
      }
      if (body.pin) target.pin = String(body.pin).trim();
      if (body.is_active !== undefined) target.is_active = Boolean(body.is_active);
      if (body.name) target.name = String(body.name);
      if (body.role) target.role = nextRole;
      target.permissions = nextPerms;
      saveStore(state);
      return { status: 200, data: { ok: true } };
    }
    if (method === "DELETE") {
      if (!target) {
        return { status: 404, data: { error: "ไม่พบข้อมูลพนักงาน" } };
      }
      const adminPin = String(body.adminPin || body.currentPin || "").trim();
      if (!adminPin) {
        return {
          status: 400,
          data: { error: "กรุณากรอกรหัส PIN ของเจ้าของร้าน (Admin) เพื่อยืนยันการลบ" },
        };
      }
      const validAdmin = state.staff.some(
        (s) => s.role === "admin" && s.is_active && s.pin === adminPin
      );
      if (!validAdmin) {
        return {
          status: 400,
          data: { error: "รหัส PIN ของ Admin ไม่ถูกต้อง ไม่สามารถลบบัญชีนี้ได้" },
        };
      }
      if (target.role === "admin" && target.is_active) {
        const activeAdmins = state.staff.filter(
          (s) => s.role === "admin" && s.is_active
        ).length;
        if (activeAdmins <= 1) {
          return {
            status: 400,
            data: { error: "ไม่สามารถลบบัญชีเจ้าของร้าน (Admin) บัญชีสุดท้ายได้" },
          };
        }
      }
      state.staff = state.staff.filter((s) => s.id !== id);
      saveStore(state);
      return { status: 200, data: { ok: true } };
    }
  }

  // Menu
  if (route === "/api/menu") {
    if (method === "GET") {
      const all = query.all === "1";
      return {
        status: 200,
        data: {
          categories: state.categories,
          items: all ? state.menu : state.menu.filter((m) => m.is_available),
        },
      };
    }
    if (method === "POST") {
      const id = state.menu.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      const catId = Number(body.category_id || 1);
      const cat = state.categories.find((c) => c.id === catId);
      state.menu.push({
        id,
        category_id: catId,
        category_name: cat?.name || "",
        name: String(body.name || ""),
        name_en: String(body.name_en || ""),
        description: String(body.description || ""),
        price: Number(body.price || 0),
        station: body.station === "kitchen" ? "kitchen" : "bar",
        image_url: String(body.image_url || "/images/menu/iced-latte.jpg"),
        option_groups: Array.isArray(body.option_groups)
          ? (body.option_groups as MenuItem["option_groups"])
          : [],
        is_available: true,
        is_featured: false,
      });
      saveStore(state);
      return { status: 200, data: { ok: true, id } };
    }
  }
  const menuMatch = route.match(/^\/api\/menu\/(\d+)$/);
  if (menuMatch) {
    const id = Number(menuMatch[1]);
    if (method === "PATCH" || method === "PUT") {
      const item = state.menu.find((m) => m.id === id);
      if (item) {
        if (body.is_available !== undefined) item.is_available = Boolean(body.is_available);
        if (body.category_id !== undefined) {
          item.category_id = Number(body.category_id);
          item.category_name =
            state.categories.find((c) => c.id === item.category_id)?.name || item.category_name;
        }
        if (body.name !== undefined) item.name = String(body.name);
        if (body.name_en !== undefined) item.name_en = String(body.name_en);
        if (body.description !== undefined) item.description = String(body.description);
        if (body.price !== undefined) item.price = Number(body.price);
        if (body.station !== undefined) item.station = body.station === "kitchen" ? "kitchen" : "bar";
        if (body.image_url !== undefined) item.image_url = String(body.image_url);
        if (body.option_groups !== undefined && Array.isArray(body.option_groups)) {
          item.option_groups = body.option_groups as MenuItem["option_groups"];
        }
        saveStore(state);
      }
      return { status: 200, data: { ok: true } };
    }
    if (method === "DELETE") {
      state.menu = state.menu.filter((m) => m.id !== id);
      saveStore(state);
      return { status: 200, data: { ok: true } };
    }
  }

  // Inventory
  if (route === "/api/inventory") {
    if (method === "GET") return { status: 200, data: { ingredients: state.inventory } };
    if (method === "POST") {
      const id = state.inventory.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      state.inventory.push({
        id,
        name: String(body.name || ""),
        unit: String(body.unit || "กรัม"),
        stock_qty: Number(body.stock_qty || 0),
        min_stock_qty: Number(body.min_stock_qty || 0),
        cost_per_unit: Number(body.cost_per_unit || 0),
        category: String(body.category || "ทั่วไป"),
        updated_at: bkkTimestamp(),
      });
      saveStore(state);
      return { status: 200, data: { ok: true, id } };
    }
  }
  const invMatch = route.match(/^\/api\/inventory\/(\d+)$/);
  if (invMatch) {
    const ingId = Number(invMatch[1]);
    if (method === "PATCH") {
      const ing = state.inventory.find((i) => i.id === ingId);
      if (ing) {
        if (body.stock_qty !== undefined) {
          ing.stock_qty = Math.max(0, Number(body.stock_qty));
        } else {
          ing.stock_qty = Math.max(0, ing.stock_qty + Number(body.delta || 0));
        }
        ing.updated_at = bkkTimestamp();
        saveStore(state);
      }
      return { status: 200, data: { ok: true } };
    }
    if (method === "DELETE") {
      state.inventory = state.inventory.filter((i) => i.id !== ingId);
      saveStore(state);
      return { status: 200, data: { ok: true } };
    }
  }

  // Categories
  if (route === "/api/categories") {
    if (method === "GET") return { status: 200, data: { categories: state.categories } };
    if (method === "POST") {
      const name = String(body.name || "").trim();
      if (!name) return { status: 400, data: { error: "กรุณาระบุชื่อหมวดหมู่" } };
      const id = state.categories.reduce((m, c) => Math.max(m, c.id), 0) + 1;
      state.categories.push({
        id,
        name,
        name_en: String(body.name_en || ""),
        station: body.station === "kitchen" ? "kitchen" : "bar",
        sort_order: id,
      });
      saveStore(state);
      return { status: 200, data: { ok: true, id, categories: state.categories } };
    }
  }
  const catMatch = route.match(/^\/api\/categories\/(\d+)$/);
  if (catMatch && method === "DELETE") {
    const catId = Number(catMatch[1]);
    if (state.menu.some((m) => m.category_id === catId)) {
      return {
        status: 400,
        data: { error: "ยังมีเมนูอยู่ในหมวดหมู่นี้ กรุณาย้ายหรือลบเมนูก่อน" },
      };
    }
    state.categories = state.categories.filter((c) => c.id !== catId);
    saveStore(state);
    return { status: 200, data: { ok: true, categories: state.categories } };
  }

  // Tables & Zones
  const getZonesList = () => {
    const base =
      Array.isArray(state.settings.table_zones) && state.settings.table_zones.length > 0
        ? [...state.settings.table_zones]
        : ["ในร้าน", "ระเบียงสวน", "เคาน์เตอร์บาร์", "ห้องส่วนตัว"];
    for (const t of state.tables) {
      const z = String(t.zone || "").trim();
      if (z && !base.includes(z)) base.push(z);
    }
    return base;
  };
  const saveZonesList = (next: string[]) => {
    const cleaned = Array.from(new Set(next.map((z) => String(z).trim()).filter(Boolean)));
    state.settings.table_zones = cleaned.length > 0 ? cleaned : ["ในร้าน"];
    saveStore(state);
    return state.settings.table_zones;
  };

  if (route === "/api/tables/zones") {
    if (method === "GET") {
      return { status: 200, data: { zones: getZonesList() } };
    }
    if (method === "POST") {
      const name = String(body.name || "").trim();
      if (!name) return { status: 400, data: { error: "กรุณาระบุชื่อโซน" } };
      const cur = getZonesList();
      if (cur.includes(name)) {
        return { status: 400, data: { error: `มีโซน "${name}" อยู่แล้ว` } };
      }
      const updated = saveZonesList([...cur, name]);
      return { status: 200, data: { zones: updated, tables: state.tables } };
    }
    if (method === "PATCH") {
      if (body.allow_promptpay !== undefined) {
        const allow = Boolean(body.allow_promptpay);
        for (const t of state.tables) {
          if (!body.zone || body.zone === "__ALL__" || t.zone === String(body.zone)) {
            t.allow_promptpay = allow;
          }
        }
        saveStore(state);
        return { status: 200, data: { zones: getZonesList(), tables: state.tables } };
      }
      const oldName = String(body.oldName || "").trim();
      const newName = String(body.newName || "").trim();
      if (!oldName || !newName) {
        return { status: 400, data: { error: "กรุณาระบุชื่อโซนเดิมและชื่อโซนใหม่" } };
      }
      for (const t of state.tables) {
        if (t.zone === oldName) t.zone = newName;
      }
      const next = getZonesList().map((z) => (z === oldName ? newName : z));
      if (!next.includes(newName)) next.push(newName);
      const updated = saveZonesList(next);
      return { status: 200, data: { zones: updated, tables: state.tables } };
    }
    if (method === "DELETE") {
      const name = String(body.name || "").trim();
      const moveToZone = String(body.moveToZone || "").trim();
      if (!name) return { status: 400, data: { error: "กรุณาระบุชื่อโซนที่ต้องการลบ" } };
      const remaining = getZonesList().filter((z) => z !== name);
      const targetZone = moveToZone || remaining[0] || "ในร้าน";
      let moved = false;
      for (const t of state.tables) {
        if (t.zone === name) {
          t.zone = targetZone;
          moved = true;
        }
      }
      if (moved && !remaining.includes(targetZone)) {
        remaining.push(targetZone);
      }
      const updated = saveZonesList(remaining.length > 0 ? remaining : [targetZone]);
      return { status: 200, data: { zones: updated, tables: state.tables } };
    }
  }

  if (route === "/api/tables") {
    if (method === "GET") {
      if (query.code) {
        const codeUp = String(query.code).trim().toUpperCase();
        const found = state.tables.find((t) => t.code.toUpperCase() === codeUp);
        return {
          status: 200,
          data: {
            table: found
              ? { ...found, allow_promptpay: Boolean(found.allow_promptpay) }
              : null,
          },
        };
      }
      const enriched = state.tables.map((t) => {
        const active = state.orders.filter(
          (o) =>
            o.table_code?.toUpperCase() === t.code.toUpperCase() &&
            o.payment_status !== "paid" &&
            o.status !== "cancelled"
        );
        return {
          ...t,
          allow_promptpay: Boolean(t.allow_promptpay),
          status: active.length > 0 && t.status === "available" ? "occupied" : t.status,
          active_order_count: active.length,
          unpaid_total: active.reduce((s, o) => s + (o.remaining_amount || o.total), 0),
          latest_order_id: active.length > 0 ? active[active.length - 1].id : null,
        };
      });
      return { status: 200, data: { tables: enriched, zones: getZonesList() } };
    }
    if (method === "POST") {
      const id = state.tables.reduce((m, t) => Math.max(m, t.id), 0) + 1;
      const code = String(body.code || `T0${id}`).toUpperCase();
      const zone = String(body.zone || "ในร้าน").trim() || "ในร้าน";
      state.tables.push({
        id,
        code,
        name: String(body.name || `โต๊ะ ${code}`),
        zone,
        capacity: Number(body.capacity || 4),
        status: "available",
        qr_token: `qr-${code.toLowerCase()}`,
        allow_promptpay: Boolean(body.allow_promptpay),
      });
      const zones = getZonesList();
      if (!zones.includes(zone)) saveZonesList([...zones, zone]);
      else saveStore(state);
      return { status: 200, data: { ok: true, id, zones: getZonesList() } };
    }
  }
  const tblMatch = route.match(/^\/api\/tables\/(\d+)$/);
  if (tblMatch) {
    const tblId = Number(tblMatch[1]);
    if (method === "PATCH") {
      const tbl = state.tables.find((t) => t.id === tblId);
      if (tbl) {
        if (body.status !== undefined) tbl.status = body.status as DiningTable["status"];
        if (body.name !== undefined) tbl.name = String(body.name).trim();
        if (body.zone !== undefined) {
          const nextZone = String(body.zone).trim() || "ในร้าน";
          tbl.zone = nextZone;
          const zones = getZonesList();
          if (!zones.includes(nextZone)) saveZonesList([...zones, nextZone]);
        }
        if (body.capacity !== undefined) tbl.capacity = Math.max(1, Number(body.capacity || 1));
        if (body.allow_promptpay !== undefined) {
          tbl.allow_promptpay = Boolean(body.allow_promptpay);
        }
        saveStore(state);
      }
      return { status: 200, data: { ok: true, zones: getZonesList() } };
    }
    if (method === "DELETE") {
      state.tables = state.tables.filter((t) => t.id !== tblId);
      saveStore(state);
      return { status: 200, data: { ok: true, zones: getZonesList() } };
    }
  }

  // Members
  if (route === "/api/members") {
    if (method === "GET") {
      if (query.phone) {
        const clean = query.phone.replace(/[^0-9]/g, "");
        const member = state.members.find((m) => m.phone.replace(/[^0-9]/g, "") === clean) || null;
        return { status: 200, data: { member } };
      }
      return {
        status: 200,
        data: {
          members: state.members,
          transactions:
            query.history === "1"
              ? state.points.slice(0, 40).map((pt) => ({
                  ...pt,
                  expires_at: pt.points > 0 ? computePointExpiry(pt.created_at) : null,
                  is_expired: pt.points > 0 ? isPointExpired(pt.created_at) : false,
                }))
              : [],
        },
      };
    }
    if (method === "POST") {
      const cleanPhone = String(body.phone || "").replace(/[^0-9]/g, "");
      if (cleanPhone.length < 9) {
        return { status: 400, data: { error: "กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง" } };
      }
      if (state.members.some((m) => m.phone === cleanPhone)) {
        return { status: 400, data: { error: "เบอร์โทรนี้เป็นสมาชิกอยู่แล้ว" } };
      }
      const id = state.members.reduce((m, x) => Math.max(m, x.id), 0) + 1;
      const now = bkkTimestamp();
      const welcome = Math.max(0, Number(body.welcome_points ?? 10));
      const member: Member = {
        id,
        phone: cleanPhone,
        name: String(body.name || `สมาชิก ${cleanPhone.slice(-4)}`),
        tier: "Member",
        points: welcome,
        total_spent: 0,
        visit_count: 0,
        created_at: now,
        last_visit_at: now,
      };
      state.members.unshift(member);
      saveStore(state);
      return { status: 200, data: { member } };
    }
  }
  if (route === "/api/members/points" && method === "DELETE") {
    const idParam = query.id ? Number(query.id) : null;
    const idx = idParam
      ? state.points.findIndex((p) => p.id === idParam)
      : state.points.findIndex((p) => p.points > 0);
    if (idx === -1) {
      return { status: 404, data: { error: "ไม่พบประวัติการเพิ่มแต้มที่จะลบ" } };
    }
    const [removed] = state.points.splice(idx, 1);
    const mem = state.members.find((m) => m.id === removed.member_id);
    if (mem) {
      mem.points = Math.max(0, Number(mem.points || 0) - Number(removed.points || 0));
    }
    saveStore(state);
    return { status: 200, data: { ok: true, deletedId: removed.id } };
  }
  const memMatch = route.match(/^\/api\/members\/(\d+)$/);
  if (memMatch) {
    const id = Number(memMatch[1]);
    if (method === "PATCH") {
      if (body.points_delta !== undefined) {
        return {
          status: 400,
          data: {
            error:
              "ไม่อนุญาตให้ปรับเพิ่ม/ลดแต้มด้วยตนเอง แต้มจะคำนวณจากยอดซื้อเท่านั้น และมีอายุ 1 ปีนับจากวันที่ได้รับ",
          },
        };
      }
      return { status: 200, data: { ok: true } };
    }
    if (method === "DELETE") {
      state.members = state.members.filter((m) => m.id !== id);
      saveStore(state);
      return { status: 200, data: { ok: true } };
    }
  }

  // Orders
  if (route === "/api/orders") {
    if (method === "GET") {
      let list = [...state.orders].reverse();
      if (query.tableCode) {
        list = list.filter(
          (o) => o.table_code?.toUpperCase() === query.tableCode.toUpperCase()
        );
      } else if (query.orderNos) {
        const wanted = new Set(
          String(query.orderNos)
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        );
        list = list.filter((o) => wanted.has(o.order_no));
      } else if (query.phone) {
        const digits = String(query.phone).replace(/[^0-9]/g, "");
        if (digits.length < 9) {
          list = [];
        } else {
          list = list
            .filter((o) => {
              if (o.status === "cancelled") return false;
              if (o.payment_status !== "paid" && o.payment_status !== "pending_verification") {
                return false;
              }
              const mDigits = (o.member_phone || "").replace(/[^0-9]/g, "");
              const nDigits = (o.note || "").replace(/[^0-9]/g, "");
              return mDigits === digits || nDigits.includes(digits);
            })
            .slice(0, 20);
        }
      } else if (query.scope === "unpaid") {
        list = list.filter(
          (o) => o.payment_status !== "paid" && o.status !== "cancelled"
        );
      } else if (query.scope === "kds") {
        const requirePrepay = (state.settings.online_require_prepay ?? 1) === 1;
        list = list.filter(
          (o) =>
            ["pending", "preparing", "ready"].includes(o.status) &&
            o.payment_status !== "pending_verification" &&
            !(requirePrepay && o.order_type === "online" && o.payment_status !== "paid")
        );
      }
      return { status: 200, data: { orders: list } };
    }
    if (method === "POST") {
      const rawItems = Array.isArray(body.items)
        ? (body.items as Array<Record<string, unknown>>)
        : [];
      if (rawItems.length === 0) {
        return { status: 400, data: { error: "กรุณาเลือกรายการอาหาร" } };
      }
      const orderType =
        body.order_type === "online"
          ? "online"
          : body.order_type === "takeaway"
            ? "takeaway"
            : "dine_in";
      if (orderType === "online" && (state.settings.online_order_enabled ?? 1) === 0) {
        return {
          status: 403,
          data: { error: "ขณะนี้ร้านปิดรับออเดอร์ออนไลน์ชั่วคราว" },
        };
      }
      const id = state.orders.reduce((m, o) => Math.max(m, o.id), 0) + 1;
      const now = bkkTimestamp();
      const orderNo = `RR-${now.slice(2, 10).replace(/-/g, "")}-${String(id).padStart(3, "0")}`;
      const tbl = state.tables.find(
        (t) =>
          (body.table_id && t.id === Number(body.table_id)) ||
          (body.table_code &&
            t.code.toUpperCase() === String(body.table_code).toUpperCase())
      );

      const items: OrderItem[] = rawItems.map((it, idx) => {
        const qty = Math.max(1, Number(it.quantity || 1));
        const unitPrice = Number(it.unit_price || 0);
        const options = Array.isArray(it.options)
          ? (it.options as OrderItem["options"])
          : [];
        const optionsSummary =
          String(it.options_summary || "") ||
          options.map((o) => o.choiceLabel).join(", ");
        return {
          id: id * 100 + idx + 1,
          order_id: id,
          menu_item_id: it.menu_item_id ? Number(it.menu_item_id) : null,
          item_name: String(it.item_name || "เมนู"),
          station: it.station === "kitchen" ? "kitchen" : "bar",
          quantity: qty,
          unit_price: unitPrice,
          options,
          options_summary: optionsSummary,
          item_total: Number((unitPrice * qty).toFixed(2)),
          status: "pending",
          note: String(it.note || ""),
        };
      });

      const subtotal = items.reduce((s, i) => s + i.item_total, 0);
      const discount = Math.max(0, Number(body.discount || 0));
      let memberId = body.member_id ? Number(body.member_id) : null;
      let memberName: string | null = null;
      let memberPhone: string | null = null;
      let memberPoints: number | null = null;
      let pointsRedeemed = Math.max(0, Math.floor(Number(body.points_redeemed || 0)));
      let pointsDiscount = 0;

      if (memberId) {
        const mem = state.members.find((m) => m.id === memberId);
        if (mem) {
          memberName = mem.name;
          memberPhone = mem.phone;
          pointsRedeemed = Math.min(pointsRedeemed, mem.points);
          pointsDiscount = Number(
            (pointsRedeemed * (state.settings.point_value_baht || 1)).toFixed(2)
          );
          if (pointsRedeemed > 0) {
            mem.points -= pointsRedeemed;
            state.points.unshift({
              id: Date.now(),
              member_id: mem.id,
              member_name: mem.name,
              member_phone: mem.phone,
              order_id: id,
              order_no: orderNo,
              type: "redeem",
              points: -pointsRedeemed,
              note: `แลกส่วนลดบิล ${orderNo}`,
              created_at: now,
            });
          }
          memberPoints = mem.points;
        } else {
          memberId = null;
        }
      }

      const afterDisc = Math.max(0, subtotal - discount - pointsDiscount);
      const scRate = orderType === "dine_in" ? state.settings.service_charge_rate : 0;
      const serviceCharge = Number(((afterDisc * scRate) / 100).toFixed(2));
      const vat = Number(
        (((afterDisc + serviceCharge) * state.settings.vat_rate) / 100).toFixed(2)
      );
      const total = Number((afterDisc + serviceCharge + vat).toFixed(2));

      const created: StoredOrder = {
        id,
        order_no: orderNo,
        order_type: orderType,
        table_id: tbl ? tbl.id : null,
        table_code: tbl ? tbl.code : body.table_code ? String(body.table_code) : null,
        table_name: tbl ? tbl.name : null,
        customer_name: String(
          body.customer_name || (tbl ? `โต๊ะ ${tbl.code}` : "ลูกค้าหน้าร้าน")
        ),
        member_id: memberId,
        member_name: memberName,
        member_phone: memberPhone,
        member_points: memberPoints,
        status: "pending",
        payment_status: "unpaid",
        payment_method: null,
        subtotal,
        discount,
        points_redeemed: pointsRedeemed,
        points_discount: pointsDiscount,
        points_earned: 0,
        service_charge: serviceCharge,
        vat,
        total,
        paid_amount: 0,
        remaining_amount: total,
        note: String(body.note || ""),
        created_at: now,
        paid_at: null,
        items,
        splits: [],
        latest_payment: null,
        __payments: [],
      };
      state.orders.push(created);
      syncTableStatusInStore(state, created.table_code);
      saveStore(state);
      return { status: 200, data: { order: created } };
    }
  }

  const orderMatch = route.match(/^\/api\/orders\/(\d+)$/);
  if (orderMatch) {
    const ord = state.orders.find((o) => o.id === Number(orderMatch[1]));
    if (!ord) return { status: 404, data: { error: "ไม่พบบิลนี้" } };
    if (method === "GET") return { status: 200, data: { order: ord } };
    if (method === "PATCH") {
      if (Array.isArray(body.replace_items)) {
        if (ord.payment_status === "paid" && !body.allow_paid_edit) {
          return {
            status: 400,
            data: { error: "บิลนี้ชำระเงินแล้ว ไม่สามารถแก้ไขรายการได้" },
          };
        }
        const rawItems = body.replace_items as Array<Record<string, unknown>>;
        if (rawItems.length === 0) {
          ord.items = [];
          ord.splits = [];
          ord.status = "cancelled";
          ord.subtotal = 0;
          ord.service_charge = 0;
          ord.vat = 0;
          ord.total = 0;
          ord.remaining_amount = 0;
          if (body.note !== undefined) ord.note = String(body.note);
        } else {
          ord.items = rawItems.map((it, idx) => {
            const qty = Math.max(1, Number(it.quantity || 1));
            const unitPrice = Math.max(0, Number(it.unit_price || 0));
            const options = Array.isArray(it.options)
              ? (it.options as OrderItem["options"])
              : [];
            const optionsSummary =
              String(it.options_summary || "") ||
              options.map((o) => o.choiceLabel).join(", ");
            return {
              id: it.id ? Number(it.id) : ord.id * 100 + idx + 1,
              order_id: ord.id,
              menu_item_id: it.menu_item_id ? Number(it.menu_item_id) : null,
              item_name: String(it.item_name || "เมนู"),
              station: it.station === "kitchen" ? "kitchen" : "bar",
              quantity: qty,
              unit_price: unitPrice,
              options,
              options_summary: optionsSummary,
              item_total: Number((unitPrice * qty).toFixed(2)),
              status: (it.status as OrderItem["status"]) || "pending",
              note: String(it.note || ""),
            };
          });
          const nextSubtotal = Number(
            ord.items.reduce((s, i) => s + i.item_total, 0).toFixed(2)
          );
          const afterDisc = Math.max(0, nextSubtotal - ord.discount - ord.points_discount);
          const scRate =
            ord.order_type === "dine_in" ? state.settings.service_charge_rate : 0;
          const sc = Number(((afterDisc * scRate) / 100).toFixed(2));
          const vat = Number(
            (((afterDisc + sc) * state.settings.vat_rate) / 100).toFixed(2)
          );
          const nextTotal = Number((afterDisc + sc + vat).toFixed(2));
          ord.subtotal = nextSubtotal;
          ord.service_charge = sc;
          ord.vat = vat;
          ord.total = nextTotal;
          ord.remaining_amount = Math.max(
            0,
            Number((nextTotal - ord.paid_amount).toFixed(2))
          );
          ord.splits = ord.splits.filter((s) => s.status === "paid");
          if (body.note !== undefined) ord.note = String(body.note);
        }
      } else if (body.note !== undefined && ord.payment_status !== "paid") {
        ord.note = String(body.note);
      }

      const targetItemId = body.item_id || body.itemId;
      const targetItemStatus = body.item_status || body.itemStatus;
      if (targetItemId && targetItemStatus) {
        for (const it of ord.items) {
          if (it.id === Number(targetItemId)) {
            it.status = targetItemStatus as OrderItem["status"];
          }
        }
      }
      if (body.status) {
        ord.status = body.status as Order["status"];
      }
      if (body.member_id !== undefined) {
        const mem = state.members.find((m) => m.id === Number(body.member_id));
        ord.member_id = mem ? mem.id : null;
        ord.member_name = mem ? mem.name : null;
        ord.member_phone = mem ? mem.phone : null;
        ord.member_points = mem ? mem.points : null;
      }
      syncTableStatusInStore(state, ord.table_code);
      saveStore(state);
      return { status: 200, data: { order: ord } };
    }
  }

  const splitMatch = route.match(/^\/api\/orders\/(\d+)\/splits$/);
  if (splitMatch) {
    const ord = state.orders.find((o) => o.id === Number(splitMatch[1]));
    if (!ord) return { status: 404, data: { error: "ไม่พบบิลนี้" } };
    if (method === "POST") {
      const mode = (body.mode as OrderSplit["split_mode"]) || "equal";
      if (mode === "equal") {
        const count = Math.max(2, Math.min(20, Number(body.headCount || 2)));
        const base = Math.floor((ord.total / count) * 100) / 100;
        ord.splits = Array.from({ length: count }, (_, idx) => ({
          id: ord.id * 100 + idx + 1,
          order_id: ord.id,
          split_no: idx + 1,
          label: `คนที่ ${idx + 1}`,
          split_mode: "equal",
          items: [],
          amount:
            idx === count - 1
              ? Number((ord.total - base * (count - 1)).toFixed(2))
              : base,
          status: "unpaid",
          payment_method: null,
          paid_at: null,
        }));
      } else {
        const rawSplits = Array.isArray(body.splits)
          ? (body.splits as Array<Record<string, unknown>>)
          : [];
        ord.splits = rawSplits.map((sp, idx) => ({
          id: ord.id * 100 + idx + 1,
          order_id: ord.id,
          split_no: idx + 1,
          label: String(sp.label || `คนที่ ${idx + 1}`),
          split_mode: mode,
          items: Array.isArray(sp.items)
            ? (sp.items as OrderSplit["items"])
            : [],
          amount: Number(Number(sp.amount || 0).toFixed(2)),
          status: "unpaid",
          payment_method: null,
          paid_at: null,
        }));
      }
      saveStore(state);
      return { status: 200, data: { order: ord } };
    }
    if (method === "DELETE") {
      ord.splits = [];
      saveStore(state);
      return { status: 200, data: { order: ord } };
    }
  }

  // Payments: Cash & Card
  if (route === "/api/payments/cash" && method === "POST") {
    const ord = state.orders.find((o) => o.id === Number(body.orderId));
    if (!ord) return { status: 404, data: { error: "ไม่พบบิลนี้" } };
    const splitId = body.splitId ? Number(body.splitId) : null;
    const payMethod = body.method === "card" ? "card" : "cash";
    const cashReceived = Number(body.cashReceived || 0);
    const now = bkkTimestamp();
    let amount = ord.remaining_amount > 0 ? ord.remaining_amount : ord.total;

    if (splitId && ord.splits.length > 0) {
      const sp = ord.splits.find((s) => s.id === splitId);
      if (sp) {
        amount = sp.amount;
        sp.status = "paid";
        sp.payment_method = payMethod;
        sp.paid_at = now;
      }
    }

    const change =
      payMethod === "cash" ? Math.max(0, Number((cashReceived - amount).toFixed(2))) : 0;
    const rec: PaymentRecord = {
      id: Date.now(),
      order_id: ord.id,
      split_id: splitId,
      order_no: ord.order_no,
      method: payMethod,
      amount,
      cash_received: payMethod === "cash" ? cashReceived : amount,
      change_amount: change,
      verification_status: "verified",
      verification_message: "รับชำระเงินเรียบร้อย",
      created_at: now,
      verified_at: now,
    };
    ord.__payments.push(rec);
    ord.latest_payment = rec;

    if (splitId && ord.splits.length > 0) {
      const paidSum = ord.splits
        .filter((s) => s.status === "paid")
        .reduce((s, x) => s + x.amount, 0);
      const allPaid = ord.splits.every((s) => s.status === "paid");
      ord.paid_amount = Number(paidSum.toFixed(2));
      ord.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
      ord.payment_status = allPaid ? "paid" : "partial";
      ord.payment_method = payMethod;
      if (allPaid) {
        ord.paid_at = now;
        awardPointsInStore(state, ord);
      }
    } else {
      ord.paid_amount = ord.total;
      ord.remaining_amount = 0;
      ord.payment_status = "paid";
      ord.payment_method = payMethod;
      ord.paid_at = now;
      awardPointsInStore(state, ord);
    }

    syncTableStatusInStore(state, ord.table_code);
    saveStore(state);
    return {
      status: 200,
      data: {
        order: ord,
        fullyPaid: ord.payment_status === "paid",
        change,
      },
    };
  }

  // Payments: PromptPay Slip Submit & Manual Review
  if (route === "/api/payments/verify-slip" && method === "POST") {
    const ord = state.orders.find((o) => o.id === Number(body.orderId));
    if (!ord) return { status: 404, data: { error: "ไม่พบบิลนี้" } };
    const splitId = body.splitId ? Number(body.splitId) : null;
    const manualApprove = Boolean(body.manualApprove);
    const now = bkkTimestamp();
    let amount = ord.remaining_amount > 0 ? ord.remaining_amount : ord.total;

    const rawB64 = body.fileBase64 ? String(body.fileBase64).trim() : "";
    const slipImagePath = rawB64
      ? rawB64.startsWith("data:")
        ? rawB64
        : `data:${String(body.mimeType || "image/jpeg")};base64,${rawB64}`
      : null;

    if (splitId && ord.splits.length > 0) {
      const sp = ord.splits.find((s) => s.id === splitId);
      if (sp) {
        amount = sp.amount;
        sp.status = manualApprove ? "paid" : "pending_verification";
        sp.payment_method = "promptpay";
        if (slipImagePath) sp.slip_image_path = slipImagePath;
        if (manualApprove) sp.paid_at = now;
      }
    }

    const msg = manualApprove
      ? `พนักงานยืนยันยอดโอนพร้อมเพย์ ฿${amount.toFixed(2)} เรียบร้อยแล้ว`
      : `แนบสลิปเรียบร้อยแล้ว — รอทางร้านตรวจสอบยอดเงิน ฿${amount.toFixed(2)} ก่อนยืนยันและส่งเข้าครัว`;

    const rec: PaymentRecord = {
      id: Date.now(),
      order_id: ord.id,
      split_id: splitId,
      order_no: ord.order_no,
      method: "promptpay",
      amount,
      slip_image_path: slipImagePath,
      slip_ref: `SLIP-${ord.id}-${Date.now()}`,
      verification_status: manualApprove ? "manual_approved" : "pending",
      verification_message: msg,
      verified_amount: manualApprove ? amount : null,
      created_at: now,
      verified_at: manualApprove ? now : null,
    };
    ord.__payments.push(rec);
    ord.latest_payment = rec;

    if (manualApprove) {
      if (splitId && ord.splits.length > 0) {
        const paidSum = ord.splits
          .filter((s) => s.status === "paid")
          .reduce((s, x) => s + x.amount, 0);
        const allPaid = ord.splits.every((s) => s.status === "paid");
        ord.paid_amount = Number(paidSum.toFixed(2));
        ord.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
        ord.payment_status = allPaid ? "paid" : "partial";
        ord.payment_method = "promptpay";
        if (allPaid) {
          ord.paid_at = now;
          awardPointsInStore(state, ord);
        }
      } else {
        ord.paid_amount = ord.total;
        ord.remaining_amount = 0;
        ord.payment_status = "paid";
        ord.payment_method = "promptpay";
        ord.paid_at = now;
        awardPointsInStore(state, ord);
      }
    } else {
      ord.payment_status = "pending_verification";
      ord.payment_method = "promptpay";
    }

    syncTableStatusInStore(state, ord.table_code);
    saveStore(state);
    return {
      status: 200,
      data: {
        order: ord,
        slipImagePath,
        markedPaid: manualApprove,
        fullyPaid: ord.payment_status === "paid",
        verification: {
          provider: "manual",
          verified: manualApprove,
          status: manualApprove ? "manual_approved" : "pending",
          message: msg,
          transRef: rec.slip_ref,
          amount,
        },
      },
    };
  }

  if (route === "/api/payments/verify-slip" && method === "PATCH") {
    const paymentId = Number(body.paymentId);
    const action = body.action === "reject" ? "reject" : "approve";
    const now = bkkTimestamp();
    const ord = state.orders.find((o) =>
      o.__payments.some((p) => p.id === paymentId)
    );
    if (!ord) return { status: 404, data: { error: "ไม่พบรายการสลิปนี้" } };
    const pay = ord.__payments.find((p) => p.id === paymentId);
    if (!pay) return { status: 404, data: { error: "ไม่พบรายการสลิปนี้" } };

    if (action === "approve") {
      pay.verification_status = "manual_approved";
      pay.verification_message = "อนุมัติสลิปโดยพนักงานหน้าร้าน";
      pay.verified_amount = pay.amount;
      pay.verified_at = now;
      if (pay.split_id && ord.splits.length > 0) {
        const sp = ord.splits.find((s) => s.id === pay.split_id);
        if (sp) {
          sp.status = "paid";
          sp.paid_at = now;
        }
        const paidSum = ord.splits
          .filter((s) => s.status === "paid")
          .reduce((s, x) => s + x.amount, 0);
        const allPaid = ord.splits.every((s) => s.status === "paid");
        ord.paid_amount = Number(paidSum.toFixed(2));
        ord.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
        ord.payment_status = allPaid ? "paid" : "partial";
        if (allPaid) {
          ord.paid_at = now;
          awardPointsInStore(state, ord);
        }
      } else {
        ord.paid_amount = ord.total;
        ord.remaining_amount = 0;
        ord.payment_status = "paid";
        ord.payment_method = "promptpay";
        ord.paid_at = now;
        awardPointsInStore(state, ord);
      }
    } else {
      pay.verification_status = "failed";
      pay.verification_message = "ปฏิเสธสลิปโดยพนักงาน กรุณาตรวจสอบและแนบใหม่";
      if (pay.split_id && ord.splits.length > 0) {
        const sp = ord.splits.find((s) => s.id === pay.split_id);
        if (sp) sp.status = "unpaid";
      }
      ord.payment_status = "unpaid";
    }
    ord.latest_payment = pay;
    syncTableStatusInStore(state, ord.table_code);
    saveStore(state);
    return { status: 200, data: { ok: true, order: ord } };
  }

  // Reports
  if (route === "/api/reports" && method === "GET") {
    const todayDate = bkkTimestamp().slice(0, 10);
    const paid = state.orders.filter((o) => o.payment_status === "paid");
    const todayOrders = paid.filter(
      (o) => (o.paid_at || o.created_at).slice(0, 10) === todayDate
    );
    const sumBy = (list: StoredOrder[], m: string) =>
      list.filter((o) => o.payment_method === m).reduce((s, o) => s + o.total, 0);

    const dailySeries = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(Date.now() + 7 * 3600 * 1000 - (6 - i) * 86400 * 1000);
      const day = dt.toISOString().slice(0, 10);
      const dayOrds = paid.filter((o) => (o.paid_at || o.created_at).slice(0, 10) === day);
      return {
        day,
        orders: dayOrds.length,
        revenue: dayOrds.reduce((s, o) => s + o.total, 0),
        promptpay: sumBy(dayOrds, "promptpay"),
      };
    });

    const itemMap = new Map<
      string,
      { item_name: string; station: string; total_qty: number; total_sales: number }
    >();
    for (const o of paid) {
      for (const it of o.items) {
        const cur = itemMap.get(it.item_name) || {
          item_name: it.item_name,
          station: it.station,
          total_qty: 0,
          total_sales: 0,
        };
        cur.total_qty += it.quantity;
        cur.total_sales += it.item_total;
        itemMap.set(it.item_name, cur);
      }
    }

    const recentPayments: Array<
      PaymentRecord & { order_no: string; table_code?: string | null }
    > = [];
    for (const o of state.orders) {
      for (const p of o.__payments || []) {
        recentPayments.push({ ...p, order_no: o.order_no, table_code: o.table_code });
      }
    }
    recentPayments.sort((a, b) => b.id - a.id);

    return {
      status: 200,
      data: {
        todayDate,
        today: {
          order_count: todayOrders.length,
          revenue: todayOrders.reduce((s, o) => s + o.total, 0),
          promptpay_total: sumBy(todayOrders, "promptpay"),
          cash_total: sumBy(todayOrders, "cash"),
          card_total: sumBy(todayOrders, "card"),
        },
        allTime: {
          order_count: paid.length,
          revenue: paid.reduce((s, o) => s + o.total, 0),
          promptpay_total: sumBy(paid, "promptpay"),
          cash_total: sumBy(paid, "cash"),
        },
        members: {
          member_count: state.members.length,
          total_active_points: state.members.reduce((s, m) => s + m.points, 0),
        },
        dailySeries,
        topItems: Array.from(itemMap.values())
          .sort((a, b) => b.total_qty - a.total_qty)
          .slice(0, 6),
        lowStock: state.inventory.filter((i) => i.stock_qty <= i.min_stock_qty),
        recentPayments: recentPayments.slice(0, 15),
        pendingVerificationCount: 0,
      },
    };
  }

  if (route === "/api/admin/backup" && method === "GET") {
    return {
      status: 200,
      data: {
        exportedAt: bkkTimestamp(),
        source: "browser-local",
        ...state,
      },
    };
  }

  if (route === "/api/admin/clear-sales" && method === "POST") {
    if (!session || session.role !== "admin") {
      return {
        status: 403,
        data: { error: "เฉพาะเจ้าของร้าน (Admin) เท่านั้นที่ลบหรือล้างยอดขายได้" },
      };
    }
    const mode = String(body.mode || "single");
    if (mode === "single" && body.orderId) {
      const ordId = Number(body.orderId);
      const target = state.orders.find((o) => o.id === ordId);
      state.orders = state.orders.filter((o) => o.id !== ordId);
      if (target?.table_code) syncTableStatusInStore(state, target.table_code);
      saveStore(state);
      return { status: 200, data: { ok: true, message: "ลบบิลและยอดขายรายการนี้แล้ว" } };
    }
    if (mode === "today") {
      const today = bkkTimestamp().slice(0, 10);
      const before = state.orders.length;
      state.orders = state.orders.filter(
        (o) => (o.paid_at || o.created_at).slice(0, 10) !== today
      );
      for (const t of state.tables) syncTableStatusInStore(state, t.code);
      saveStore(state);
      const deleted = before - state.orders.length;
      return {
        status: 200,
        data: {
          ok: true,
          deletedCount: deleted,
          message: `ล้างยอดขายวันนี้ (${deleted} บิล) เรียบร้อยแล้ว`,
        },
      };
    }
    if (mode === "all") {
      state.orders = [];
      for (const t of state.tables) t.status = "available";
      saveStore(state);
      return {
        status: 200,
        data: { ok: true, message: "ล้างยอดขายและประวัติบิลทั้งหมดเรียบร้อยแล้ว" },
      };
    }
    return { status: 400, data: { error: "รูปแบบคำสั่งล้างยอดไม่ถูกต้อง" } };
  }

  return { status: 404, data: { error: `Unknown route: ${route}` } };
}
