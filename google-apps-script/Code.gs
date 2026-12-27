/**
 * ============================================================================
 * โรงเรือน POS — Google Sheets + Google Drive + Google Apps Script Backend
 * ============================================================================
 * วิธีติดตั้ง (ทำครั้งเดียว 2 นาที):
 * 1. สร้างไฟล์ Google Sheets ใหม่ (เข้า https://sheets.new) ตั้งชื่อเช่น "โรงเรือน POS Database"
 * 2. ไปที่เมนู ส่วนขยาย (Extensions) -> Apps Script
 * 3. ลบโค้ดเดิมในไฟล์ Code.gs ออกทั้งหมด แล้ววางโค้ดไฟล์นี้ลงไป กดบันทึก (Ctrl+S)
 * 4. (แนะนำ) เลือกฟังก์ชัน "setup" ด้านบน แล้วกด "เรียกใช้ (Run)" 1 ครั้งเพื่ออนุญาตสิทธิ์ Google Sheets & Drive
 * 5. กดปุ่ม "ทำให้ใช้งานได้ (Deploy)" -> "การทำให้ใช้งานได้รายการใหม่ (New deployment)"
 *    - ประเภท (Select type): เว็บแอป (Web app)
 *    - ดำเนินการในฐานะ (Execute as): ฉัน (Me)
 *    - ผู้ที่มีสิทธิ์เข้าถึง (Who has access): ทุกคน (Anyone)  <-- สำคัญมาก เพื่อให้ลูกค้าสแกน QR สั่งอาหารได้
 * 6. คัดลอก "URL ของเว็บแอป (Web app URL)" (ลงท้ายด้วย /exec) ไปวางในหน้า
 *    "หลังบ้าน -> ตั้งค่าร้าน -> เชื่อมต่อ Google Sheets" บนเว็บ GitHub Pages ของคุณได้เลย!
 * ============================================================================
 */

const SHEET_NAMES = {
  SETTINGS: "Settings",
  STAFF: "Staff",
  CATEGORIES: "Categories",
  MENU: "Menu",
  TABLES: "Tables",
  ORDERS: "Orders",
  MEMBERS: "Members",
  POINTS: "PointHistory",
  INVENTORY: "Inventory",
};

const SLIP_FOLDER_NAME = "โรงเรือน POS - สลิปโอนเงิน";

function setup() {
  ensureInitialized();
  return "สร้างตารางฐานข้อมูล โรงเรือน POS ทั้ง 9 แท็บ และโฟลเดอร์เก็บสลิปใน Google Drive เรียบร้อยแล้ว!";
}

function doGet(e) {
  ensureInitialized();
  const action = (e && e.parameter && e.parameter.action) || "status";
  if (action === "ping" || action === "status") {
    const settings = readSettingsMap();
    return jsonOutput({
      ok: true,
      service: "rong-ruean-pos-gas",
      shopName: settings.shop_name || "โรงเรือน",
      spreadsheetUrl: SpreadsheetApp.getActiveSpreadsheet().getUrl(),
      message: "เชื่อมต่อ Google Sheets + Google Apps Script สำเร็จ พร้อมใช้งาน!",
    });
  }
  return jsonOutput({ ok: true });
}

function doPost(e) {
  let lock = null;
  try {
    const raw = (e && e.postData && e.postData.contents) || "{}";
    const req = JSON.parse(raw);
    const method = String(req.method || "GET").toUpperCase();
    const route = String(req.route || "/api/health");
    const query = req.query || {};
    const body = req.body || {};
    const sessionToken = req.sessionToken || "";

    if (method !== "GET") {
      lock = LockService.getScriptLock();
      lock.waitLock(15000);
    }

    ensureInitialized();
    const session = verifyToken(sessionToken);
    const result = dispatchRoute(method, route, query, body, session);
    return jsonOutput(result);
  } catch (err) {
    return jsonOutput({
      __status: 500,
      error: err && err.message ? String(err.message) : "เกิดข้อผิดพลาดใน Google Apps Script",
    });
  } finally {
    if (lock) {
      try {
        lock.releaseLock();
      } catch (_) {}
    }
  }
}

function jsonOutput(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function bkkNow() {
  return Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd HH:mm:ss");
}

function computePointExpiryGas(createdAt) {
  if (!createdAt) return null;
  const datePart = String(createdAt).trim().split(" ")[0].split("T")[0];
  if (!datePart) return null;
  const parts = datePart.split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const expYear = parts[0] + 1;
  const expDate = new Date(Date.UTC(expYear, parts[1] - 1, parts[2]));
  if (expDate.getUTCMonth() !== parts[1] - 1) expDate.setUTCDate(0);
  const yyyy = expDate.getUTCFullYear();
  const mm = ("0" + (expDate.getUTCMonth() + 1)).slice(-2);
  const dd = ("0" + expDate.getUTCDate()).slice(-2);
  return yyyy + "-" + mm + "-" + dd;
}

function isPointExpiredGas(createdAt) {
  const exp = computePointExpiryGas(createdAt);
  if (!exp) return false;
  const todayBkk = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");
  return exp < todayBkk;
}

function normalizeThaiPhoneGas(val) {
  if (val === null || val === undefined) return "";
  const digits = String(val).replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.charAt(0) === "0") return digits;
  if (digits.length === 9 && /^[689]/.test(digits)) return "0" + digits;
  if (digits.length === 8 && /^[2-7]/.test(digits)) return "0" + digits;
  return digits;
}

function phoneForSheetGas(val) {
  const normalized = normalizeThaiPhoneGas(val);
  return normalized ? ("'" + normalized) : "";
}

function getAuthSecret() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty("POS_AUTH_SECRET");
  if (!secret) {
    secret = Utilities.getUuid() + "-" + Utilities.getUuid();
    props.setProperty("POS_AUTH_SECRET", secret);
  }
  return secret;
}

function hashPin(pin) {
  const sig = Utilities.computeHmacSha256Signature("pin:" + String(pin).trim(), getAuthSecret());
  return sig.map(function (b) { return ("0" + (b & 0xff).toString(16)).slice(-2); }).join("");
}

const GAS_ALL_PERMS = [
  "pos",
  "tables",
  "kds",
  "approve_slip",
  "admin_reports",
  "admin_menu",
  "admin_inventory",
  "admin_members",
  "admin_staff",
  "admin_settings",
];

const GAS_DEFAULT_PERMS = {
  admin: GAS_ALL_PERMS.slice(),
  cashier: ["pos", "tables", "kds", "approve_slip"],
  kitchen: ["kds"],
};

function normalizePermsGas(raw, role) {
  let list = null;
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch (_) {
      list = raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    }
  }
  if (!list) {
    return (GAS_DEFAULT_PERMS[String(role || "cashier")] || GAS_DEFAULT_PERMS.cashier).slice();
  }
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const k = String(list[i] || "").trim();
    if (GAS_ALL_PERMS.indexOf(k) !== -1 && out.indexOf(k) === -1) {
      out.push(k);
    }
  }
  return out;
}

function getEffectivePermsGas(session) {
  if (!session) return [];
  if (Array.isArray(session.permissions)) return session.permissions;
  return (GAS_DEFAULT_PERMS[String(session.role || "cashier")] || []).slice();
}

function hasPermGas(session, perm) {
  return getEffectivePermsGas(session).indexOf(perm) !== -1;
}

function requirePermGas(session, perms) {
  if (!session) {
    return { __status: 403, error: "กรุณาเข้าสู่ระบบก่อนดำเนินการ" };
  }
  const list = Array.isArray(perms) ? perms : [perms];
  const eff = getEffectivePermsGas(session);
  for (let i = 0; i < list.length; i++) {
    if (eff.indexOf(list[i]) !== -1) return null;
  }
  return { __status: 403, error: "บัญชีนี้ไม่มีสิทธิ์ดำเนินการส่วนนี้" };
}

function defaultHomeGas(perms) {
  if (perms.indexOf("pos") !== -1) return "/";
  if (perms.indexOf("tables") !== -1) return "/tables";
  if (perms.indexOf("kds") !== -1) return "/kds";
  return "/admin";
}

function signToken(user) {
  const perms = normalizePermsGas(user.permissions_json || user.permissions, user.role);
  const payload = {
    staffId: Number(user.id),
    name: String(user.name),
    role: String(user.role),
    permissions: perms,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 16,
  };
  const dataB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payload)).replace(/=+$/, "");
  const sigBytes = Utilities.computeHmacSha256Signature(dataB64, getAuthSecret());
  const sigB64 = Utilities.base64EncodeWebSafe(sigBytes).replace(/=+$/, "");
  return dataB64 + "." + sigB64;
}

function verifyToken(token) {
  if (!token || String(token).indexOf(".") === -1) return null;
  const parts = String(token).split(".");
  const dataB64 = parts[0];
  const sigB64 = parts[1];
  const expectedBytes = Utilities.computeHmacSha256Signature(dataB64, getAuthSecret());
  const expectedSig = Utilities.base64EncodeWebSafe(expectedBytes).replace(/=+$/, "");
  if (sigB64 !== expectedSig) return null;
  try {
    const jsonStr = Utilities.newBlob(Utilities.base64DecodeWebSafe(dataB64)).getDataAsString();
    const parsed = JSON.parse(jsonStr);
    if (!parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch (_) {
    return null;
  }
}

function requireRole(session, roles) {
  if (!session || roles.indexOf(session.role) === -1) {
    return { __status: 403, error: "บัญชีนี้ไม่มีสิทธิ์ดำเนินการส่วนนี้" };
  }
  return null;
}

function ensureSheetColumn(sheet, colName) {
  if (!sheet || sheet.getLastColumn() < 1) return;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  if (headers.indexOf(colName) === -1) {
    sheet.getRange(1, headers.length + 1).setValue(colName);
  }
}

// ==================== INITIALIZATION & SEEDING ====================
function ensureInitialized() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let settingsSheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  if (!settingsSheet) {
    settingsSheet = ss.insertSheet(SHEET_NAMES.SETTINGS);
    settingsSheet.appendRow(["key", "value"]);
    const defaults = [
      ["id", "1"],
      ["shop_name", "โรงเรือน"],
      ["shop_subtitle", "Specialty Coffee & Thai Craft Bistro"],
      ["shop_description", "คาเฟ่และร้านอาหารโฮมเมด บรรยากาศอบอุ่น คัดสรรเมล็ดกาแฟคั่วสดและวัตถุดิบคุณภาพทุกวัน"],
      ["logo_url", ""],
      ["opening_hours", "เปิดบริการทุกวัน 08:30 – 21:00 น."],
      ["social_contact", "LINE: @rongruean • Free Wi-Fi: RongRuean_Guest"],
      ["receipt_footer", "ขอบคุณที่แวะมาอุดหนุน โรงเรือน โอกาสหน้าเชิญใหม่นะครับ"],
      ["address", "128 ถนนสุขุมวิท แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพฯ 10110"],
      ["phone", "02-123-4567"],
      ["tax_id", "0105567012345"],
      ["vat_rate", "7"],
      ["service_charge_rate", "0"],
      ["promptpay_type", "phone"],
      ["promptpay_id", "0812345678"],
      ["promptpay_name", "ร้านโรงเรือน (Rong Ruean)"],
      ["slip_provider", "mock"],
      ["slipok_branch_id", ""],
      ["slipok_api_key", ""],
      ["easyslip_api_key", ""],
      ["auto_approve_verified_slip", "1"],
      ["baht_per_point", "25"],
      ["point_value_baht", "1"],
      ["printer_mode", "browser"],
      ["printer_paper_width", "80"],
      ["printer_ip", "192.168.1.200"],
      ["printer_port", "9100"],
      ["printer_auto_cut", "1"],
      ["printer_cash_drawer", "1"],
    ];
    settingsSheet.getRange(2, 1, defaults.length, 2).setValues(defaults);
  }

  let staffSheet = ss.getSheetByName(SHEET_NAMES.STAFF);
  if (!staffSheet) {
    staffSheet = ss.insertSheet(SHEET_NAMES.STAFF);
    staffSheet.appendRow(["id", "name", "role", "pin_hash", "is_active", "created_at", "last_login_at", "permissions_json"]);
    const now = bkkNow();
    staffSheet.getRange(2, 1, 3, 8).setValues([
      [1, "เจ้าของร้าน (Admin)", "admin", hashPin("9999"), 1, now, "", JSON.stringify(GAS_DEFAULT_PERMS.admin)],
      [2, "แคชเชียร์หน้าร้าน", "cashier", hashPin("1111"), 1, now, "", JSON.stringify(GAS_DEFAULT_PERMS.cashier)],
      [3, "ทีมครัว & บาร์น้ำ", "kitchen", hashPin("2222"), 1, now, "", JSON.stringify(GAS_DEFAULT_PERMS.kitchen)],
    ]);
  } else {
    ensureSheetColumn(staffSheet, "permissions_json");
  }

  let catSheet = ss.getSheetByName(SHEET_NAMES.CATEGORIES);
  if (!catSheet) {
    catSheet = ss.insertSheet(SHEET_NAMES.CATEGORIES);
    catSheet.appendRow(["id", "name", "name_en", "station", "sort_order"]);
    catSheet.getRange(2, 1, 4, 5).setValues([
      [1, "กาแฟพิเศษ", "Specialty Coffee", "bar", 1],
      [2, "ชา & นมสด", "Tea & Craft Milk", "bar", 2],
      [3, "อาหารจานหลัก", "Main Dishes", "kitchen", 3],
      [4, "เบเกอรี่ & ขนม", "Bakery & Dessert", "bar", 4],
    ]);
  }

  let menuSheet = ss.getSheetByName(SHEET_NAMES.MENU);
  if (!menuSheet) {
    menuSheet = ss.insertSheet(SHEET_NAMES.MENU);
    menuSheet.appendRow([
      "id", "category_id", "name", "name_en", "description",
      "price", "station", "image_url", "option_groups_json", "is_available", "is_featured"
    ]);
    const sweetOpts = JSON.stringify([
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
    ]);
    const foodOpts = JSON.stringify([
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
    ]);
    menuSheet.getRange(2, 1, 10, 11).setValues([
      [1, 1, "ไอซ์ คาเฟ่ลาเต้ เฮาส์เบลนด์", "Iced House Blend Latte", "เอสเพรสโซ่คั่วกลางหอมคาราเมล ผสมนมสดเย็นละมุน", 95, "bar", "/images/menu/iced-latte.jpg", sweetOpts, 1, 1],
      [2, 1, "ยูซุ เอสเพรสโซ่ โทนิค", "Yuzu Espresso Sparkling", "ส้มยูซุแท้จากญี่ปุ่น ท็อปช็อตเอสเพรสโซ่สดชื่น", 125, "bar", "/images/menu/yuzu-espresso.jpg", "[]", 1, 1],
      [3, 2, "อูจิ มัทฉะ ลาเต้เย็น", "Uji Ceremonial Matcha Latte", "มัทฉะเกรดพิธีการจากเกียวโต ตีสดทุกแก้ว", 135, "bar", "/images/menu/matcha-latte.jpg", sweetOpts, 1, 1],
      [4, 2, "ชาไทยโบราณครีมชีส", "Signature Thai Tea", "ชาไทยเบลนด์พิเศษเข้มข้น หอมใบชาแท้", 85, "bar", "/images/menu/thai-tea.jpg", sweetOpts, 1, 0],
      [5, 3, "ข้าวกะเพราหมูกรอบคั่วพริกแห้ง", "Crispy Pork Holy Basil Rice", "หมูกรอบทอดหนังฟู ผัดพริกแห้งใบกะเพราแดงหอมกระทะ", 165, "kitchen", "/images/menu/pad-krapow.jpg", foodOpts, 1, 1],
      [6, 3, "ข้าวหน้าแซลมอนย่างเทอริยากิ", "Seared Salmon Teriyaki Don", "แซลมอนนอร์เวย์ย่างหนังกรอบ ราดซอสเทอริยากิโฮมเมด", 245, "kitchen", "/images/menu/salmon-rice.jpg", "[]", 1, 1],
      [7, 3, "พาสต้าครีมเห็ดทรัฟเฟิล", "Creamy Truffle Mushroom Pasta", "เส้นเฟตตูชินี่คลุกครีมเห็ดหอมและทรัฟเฟิลดำ", 235, "kitchen", "/images/menu/truffle-pasta.jpg", "[]", 1, 0],
      [8, 3, "ต้มยำกุ้งแม่น้ำน้ำข้น", "Creamy Tom Yum River Prawns", "ต้มยำกุ้งแม่น้ำตัวโต หอมสมุนไพรสดและมันกุ้ง", 265, "kitchen", "/images/menu/tom-yum-shrimp.jpg", foodOpts, 1, 0],
      [9, 4, "ครัวซองต์เนยสดฝรั่งเศส", "French Butter Croissant", "อบสดใหม่ทุกเช้า กรอบนอกนุ่มใน หอมเนย AOP แท้", 95, "bar", "/images/menu/croissant.jpg", "[]", 1, 0],
      [10, 4, "บาสก์ เบิร์น ชีสเค้ก เบอร์รี่สด", "Burnt Basque Cheesecake", "ชีสเค้กหน้าไหม้เนื้อครีมมี่ เสิร์ฟพร้อมเบอร์รี่สด", 155, "bar", "/images/menu/basque-cheesecake.jpg", "[]", 1, 1],
    ]);
  }

  let tableSheet = ss.getSheetByName(SHEET_NAMES.TABLES);
  if (!tableSheet) {
    tableSheet = ss.insertSheet(SHEET_NAMES.TABLES);
    tableSheet.appendRow(["id", "code", "name", "zone", "capacity", "status", "qr_token"]);
    tableSheet.getRange(2, 1, 6, 7).setValues([
      [1, "T01", "โต๊ะริมหน้าต่าง 1", "ในร้าน", 2, "available", "qr-t01"],
      [2, "T02", "โต๊ะกลางร้าน 2", "ในร้าน", 4, "available", "qr-t02"],
      [3, "T03", "โต๊ะโซฟา 3", "ในร้าน", 4, "available", "qr-t03"],
      [4, "T04", "โต๊ะสวนไม้ 4", "ระเบียงสวน", 4, "available", "qr-t04"],
      [5, "T05", "โต๊ะครอบครัว 5", "ระเบียงสวน", 6, "available", "qr-t05"],
      [6, "B01", "เคาน์เตอร์บาร์ 1", "เคาน์เตอร์บาร์", 2, "available", "qr-b01"],
    ]);
  }

  let memberSheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
  if (!memberSheet) {
    memberSheet = ss.insertSheet(SHEET_NAMES.MEMBERS);
    memberSheet.appendRow(["id", "phone", "name", "tier", "points", "total_spent", "visit_count", "created_at", "last_visit_at"]);
    const now = bkkNow();
    memberSheet.getRange(2, 1, 3, 9).setValues([
      [1, "0891234567", "คุณพิมพ์ชนก ศรีสุข", "VIP", 240, 6850, 18, now, now],
      [2, "0819876543", "คุณธนกร วัฒนากูล", "Gold", 95, 2940, 9, now, now],
      [3, "0865554321", "คุณณัฐธิดา รุ่งเรือง", "Member", 38, 950, 4, now, now],
    ]);
  }

  if (!ss.getSheetByName(SHEET_NAMES.POINTS)) {
    const ptSheet = ss.insertSheet(SHEET_NAMES.POINTS);
    ptSheet.appendRow(["id", "member_id", "member_name", "member_phone", "order_id", "order_no", "type", "points", "note", "created_at"]);
  }

  let invSheet = ss.getSheetByName(SHEET_NAMES.INVENTORY);
  if (!invSheet) {
    invSheet = ss.insertSheet(SHEET_NAMES.INVENTORY);
    invSheet.appendRow(["id", "name", "unit", "stock_qty", "min_stock_qty", "cost_per_unit", "category", "updated_at"]);
    const now = bkkNow();
    invSheet.getRange(2, 1, 5, 8).setValues([
      [1, "เมล็ดกาแฟเฮาส์เบลนด์", "กรัม", 2400, 500, 0.85, "บาร์กาแฟ", now],
      [2, "นมสดพาสเจอร์ไรส์", "มล.", 8500, 2000, 0.06, "บาร์กาแฟ", now],
      [3, "ผงมัทฉะอูจิเกรดพิธีการ", "กรัม", 180, 100, 4.5, "บาร์กาแฟ", now],
      [4, "เนื้อหมูกรอบ", "กรัม", 3200, 1000, 0.32, "วัตถุดิบครัว", now],
      [5, "เนื้อปลาแซลมอนนอร์เวย์", "ชิ้น", 14, 6, 85, "วัตถุดิบครัว", now],
    ]);
  }

  if (!ss.getSheetByName(SHEET_NAMES.ORDERS)) {
    const ordSheet = ss.insertSheet(SHEET_NAMES.ORDERS);
    ordSheet.appendRow([
      "id", "order_no", "order_type", "table_id", "table_code", "table_name",
      "customer_name", "member_id", "member_name", "member_phone",
      "status", "payment_status", "payment_method",
      "subtotal", "discount", "points_redeemed", "points_discount", "points_earned",
      "service_charge", "vat", "total", "paid_amount", "remaining_amount",
      "note", "created_at", "paid_at", "items_json", "splits_json", "payments_json"
    ]);
  }
}

// ==================== TABLE HELPERS ====================
function readRows(sheetName) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet) return [];
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const list = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row[0] === "" && row[1] === "") continue;
    const obj = { __rowIndex: i + 1 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = row[c];
    }
    list.push(obj);
  }
  return list;
}

function writeRowById(sheetName, id, updater) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function (h) { return String(h).trim(); });
  for (let i = 1; i < values.length; i++) {
    if (Number(values[i][0]) === Number(id)) {
      const obj = {};
      for (let c = 0; c < headers.length; c++) obj[headers[c]] = values[i][c];
      const updated = updater(obj);
      const nextRow = headers.map(function (h) {
        return updated[h] !== undefined && updated[h] !== null ? updated[h] : "";
      });
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([nextRow]);
      return updated;
    }
  }
  return null;
}

function deleteRowById(sheetName, id) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  const values = sheet.getDataRange().getValues();
  for (let i = values.length - 1; i >= 1; i--) {
    if (Number(values[i][0]) === Number(id)) {
      sheet.deleteRow(i + 1);
      return true;
    }
  }
  return false;
}

function nextId(sheetName) {
  const rows = readRows(sheetName);
  let max = 0;
  for (let i = 0; i < rows.length; i++) {
    const n = Number(rows[i].id || 0);
    if (n > max) max = n;
  }
  return max + 1;
}

function readSettingsMap() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.SETTINGS);
  const values = sheet.getDataRange().getValues();
  const raw = {};
  for (let i = 1; i < values.length; i++) {
    const k = String(values[i][0] || "").trim();
    if (k) raw[k] = values[i][1];
  }
  return {
    id: 1,
    shop_name: String(raw.shop_name || "โรงเรือน"),
    shop_subtitle: String(raw.shop_subtitle || "Specialty Coffee & Thai Craft Bistro"),
    shop_description: String(raw.shop_description || ""),
    logo_url: String(raw.logo_url || ""),
    opening_hours: String(raw.opening_hours || ""),
    social_contact: String(raw.social_contact || ""),
    receipt_footer: String(raw.receipt_footer || "ขอบคุณที่แวะมาอุดหนุน โรงเรือน"),
    address: String(raw.address || ""),
    phone: String(raw.phone || ""),
    tax_id: String(raw.tax_id || ""),
    vat_rate: Number(raw.vat_rate || 0),
    service_charge_rate: Number(raw.service_charge_rate || 0),
    promptpay_type: String(raw.promptpay_type || "phone"),
    promptpay_id: String(raw.promptpay_id || "0812345678"),
    promptpay_name: String(raw.promptpay_name || "ร้านโรงเรือน"),
    slip_provider: String(raw.slip_provider || "mock"),
    slipok_branch_id: String(raw.slipok_branch_id || ""),
    slipok_api_key: String(raw.slipok_api_key || ""),
    easyslip_api_key: String(raw.easyslip_api_key || ""),
    auto_approve_verified_slip: Number(raw.auto_approve_verified_slip !== undefined ? raw.auto_approve_verified_slip : 1),
    baht_per_point: Math.max(1, Number(raw.baht_per_point || 25)),
    point_value_baht: Math.max(0.1, Number(raw.point_value_baht || 1)),
    printer_mode: String(raw.printer_mode || "browser"),
    printer_paper_width: Number(raw.printer_paper_width) === 58 ? 58 : 80,
    printer_ip: String(raw.printer_ip || "192.168.1.200"),
    printer_port: Number(raw.printer_port || 9100),
    printer_auto_cut: Number(raw.printer_auto_cut !== undefined ? raw.printer_auto_cut : 1),
    printer_cash_drawer: Number(raw.printer_cash_drawer !== undefined ? raw.printer_cash_drawer : 1),
    table_zones: String(raw.table_zones || '["ในร้าน","ระเบียงสวน","เคาน์เตอร์บาร์","ห้องส่วนตัว"]'),
    online_order_enabled: Number(raw.online_order_enabled !== undefined ? raw.online_order_enabled : 1),
    online_require_prepay: Number(raw.online_require_prepay !== undefined ? raw.online_require_prepay : 1),
    telegram_bot_token: String(raw.telegram_bot_token || ""),
    telegram_chat_id: String(raw.telegram_chat_id || ""),
    line_channel_access_token: String(raw.line_channel_access_token || ""),
    line_target_id: String(raw.line_target_id || ""),
    notify_on_order: Number(raw.notify_on_order !== undefined ? raw.notify_on_order : 1),
  };
}

function saveSettingsMap(updates) {
  const current = readSettingsMap();
  const merged = Object.assign({}, current, updates);
  if (merged.promptpay_id) {
    const rawId = String(merged.promptpay_id).trim();
    if (merged.promptpay_type === "merchant_qr" || rawId.indexOf("000201") === 0) {
      merged.promptpay_id = rawId;
    } else {
      merged.promptpay_id = rawId.replace(/[^0-9]/g, "");
    }
  }
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.SETTINGS);
  sheet.clearContents();
  const keys = Object.keys(merged);
  const rows = [["key", "value"]];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    rows.push([k, merged[k] !== undefined && merged[k] !== null ? String(merged[k]) : ""]);
  }
  sheet.getRange(1, 1, rows.length, 2).setValues(rows);
  return readSettingsMap();
}

function hydrateOrderRow(r) {
  let items = [];
  let splits = [];
  let payments = [];
  try { items = JSON.parse(String(r.items_json || "[]")); } catch (_) {}
  try { splits = JSON.parse(String(r.splits_json || "[]")); } catch (_) {}
  try { payments = JSON.parse(String(r.payments_json || "[]")); } catch (_) {}
  return {
    id: Number(r.id),
    order_no: String(r.order_no),
    order_type: String(r.order_type || "dine_in"),
    table_id: r.table_id ? Number(r.table_id) : null,
    table_code: r.table_code ? String(r.table_code) : null,
    table_name: r.table_name ? String(r.table_name) : null,
    customer_name: String(r.customer_name || "ลูกค้าหน้าร้าน"),
    member_id: r.member_id ? Number(r.member_id) : null,
    member_name: r.member_name ? String(r.member_name) : null,
    member_phone: r.member_phone ? normalizeThaiPhoneGas(r.member_phone) : null,
    status: String(r.status || "pending"),
    payment_status: String(r.payment_status || "unpaid"),
    payment_method: r.payment_method ? String(r.payment_method) : null,
    subtotal: Number(r.subtotal || 0),
    discount: Number(r.discount || 0),
    points_redeemed: Number(r.points_redeemed || 0),
    points_discount: Number(r.points_discount || 0),
    points_earned: Number(r.points_earned || 0),
    service_charge: Number(r.service_charge || 0),
    vat: Number(r.vat || 0),
    total: Number(r.total || 0),
    paid_amount: Number(r.paid_amount || 0),
    remaining_amount: Number(r.remaining_amount || 0),
    note: String(r.note || ""),
    created_at: String(r.created_at || ""),
    paid_at: r.paid_at ? String(r.paid_at) : null,
    items: items,
    splits: splits,
    latest_payment: payments.length > 0 ? payments[payments.length - 1] : null,
    __payments: payments,
  };
}

function syncTableOccupancy(tableCode) {
  if (!tableCode) return;
  const orders = readRows(SHEET_NAMES.ORDERS).map(hydrateOrderRow);
  const hasUnpaid = orders.some(function (o) {
    return o.table_code === tableCode && o.payment_status !== "paid" && o.status !== "cancelled";
  });
  const tables = readRows(SHEET_NAMES.TABLES);
  for (let i = 0; i < tables.length; i++) {
    if (String(tables[i].code).toUpperCase() === String(tableCode).toUpperCase()) {
      writeRowById(SHEET_NAMES.TABLES, tables[i].id, function (t) {
        t.status = hasUnpaid ? "occupied" : "available";
        return t;
      });
    }
  }
}

function awardPointsIfNeeded(orderObj, settings) {
  if (!orderObj.member_id || orderObj.points_earned > 0) return 0;
  const earned = Math.floor(Number(orderObj.total || 0) / Math.max(1, Number(settings.baht_per_point || 25)));
  if (earned <= 0) return 0;
  const now = bkkNow();
  let memberName = orderObj.member_name || "";
  let memberPhone = orderObj.member_phone || "";
  writeRowById(SHEET_NAMES.MEMBERS, orderObj.member_id, function (m) {
    const totalSpent = Number(m.total_spent || 0) + Number(orderObj.total || 0);
    m.points = Number(m.points || 0) + earned;
    m.total_spent = totalSpent;
    m.visit_count = Number(m.visit_count || 0) + 1;
    m.tier = totalSpent >= 5000 ? "VIP" : totalSpent >= 2000 ? "Gold" : "Member";
    m.last_visit_at = now;
    memberName = String(m.name || "");
    memberPhone = normalizeThaiPhoneGas(m.phone || "");
    return m;
  });
  const ptSheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.POINTS);
  ptSheet.appendRow([
    nextId(SHEET_NAMES.POINTS),
    orderObj.member_id,
    memberName,
    memberPhone,
    orderObj.id,
    orderObj.order_no,
    "earn",
    earned,
    "รับแต้มจากบิล " + orderObj.order_no,
    now,
  ]);
  return earned;
}

function saveSlipToDrive(base64Data, fileName, mimeType) {
  try {
    let folderIter = DriveApp.getFoldersByName(SLIP_FOLDER_NAME);
    let folder = folderIter.hasNext() ? folderIter.next() : DriveApp.createFolder(SLIP_FOLDER_NAME);
    const cleanB64 = String(base64Data).replace(/^data:[^;]+;base64,/, "");
    const bytes = Utilities.base64Decode(cleanB64);
    const blob = Utilities.newBlob(bytes, mimeType || "image/jpeg", fileName || ("slip-" + Date.now() + ".jpg"));
    const file = folder.createFile(blob);
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (_) {}
    return "https://drive.google.com/thumbnail?id=" + file.getId() + "&sz=w1200";
  } catch (_) {
    return "";
  }
}

function sendExternalNotificationsGas(settings, text, imageUrl) {
  const result = {
    telegram: { sent: false, message: "ยังไม่ได้ตั้งค่า Telegram" },
    line: { sent: false, message: "ยังไม่ได้ตั้งค่า LINE OA" },
  };
  const rawTgToken = String(settings.telegram_bot_token || "").trim();
  const tgToken = rawTgToken.indexOf("bot") === 0 ? rawTgToken.slice(3).trim() : rawTgToken;
  const tgChatId = String(settings.telegram_chat_id || "").trim();
  const lineToken = String(settings.line_channel_access_token || "").trim();
  const lineTarget = String(settings.line_target_id || "").trim();
  const httpsImg = imageUrl && String(imageUrl).indexOf("https://") === 0 ? String(imageUrl) : "";

  if (tgToken && tgChatId) {
    try {
      let sentOk = false;
      if (httpsImg) {
        const photoRes = UrlFetchApp.fetch("https://api.telegram.org/bot" + tgToken + "/sendPhoto", {
          method: "post",
          contentType: "application/json",
          muteHttpExceptions: true,
          payload: JSON.stringify({
            chat_id: tgChatId,
            photo: httpsImg,
            caption: String(text).slice(0, 1000),
          }),
        });
        if (photoRes.getResponseCode() >= 200 && photoRes.getResponseCode() < 300) {
          sentOk = true;
          result.telegram = { sent: true, message: "ส่งแจ้งเตือนพร้อมรูปเข้า Telegram แล้ว" };
        }
      }
      if (!sentOk) {
        const msgRes = UrlFetchApp.fetch("https://api.telegram.org/bot" + tgToken + "/sendMessage", {
          method: "post",
          contentType: "application/json",
          muteHttpExceptions: true,
          payload: JSON.stringify({
            chat_id: tgChatId,
            text: String(text),
          }),
        });
        const code = msgRes.getResponseCode();
        const bodyTxt = msgRes.getContentText().slice(0, 180);
        if (code >= 200 && code < 300) {
          result.telegram = { sent: true, message: "ส่งแจ้งเตือนเข้า Telegram สำเร็จ" };
        } else if (bodyTxt.indexOf("chat not found") !== -1) {
          result.telegram = { sent: false, message: "ไม่พบแชท (chat not found) — กรุณากด Start บอทตัวเองใน Telegram ก่อน หรือเช็ค Chat ID อีกครั้ง" };
        } else if (code === 401 || bodyTxt.indexOf("Unauthorized") !== -1) {
          result.telegram = { sent: false, message: "Bot Token ไม่ถูกต้อง (401 Unauthorized) — กรุณาคัดลอก Token จาก @BotFather ใหม่" };
        } else if (code === 403) {
          result.telegram = { sent: false, message: "บอทถูกบล็อกหรือยังไม่ได้กด Start / เพิ่มบอทเข้ากลุ่ม (403)" };
        } else {
          result.telegram = { sent: false, message: "Telegram Error " + code + ": " + bodyTxt };
        }
      }
    } catch (err) {
      const errMsg = String(err);
      if (errMsg.indexOf("UrlFetchApp") !== -1 && errMsg.indexOf("permission") !== -1) {
        result.telegram = { sent: false, message: "Google Apps Script ยังไม่ได้อนุญาตสิทธิ์ UrlFetchApp — เปิด Apps Script กด Run ฟังก์ชัน setup() 1 ครั้งแล้วกด Allow เพื่ออนุญาตสิทธิ์ครับ" };
      } else {
        result.telegram = { sent: false, message: errMsg };
      }
    }
  } else if (tgToken || tgChatId) {
    result.telegram = { sent: false, message: "กรุณากรอกทั้ง Bot Token และ Chat ID ให้ครบทั้ง 2 ช่อง" };
  }

  if (lineToken && lineTarget) {
    try {
      const messages = [{ type: "text", text: String(text) }];
      if (httpsImg) {
        messages.push({
          type: "image",
          originalContentUrl: httpsImg,
          previewImageUrl: httpsImg,
        });
      }
      const lineRes = UrlFetchApp.fetch("https://api.line.me/v2/bot/message/push", {
        method: "post",
        contentType: "application/json",
        headers: { Authorization: "Bearer " + lineToken },
        muteHttpExceptions: true,
        payload: JSON.stringify({
          to: lineTarget,
          messages: messages,
        }),
      });
      if (lineRes.getResponseCode() >= 200 && lineRes.getResponseCode() < 300) {
        result.line = { sent: true, message: "ส่งแจ้งเตือนเข้า LINE OA สำเร็จ" };
      } else {
        result.line = { sent: false, message: "LINE OA Error " + lineRes.getResponseCode() + ": " + lineRes.getContentText().slice(0, 120) };
      }
    } catch (err) {
      result.line = { sent: false, message: String(err) };
    }
  }

  return result;
}

function formatOrderNotificationTextGas(ord, kind) {
  const source = ord.order_type === "online"
    ? "ออเดอร์ออนไลน์"
    : ord.table_code
      ? ("โต๊ะ " + ord.table_code)
      : ord.order_type === "takeaway"
        ? "หน้าร้าน (ซื้อกลับ)"
        : "หน้าร้าน (POS)";
  const header = kind === "slip_uploaded"
    ? ("💳 มีสลิปพร้อมเพย์รอตรวจสอบ! (" + source + ")")
    : ("🔔 ออเดอร์ใหม่เข้ามา! (" + source + ")");
  const lines = [
    header,
    "บิล: " + ord.order_no,
    "ลูกค้า: " + ord.customer_name,
  ];
  if (ord.note) lines.push("รายละเอียด: " + ord.note);
  lines.push("รายการ:");
  (ord.items || []).forEach(function (it) {
    const opt = it.options_summary ? (" (" + it.options_summary + ")") : "";
    const note = it.note ? (" [" + it.note + "]") : "";
    lines.push("• " + it.quantity + "× " + it.item_name + opt + note);
  });
  lines.push("ยอดรวม: ฿" + Number(ord.total || 0).toFixed(2));
  if (kind === "slip_uploaded") {
    lines.push("กรุณาเปิดระบบ POS เพื่อตรวจสอบสลิปและกดอนุมัติส่งเข้าครัว");
  }
  return lines.join("\n");
}

// ==================== ROUTER ====================
function dispatchRoute(method, route, query, body, session) {
  const settings = readSettingsMap();

  // 1. Health
  if (route === "/api/health") {
    return { ok: true, mode: "google-sheets", shopName: settings.shop_name };
  }

  // 2. Auth
  if (route === "/api/auth/login") {
    if (method === "GET") {
      const rawStaff = readRows(SHEET_NAMES.STAFF).filter(function (s) { return Number(s.is_active) === 1; });
      let liveSession = session;
      if (session) {
        const liveUser = rawStaff.find(function (s) { return Number(s.id) === Number(session.staffId); });
        if (liveUser) {
          liveSession = Object.assign({}, session, {
            name: String(liveUser.name),
            role: String(liveUser.role),
            permissions: normalizePermsGas(liveUser.permissions_json, liveUser.role),
          });
        }
      }
      const activeStaff = rawStaff.map(function (s) {
        return {
          id: Number(s.id),
          name: String(s.name),
          role: String(s.role),
          permissions: normalizePermsGas(s.permissions_json, s.role),
        };
      });
      return {
        session: liveSession,
        staff: activeStaff,
        shopName: settings.shop_name,
        shopSubtitle: settings.shop_subtitle,
        logoUrl: settings.logo_url,
      };
    }
    if (method === "POST") {
      const pin = String(body.pin || "").trim();
      const staffId = body.staffId ? Number(body.staffId) : null;
      const hashed = hashPin(pin);
      const staffRows = readRows(SHEET_NAMES.STAFF).filter(function (s) { return Number(s.is_active) === 1; });
      let matched = null;
      for (let i = 0; i < staffRows.length; i++) {
        const s = staffRows[i];
        if (staffId && Number(s.id) !== staffId) continue;
        if (String(s.pin_hash) === hashed) {
          matched = s;
          break;
        }
      }
      if (!matched) {
        return { __status: 401, error: "รหัส PIN ไม่ถูกต้อง กรุณาลองอีกครั้ง" };
      }
      writeRowById(SHEET_NAMES.STAFF, matched.id, function (s) {
        s.last_login_at = bkkNow();
        return s;
      });
      const perms = normalizePermsGas(matched.permissions_json, matched.role);
      const token = signToken(matched);
      return {
        ok: true,
        sessionToken: token,
        user: {
          staffId: Number(matched.id),
          name: String(matched.name),
          role: String(matched.role),
          permissions: perms,
        },
        redirectTo: defaultHomeGas(perms),
      };
    }
  }

  if (route === "/api/auth/logout") {
    return { ok: true, clearSession: true };
  }

  // 3. Settings
  if (route === "/api/settings") {
    if (method === "GET") {
      if (!session || !hasPermGas(session, "admin_settings")) {
        const safe = Object.assign({}, settings, {
          slipok_api_key: "",
          easyslip_api_key: "",
          telegram_bot_token: "",
          line_channel_access_token: "",
        });
        return { settings: safe };
      }
      return { settings: settings };
    }
    if (method === "PUT") {
      const deny = requirePermGas(session, ["admin_settings"]);
      if (deny) return deny;
      const updated = saveSettingsMap({
        shop_name: body.shop_name !== undefined ? body.shop_name : settings.shop_name,
        shop_subtitle: body.shop_subtitle !== undefined ? body.shop_subtitle : settings.shop_subtitle,
        shop_description: body.shop_description !== undefined ? body.shop_description : settings.shop_description,
        logo_url: body.logo_url !== undefined ? body.logo_url : settings.logo_url,
        opening_hours: body.opening_hours !== undefined ? body.opening_hours : settings.opening_hours,
        social_contact: body.social_contact !== undefined ? body.social_contact : settings.social_contact,
        receipt_footer: body.receipt_footer !== undefined ? body.receipt_footer : settings.receipt_footer,
        address: body.address !== undefined ? body.address : settings.address,
        phone: body.phone !== undefined ? body.phone : settings.phone,
        tax_id: body.tax_id !== undefined ? body.tax_id : settings.tax_id,
        vat_rate: body.vat_rate !== undefined ? Number(body.vat_rate) : settings.vat_rate,
        service_charge_rate: body.service_charge_rate !== undefined ? Number(body.service_charge_rate) : settings.service_charge_rate,
        promptpay_type: body.promptpay_type !== undefined ? body.promptpay_type : settings.promptpay_type,
        promptpay_id: body.promptpay_id !== undefined ? body.promptpay_id : settings.promptpay_id,
        promptpay_name: body.promptpay_name !== undefined ? body.promptpay_name : settings.promptpay_name,
        slip_provider: body.slip_provider !== undefined ? body.slip_provider : settings.slip_provider,
        slipok_branch_id: body.slipok_branch_id !== undefined ? body.slipok_branch_id : settings.slipok_branch_id,
        slipok_api_key: body.slipok_api_key !== undefined ? body.slipok_api_key : settings.slipok_api_key,
        easyslip_api_key: body.easyslip_api_key !== undefined ? body.easyslip_api_key : settings.easyslip_api_key,
        auto_approve_verified_slip: body.auto_approve_verified_slip !== undefined ? (body.auto_approve_verified_slip ? 1 : 0) : settings.auto_approve_verified_slip,
        baht_per_point: body.baht_per_point !== undefined ? Number(body.baht_per_point) : settings.baht_per_point,
        point_value_baht: body.point_value_baht !== undefined ? Number(body.point_value_baht) : settings.point_value_baht,
        printer_mode: body.printer_mode !== undefined ? body.printer_mode : settings.printer_mode,
        printer_paper_width: Number(body.printer_paper_width) === 58 ? 58 : 80,
        printer_ip: body.printer_ip !== undefined ? body.printer_ip : settings.printer_ip,
        printer_port: body.printer_port !== undefined ? Number(body.printer_port) : settings.printer_port,
        printer_auto_cut: body.printer_auto_cut !== undefined ? (body.printer_auto_cut ? 1 : 0) : settings.printer_auto_cut,
        printer_cash_drawer: body.printer_cash_drawer !== undefined ? (body.printer_cash_drawer ? 1 : 0) : settings.printer_cash_drawer,
        online_order_enabled: body.online_order_enabled !== undefined ? (body.online_order_enabled ? 1 : 0) : settings.online_order_enabled,
        online_require_prepay: body.online_require_prepay !== undefined ? (body.online_require_prepay ? 1 : 0) : settings.online_require_prepay,
        telegram_bot_token: body.telegram_bot_token !== undefined ? String(body.telegram_bot_token).trim() : settings.telegram_bot_token,
        telegram_chat_id: body.telegram_chat_id !== undefined ? String(body.telegram_chat_id).trim() : settings.telegram_chat_id,
        line_channel_access_token: body.line_channel_access_token !== undefined ? String(body.line_channel_access_token).trim() : settings.line_channel_access_token,
        line_target_id: body.line_target_id !== undefined ? String(body.line_target_id).trim() : settings.line_target_id,
        notify_on_order: body.notify_on_order !== undefined ? (body.notify_on_order ? 1 : 0) : settings.notify_on_order,
      });
      return { settings: updated };
    }
  }

  // 3b. Test Telegram / LINE OA Push Notifications
  if (route === "/api/notifications/test" && method === "POST") {
    const deny = requirePermGas(session, ["admin_settings"]);
    if (deny) return deny;
    const merged = Object.assign({}, settings, {
      telegram_bot_token: body.telegram_bot_token !== undefined ? String(body.telegram_bot_token).trim() : settings.telegram_bot_token,
      telegram_chat_id: body.telegram_chat_id !== undefined ? String(body.telegram_chat_id).trim() : settings.telegram_chat_id,
      line_channel_access_token: body.line_channel_access_token !== undefined ? String(body.line_channel_access_token).trim() : settings.line_channel_access_token,
      line_target_id: body.line_target_id !== undefined ? String(body.line_target_id).trim() : settings.line_target_id,
    });
    const text = "🔔 ทดสอบการแจ้งเตือนจาก " + (merged.shop_name || "โรงเรือน POS") + "\nระบบเชื่อมต่อแจ้งเตือนออเดอร์และสลิปผ่าน Google Apps Script พร้อมใช้งานแล้วครับ!";
    const result = sendExternalNotificationsGas(merged, text, "");
    return { ok: true, result: result };
  }

  // 4. Staff
  if (route === "/api/staff") {
    const deny = requirePermGas(session, ["admin_staff"]);
    if (deny) return deny;
    if (method === "GET") {
      const list = readRows(SHEET_NAMES.STAFF).map(function (s) {
        return {
          id: Number(s.id),
          name: String(s.name),
          role: String(s.role),
          permissions: normalizePermsGas(s.permissions_json, s.role),
          is_active: Number(s.is_active) === 1,
          created_at: String(s.created_at || ""),
          last_login_at: s.last_login_at ? String(s.last_login_at) : null,
        };
      });
      return { staff: list };
    }
    if (method === "POST") {
      const pin = String(body.pin || "").trim();
      if (!/^[0-9]{4,8}$/.test(pin)) return { __status: 400, error: "รหัส PIN ต้องเป็นตัวเลข 4-8 หลัก" };
      const role = String(body.role || "cashier");
      const perms = normalizePermsGas(body.permissions, role);
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.STAFF);
      ensureSheetColumn(sheet, "permissions_json");
      const id = nextId(SHEET_NAMES.STAFF);
      const now = bkkNow();
      sheet.appendRow([id, String(body.name || "พนักงาน"), role, hashPin(pin), 1, now, "", JSON.stringify(perms)]);
      return { ok: true, id: id };
    }
  }
  const staffMatch = route.match(/^\/api\/staff\/(\d+)$/);
  if (staffMatch) {
    const deny = requirePermGas(session, ["admin_staff"]);
    if (deny) return deny;
    const staffId = Number(staffMatch[1]);
    if (method === "PATCH") {
      const allStaff = readRows(SHEET_NAMES.STAFF);
      const existing = allStaff.find(function (s) { return Number(s.id) === staffId; });
      if (!existing) return { __status: 404, error: "ไม่พบข้อมูลพนักงาน" };
      const nextRole = body.role !== undefined ? String(body.role) : String(existing.role);
      const nextPerms = body.permissions !== undefined
        ? normalizePermsGas(body.permissions, nextRole)
        : normalizePermsGas(existing.permissions_json, nextRole);
      if (
        String(existing.role) === "admin" &&
        (nextRole !== "admin" || body.is_active === false || nextPerms.indexOf("admin_staff") === -1)
      ) {
        const activeAdmins = allStaff.filter(function (s) {
          return String(s.role) === "admin" && Number(s.is_active) === 1;
        }).length;
        if (activeAdmins <= 1) {
          return { __status: 400, error: "ต้องมีบัญชีเจ้าของร้าน (Admin) ที่เปิดใช้งานและจัดการสิทธิ์ได้อย่างน้อย 1 บัญชีเสมอ" };
        }
      }
      writeRowById(SHEET_NAMES.STAFF, staffId, function (s) {
        if (body.name !== undefined) s.name = String(body.name);
        if (body.role !== undefined) s.role = nextRole;
        if (body.is_active !== undefined) s.is_active = body.is_active ? 1 : 0;
        if (body.pin) s.pin_hash = hashPin(String(body.pin));
        s.permissions_json = JSON.stringify(nextPerms);
        return s;
      });
      return { ok: true };
    }
    if (method === "DELETE") {
      const adminPin = String(body.adminPin || body.currentPin || "").trim();
      if (!adminPin) {
        return { __status: 400, error: "กรุณากรอกรหัส PIN ของเจ้าของร้าน (Admin) เพื่อยืนยันการลบ" };
      }
      const allStaff = readRows(SHEET_NAMES.STAFF);
      const hashedAdminPin = hashPin(adminPin);
      const validAdmin = allStaff.some(function (s) {
        return String(s.role) === "admin" && Number(s.is_active) === 1 && String(s.pin_hash || "") === hashedAdminPin;
      });
      if (!validAdmin) {
        return { __status: 400, error: "รหัส PIN ของ Admin ไม่ถูกต้อง ไม่สามารถลบบัญชีนี้ได้" };
      }
      const target = allStaff.find(function (s) {
        return Number(s.id) === staffId;
      });
      if (!target) {
        return { __status: 404, error: "ไม่พบข้อมูลพนักงาน" };
      }
      if (String(target.role) === "admin" && Number(target.is_active) === 1) {
        const activeAdmins = allStaff.filter(function (s) {
          return String(s.role) === "admin" && Number(s.is_active) === 1;
        }).length;
        if (activeAdmins <= 1) {
          return { __status: 400, error: "ไม่สามารถลบบัญชีเจ้าของร้าน (Admin) บัญชีสุดท้ายได้" };
        }
      }
      deleteRowById(SHEET_NAMES.STAFF, staffId);
      return { ok: true };
    }
  }

  // 5. Menu & Categories
  if (route === "/api/menu") {
    if (method === "GET") {
      const includeAll = String(query.all || "") === "1";
      const cats = readRows(SHEET_NAMES.CATEGORIES).map(function (c) {
        return {
          id: Number(c.id),
          name: String(c.name),
          name_en: String(c.name_en || ""),
          station: String(c.station || "bar"),
          sort_order: Number(c.sort_order || 0),
        };
      });
      const catMap = {};
      cats.forEach(function (c) { catMap[c.id] = c.name; });
      const items = readRows(SHEET_NAMES.MENU)
        .filter(function (m) { return includeAll || Number(m.is_available) === 1; })
        .map(function (m) {
          let opts = [];
          try { opts = JSON.parse(String(m.option_groups_json || "[]")); } catch (_) {}
          return {
            id: Number(m.id),
            category_id: Number(m.category_id),
            category_name: catMap[Number(m.category_id)] || "",
            name: String(m.name),
            name_en: String(m.name_en || ""),
            description: String(m.description || ""),
            price: Number(m.price || 0),
            station: String(m.station || "bar"),
            image_url: String(m.image_url || "/images/menu/iced-latte.jpg"),
            option_groups: opts,
            is_available: Number(m.is_available) === 1,
            is_featured: Number(m.is_featured) === 1,
          };
        });
      return { categories: cats, items: items };
    }
    if (method === "POST") {
      const deny = requirePermGas(session, ["admin_menu"]);
      if (deny) return deny;
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.MENU);
      const id = nextId(SHEET_NAMES.MENU);
      sheet.appendRow([
        id,
        Number(body.category_id || 1),
        String(body.name || ""),
        String(body.name_en || ""),
        String(body.description || ""),
        Number(body.price || 0),
        String(body.station || "bar"),
        String(body.image_url || "/images/menu/iced-latte.jpg"),
        JSON.stringify(body.option_groups || []),
        1,
        body.is_featured ? 1 : 0,
      ]);
      return { ok: true, id: id };
    }
  }
  const menuMatch = route.match(/^\/api\/menu\/(\d+)$/);
  if (menuMatch) {
    const deny = requirePermGas(session, ["admin_menu"]);
    if (deny) return deny;
    const itemId = Number(menuMatch[1]);
    if (method === "PATCH" || method === "PUT") {
      writeRowById(SHEET_NAMES.MENU, itemId, function (m) {
        if (body.is_available !== undefined) m.is_available = body.is_available ? 1 : 0;
        if (body.category_id !== undefined) m.category_id = Number(body.category_id);
        if (body.name !== undefined) m.name = String(body.name);
        if (body.name_en !== undefined) m.name_en = String(body.name_en);
        if (body.description !== undefined) m.description = String(body.description);
        if (body.price !== undefined) m.price = Number(body.price);
        if (body.station !== undefined) m.station = String(body.station);
        if (body.image_url !== undefined) m.image_url = String(body.image_url);
        if (body.option_groups !== undefined) m.option_groups_json = JSON.stringify(body.option_groups || []);
        return m;
      });
      return { ok: true };
    }
    if (method === "DELETE") {
      deleteRowById(SHEET_NAMES.MENU, itemId);
      return { ok: true };
    }
  }

  // 6. Inventory
  if (route === "/api/inventory") {
    const deny = requirePermGas(session, ["admin_inventory", "pos"]);
    if (deny) return deny;
    if (method === "GET") {
      const list = readRows(SHEET_NAMES.INVENTORY).map(function (r) {
        return {
          id: Number(r.id),
          name: String(r.name),
          unit: String(r.unit),
          stock_qty: Number(r.stock_qty || 0),
          min_stock_qty: Number(r.min_stock_qty || 0),
          cost_per_unit: Number(r.cost_per_unit || 0),
          category: String(r.category || "ทั่วไป"),
          updated_at: String(r.updated_at || ""),
        };
      });
      return { ingredients: list };
    }
    if (method === "POST") {
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.INVENTORY);
      const id = nextId(SHEET_NAMES.INVENTORY);
      sheet.appendRow([
        id,
        String(body.name || ""),
        String(body.unit || "กรัม"),
        Number(body.stock_qty || 0),
        Number(body.min_stock_qty || 0),
        Number(body.cost_per_unit || 0),
        String(body.category || "ทั่วไป"),
        bkkNow(),
      ]);
      return { ok: true, id: id };
    }
  }
  const invMatch = route.match(/^\/api\/inventory\/(\d+)$/);
  if (invMatch) {
    const deny = requirePermGas(session, ["admin_inventory"]);
    if (deny) return deny;
    if (method === "PATCH") {
      writeRowById(SHEET_NAMES.INVENTORY, Number(invMatch[1]), function (r) {
        if (body.delta !== undefined) r.stock_qty = Math.max(0, Number(r.stock_qty || 0) + Number(body.delta));
        if (body.stock_qty !== undefined) r.stock_qty = Math.max(0, Number(body.stock_qty));
        r.updated_at = bkkNow();
        return r;
      });
      return { ok: true };
    }
    if (method === "DELETE") {
      deleteRowById(SHEET_NAMES.INVENTORY, Number(invMatch[1]));
      return { ok: true };
    }
  }

  // 7. Tables & Zones
  function getZonesListGas() {
    const settings = readSettingsMap();
    let base = ["ในร้าน", "ระเบียงสวน", "เคาน์เตอร์บาร์", "ห้องส่วนตัว"];
    if (settings.table_zones) {
      try {
        const parsed = JSON.parse(String(settings.table_zones));
        if (Array.isArray(parsed) && parsed.length > 0) {
          base = parsed.map(function (z) { return String(z).trim(); }).filter(Boolean);
        }
      } catch (_) {}
    }
    const tables = readRows(SHEET_NAMES.TABLES);
    tables.forEach(function (t) {
      const z = String(t.zone || "").trim();
      if (z && base.indexOf(z) === -1) base.push(z);
    });
    return base;
  }

  function saveZonesListGas(zones) {
    const seen = {};
    const cleaned = [];
    zones.forEach(function (z) {
      const s = String(z || "").trim();
      if (s && !seen[s]) {
        seen[s] = true;
        cleaned.push(s);
      }
    });
    const finalZones = cleaned.length > 0 ? cleaned : ["ในร้าน"];
    saveSettingsMap({ table_zones: JSON.stringify(finalZones) });
    return finalZones;
  }

  function ensureTableAllowPromptPayHeader() {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.TABLES);
    if (!sheet) return;
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
      return String(h).trim();
    });
    if (headers.indexOf("allow_promptpay") === -1) {
      sheet.getRange(1, headers.length + 1).setValue("allow_promptpay");
    }
  }

  if (route === "/api/tables/zones") {
    const deny = requirePermGas(session, ["tables", "admin_settings"]);
    if (deny) return deny;
    if (method === "GET") {
      return { zones: getZonesListGas() };
    }
    if (method === "POST") {
      const name = String(body.name || "").trim();
      if (!name) return { __status: 400, error: "กรุณาระบุชื่อโซน" };
      const cur = getZonesListGas();
      if (cur.indexOf(name) !== -1) return { __status: 400, error: 'มีโซน "' + name + '" อยู่แล้ว' };
      const updated = saveZonesListGas(cur.concat([name]));
      return { zones: updated };
    }
    if (method === "PATCH") {
      ensureTableAllowPromptPayHeader();
      if (body.allow_promptpay !== undefined) {
        const val = body.allow_promptpay ? 1 : 0;
        const rows = readRows(SHEET_NAMES.TABLES);
        rows.forEach(function (r) {
          if (!body.zone || body.zone === "__ALL__" || String(r.zone) === String(body.zone)) {
            writeRowById(SHEET_NAMES.TABLES, Number(r.id), function (t) {
              t.allow_promptpay = val;
              return t;
            });
          }
        });
        return { zones: getZonesListGas() };
      }
      const oldName = String(body.oldName || "").trim();
      const newName = String(body.newName || "").trim();
      if (!oldName || !newName) return { __status: 400, error: "กรุณาระบุชื่อโซนเดิมและชื่อโซนใหม่" };
      const rows = readRows(SHEET_NAMES.TABLES);
      rows.forEach(function (r) {
        if (String(r.zone) === oldName) {
          writeRowById(SHEET_NAMES.TABLES, Number(r.id), function (t) {
            t.zone = newName;
            return t;
          });
        }
      });
      const next = getZonesListGas().map(function (z) { return z === oldName ? newName : z; });
      if (next.indexOf(newName) === -1) next.push(newName);
      return { zones: saveZonesListGas(next) };
    }
    if (method === "DELETE") {
      const name = String(body.name || "").trim();
      const moveToZone = String(body.moveToZone || "").trim();
      if (!name) return { __status: 400, error: "กรุณาระบุชื่อโซนที่ต้องการลบ" };
      const remaining = getZonesListGas().filter(function (z) { return z !== name; });
      const targetZone = moveToZone || remaining[0] || "ในร้าน";
      const rows = readRows(SHEET_NAMES.TABLES);
      let moved = false;
      rows.forEach(function (r) {
        if (String(r.zone) === name) {
          moved = true;
          writeRowById(SHEET_NAMES.TABLES, Number(r.id), function (t) {
            t.zone = targetZone;
            return t;
          });
        }
      });
      if (moved && remaining.indexOf(targetZone) === -1) remaining.push(targetZone);
      return { zones: saveZonesListGas(remaining.length > 0 ? remaining : [targetZone]) };
    }
  }

  if (route === "/api/tables") {
    if (method === "GET") {
      if (query.code) {
        const codeUp = String(query.code).trim().toUpperCase();
        const found = readRows(SHEET_NAMES.TABLES).find(function (t) {
          return String(t.code || "").toUpperCase() === codeUp;
        });
        return {
          table: found
            ? {
                id: Number(found.id),
                code: String(found.code),
                name: String(found.name),
                zone: String(found.zone || "ในร้าน"),
                capacity: Number(found.capacity || 4),
                status: String(found.status || "available"),
                allow_promptpay: Number(found.allow_promptpay || 0) === 1 || found.allow_promptpay === true,
              }
            : null,
        };
      }
      const orders = readRows(SHEET_NAMES.ORDERS).map(hydrateOrderRow);
      const tables = readRows(SHEET_NAMES.TABLES).map(function (t) {
        const code = String(t.code);
        const active = orders.filter(function (o) {
          return o.table_code === code && o.payment_status !== "paid" && o.status !== "cancelled";
        });
        const unpaidTotal = active.reduce(function (s, o) { return s + Number(o.remaining_amount || o.total || 0); }, 0);
        return {
          id: Number(t.id),
          code: code,
          name: String(t.name),
          zone: String(t.zone || "ในร้าน"),
          capacity: Number(t.capacity || 4),
          status: active.length > 0 && String(t.status) === "available" ? "occupied" : String(t.status || "available"),
          qr_token: String(t.qr_token || ""),
          allow_promptpay: Number(t.allow_promptpay || 0) === 1 || t.allow_promptpay === true,
          active_order_count: active.length,
          unpaid_total: unpaidTotal,
          latest_order_id: active.length > 0 ? active[active.length - 1].id : null,
        };
      });
      return { tables: tables, zones: getZonesListGas() };
    }
    if (method === "POST") {
      const deny = requirePermGas(session, ["tables", "admin_settings"]);
      if (deny) return deny;
      ensureTableAllowPromptPayHeader();
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.TABLES);
      const id = nextId(SHEET_NAMES.TABLES);
      const code = String(body.code || ("T0" + id)).toUpperCase().trim();
      const zone = String(body.zone || "ในร้าน").trim() || "ในร้าน";
      sheet.appendRow([
        id,
        code,
        String(body.name || ("โต๊ะ " + code)),
        zone,
        Number(body.capacity || 4),
        "available",
        "qr-" + code.toLowerCase(),
        body.allow_promptpay ? 1 : 0,
      ]);
      const zones = getZonesListGas();
      if (zones.indexOf(zone) === -1) saveZonesListGas(zones.concat([zone]));
      return { ok: true, id: id, zones: getZonesListGas() };
    }
  }
  const tblMatch = route.match(/^\/api\/tables\/(\d+)$/);
  if (tblMatch) {
    const deny = requirePermGas(session, ["tables", "pos", "admin_settings"]);
    if (deny) return deny;
    if (method === "PATCH") {
      ensureTableAllowPromptPayHeader();
      writeRowById(SHEET_NAMES.TABLES, Number(tblMatch[1]), function (t) {
        if (body.status !== undefined) t.status = String(body.status);
        if (body.name !== undefined) t.name = String(body.name).trim();
        if (body.zone !== undefined) {
          t.zone = String(body.zone).trim() || "ในร้าน";
          const zones = getZonesListGas();
          if (zones.indexOf(t.zone) === -1) saveZonesListGas(zones.concat([t.zone]));
        }
        if (body.capacity !== undefined) t.capacity = Math.max(1, Number(body.capacity || 1));
        if (body.allow_promptpay !== undefined) t.allow_promptpay = body.allow_promptpay ? 1 : 0;
        return t;
      });
      return { ok: true, zones: getZonesListGas() };
    }
    if (method === "DELETE") {
      deleteRowById(SHEET_NAMES.TABLES, Number(tblMatch[1]));
      return { ok: true, zones: getZonesListGas() };
    }
  }

  // 7b. Categories CRUD
  if (route === "/api/categories") {
    if (method === "GET") {
      const cats = readRows(SHEET_NAMES.CATEGORIES).map(function (c) {
        return {
          id: Number(c.id),
          name: String(c.name),
          name_en: String(c.name_en || ""),
          station: String(c.station || "bar"),
          sort_order: Number(c.sort_order || 0),
        };
      });
      return { categories: cats };
    }
    if (method === "POST") {
      const deny = requirePermGas(session, ["admin_menu"]);
      if (deny) return deny;
      const name = String(body.name || "").trim();
      if (!name) return { __status: 400, error: "กรุณาระบุชื่อหมวดหมู่" };
      const id = nextId(SHEET_NAMES.CATEGORIES);
      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.CATEGORIES);
      sheet.appendRow([id, name, String(body.name_en || ""), body.station === "kitchen" ? "kitchen" : "bar", id]);
      return { ok: true, id: id };
    }
  }
  const catMatch = route.match(/^\/api\/categories\/(\d+)$/);
  if (catMatch && method === "DELETE") {
    const deny = requirePermGas(session, ["admin_menu"]);
    if (deny) return deny;
    const catId = Number(catMatch[1]);
    const inUse = readRows(SHEET_NAMES.MENU).some(function (m) { return Number(m.category_id) === catId; });
    if (inUse) {
      return { __status: 400, error: "ยังมีเมนูอยู่ในหมวดหมู่นี้ กรุณาย้ายหรือลบเมนูก่อน" };
    }
    deleteRowById(SHEET_NAMES.CATEGORIES, catId);
    return { ok: true };
  }

  // 8. Members
  if (route === "/api/members") {
    if (method === "GET") {
      const phone = normalizeThaiPhoneGas(query.phone || "");
      const allMembers = readRows(SHEET_NAMES.MEMBERS).map(function (m) {
        return {
          id: Number(m.id),
          phone: normalizeThaiPhoneGas(m.phone),
          name: String(m.name),
          tier: String(m.tier || "Member"),
          points: Number(m.points || 0),
          total_spent: Number(m.total_spent || 0),
          visit_count: Number(m.visit_count || 0),
          created_at: String(m.created_at || ""),
          last_visit_at: m.last_visit_at ? String(m.last_visit_at) : null,
        };
      });
      if (phone) {
        const found = allMembers.filter(function (m) { return normalizeThaiPhoneGas(m.phone) === phone; })[0] || null;
        return { member: found };
      }
      const tx = String(query.history || "") === "1"
        ? readRows(SHEET_NAMES.POINTS).reverse().slice(0, 40).map(function (p) {
            return {
              id: Number(p.id),
              member_id: Number(p.member_id),
              member_name: String(p.member_name || ""),
              member_phone: normalizeThaiPhoneGas(p.member_phone || ""),
              order_id: p.order_id ? Number(p.order_id) : null,
              order_no: p.order_no ? String(p.order_no) : null,
              type: String(p.type || "earn"),
              points: Number(p.points || 0),
              note: String(p.note || ""),
              created_at: String(p.created_at || ""),
              expires_at: Number(p.points || 0) > 0 ? computePointExpiryGas(p.created_at) : null,
              is_expired: Number(p.points || 0) > 0 ? isPointExpiredGas(p.created_at) : false,
            };
          })
        : [];
      return { members: allMembers, transactions: tx };
    }
    if (method === "POST") {
      const cleanPhone = normalizeThaiPhoneGas(body.phone || "");
      if (cleanPhone.length < 9) return { __status: 400, error: "กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง" };
      const existing = readRows(SHEET_NAMES.MEMBERS).filter(function (m) {
        return normalizeThaiPhoneGas(m.phone) === cleanPhone;
      })[0];
      if (existing) return { __status: 400, error: "เบอร์โทรนี้เป็นสมาชิกอยู่แล้ว" };
      const welcome = Math.max(0, Number(body.welcome_points !== undefined ? body.welcome_points : 10));
      const id = nextId(SHEET_NAMES.MEMBERS);
      const now = bkkNow();
      const name = String(body.name || ("สมาชิก " + cleanPhone.slice(-4)));
      SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.MEMBERS).appendRow([
        id, phoneForSheetGas(cleanPhone), name, "Member", welcome, 0, 0, now, now
      ]);
      if (welcome > 0) {
        SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.POINTS).appendRow([
          nextId(SHEET_NAMES.POINTS), id, name, phoneForSheetGas(cleanPhone), "", "", "earn", welcome, "คะแนนต้อนรับสมาชิกใหม่", now
        ]);
      }
      return {
        member: {
          id: id, phone: cleanPhone, name: name, tier: "Member",
          points: welcome, total_spent: 0, visit_count: 0, created_at: now, last_visit_at: now
        }
      };
    }
  }
  if (route === "/api/members/points" && method === "DELETE") {
    const deny = requirePermGas(session, ["admin_members"]);
    if (deny) return deny;
    const allPts = readRows(SHEET_NAMES.POINTS);
    const idParam = query.id ? Number(query.id) : null;
    let target = null;
    if (idParam) {
      target = allPts.filter(function (p) { return Number(p.id) === idParam; })[0] || null;
    } else {
      for (let i = allPts.length - 1; i >= 0; i--) {
        if (Number(allPts[i].points || 0) > 0) {
          target = allPts[i];
          break;
        }
      }
    }
    if (!target) {
      return { __status: 404, error: "ไม่พบประวัติการเพิ่มแต้มที่จะลบ" };
    }
    deleteRowById(SHEET_NAMES.POINTS, Number(target.id));
    writeRowById(SHEET_NAMES.MEMBERS, Number(target.member_id), function (m) {
      m.points = Math.max(0, Number(m.points || 0) - Number(target.points || 0));
      return m;
    });
    return { ok: true, deletedId: Number(target.id) };
  }
  const memMatch = route.match(/^\/api\/members\/(\d+)$/);
  if (memMatch) {
    const deny = requirePermGas(session, ["admin_members"]);
    if (deny) return deny;
    const memId = Number(memMatch[1]);
    if (method === "PATCH") {
      if (body.points_delta !== undefined) {
        return {
          __status: 400,
          error: "ไม่อนุญาตให้ปรับเพิ่ม/ลดแต้มด้วยตนเอง แต้มจะคำนวณจากยอดซื้อเท่านั้น และมีอายุ 1 ปีนับจากวันที่ได้รับ",
        };
      }
      return { ok: true };
    }
    if (method === "DELETE") {
      deleteRowById(SHEET_NAMES.MEMBERS, memId);
      return { ok: true };
    }
  }

  // 9. Orders
  if (route === "/api/orders") {
    if (method === "GET") {
      let list = readRows(SHEET_NAMES.ORDERS).map(hydrateOrderRow).reverse();
      if (query.tableCode) {
        const tc = String(query.tableCode).toUpperCase();
        list = list.filter(function (o) { return String(o.table_code || "").toUpperCase() === tc; });
      } else if (query.orderNos) {
        const wanted = String(query.orderNos).split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        list = list.filter(function (o) { return wanted.indexOf(o.order_no) !== -1; });
      } else if (query.phone) {
        const digits = normalizeThaiPhoneGas(query.phone);
        if (digits.length < 9) {
          list = [];
        } else {
          list = list.filter(function (o) {
            if (o.status === "cancelled") return false;
            if (o.payment_status !== "paid" && o.payment_status !== "pending_verification") return false;
            const mDigits = normalizeThaiPhoneGas(o.member_phone || "");
            const nDigits = String(o.note || "").replace(/[^0-9]/g, "");
            return mDigits === digits || nDigits.indexOf(digits) !== -1;
          }).slice(0, 20);
        }
      } else if (query.scope === "unpaid") {
        list = list.filter(function (o) { return o.payment_status !== "paid" && o.status !== "cancelled"; });
      } else if (query.scope === "kds") {
        const requirePrepay = Number(settings.online_require_prepay !== undefined ? settings.online_require_prepay : 1) === 1;
        list = list.filter(function (o) {
          const isActive = o.status === "pending" || o.status === "preparing" || o.status === "ready";
          if (!isActive) return false;
          if (o.payment_status === "pending_verification") return false;
          if (requirePrepay && o.order_type === "online" && o.payment_status !== "paid") return false;
          return true;
        });
      }
      return { orders: list };
    }
    if (method === "POST") {
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0) return { __status: 400, error: "กรุณาเลือกรายการอาหารอย่างน้อย 1 รายการ" };

      const orderType = body.order_type === "online" ? "online" : (body.order_type === "takeaway" ? "takeaway" : "dine_in");
      if (orderType === "online" && Number(settings.online_order_enabled !== undefined ? settings.online_order_enabled : 1) === 0) {
        return { __status: 403, error: "ขณะนี้ร้านปิดรับออเดอร์ออนไลน์ชั่วคราว" };
      }

      const id = nextId(SHEET_NAMES.ORDERS);
      const orderNo = "RR-" + Utilities.formatDate(new Date(), "Asia/Bangkok", "yyMMdd") + "-" + ("000" + id).slice(-3);
      let tableId = body.table_id ? Number(body.table_id) : null;
      let tableCode = body.table_code ? String(body.table_code).toUpperCase() : null;
      let tableName = null;
      const tables = readRows(SHEET_NAMES.TABLES);
      for (let i = 0; i < tables.length; i++) {
        if ((tableId && Number(tables[i].id) === tableId) || (tableCode && String(tables[i].code).toUpperCase() === tableCode)) {
          tableId = Number(tables[i].id);
          tableCode = String(tables[i].code);
          tableName = String(tables[i].name);
          break;
        }
      }

      const builtItems = rawItems.map(function (it, idx) {
        const qty = Math.max(1, Number(it.quantity || 1));
        const unitPrice = Number(it.unit_price || 0);
        const opts = Array.isArray(it.options) ? it.options : [];
        const optSum = it.options_summary || opts.map(function (o) { return o.choiceLabel; }).join(", ");
        return {
          id: id * 100 + idx + 1,
          order_id: id,
          menu_item_id: it.menu_item_id ? Number(it.menu_item_id) : null,
          item_name: String(it.item_name || "เมนู"),
          station: it.station === "kitchen" ? "kitchen" : "bar",
          quantity: qty,
          unit_price: unitPrice,
          options: opts,
          options_summary: optSum,
          item_total: Number((unitPrice * qty).toFixed(2)),
          status: "pending",
          note: String(it.note || ""),
        };
      });

      const subtotal = builtItems.reduce(function (s, i) { return s + i.item_total; }, 0);
      const discount = Math.max(0, Number(body.discount || 0));

      let memberId = body.member_id ? Number(body.member_id) : null;
      let memberName = "";
      let memberPhone = "";
      let pointsRedeemed = Math.max(0, Math.floor(Number(body.points_redeemed || 0)));
      let pointsDiscount = 0;

      if (memberId) {
        const mRow = readRows(SHEET_NAMES.MEMBERS).filter(function (m) { return Number(m.id) === memberId; })[0];
        if (mRow) {
          memberName = String(mRow.name);
          memberPhone = normalizeThaiPhoneGas(mRow.phone);
          const availPts = Number(mRow.points || 0);
          pointsRedeemed = Math.min(pointsRedeemed, availPts);
          pointsDiscount = Number((pointsRedeemed * Number(settings.point_value_baht || 1)).toFixed(2));
          if (pointsDiscount > Math.max(0, subtotal - discount)) {
            pointsDiscount = Math.max(0, subtotal - discount);
            pointsRedeemed = Math.floor(pointsDiscount / Number(settings.point_value_baht || 1));
          }
          if (pointsRedeemed > 0) {
            writeRowById(SHEET_NAMES.MEMBERS, memberId, function (m) {
              m.points = Math.max(0, Number(m.points || 0) - pointsRedeemed);
              return m;
            });
            SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.POINTS).appendRow([
              nextId(SHEET_NAMES.POINTS), memberId, memberName, phoneForSheetGas(memberPhone), id, orderNo,
              "redeem", -pointsRedeemed, "แลกส่วนลดบิล " + orderNo, bkkNow()
            ]);
          }
        }
      }

      const afterDisc = Math.max(0, subtotal - discount - pointsDiscount);
      const scRate = orderType === "dine_in" ? Number(settings.service_charge_rate || 0) : 0;
      const serviceCharge = Number(((afterDisc * scRate) / 100).toFixed(2));
      const vat = Number((((afterDisc + serviceCharge) * Number(settings.vat_rate || 0)) / 100).toFixed(2));
      const total = Number((afterDisc + serviceCharge + vat).toFixed(2));
      const now = bkkNow();

      const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.ORDERS);
      const rowArr = [
        id, orderNo, orderType, tableId || "", tableCode || "", tableName || "",
        String(body.customer_name || (tableCode ? ("โต๊ะ " + tableCode) : "ลูกค้าหน้าร้าน")),
        memberId || "", memberName, memberPhone,
        "pending", "unpaid", "",
        subtotal, discount, pointsRedeemed, pointsDiscount, 0,
        serviceCharge, vat, total, 0, total,
        String(body.note || ""), now, "",
        JSON.stringify(builtItems), "[]", "[]"
      ];
      sheet.appendRow(rowArr);
      if (tableCode) syncTableOccupancy(tableCode);

      const created = readRows(SHEET_NAMES.ORDERS).filter(function (r) { return Number(r.id) === id; })[0];
      const hydratedCreated = hydrateOrderRow(created);
      if (Number(settings.notify_on_order !== undefined ? settings.notify_on_order : 1) === 1) {
        try {
          sendExternalNotificationsGas(settings, formatOrderNotificationTextGas(hydratedCreated, "new_order"), "");
        } catch (_) {}
      }
      return { order: hydratedCreated };
    }
  }

  const orderMatch = route.match(/^\/api\/orders\/(\d+)$/);
  if (orderMatch) {
    const orderId = Number(orderMatch[1]);
    if (method === "GET") {
      const found = readRows(SHEET_NAMES.ORDERS).filter(function (r) { return Number(r.id) === orderId; })[0];
      if (!found) return { __status: 404, error: "ไม่พบบิลนี้" };
      return { order: hydrateOrderRow(found) };
    }
    if (method === "PATCH") {
      let tableToSync = null;
      let patchError = null;
      const updated = writeRowById(SHEET_NAMES.ORDERS, orderId, function (r) {
        let items = [];
        try { items = JSON.parse(String(r.items_json || "[]")); } catch (_) {}

        if (Array.isArray(body.replace_items)) {
          if (String(r.payment_status) === "paid" && !body.allow_paid_edit) {
            patchError = { __status: 400, error: "บิลนี้ชำระเงินแล้ว ไม่สามารถแก้ไขรายการได้" };
            return r;
          }
          const rawItems = body.replace_items;
          if (rawItems.length === 0) {
            r.items_json = "[]";
            r.splits_json = "[]";
            r.status = "cancelled";
            r.subtotal = 0;
            r.service_charge = 0;
            r.vat = 0;
            r.total = 0;
            r.remaining_amount = 0;
            if (body.note !== undefined) r.note = String(body.note);
            tableToSync = r.table_code;
            return r;
          }
          const nextItems = rawItems.map(function (it, idx) {
            const qty = Math.max(1, Number(it.quantity || 1));
            const unitPrice = Math.max(0, Number(it.unit_price || 0));
            const opts = Array.isArray(it.options) ? it.options : [];
            const optSum = it.options_summary || opts.map(function (o) { return o.choiceLabel || ""; }).filter(Boolean).join(", ");
            return {
              id: it.id ? Number(it.id) : (orderId * 100 + idx + 1),
              order_id: orderId,
              menu_item_id: it.menu_item_id ? Number(it.menu_item_id) : null,
              item_name: String(it.item_name || "เมนู"),
              station: it.station === "kitchen" ? "kitchen" : "bar",
              quantity: qty,
              unit_price: unitPrice,
              options: opts,
              options_summary: optSum,
              item_total: Number((unitPrice * qty).toFixed(2)),
              status: it.status ? String(it.status) : "pending",
              note: String(it.note || ""),
            };
          });
          const nextSubtotal = Number(nextItems.reduce(function (s, i) { return s + i.item_total; }, 0).toFixed(2));
          const afterDisc = Math.max(0, nextSubtotal - Number(r.discount || 0) - Number(r.points_discount || 0));
          const scRate = String(r.order_type) === "dine_in" ? Number(settings.service_charge_rate || 0) : 0;
          const sc = Number(((afterDisc * scRate) / 100).toFixed(2));
          const vat = Number((((afterDisc + sc) * Number(settings.vat_rate || 0)) / 100).toFixed(2));
          const nextTotal = Number((afterDisc + sc + vat).toFixed(2));
          const paidAmt = Number(r.paid_amount || 0);
          r.items_json = JSON.stringify(nextItems);
          r.splits_json = "[]";
          r.subtotal = nextSubtotal;
          r.service_charge = sc;
          r.vat = vat;
          r.total = nextTotal;
          r.remaining_amount = Math.max(0, Number((nextTotal - paidAmt).toFixed(2)));
          if (body.note !== undefined) r.note = String(body.note);
          items = nextItems;
        } else if (body.note !== undefined && String(r.payment_status) !== "paid") {
          r.note = String(body.note);
        }

        const targetItemId = body.item_id || body.itemId;
        const targetItemStatus = body.item_status || body.itemStatus;
        if (targetItemId && targetItemStatus) {
          items = items.map(function (it) {
            if (Number(it.id) === Number(targetItemId)) it.status = String(targetItemStatus);
            return it;
          });
          r.items_json = JSON.stringify(items);
        }
        if (body.status) {
          r.status = String(body.status);
          if (body.status === "preparing" || body.status === "ready" || body.status === "served") {
            items = items.map(function (it) { it.status = String(body.status); return it; });
            r.items_json = JSON.stringify(items);
          }
        }
        if (body.member_id !== undefined) {
          const mId = body.member_id ? Number(body.member_id) : null;
          if (mId) {
            const mRow = readRows(SHEET_NAMES.MEMBERS).filter(function (m) { return Number(m.id) === mId; })[0];
            if (mRow) {
              r.member_id = mId;
              r.member_name = mRow.name;
              r.member_phone = phoneForSheetGas(mRow.phone);
            }
          } else {
            r.member_id = "";
            r.member_name = "";
            r.member_phone = "";
          }
        }
        tableToSync = r.table_code;
        return r;
      });
      if (patchError) return patchError;
      if (tableToSync) syncTableOccupancy(tableToSync);
      return { order: updated ? hydrateOrderRow(updated) : null };
    }
  }

  // 10. Order Splits
  const splitMatch = route.match(/^\/api\/orders\/(\d+)\/splits$/);
  if (splitMatch) {
    const orderId = Number(splitMatch[1]);
    if (method === "POST") {
      const updated = writeRowById(SHEET_NAMES.ORDERS, orderId, function (r) {
        const total = Number(r.total || 0);
        const mode = String(body.mode || "equal");
        let splits = [];
        if (mode === "equal") {
          const count = Math.max(2, Math.min(20, Number(body.headCount || 2)));
          const base = Math.floor((total / count) * 100) / 100;
          for (let i = 0; i < count; i++) {
            const amt = i === count - 1 ? Number((total - base * (count - 1)).toFixed(2)) : base;
            splits.push({
              id: orderId * 100 + i + 1,
              order_id: orderId,
              split_no: i + 1,
              label: "คนที่ " + (i + 1),
              split_mode: "equal",
              items: [],
              amount: amt,
              status: "unpaid",
              payment_method: null,
              paid_at: null,
            });
          }
        } else {
          const rawSplits = Array.isArray(body.splits) ? body.splits : [];
          splits = rawSplits.map(function (sp, idx) {
            return {
              id: orderId * 100 + idx + 1,
              order_id: orderId,
              split_no: idx + 1,
              label: String(sp.label || ("คนที่ " + (idx + 1))),
              split_mode: mode,
              items: Array.isArray(sp.items) ? sp.items : [],
              amount: Number(Number(sp.amount || 0).toFixed(2)),
              status: "unpaid",
              payment_method: null,
              paid_at: null,
            };
          });
        }
        r.splits_json = JSON.stringify(splits);
        return r;
      });
      return { order: updated ? hydrateOrderRow(updated) : null };
    }
    if (method === "DELETE") {
      const updated = writeRowById(SHEET_NAMES.ORDERS, orderId, function (r) {
        r.splits_json = "[]";
        return r;
      });
      return { order: updated ? hydrateOrderRow(updated) : null };
    }
  }

  // 11. Cash / Card Payment
  if (route === "/api/payments/cash" && method === "POST") {
    const orderId = Number(body.orderId);
    const splitId = body.splitId ? Number(body.splitId) : null;
    const payMethod = body.method === "card" ? "card" : "cash";
    const cashReceived = Number(body.cashReceived || 0);
    const now = bkkNow();
    let tableToSync = null;

    const updated = writeRowById(SHEET_NAMES.ORDERS, orderId, function (r) {
      const ord = hydrateOrderRow(r);
      const splits = ord.splits;
      const payments = ord.__payments;
      let payAmount = ord.remaining_amount > 0 ? ord.remaining_amount : ord.total;

      if (splitId && splits.length > 0) {
        for (let i = 0; i < splits.length; i++) {
          if (Number(splits[i].id) === splitId) {
            payAmount = Number(splits[i].amount);
            splits[i].status = "paid";
            splits[i].payment_method = payMethod;
            splits[i].paid_at = now;
          }
        }
      }

      const change = payMethod === "cash" ? Math.max(0, Number((cashReceived - payAmount).toFixed(2))) : 0;
      payments.push({
        id: Date.now(),
        order_id: orderId,
        split_id: splitId,
        order_no: ord.order_no,
        method: payMethod,
        amount: payAmount,
        cash_received: payMethod === "cash" ? cashReceived : payAmount,
        change_amount: change,
        verification_status: "verified",
        verification_message: payMethod === "card" ? "รับชำระผ่านบัตรเรียบร้อย" : "รับชำระเงินสดเรียบร้อย",
        created_at: now,
        verified_at: now,
      });

      if (splits.length > 0 && splitId) {
        const paidSum = splits.filter(function (s) { return s.status === "paid"; })
          .reduce(function (sum, s) { return sum + Number(s.amount); }, 0);
        const allPaid = splits.every(function (s) { return s.status === "paid"; });
        r.paid_amount = Number(paidSum.toFixed(2));
        r.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
        r.payment_status = allPaid ? "paid" : "partial";
        r.payment_method = payMethod;
        if (allPaid) {
          r.paid_at = now;
          r.points_earned = awardPointsIfNeeded(ord, settings);
        }
      } else {
        r.paid_amount = ord.total;
        r.remaining_amount = 0;
        r.payment_status = "paid";
        r.payment_method = payMethod;
        r.paid_at = now;
        r.points_earned = awardPointsIfNeeded(ord, settings);
      }

      r.splits_json = JSON.stringify(splits);
      r.payments_json = JSON.stringify(payments);
      tableToSync = r.table_code;
      return r;
    });

    if (tableToSync) syncTableOccupancy(tableToSync);
    const hydrated = updated ? hydrateOrderRow(updated) : null;
    return {
      order: hydrated,
      fullyPaid: hydrated ? hydrated.payment_status === "paid" : true,
      change: hydrated && hydrated.latest_payment ? hydrated.latest_payment.change_amount : 0,
    };
  }

  // 12. PromptPay Slip Verification & Google Drive Upload
  if (route === "/api/payments/verify-slip" && method === "POST") {
    const isStaff = session && (session.role === "admin" || session.role === "cashier");
    const orderId = Number(body.orderId);
    const splitId = body.splitId ? Number(body.splitId) : null;
    const manualApprove = isStaff && Boolean(body.manualApprove);
    if (!isStaff) {
      const ordRow = readRows(SHEET_NAMES.ORDERS).find(function (o) {
        return Number(o.id) === orderId;
      });
      const isOnlineOrder = ordRow && String(ordRow.order_type || "") === "online";
      const tableCode = ordRow ? String(ordRow.table_code || "").toUpperCase() : "";
      const tblRow = tableCode
        ? readRows(SHEET_NAMES.TABLES).find(function (t) {
            return String(t.code || "").toUpperCase() === tableCode;
          })
        : null;
      const allowed =
        isOnlineOrder ||
        (tblRow && (Number(tblRow.allow_promptpay || 0) === 1 || tblRow.allow_promptpay === true));
      if (!allowed) {
        return { __status: 403, error: "โต๊ะนี้ปิดรับชำระเงินพร้อมเพย์ฝั่งลูกค้า กรุณาชำระเงินที่เคาน์เตอร์" };
      }
    }
    const fileBase64 = body.fileBase64 || "";
    const fileName = body.fileName || ("slip-" + orderId + "-" + Date.now() + ".jpg");
    const mimeType = body.mimeType || "image/jpeg";
    const now = bkkNow();
    let driveUrl = "";

    if (fileBase64) {
      driveUrl = saveSlipToDrive(fileBase64, fileName, mimeType);
    }

    let tableToSync = null;
    let verifyMsg = "แนบสลิปเรียบร้อยแล้ว — รอทางร้านตรวจสอบยอดโอนก่อนยืนยันและส่งเข้าครัว";

    const updated = writeRowById(SHEET_NAMES.ORDERS, orderId, function (r) {
      const ord = hydrateOrderRow(r);
      const splits = ord.splits;
      const payments = ord.__payments;
      let expectedAmount = ord.remaining_amount > 0 ? ord.remaining_amount : ord.total;

      if (splitId && splits.length > 0) {
        for (let i = 0; i < splits.length; i++) {
          if (Number(splits[i].id) === splitId) {
            expectedAmount = Number(splits[i].amount);
            splits[i].status = manualApprove ? "paid" : "pending_verification";
            splits[i].payment_method = "promptpay";
            splits[i].slip_image_path = driveUrl || null;
            if (manualApprove) splits[i].paid_at = now;
          }
        }
      }

      const slipRef = "SLIP-" + orderId + "-" + Date.now();
      verifyMsg = manualApprove
        ? "พนักงานยืนยันยอดโอนพร้อมเพย์ ฿" + expectedAmount.toFixed(2) + " เรียบร้อยแล้ว"
        : "แนบสลิปเรียบร้อยแล้ว — รอทางร้านตรวจสอบยอดเงิน ฿" + expectedAmount.toFixed(2) + " ก่อนยืนยันและส่งเข้าครัว";

      payments.push({
        id: Date.now(),
        order_id: orderId,
        split_id: splitId,
        order_no: ord.order_no,
        method: "promptpay",
        amount: expectedAmount,
        slip_image_path: driveUrl || null,
        slip_ref: slipRef,
        slip_provider: "manual",
        verification_status: manualApprove ? "manual_approved" : "pending",
        verification_message: verifyMsg,
        verified_amount: manualApprove ? expectedAmount : null,
        created_at: now,
        verified_at: manualApprove ? now : null,
      });

      if (manualApprove) {
        if (splits.length > 0 && splitId) {
          const paidSum = splits.filter(function (s) { return s.status === "paid"; })
            .reduce(function (sum, s) { return sum + Number(s.amount); }, 0);
          const allPaid = splits.every(function (s) { return s.status === "paid"; });
          r.paid_amount = Number(paidSum.toFixed(2));
          r.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
          r.payment_status = allPaid ? "paid" : "partial";
          r.payment_method = "promptpay";
          if (allPaid) {
            r.paid_at = now;
            r.points_earned = awardPointsIfNeeded(ord, settings);
          }
        } else {
          r.paid_amount = ord.total;
          r.remaining_amount = 0;
          r.payment_status = "paid";
          r.payment_method = "promptpay";
          r.paid_at = now;
          r.points_earned = awardPointsIfNeeded(ord, settings);
        }
      } else {
        r.payment_status = "pending_verification";
        r.payment_method = "promptpay";
      }

      r.splits_json = JSON.stringify(splits);
      r.payments_json = JSON.stringify(payments);
      tableToSync = r.table_code;
      return r;
    });

    if (tableToSync) syncTableOccupancy(tableToSync);
    const hydrated = updated ? hydrateOrderRow(updated) : null;
    if (
      hydrated &&
      !manualApprove &&
      Number(settings.notify_on_order !== undefined ? settings.notify_on_order : 1) === 1
    ) {
      try {
        sendExternalNotificationsGas(
          settings,
          formatOrderNotificationTextGas(hydrated, "slip_uploaded"),
          driveUrl || ""
        );
      } catch (_) {}
    }
    return {
      order: hydrated,
      slipImagePath: driveUrl || null,
      markedPaid: manualApprove,
      fullyPaid: hydrated ? hydrated.payment_status === "paid" : false,
      verification: {
        provider: "manual",
        verified: manualApprove,
        status: manualApprove ? "manual_approved" : "pending",
        message: verifyMsg,
        transRef: "SLIP-" + orderId,
        amount: hydrated ? hydrated.total : 0,
      },
    };
  }

  if (route === "/api/payments/verify-slip" && method === "PATCH") {
    const deny = requirePermGas(session, ["approve_slip"]);
    if (deny) return deny;
    const paymentId = Number(body.paymentId);
    const action = body.action === "reject" ? "reject" : "approve";
    const now = bkkNow();
    const allOrders = readRows(SHEET_NAMES.ORDERS);
    let targetOrderId = null;
    for (let i = 0; i < allOrders.length; i++) {
      const ord = hydrateOrderRow(allOrders[i]);
      if (ord.__payments.some(function (p) { return Number(p.id) === paymentId; })) {
        targetOrderId = Number(allOrders[i].id);
        break;
      }
    }
    if (!targetOrderId) return { __status: 404, error: "ไม่พบรายการสลิปนี้" };

    let tableToSync = null;
    writeRowById(SHEET_NAMES.ORDERS, targetOrderId, function (r) {
      const ord = hydrateOrderRow(r);
      const splits = ord.splits;
      const payments = ord.__payments;
      let pay = null;
      for (let i = 0; i < payments.length; i++) {
        if (Number(payments[i].id) === paymentId) {
          pay = payments[i];
          break;
        }
      }
      if (!pay) return r;
      if (action === "approve") {
        pay.verification_status = "manual_approved";
        pay.verification_message = "อนุมัติสลิปโดยพนักงานหน้าร้าน";
        pay.verified_amount = pay.amount;
        pay.verified_at = now;
        if (pay.split_id && splits.length > 0) {
          for (let j = 0; j < splits.length; j++) {
            if (Number(splits[j].id) === Number(pay.split_id)) {
              splits[j].status = "paid";
              splits[j].paid_at = now;
            }
          }
          const paidSum = splits.filter(function (s) { return s.status === "paid"; })
            .reduce(function (sum, s) { return sum + Number(s.amount); }, 0);
          const allPaid = splits.every(function (s) { return s.status === "paid"; });
          r.paid_amount = Number(paidSum.toFixed(2));
          r.remaining_amount = Math.max(0, Number((ord.total - paidSum).toFixed(2)));
          r.payment_status = allPaid ? "paid" : "partial";
          if (allPaid) {
            r.paid_at = now;
            r.points_earned = awardPointsIfNeeded(ord, settings);
          }
        } else {
          r.paid_amount = ord.total;
          r.remaining_amount = 0;
          r.payment_status = "paid";
          r.payment_method = "promptpay";
          r.paid_at = now;
          r.points_earned = awardPointsIfNeeded(ord, settings);
        }
      } else {
        pay.verification_status = "failed";
        pay.verification_message = "ปฏิเสธสลิปโดยพนักงาน กรุณาตรวจสอบและแนบใหม่";
        if (pay.split_id && splits.length > 0) {
          for (let j = 0; j < splits.length; j++) {
            if (Number(splits[j].id) === Number(pay.split_id)) {
              splits[j].status = "unpaid";
            }
          }
        }
        r.payment_status = "unpaid";
      }
      r.splits_json = JSON.stringify(splits);
      r.payments_json = JSON.stringify(payments);
      tableToSync = r.table_code;
      return r;
    });
    if (tableToSync) syncTableOccupancy(tableToSync);
    return { ok: true };
  }

  // 13. Reports
  if (route === "/api/reports" && method === "GET") {
    const deny = requirePermGas(session, ["admin_reports"]);
    if (deny) return deny;
    const todayDate = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");
    const orders = readRows(SHEET_NAMES.ORDERS).map(hydrateOrderRow);
    const paidOrders = orders.filter(function (o) { return o.payment_status === "paid"; });
    const todayOrders = paidOrders.filter(function (o) {
      return String(o.paid_at || o.created_at).slice(0, 10) === todayDate;
    });

    function sumByMethod(list, m) {
      return list.filter(function (o) { return o.payment_method === m; })
        .reduce(function (s, o) { return s + Number(o.total || 0); }, 0);
    }

    const dailyMap = {};
    for (let d = 6; d >= 0; d--) {
      const dt = new Date(Date.now() - d * 86400000);
      const key = Utilities.formatDate(dt, "Asia/Bangkok", "yyyy-MM-dd");
      dailyMap[key] = { day: key, orders: 0, revenue: 0, promptpay: 0 };
    }
    paidOrders.forEach(function (o) {
      const day = String(o.paid_at || o.created_at).slice(0, 10);
      if (dailyMap[day]) {
        dailyMap[day].orders += 1;
        dailyMap[day].revenue += Number(o.total || 0);
        if (o.payment_method === "promptpay") dailyMap[day].promptpay += Number(o.total || 0);
      }
    });

    const itemMap = {};
    paidOrders.forEach(function (o) {
      (o.items || []).forEach(function (it) {
        if (!itemMap[it.item_name]) {
          itemMap[it.item_name] = { item_name: it.item_name, station: it.station, total_qty: 0, total_sales: 0 };
        }
        itemMap[it.item_name].total_qty += Number(it.quantity || 1);
        itemMap[it.item_name].total_sales += Number(it.item_total || 0);
      });
    });
    const topItems = Object.keys(itemMap).map(function (k) { return itemMap[k]; })
      .sort(function (a, b) { return b.total_qty - a.total_qty; }).slice(0, 6);

    const lowStock = readRows(SHEET_NAMES.INVENTORY)
      .filter(function (r) { return Number(r.stock_qty) <= Number(r.min_stock_qty); })
      .map(function (r) {
        return {
          id: Number(r.id), name: String(r.name), unit: String(r.unit),
          stock_qty: Number(r.stock_qty), min_stock_qty: Number(r.min_stock_qty),
          cost_per_unit: Number(r.cost_per_unit), category: String(r.category), updated_at: String(r.updated_at || "")
        };
      });

    const recentPayments = [];
    orders.forEach(function (o) {
      (o.__payments || []).forEach(function (p) {
        recentPayments.push(Object.assign({}, p, { order_no: o.order_no, table_code: o.table_code }));
      });
    });
    recentPayments.sort(function (a, b) { return Number(b.id || 0) - Number(a.id || 0); });

    const members = readRows(SHEET_NAMES.MEMBERS);
    const totalPts = members.reduce(function (s, m) { return s + Number(m.points || 0); }, 0);

    return {
      todayDate: todayDate,
      today: {
        order_count: todayOrders.length,
        revenue: todayOrders.reduce(function (s, o) { return s + Number(o.total || 0); }, 0),
        promptpay_total: sumByMethod(todayOrders, "promptpay"),
        cash_total: sumByMethod(todayOrders, "cash"),
        card_total: sumByMethod(todayOrders, "card"),
      },
      allTime: {
        order_count: paidOrders.length,
        revenue: paidOrders.reduce(function (s, o) { return s + Number(o.total || 0); }, 0),
        promptpay_total: sumByMethod(paidOrders, "promptpay"),
        cash_total: sumByMethod(paidOrders, "cash"),
      },
      members: {
        member_count: members.length,
        total_active_points: totalPts,
      },
      dailySeries: Object.keys(dailyMap).map(function (k) { return dailyMap[k]; }),
      topItems: topItems,
      lowStock: lowStock,
      recentPayments: recentPayments.slice(0, 15),
      pendingVerificationCount: orders.filter(function (o) { return o.payment_status === "pending_verification"; }).length,
    };
  }

  // 14. Full JSON Backup from Google Sheets
  if (route === "/api/admin/backup" && method === "GET") {
    const deny = requirePermGas(session, ["admin_settings"]);
    if (deny) return deny;
    return {
      exportedAt: bkkNow(),
      source: "google-sheets",
      settings: settings,
      categories: readRows(SHEET_NAMES.CATEGORIES),
      menu: readRows(SHEET_NAMES.MENU),
      tables: readRows(SHEET_NAMES.TABLES),
      members: readRows(SHEET_NAMES.MEMBERS),
      inventory: readRows(SHEET_NAMES.INVENTORY),
      orders: readRows(SHEET_NAMES.ORDERS).map(hydrateOrderRow),
    };
  }

  // 15. Delete / Clear Sales (single, today, all)
  if (route === "/api/admin/clear-sales" && method === "POST") {
    const deny = requirePermGas(session, ["admin_settings", "admin_reports"]);
    if (deny) return deny;
    const mode = String(body.mode || "single");
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAMES.ORDERS);
    if (mode === "single" && body.orderId) {
      const ord = readRows(SHEET_NAMES.ORDERS).filter(function (r) {
        return Number(r.id) === Number(body.orderId);
      })[0];
      deleteRowById(SHEET_NAMES.ORDERS, Number(body.orderId));
      if (ord && ord.table_code) syncTableOccupancy(ord.table_code);
      return { ok: true, message: "ลบบิลและยอดขายรายการนี้แล้ว" };
    }
    if (mode === "today") {
      const today = Utilities.formatDate(new Date(), "Asia/Bangkok", "yyyy-MM-dd");
      const values = sheet.getDataRange().getValues();
      let deleted = 0;
      for (let i = values.length - 1; i >= 1; i--) {
        const paidAt = String(values[i][25] || "");
        const createdAt = String(values[i][24] || "");
        const day = (paidAt || createdAt).slice(0, 10);
        if (day === today) {
          sheet.deleteRow(i + 1);
          deleted++;
        }
      }
      const tables = readRows(SHEET_NAMES.TABLES);
      tables.forEach(function (t) { syncTableOccupancy(t.code); });
      return { ok: true, deletedCount: deleted, message: "ล้างยอดขายวันนี้ (" + deleted + " บิล) เรียบร้อยแล้ว" };
    }
    if (mode === "all") {
      if (sheet.getLastRow() > 1) {
        sheet.deleteRows(2, sheet.getLastRow() - 1);
      }
      const tables = readRows(SHEET_NAMES.TABLES);
      tables.forEach(function (t) {
        writeRowById(SHEET_NAMES.TABLES, t.id, function (row) {
          row.status = "available";
          return row;
        });
      });
      return { ok: true, message: "ล้างยอดขายและประวัติบิลทั้งหมดเรียบร้อยแล้ว" };
    }
    return { __status: 400, error: "รูปแบบคำสั่งล้างยอดไม่ถูกต้อง" };
  }

  return { __status: 404, error: "ไม่พบ API route: " + route };
}
