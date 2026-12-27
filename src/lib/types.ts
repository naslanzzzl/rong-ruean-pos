export type StationType = "bar" | "kitchen";
export type PromptPayType = "phone" | "national_id" | "ewallet" | "merchant_qr";
export type SlipProvider = "mock" | "slipok" | "easyslip";
export type OrderType = "dine_in" | "takeaway" | "online";
export type OrderStatus =
  | "pending"
  | "preparing"
  | "ready"
  | "served"
  | "completed"
  | "cancelled";
export type PaymentStatus = "unpaid" | "partial" | "pending_verification" | "paid";
export type PaymentMethod = "promptpay" | "cash" | "card";
export type TableStatus = "available" | "occupied" | "billing";
export type PrinterConnectionType = "browser" | "webusb" | "webserial" | "network";
export type PrinterPaperWidth = 58 | 80;
export type MemberTier = "Member" | "Gold" | "VIP";
export type StaffRole = "admin" | "cashier" | "kitchen";
export type StaffPermission =
  | "pos"
  | "tables"
  | "kds"
  | "approve_slip"
  | "admin_reports"
  | "admin_menu"
  | "admin_inventory"
  | "admin_members"
  | "admin_staff"
  | "admin_settings";

export interface StaffUser {
  id: number;
  name: string;
  role: StaffRole;
  permissions: StaffPermission[];
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface OptionChoice {
  label: string;
  priceDelta: number;
}

export interface OptionGroup {
  id: string;
  name: string;
  required?: boolean;
  multi?: boolean;
  choices: OptionChoice[];
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  shop_subtitle: string;
  shop_description: string;
  logo_url: string;
  opening_hours: string;
  social_contact: string;
  receipt_footer: string;
  address: string;
  phone: string;
  tax_id: string;
  vat_rate: number;
  service_charge_rate: number;
  promptpay_type: PromptPayType;
  promptpay_id: string;
  promptpay_name: string;
  slip_provider: SlipProvider;
  slipok_branch_id: string;
  slipok_api_key: string;
  easyslip_api_key: string;
  auto_approve_verified_slip: number;
  baht_per_point: number;
  point_value_baht: number;
  printer_mode: PrinterConnectionType;
  printer_paper_width: PrinterPaperWidth;
  printer_ip: string;
  printer_port: number;
  printer_auto_cut: number;
  printer_cash_drawer: number;
  table_zones?: string[];
  online_order_enabled?: number;
  online_require_prepay?: number;
  telegram_bot_token?: string;
  telegram_chat_id?: string;
  line_channel_access_token?: string;
  line_target_id?: string;
  notify_on_order?: number;
}

export interface Member {
  id: number;
  phone: string;
  name: string;
  tier: MemberTier;
  points: number;
  total_spent: number;
  visit_count: number;
  created_at: string;
  last_visit_at: string | null;
}

export interface PointTransaction {
  id: number;
  member_id: number;
  member_name?: string;
  member_phone?: string;
  order_id: number | null;
  order_no?: string | null;
  type: "earn" | "redeem" | "adjust";
  points: number;
  note: string;
  created_at: string;
  expires_at?: string | null;
  is_expired?: boolean;
}

export interface Category {
  id: number;
  name: string;
  name_en: string;
  station: StationType;
  sort_order: number;
}

export interface MenuItem {
  id: number;
  category_id: number;
  category_name?: string;
  name: string;
  name_en: string;
  description: string;
  price: number;
  station: StationType;
  image_url: string;
  option_groups: OptionGroup[];
  is_available: boolean;
  is_featured: boolean;
}

export interface Ingredient {
  id: number;
  name: string;
  unit: string;
  stock_qty: number;
  min_stock_qty: number;
  cost_per_unit: number;
  category: string;
  updated_at: string;
}

export interface DiningTable {
  id: number;
  code: string;
  name: string;
  zone: string;
  capacity: number;
  status: TableStatus;
  qr_token: string;
  allow_promptpay?: boolean;
  active_order_count?: number;
  unpaid_total?: number;
  latest_order_id?: number | null;
}

export interface SelectedOption {
  groupName: string;
  choiceLabel: string;
  priceDelta: number;
}

export interface OrderItem {
  id: number;
  order_id: number;
  menu_item_id: number | null;
  item_name: string;
  station: StationType;
  quantity: number;
  unit_price: number;
  options: SelectedOption[];
  options_summary: string;
  item_total: number;
  status: "pending" | "preparing" | "ready" | "served";
  note: string;
}

export interface SplitItemAllocation {
  order_item_id?: number;
  item_name: string;
  quantity: number;
  amount: number;
}

export interface OrderSplit {
  id: number;
  order_id: number;
  split_no: number;
  label: string;
  split_mode: "equal" | "items" | "custom";
  items: SplitItemAllocation[];
  amount: number;
  status: "unpaid" | "pending_verification" | "paid";
  payment_method: PaymentMethod | null;
  slip_image_path?: string | null;
  slip_ref?: string | null;
  paid_at: string | null;
}

export interface PaymentRecord {
  id: number;
  order_id: number;
  split_id?: number | null;
  order_no?: string;
  method: PaymentMethod;
  amount: number;
  cash_received?: number | null;
  change_amount?: number | null;
  promptpay_payload?: string | null;
  slip_image_path?: string | null;
  slip_ref?: string | null;
  slip_provider?: string | null;
  verification_status: "pending" | "verified" | "failed" | "manual_approved";
  verification_message?: string | null;
  verified_sender?: string | null;
  verified_bank?: string | null;
  verified_receiver?: string | null;
  verified_amount?: number | null;
  created_at: string;
  verified_at?: string | null;
}

export interface Order {
  id: number;
  order_no: string;
  order_type: OrderType;
  table_id: number | null;
  table_code?: string | null;
  table_name?: string | null;
  customer_name: string;
  member_id: number | null;
  member_name?: string | null;
  member_phone?: string | null;
  member_points?: number | null;
  status: OrderStatus;
  payment_status: PaymentStatus;
  payment_method: PaymentMethod | null;
  subtotal: number;
  discount: number;
  points_redeemed: number;
  points_discount: number;
  points_earned: number;
  service_charge: number;
  vat: number;
  total: number;
  paid_amount: number;
  remaining_amount: number;
  note: string;
  created_at: string;
  paid_at: string | null;
  items: OrderItem[];
  splits: OrderSplit[];
  latest_payment?: PaymentRecord | null;
}
