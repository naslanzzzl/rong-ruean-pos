import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPin } from "./auth";
import { normalizePermissions } from "./permissions";
import { computePointExpiry, isPointExpired } from "./points";
import type {
  Category,
  DiningTable,
  Ingredient,
  Member,
  MemberTier,
  MenuItem,
  OptionGroup,
  Order,
  OrderItem,
  OrderSplit,
  PaymentRecord,
  PointTransaction,
  ShopSettings,
  StaffRole,
  StaffUser,
} from "./types";

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "cafe-pos.db");

declare global {
  // eslint-disable-next-line no-var
  var __cafePosDb: DatabaseSync | undefined;
  // eslint-disable-next-line no-var
  var __cafePosSchemaVersion: number | undefined;
}

const CURRENT_SCHEMA_VERSION = 4;

function toPlain<T>(row: unknown): T {
  return JSON.parse(JSON.stringify(row)) as T;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function getDb(): DatabaseSync {
  if (!global.__cafePosDb) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA foreign_keys = ON;");
    initSchema(db);
    runMigrations(db);
    seedIfEmpty(db);
    global.__cafePosDb = db;
    global.__cafePosSchemaVersion = CURRENT_SCHEMA_VERSION;
  } else if (global.__cafePosSchemaVersion !== CURRENT_SCHEMA_VERSION) {
    initSchema(global.__cafePosDb);
    runMigrations(global.__cafePosDb);
    seedIfEmpty(global.__cafePosDb);
    global.__cafePosSchemaVersion = CURRENT_SCHEMA_VERSION;
  }
  return global.__cafePosDb;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      shop_name TEXT NOT NULL DEFAULT 'โรงเรือน',
      shop_subtitle TEXT NOT NULL DEFAULT 'Specialty Coffee & Thai Craft Bistro',
      shop_description TEXT NOT NULL DEFAULT 'คาเฟ่และร้านอาหารโฮมเมด บรรยากาศอบอุ่น คัดสรรเมล็ดกาแฟคั่วสดและวัตถุดิบคุณภาพทุกวัน',
      logo_url TEXT NOT NULL DEFAULT '',
      opening_hours TEXT NOT NULL DEFAULT 'เปิดบริการทุกวัน 08:30 – 21:00 น.',
      social_contact TEXT NOT NULL DEFAULT 'LINE: @rongruean • Free Wi-Fi: RongRuean_Guest',
      receipt_footer TEXT NOT NULL DEFAULT 'ขอบคุณที่แวะมาอุดหนุน โรงเรือน โอกาสหน้าเชิญใหม่นะครับ',
      address TEXT NOT NULL DEFAULT '128 ถนนสุขุมวิท แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพฯ 10110',
      phone TEXT NOT NULL DEFAULT '02-123-4567',
      tax_id TEXT NOT NULL DEFAULT '0105567012345',
      vat_rate REAL NOT NULL DEFAULT 7,
      service_charge_rate REAL NOT NULL DEFAULT 0,
      promptpay_type TEXT NOT NULL DEFAULT 'phone',
      promptpay_id TEXT NOT NULL DEFAULT '0812345678',
      promptpay_name TEXT NOT NULL DEFAULT 'ร้านโรงเรือน (Rong Ruean)',
      slip_provider TEXT NOT NULL DEFAULT 'mock',
      slipok_branch_id TEXT NOT NULL DEFAULT '',
      slipok_api_key TEXT NOT NULL DEFAULT '',
      easyslip_api_key TEXT NOT NULL DEFAULT '',
      auto_approve_verified_slip INTEGER NOT NULL DEFAULT 1,
      baht_per_point REAL NOT NULL DEFAULT 25,
      point_value_baht REAL NOT NULL DEFAULT 1,
      printer_mode TEXT NOT NULL DEFAULT 'webusb',
      printer_paper_width INTEGER NOT NULL DEFAULT 80,
      printer_ip TEXT NOT NULL DEFAULT '192.168.1.200',
      printer_port INTEGER NOT NULL DEFAULT 9100,
      printer_auto_cut INTEGER NOT NULL DEFAULT 1,
      printer_cash_drawer INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      tier TEXT NOT NULL DEFAULT 'Member',
      points INTEGER NOT NULL DEFAULT 0,
      total_spent REAL NOT NULL DEFAULT 0,
      visit_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
      last_visit_at TEXT
    );

    CREATE TABLE IF NOT EXISTS point_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
      type TEXT NOT NULL DEFAULT 'earn',
      points INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      station TEXT NOT NULL DEFAULT 'bar',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL,
      station TEXT NOT NULL DEFAULT 'bar',
      image_url TEXT NOT NULL DEFAULT '/images/menu/iced-latte.jpg',
      option_groups TEXT NOT NULL DEFAULT '[]',
      is_available INTEGER NOT NULL DEFAULT 1,
      is_featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
    );

    CREATE TABLE IF NOT EXISTS ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      unit TEXT NOT NULL,
      stock_qty REAL NOT NULL DEFAULT 0,
      min_stock_qty REAL NOT NULL DEFAULT 10,
      cost_per_unit REAL NOT NULL DEFAULT 0,
      category TEXT NOT NULL DEFAULT 'ทั่วไป',
      updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
    );

    CREATE TABLE IF NOT EXISTS menu_ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      menu_item_id INTEGER NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
      ingredient_id INTEGER NOT NULL REFERENCES ingredients(id) ON DELETE CASCADE,
      qty_used REAL NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS dining_tables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      zone TEXT NOT NULL DEFAULT 'ในร้าน',
      capacity INTEGER NOT NULL DEFAULT 4,
      status TEXT NOT NULL DEFAULT 'available',
      qr_token TEXT NOT NULL,
      allow_promptpay INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_no TEXT NOT NULL UNIQUE,
      order_type TEXT NOT NULL DEFAULT 'dine_in',
      table_id INTEGER REFERENCES dining_tables(id) ON DELETE SET NULL,
      member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
      customer_name TEXT NOT NULL DEFAULT 'ลูกค้าหน้าร้าน',
      status TEXT NOT NULL DEFAULT 'pending',
      payment_status TEXT NOT NULL DEFAULT 'unpaid',
      payment_method TEXT,
      subtotal REAL NOT NULL DEFAULT 0,
      discount REAL NOT NULL DEFAULT 0,
      points_redeemed INTEGER NOT NULL DEFAULT 0,
      points_discount REAL NOT NULL DEFAULT 0,
      points_earned INTEGER NOT NULL DEFAULT 0,
      service_charge REAL NOT NULL DEFAULT 0,
      vat REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      station TEXT NOT NULL DEFAULT 'bar',
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      options_json TEXT NOT NULL DEFAULT '[]',
      options_summary TEXT NOT NULL DEFAULT '',
      item_total REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      note TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS order_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      split_no INTEGER NOT NULL,
      label TEXT NOT NULL,
      split_mode TEXT NOT NULL DEFAULT 'equal',
      items_json TEXT NOT NULL DEFAULT '[]',
      amount REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'unpaid',
      payment_method TEXT,
      slip_image_path TEXT,
      slip_ref TEXT,
      paid_at TEXT
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      split_id INTEGER REFERENCES order_splits(id) ON DELETE SET NULL,
      method TEXT NOT NULL,
      amount REAL NOT NULL,
      cash_received REAL,
      change_amount REAL,
      promptpay_payload TEXT,
      slip_image_path TEXT,
      slip_ref TEXT,
      slip_provider TEXT,
      verification_status TEXT NOT NULL DEFAULT 'pending',
      verification_message TEXT,
      verification_raw_json TEXT,
      verified_sender TEXT,
      verified_bank TEXT,
      verified_receiver TEXT,
      verified_amount REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
      verified_at TEXT
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'cashier',
      pin_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
      last_login_at TEXT
    );
  `);
}

function runMigrations(db: DatabaseSync) {
  // Staff custom permissions column
  ensureColumn(db, "staff_users", "permissions_json", "TEXT NOT NULL DEFAULT ''");
  // Settings new columns
  ensureColumn(db, "settings", "baht_per_point", "REAL NOT NULL DEFAULT 25");
  ensureColumn(db, "settings", "point_value_baht", "REAL NOT NULL DEFAULT 1");
  ensureColumn(db, "settings", "printer_mode", "TEXT NOT NULL DEFAULT 'webusb'");
  ensureColumn(db, "settings", "printer_paper_width", "INTEGER NOT NULL DEFAULT 80");
  ensureColumn(db, "settings", "printer_ip", "TEXT NOT NULL DEFAULT '192.168.1.200'");
  ensureColumn(db, "settings", "printer_port", "INTEGER NOT NULL DEFAULT 9100");
  ensureColumn(db, "settings", "printer_auto_cut", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "settings", "printer_cash_drawer", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(
    db,
    "settings",
    "shop_description",
    "TEXT NOT NULL DEFAULT 'คาเฟ่และร้านอาหารโฮมเมด บรรยากาศอบอุ่น คัดสรรเมล็ดกาแฟคั่วสดและวัตถุดิบคุณภาพทุกวัน'"
  );
  ensureColumn(db, "settings", "logo_url", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(
    db,
    "settings",
    "opening_hours",
    "TEXT NOT NULL DEFAULT 'เปิดบริการทุกวัน 08:30 – 21:00 น.'"
  );
  ensureColumn(
    db,
    "settings",
    "social_contact",
    "TEXT NOT NULL DEFAULT 'LINE: @rongruean • Free Wi-Fi: RongRuean_Guest'"
  );
  ensureColumn(
    db,
    "settings",
    "receipt_footer",
    "TEXT NOT NULL DEFAULT 'ขอบคุณที่แวะมาอุดหนุน โรงเรือน โอกาสหน้าเชิญใหม่นะครับ'"
  );
  ensureColumn(
    db,
    "settings",
    "table_zones",
    `TEXT NOT NULL DEFAULT '["ในร้าน","ระเบียงสวน","เคาน์เตอร์บาร์","ห้องส่วนตัว"]'`
  );
  ensureColumn(db, "settings", "online_order_enabled", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "settings", "online_require_prepay", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "settings", "telegram_bot_token", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "settings", "telegram_chat_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "settings", "line_channel_access_token", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "settings", "line_target_id", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "settings", "notify_on_order", "INTEGER NOT NULL DEFAULT 1");

  // Dining tables new columns
  ensureColumn(db, "dining_tables", "allow_promptpay", "INTEGER NOT NULL DEFAULT 0");

  // Orders new columns
  ensureColumn(db, "orders", "member_id", "INTEGER REFERENCES members(id) ON DELETE SET NULL");
  ensureColumn(db, "orders", "points_redeemed", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "orders", "points_discount", "REAL NOT NULL DEFAULT 0");
  ensureColumn(db, "orders", "points_earned", "INTEGER NOT NULL DEFAULT 0");

  // Payments new columns
  ensureColumn(db, "payments", "split_id", "INTEGER REFERENCES order_splits(id) ON DELETE SET NULL");

  // Rename shop to โรงเรือน if still using previous default
  db.prepare(`
    UPDATE settings
    SET
      shop_name = CASE WHEN shop_name = 'บ้านกาแฟ & บิสโทร' THEN 'โรงเรือน' ELSE shop_name END,
      promptpay_name = CASE WHEN promptpay_name = 'บจก. บ้านกาแฟ แอนด์ บิสโทร' THEN 'ร้านโรงเรือน (Rong Ruean)' ELSE promptpay_name END
    WHERE id = 1
  `).run();
}

function seedIfEmpty(db: DatabaseSync) {
  const existingSettings = db.prepare("SELECT id FROM settings WHERE id = 1").get();
  if (!existingSettings) {
    db.prepare(`
      INSERT INTO settings (
        id, shop_name, shop_subtitle, address, phone, tax_id,
        vat_rate, service_charge_rate, promptpay_type, promptpay_id, promptpay_name,
        slip_provider, auto_approve_verified_slip,
        baht_per_point, point_value_baht, printer_mode, printer_paper_width, printer_ip, printer_port
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 25, 1, 'webusb', 80, '192.168.1.200', 9100)
    `).run(
      "โรงเรือน",
      "Specialty Coffee & Thai Craft Bistro",
      "128 ถนนสุขุมวิท แขวงคลองตันเหนือ เขตวัฒนา กรุงเทพฯ 10110",
      "02-123-4567",
      "0105567012345",
      7,
      0,
      "phone",
      "0812345678",
      "ร้านโรงเรือน (Rong Ruean)",
      "mock",
      1
    );
  }

  // Seed default staff PIN accounts if empty
  const staffCount = (
    db.prepare("SELECT COUNT(*) as c FROM staff_users").get() as { c: number }
  ).c;
  if (staffCount === 0) {
    const now = toBkkTimestamp();
    const insertStaff = db.prepare(`
      INSERT INTO staff_users (name, role, pin_hash, is_active, created_at)
      VALUES (?, ?, ?, 1, ?)
    `);
    insertStaff.run("เจ้าของร้าน (Admin)", "admin", hashPin("9999"), now);
    insertStaff.run("แคชเชียร์หน้าร้าน", "cashier", hashPin("1111"), now);
    insertStaff.run("ทีมครัว & บาร์น้ำ", "kitchen", hashPin("2222"), now);
  }

  // Seed sample loyalty members if empty
  const memberCount = (
    db.prepare("SELECT COUNT(*) as c FROM members").get() as { c: number }
  ).c;
  if (memberCount === 0) {
    const now = toBkkTimestamp();
    const insertMember = db.prepare(`
      INSERT INTO members (phone, name, tier, points, total_spent, visit_count, created_at, last_visit_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const m1 = Number(
      insertMember.run("0891234567", "คุณพิมพ์ชนก ศรีสุข", "VIP", 240, 6850, 18, now, now)
        .lastInsertRowid
    );
    const m2 = Number(
      insertMember.run("0819876543", "คุณธนกร วัฒนากูล", "Gold", 95, 2940, 9, now, now)
        .lastInsertRowid
    );
    const m3 = Number(
      insertMember.run("0865554321", "คุณณัฐธิดา รุ่งเรือง", "Member", 38, 950, 4, now, now)
        .lastInsertRowid
    );

    const insertPt = db.prepare(`
      INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
      VALUES (?, NULL, ?, ?, ?, ?)
    `);
    insertPt.run(m1, "earn", 240, "คะแนนสะสมเริ่มต้นสมาชิก VIP โรงเรือน", now);
    insertPt.run(m2, "earn", 95, "คะแนนสะสมเริ่มต้นสมาชิก Gold โรงเรือน", now);
    insertPt.run(m3, "earn", 38, "คะแนนสะสมสมาชิกใหม่ โรงเรือน", now);
  }

  const catCount = (db.prepare("SELECT COUNT(*) as c FROM categories").get() as { c: number }).c;
  if (catCount > 0) return;

  const insertCat = db.prepare(
    "INSERT INTO categories (name, name_en, station, sort_order) VALUES (?, ?, ?, ?)"
  );
  const cCoffee = Number(insertCat.run("กาแฟพิเศษ", "Specialty Coffee", "bar", 1).lastInsertRowid);
  const cTea = Number(insertCat.run("ชา & นมสด", "Tea & Milk", "bar", 2).lastInsertRowid);
  const cFood = Number(insertCat.run("อาหารจานหลัก", "Main Dishes", "kitchen", 3).lastInsertRowid);
  const cBakery = Number(insertCat.run("เบเกอรี่ & ขนม", "Bakery & Sweets", "bar", 4).lastInsertRowid);

  const drinkOptions: OptionGroup[] = [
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
      name: "เลือกนม / ท็อปปิ้ง",
      multi: true,
      choices: [
        { label: "เปลี่ยนเป็นนมโอ๊ต", priceDelta: 20 },
        { label: "เพิ่มช็อตเอสเพรสโซ่", priceDelta: 25 },
        { label: "บุกบราวน์ชูการ์", priceDelta: 15 },
      ],
    },
  ];

  const nonMilkDrinkOptions: OptionGroup[] = [
    {
      id: "sweetness",
      name: "ระดับความหวาน",
      required: true,
      choices: [
        { label: "หวานปกติ", priceDelta: 0 },
        { label: "หวานน้อย", priceDelta: 0 },
        { label: "ไม่เพิ่มน้ำเชื่อม", priceDelta: 0 },
      ],
    },
    {
      id: "addon",
      name: "เพิ่มพิเศษ",
      multi: true,
      choices: [
        { label: "เพิ่มช็อตกาแฟ", priceDelta: 25 },
        { label: "เนื้อส้มยูซุเพิ่ม", priceDelta: 20 },
      ],
    },
  ];

  const thaiFoodOptions: OptionGroup[] = [
    {
      id: "spice",
      name: "ระดับความเผ็ด",
      required: true,
      choices: [
        { label: "เผ็ดปกติ", priceDelta: 0 },
        { label: "เผ็ดน้อย", priceDelta: 0 },
        { label: "เผ็ดมาก", priceDelta: 0 },
        { label: "ไม่เผ็ด", priceDelta: 0 },
      ],
    },
    {
      id: "egg",
      name: "เพิ่มไข่ / ท็อปปิ้ง",
      multi: true,
      choices: [
        { label: "ไข่ดาวกรอบ", priceDelta: 15 },
        { label: "ไข่ออนเซ็น", priceDelta: 20 },
        { label: "เพิ่มข้าวหอมมะลิ", priceDelta: 20 },
      ],
    },
  ];

  const westernFoodOptions: OptionGroup[] = [
    {
      id: "addon",
      name: "เพิ่มพิเศษ",
      multi: true,
      choices: [
        { label: "เพิ่มพาเมซานชีส", priceDelta: 25 },
        { label: "เพิ่มเห็ดทรัฟเฟิล", priceDelta: 45 },
        { label: "ขนมปังซาวโดว์ย่าง", priceDelta: 35 },
      ],
    },
  ];

  const bakeryOptions: OptionGroup[] = [
    {
      id: "warm",
      name: "การเสิร์ฟ",
      required: true,
      choices: [
        { label: "อุ่นร้อนพร้อมเสิร์ฟ", priceDelta: 0 },
        { label: "เสิร์ฟอุณหภูมิปกติ", priceDelta: 0 },
      ],
    },
  ];

  const insertMenu = db.prepare(`
    INSERT INTO menu_items (
      category_id, name, name_en, description, price, station, image_url, option_groups, is_available, is_featured
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const mLatte = Number(
    insertMenu.run(
      cCoffee,
      "ไอซ์ ลาเต้ เฮาส์เบลนด์",
      "Iced House Blend Latte",
      "กาแฟคั่วกลางหอมกลิ่นถั่วและคาราเมล ผสมนมสดเนื้อเนียน",
      95,
      "bar",
      "/images/menu/iced-latte.jpg",
      JSON.stringify(drinkOptions),
      1
    ).lastInsertRowid
  );
  const mYuzu = Number(
    insertMenu.run(
      cCoffee,
      "ยูซุ ออเรนจ์ เอสเพรสโซ่",
      "Yuzu Orange Espresso",
      "เอสเพรสโซ่ช็อตเข้มข้น ราดบนน้ำส้มยูซุคั้นสดและโรสแมรี่",
      115,
      "bar",
      "/images/menu/yuzu-espresso.jpg",
      JSON.stringify(nonMilkDrinkOptions),
      1
    ).lastInsertRowid
  );
  const mMatcha = Number(
    insertMenu.run(
      cTea,
      "อูจิ มัทฉะ ลาเต้",
      "Ceremonial Uji Matcha Latte",
      "ผงมัทฉะเกรดพิธีการจากเกียวโต ตีสดทุกแก้ว หอมเข้มกลมกล่อม",
      120,
      "bar",
      "/images/menu/matcha-latte.jpg",
      JSON.stringify(drinkOptions),
      1
    ).lastInsertRowid
  );
  const mThaiTea = Number(
    insertMenu.run(
      cTea,
      "ชาไทยโบราณครีมนมสด",
      "Signature Thai Iced Tea",
      "ใบชาไทยคั่วเข้มชงสด สูตรหวานละมุน ท็อปครีมนมข้นจืด",
      85,
      "bar",
      "/images/menu/thai-tea.jpg",
      JSON.stringify(drinkOptions),
      0
    ).lastInsertRowid
  );
  const mKrapow = Number(
    insertMenu.run(
      cFood,
      "ข้าวกะเพราหมูสับไข่ดาวกรอบ",
      "Basil Minced Pork with Crispy Egg",
      "ผัดกะเพราพริกแห้งหอมกลิ่นกระทะ เสิร์ฟพร้อมข้าวหอมมะลิและไข่ดาวกรอบ",
      145,
      "kitchen",
      "/images/menu/pad-krapow.jpg",
      JSON.stringify(thaiFoodOptions),
      1
    ).lastInsertRowid
  );
  const mSalmon = Number(
    insertMenu.run(
      cFood,
      "ข้าวหน้าแซลมอนย่างเทอริยากิ",
      "Seared Salmon Teriyaki Don",
      "แซลมอนนอร์เวย์ย่างหนังกรอบ ราดซอสเทอริยากิโฮมเมด เสิร์ฟพร้อมไข่ออนเซ็น",
      245,
      "kitchen",
      "/images/menu/salmon-rice.jpg",
      JSON.stringify(westernFoodOptions),
      1
    ).lastInsertRowid
  );
  const mTruffle = Number(
    insertMenu.run(
      cFood,
      "พาสต้าครีมเห็ดทรัฟเฟิล",
      "Creamy Truffle Mushroom Pasta",
      "เส้นเฟตตูชินี่คลุกครีมเห็ดหอมและทรัฟเฟิลดำ ท็อปพาเมซานชีส",
      235,
      "kitchen",
      "/images/menu/truffle-pasta.jpg",
      JSON.stringify(westernFoodOptions),
      0
    ).lastInsertRowid
  );
  const mTomYum = Number(
    insertMenu.run(
      cFood,
      "ต้มยำกุ้งแม่น้ำน้ำข้น",
      "Creamy Tom Yum River Prawns",
      "ต้มยำกุ้งแม่น้ำตัวโต หอมสมุนไพรสดและมันกุ้ง รสชาติจัดจ้านถึงเครื่อง",
      265,
      "kitchen",
      "/images/menu/tom-yum-shrimp.jpg",
      JSON.stringify(thaiFoodOptions),
      0
    ).lastInsertRowid
  );
  const mCroissant = Number(
    insertMenu.run(
      cBakery,
      "ครัวซองต์เนยสดฝรั่งเศส",
      "French Butter Croissant",
      "อบสดใหม่ทุกเช้า กรอบนอกนุ่มใน หอมเนย AOP แท้",
      95,
      "bar",
      "/images/menu/croissant.jpg",
      JSON.stringify(bakeryOptions),
      0
    ).lastInsertRowid
  );
  insertMenu.run(
    cBakery,
    "บาสก์ เบิร์น ชีสเค้ก เบอร์รี่สด",
    "Burnt Basque Cheesecake",
    "ชีสเค้กหน้าไหม้เนื้อครีมมี่ละลายในปาก เสิร์ฟพร้อมสตรอว์เบอร์รี่และบลูเบอร์รี่",
    155,
    "bar",
    "/images/menu/basque-cheesecake.jpg",
    JSON.stringify([]),
    1
  );

  const insertIng = db.prepare(`
    INSERT INTO ingredients (name, unit, stock_qty, min_stock_qty, cost_per_unit, category)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const iCoffee = Number(insertIng.run("เมล็ดกาแฟเฮาส์เบลนด์", "กรัม", 2400, 500, 0.85, "บาร์กาแฟ").lastInsertRowid);
  const iMilk = Number(insertIng.run("นมสดพาสเจอร์ไรส์", "มล.", 8500, 2000, 0.06, "บาร์กาแฟ").lastInsertRowid);
  const iMatcha = Number(insertIng.run("ผงมัทฉะอูจิเกรดพิธีการ", "กรัม", 180, 100, 4.5, "บาร์กาแฟ").lastInsertRowid);
  const iThaiTea = Number(insertIng.run("ใบชาไทยคั่วเข้ม", "กรัม", 950, 300, 0.35, "บาร์กาแฟ").lastInsertRowid);
  const iYuzu = Number(insertIng.run("ไซรัปส้มยูซุแท้", "มล.", 420, 500, 0.45, "บาร์กาแฟ").lastInsertRowid);
  const iPork = Number(insertIng.run("เนื้อหมูสับเบทาโกร", "กรัม", 3200, 1000, 0.22, "วัตถุดิบครัว").lastInsertRowid);
  const iSalmon = Number(insertIng.run("เนื้อปลาแซลมอนนอร์เวย์", "ชิ้น", 14, 6, 85, "วัตถุดิบครัว").lastInsertRowid);
  const iPasta = Number(insertIng.run("เส้นเฟตตูชินี่ & ซอสทรัฟเฟิล", "ชุด", 18, 8, 52, "วัตถุดิบครัว").lastInsertRowid);
  const iPrawn = Number(insertIng.run("กุ้งแม่น้ำสด", "ตัว", 12, 15, 38, "วัตถุดิบครัว").lastInsertRowid);
  const iCroissant = Number(insertIng.run("แป้งครัวซองต์แช่แข็ง AOP", "ชิ้น", 22, 10, 32, "เบเกอรี่").lastInsertRowid);

  const insertRecipe = db.prepare(
    "INSERT INTO menu_ingredients (menu_item_id, ingredient_id, qty_used) VALUES (?, ?, ?)"
  );
  insertRecipe.run(mLatte, iCoffee, 18);
  insertRecipe.run(mLatte, iMilk, 150);
  insertRecipe.run(mYuzu, iCoffee, 18);
  insertRecipe.run(mYuzu, iYuzu, 45);
  insertRecipe.run(mMatcha, iMatcha, 6);
  insertRecipe.run(mMatcha, iMilk, 160);
  insertRecipe.run(mThaiTea, iThaiTea, 15);
  insertRecipe.run(mThaiTea, iMilk, 120);
  insertRecipe.run(mKrapow, iPork, 140);
  insertRecipe.run(mSalmon, iSalmon, 1);
  insertRecipe.run(mTruffle, iPasta, 1);
  insertRecipe.run(mTomYum, iPrawn, 3);
  insertRecipe.run(mCroissant, iCroissant, 1);

  const insertTable = db.prepare(
    "INSERT INTO dining_tables (code, name, zone, capacity, status, qr_token) VALUES (?, ?, ?, ?, ?, ?)"
  );
  insertTable.run("T01", "โต๊ะ 1", "ในร้าน", 2, "available", "tbl-t01-cafe");
  insertTable.run("T02", "โต๊ะ 2", "ในร้าน", 4, "available", "tbl-t02-cafe");
  insertTable.run("T03", "โต๊ะ 3", "ในร้าน", 4, "available", "tbl-t03-cafe");
  insertTable.run("T04", "โต๊ะ 4", "ในร้าน", 6, "available", "tbl-t04-cafe");
  insertTable.run("T05", "โต๊ะสวน 5", "ระเบียงสวน", 4, "available", "tbl-t05-cafe");
  insertTable.run("T06", "โต๊ะสวน 6", "ระเบียงสวน", 4, "available", "tbl-t06-cafe");
  insertTable.run("B01", "บาร์กาแฟ 1", "เคาน์เตอร์บาร์", 1, "available", "tbl-b01-cafe");
  insertTable.run("B02", "บาร์กาแฟ 2", "เคาน์เตอร์บาร์", 1, "available", "tbl-b02-cafe");
}

export function toBkkTimestamp(dayOffset = 0, minuteOffset = 0): string {
  const now = new Date();
  const bkkMs =
    now.getTime() + 7 * 60 * 60 * 1000 + dayOffset * 86400000 + minuteOffset * 60000;
  const d = new Date(bkkMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function computeMemberTier(totalSpent: number): MemberTier {
  if (totalSpent >= 5000) return "VIP";
  if (totalSpent >= 2000) return "Gold";
  return "Member";
}

export const DEFAULT_TABLE_ZONES = [
  "ในร้าน",
  "ระเบียงสวน",
  "เคาน์เตอร์บาร์",
  "ห้องส่วนตัว",
];

export function getSettings(): ShopSettings {
  const db = getDb();
  const row = db.prepare("SELECT * FROM settings WHERE id = 1").get();
  const plain = toPlain<Record<string, unknown>>(row);
  let zones = DEFAULT_TABLE_ZONES;
  try {
    const parsed = JSON.parse(String(plain.table_zones || "[]"));
    if (Array.isArray(parsed) && parsed.length > 0) {
      zones = parsed.map((z) => String(z).trim()).filter(Boolean);
    }
  } catch {
    zones = DEFAULT_TABLE_ZONES;
  }
  return {
    ...(plain as unknown as ShopSettings),
    table_zones: zones,
  };
}

export function getTableZones(): string[] {
  const db = getDb();
  const settings = getSettings();
  const base = Array.isArray(settings.table_zones) ? [...settings.table_zones] : [...DEFAULT_TABLE_ZONES];
  const rows = db.prepare("SELECT DISTINCT zone FROM dining_tables ORDER BY id ASC").all() as Array<{ zone: string }>;
  for (const r of rows) {
    const z = String(r.zone || "").trim();
    if (z && !base.includes(z)) base.push(z);
  }
  return base;
}

export function saveTableZones(zones: string[]): string[] {
  const db = getDb();
  const cleaned = Array.from(new Set(zones.map((z) => String(z).trim()).filter(Boolean)));
  const finalZones = cleaned.length > 0 ? cleaned : ["ในร้าน"];
  db.prepare("UPDATE settings SET table_zones = ? WHERE id = 1").run(JSON.stringify(finalZones));
  return finalZones;
}

export function getMembers(searchQuery?: string): Member[] {
  const db = getDb();
  if (searchQuery && searchQuery.trim()) {
    const q = `%${searchQuery.trim()}%`;
    const rows = db
      .prepare(
        "SELECT * FROM members WHERE phone LIKE ? OR name LIKE ? ORDER BY points DESC, id DESC LIMIT 50"
      )
      .all(q, q);
    return toPlain<Member[]>(rows);
  }
  const rows = db
    .prepare("SELECT * FROM members ORDER BY total_spent DESC, id DESC LIMIT 100")
    .all();
  return toPlain<Member[]>(rows);
}

export function getMemberByPhone(rawPhone: string): Member | null {
  const digits = rawPhone.replace(/[^0-9]/g, "");
  if (!digits) return null;
  const db = getDb();
  const row = db.prepare("SELECT * FROM members WHERE phone = ?").get(digits);
  return row ? toPlain<Member>(row) : null;
}

export function getPointTransactions(memberId?: number): PointTransaction[] {
  const db = getDb();
  const sql = `
    SELECT pt.*, m.name as member_name, m.phone as member_phone, o.order_no
    FROM point_transactions pt
    JOIN members m ON m.id = pt.member_id
    LEFT JOIN orders o ON o.id = pt.order_id
    ${memberId ? "WHERE pt.member_id = ?" : ""}
    ORDER BY pt.id DESC
    LIMIT 50
  `;
  const rows = memberId ? db.prepare(sql).all(memberId) : db.prepare(sql).all();
  return toPlain<PointTransaction[]>(rows).map((tx) => ({
    ...tx,
    expires_at: tx.points > 0 ? computePointExpiry(tx.created_at) : null,
    is_expired: tx.points > 0 ? isPointExpired(tx.created_at) : false,
  }));
}

/**
 * Award loyalty points when an order reaches 'paid' status (idempotent: checks points_earned === 0)
 */
export function awardPointsForPaidOrder(orderId: number): number {
  const db = getDb();
  const settings = getSettings();
  const ord = db
    .prepare(
      "SELECT id, order_no, member_id, total, points_earned, payment_status FROM orders WHERE id = ?"
    )
    .get(orderId) as
    | {
        id: number;
        order_no: string;
        member_id: number | null;
        total: number;
        points_earned: number;
        payment_status: string;
      }
    | undefined;

  if (!ord || !ord.member_id || ord.points_earned > 0 || ord.payment_status !== "paid") {
    return ord?.points_earned || 0;
  }

  const bahtPerPoint = Math.max(1, Number(settings.baht_per_point || 25));
  const earned = Math.max(0, Math.floor(ord.total / bahtPerPoint));
  const now = toBkkTimestamp();

  const member = db
    .prepare("SELECT * FROM members WHERE id = ?")
    .get(ord.member_id) as Member | undefined;

  if (!member) return 0;

  const newTotalSpent = Math.round((member.total_spent + ord.total) * 100) / 100;
  const newTier = computeMemberTier(newTotalSpent);

  db.prepare(`
    UPDATE members SET
      points = points + ?,
      total_spent = ?,
      visit_count = visit_count + 1,
      tier = ?,
      last_visit_at = ?
    WHERE id = ?
  `).run(earned, newTotalSpent, newTier, now, member.id);

  db.prepare("UPDATE orders SET points_earned = ? WHERE id = ?").run(earned, ord.id);

  if (earned > 0) {
    db.prepare(`
      INSERT INTO point_transactions (member_id, order_id, type, points, note, created_at)
      VALUES (?, ?, 'earn', ?, ?, ?)
    `).run(
      member.id,
      ord.id,
      earned,
      `รับแต้มจากบิล ${ord.order_no} (ยอด ฿${ord.total.toFixed(2)})`,
      now
    );
  }

  return earned;
}

export function getCategories(): Category[] {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM categories ORDER BY sort_order ASC, id ASC").all();
  return toPlain<Category[]>(rows);
}

export function getMenuItems(includeUnavailable = false): MenuItem[] {
  const db = getDb();
  const sql = `
    SELECT m.*, c.name as category_name
    FROM menu_items m
    LEFT JOIN categories c ON c.id = m.category_id
    ${includeUnavailable ? "" : "WHERE m.is_available = 1"}
    ORDER BY c.sort_order ASC, m.is_featured DESC, m.id ASC
  `;
  const rows = db.prepare(sql).all() as Record<string, unknown>[];
  return rows.map((r) => {
    const plain = toPlain<Record<string, unknown>>(r);
    let parsedOptions: OptionGroup[] = [];
    try {
      parsedOptions = JSON.parse(String(plain.option_groups || "[]"));
    } catch {
      parsedOptions = [];
    }
    return {
      id: Number(plain.id),
      category_id: Number(plain.category_id),
      category_name: String(plain.category_name || ""),
      name: String(plain.name),
      name_en: String(plain.name_en || ""),
      description: String(plain.description || ""),
      price: Number(plain.price),
      station: plain.station === "kitchen" ? "kitchen" : "bar",
      image_url: String(plain.image_url || "/images/menu/iced-latte.jpg"),
      option_groups: parsedOptions,
      is_available: Boolean(plain.is_available),
      is_featured: Boolean(plain.is_featured),
    };
  });
}

export function getIngredients(): Ingredient[] {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM ingredients ORDER BY category ASC, name ASC").all();
  return toPlain<Ingredient[]>(rows);
}

export function getTablesWithSummary(): DiningTable[] {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT
        t.*,
        (
          SELECT COUNT(*)
          FROM orders o
          WHERE o.table_id = t.id AND o.payment_status != 'paid' AND o.status != 'cancelled'
        ) as active_order_count,
        (
          SELECT COALESCE(SUM(o.total), 0)
          FROM orders o
          WHERE o.table_id = t.id AND o.payment_status != 'paid' AND o.status != 'cancelled'
        ) as unpaid_total,
        (
          SELECT o.id
          FROM orders o
          WHERE o.table_id = t.id AND o.payment_status != 'paid' AND o.status != 'cancelled'
          ORDER BY o.id DESC LIMIT 1
        ) as latest_order_id
      FROM dining_tables t
      ORDER BY t.id ASC
    `
    )
    .all();
  return toPlain<Array<DiningTable & { allow_promptpay?: number | boolean }>>(rows).map(
    (r) => ({
      ...r,
      allow_promptpay: Boolean(r.allow_promptpay),
    })
  );
}

export function hydrateOrders(rawOrders: unknown[]): Order[] {
  const db = getDb();
  const plainOrders = toPlain<Record<string, unknown>[]>(rawOrders);
  if (plainOrders.length === 0) return [];

  const getItemsStmt = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC");
  const getSplitsStmt = db.prepare(
    "SELECT * FROM order_splits WHERE order_id = ? ORDER BY split_no ASC, id ASC"
  );
  const getPaymentStmt = db.prepare(
    "SELECT * FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1"
  );
  const getPaidSumStmt = db.prepare(
    "SELECT COALESCE(SUM(amount), 0) as paid_sum FROM payments WHERE order_id = ? AND verification_status IN ('verified', 'manual_approved')"
  );
  const getMemberStmt = db.prepare("SELECT id, name, phone, points FROM members WHERE id = ?");

  return plainOrders.map((o) => {
    const id = Number(o.id);
    const rawItems = toPlain<Record<string, unknown>[]>(getItemsStmt.all(id));
    const items: OrderItem[] = rawItems.map((it) => ({
      id: Number(it.id),
      order_id: Number(it.order_id),
      menu_item_id: it.menu_item_id != null ? Number(it.menu_item_id) : null,
      item_name: String(it.item_name),
      station: it.station === "kitchen" ? "kitchen" : "bar",
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price),
      options: JSON.parse(String(it.options_json || "[]")),
      options_summary: String(it.options_summary || ""),
      item_total: Number(it.item_total),
      status: String(it.status) as OrderItem["status"],
      note: String(it.note || ""),
    }));

    const rawSplits = toPlain<Record<string, unknown>[]>(getSplitsStmt.all(id));
    const splits: OrderSplit[] = rawSplits.map((sp) => ({
      id: Number(sp.id),
      order_id: Number(sp.order_id),
      split_no: Number(sp.split_no),
      label: String(sp.label),
      split_mode: (sp.split_mode || "equal") as OrderSplit["split_mode"],
      items: JSON.parse(String(sp.items_json || "[]")),
      amount: Number(sp.amount),
      status: String(sp.status) as OrderSplit["status"],
      payment_method: sp.payment_method
        ? (String(sp.payment_method) as OrderSplit["payment_method"])
        : null,
      slip_image_path: sp.slip_image_path ? String(sp.slip_image_path) : null,
      slip_ref: sp.slip_ref ? String(sp.slip_ref) : null,
      paid_at: sp.paid_at ? String(sp.paid_at) : null,
    }));

    const payRow = getPaymentStmt.get(id);
    const latest_payment = payRow ? toPlain<PaymentRecord>(payRow) : null;

    const total = Number(o.total);
    const paidSum = Number(
      (getPaidSumStmt.get(id) as { paid_sum: number } | undefined)?.paid_sum || 0
    );
    const paid_amount =
      String(o.payment_status) === "paid"
        ? Math.max(total, paidSum)
        : Math.round(paidSum * 100) / 100;
    const remaining_amount =
      String(o.payment_status) === "paid"
        ? 0
        : Math.max(0, Math.round((total - paid_amount) * 100) / 100);

    const memberId = o.member_id != null ? Number(o.member_id) : null;
    const memberRow = memberId
      ? (getMemberStmt.get(memberId) as
          | { id: number; name: string; phone: string; points: number }
          | undefined)
      : undefined;

    return {
      id,
      order_no: String(o.order_no),
      order_type: (o.order_type === "takeaway" ? "takeaway" : "dine_in") as Order["order_type"],
      table_id: o.table_id != null ? Number(o.table_id) : null,
      table_code: o.table_code ? String(o.table_code) : null,
      table_name: o.table_name ? String(o.table_name) : null,
      customer_name: String(o.customer_name || "ลูกค้าหน้าร้าน"),
      member_id: memberId,
      member_name: memberRow ? String(memberRow.name) : null,
      member_phone: memberRow ? String(memberRow.phone) : null,
      member_points: memberRow ? Number(memberRow.points) : null,
      status: String(o.status) as Order["status"],
      payment_status: String(o.payment_status) as Order["payment_status"],
      payment_method: o.payment_method ? (String(o.payment_method) as Order["payment_method"]) : null,
      subtotal: Number(o.subtotal),
      discount: Number(o.discount),
      points_redeemed: Number(o.points_redeemed || 0),
      points_discount: Number(o.points_discount || 0),
      points_earned: Number(o.points_earned || 0),
      service_charge: Number(o.service_charge),
      vat: Number(o.vat),
      total,
      paid_amount,
      remaining_amount,
      note: String(o.note || ""),
      created_at: String(o.created_at),
      paid_at: o.paid_at ? String(o.paid_at) : null,
      items,
      splits,
      latest_payment,
    };
  });
}

export function getSingleHydratedOrder(orderId: number): Order | null {
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT o.*, t.code as table_code, t.name as table_name
      FROM orders o
      LEFT JOIN dining_tables t ON t.id = o.table_id
      WHERE o.id = ?
    `
    )
    .get(orderId);
  if (!row) return null;
  const [ord] = hydrateOrders([row]);
  return ord;
}

export function generateOrderNumber(): string {
  const now = toBkkTimestamp();
  const dateCompact = now.slice(0, 10).replace(/-/g, "");
  const db = getDb();
  const count = (
    db
      .prepare("SELECT COUNT(*) as c FROM orders WHERE order_no LIKE ?")
      .get(`ORD-${dateCompact}-%`) as { c: number }
  ).c;
  const seq = String(count + 1).padStart(4, "0");
  const rand = Math.floor(10 + Math.random() * 89);
  return `ORD-${dateCompact}-${seq}${rand}`;
}

export function deductIngredientsForOrderItems(
  items: Array<{ menu_item_id?: number | null; quantity: number }>
) {
  const db = getDb();
  const findRecipe = db.prepare(
    "SELECT ingredient_id, qty_used FROM menu_ingredients WHERE menu_item_id = ?"
  );
  const updateStock = db.prepare(
    "UPDATE ingredients SET stock_qty = MAX(0, stock_qty - ?), updated_at = ? WHERE id = ?"
  );
  const now = toBkkTimestamp();
  for (const item of items) {
    if (!item.menu_item_id) continue;
    const recipes = findRecipe.all(item.menu_item_id) as Array<{
      ingredient_id: number;
      qty_used: number;
    }>;
    for (const r of recipes) {
      updateStock.run(r.qty_used * item.quantity, now, r.ingredient_id);
    }
  }
}

export function syncTableStatus(tableId: number | null) {
  if (!tableId) return;
  const db = getDb();
  const unpaid = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM orders WHERE table_id = ? AND payment_status != 'paid' AND status != 'cancelled'"
      )
      .get(tableId) as { c: number }
  ).c;
  if (unpaid === 0) {
    db.prepare("UPDATE dining_tables SET status = 'available' WHERE id = ?").run(tableId);
  }
}

export function getStaffUsers(activeOnly = false): StaffUser[] {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, name, role, permissions_json, is_active, created_at, last_login_at
       FROM staff_users
       ${activeOnly ? "WHERE is_active = 1" : ""}
       ORDER BY CASE role WHEN 'admin' THEN 1 WHEN 'cashier' THEN 2 ELSE 3 END, id ASC`
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const plain = toPlain<Record<string, unknown>>(r);
    const role = (plain.role as StaffRole) || "cashier";
    return {
      id: Number(plain.id),
      name: String(plain.name),
      role,
      permissions: normalizePermissions(plain.permissions_json, role),
      is_active: Boolean(plain.is_active),
      created_at: String(plain.created_at),
      last_login_at: plain.last_login_at ? String(plain.last_login_at) : null,
    };
  });
}

export function authenticateStaffPin(
  pin: string,
  staffId?: number | null
): StaffUser | null {
  const db = getDb();
  const hashed = hashPin(pin);

  const row = staffId
    ? db
        .prepare(
          "SELECT id, name, role, permissions_json, is_active, created_at, last_login_at FROM staff_users WHERE id = ? AND pin_hash = ? AND is_active = 1"
        )
        .get(staffId, hashed)
    : db
        .prepare(
          "SELECT id, name, role, permissions_json, is_active, created_at, last_login_at FROM staff_users WHERE pin_hash = ? AND is_active = 1 ORDER BY id ASC LIMIT 1"
        )
        .get(hashed);

  if (!row) return null;
  const plain = toPlain<Record<string, unknown>>(row);
  const role = (plain.role as StaffRole) || "cashier";
  const now = toBkkTimestamp();
  db.prepare("UPDATE staff_users SET last_login_at = ? WHERE id = ?").run(
    now,
    Number(plain.id)
  );

  return {
    id: Number(plain.id),
    name: String(plain.name),
    role,
    permissions: normalizePermissions(plain.permissions_json, role),
    is_active: true,
    created_at: String(plain.created_at),
    last_login_at: now,
  };
}

/**
 * Create a consistent atomic SQLite backup buffer using VACUUM INTO
 * so active WAL transactions are safely merged without locking/corrupting the live DB.
 */
export function createSqliteBackupBuffer(): Buffer {
  const db = getDb();
  const tmpFile = path.join(
    os.tmpdir(),
    `rong-ruean-backup-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`
  );
  const escaped = tmpFile.replace(/'/g, "''");
  try {
    db.exec(`VACUUM INTO '${escaped}'`);
    return fs.readFileSync(tmpFile);
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

