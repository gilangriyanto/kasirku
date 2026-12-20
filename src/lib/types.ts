// Bentuk data dari API (lihat backend/README.md). Uang = rupiah bulat; kuantitas = string desimal "2.500".
import type { Role } from "./access";

export type SessionUser = {
  id: number;
  name: string;
  username: string;
  role: Role;
  must_change_password: boolean;
  csrf: string;
};

export type Shift = { id: number; opened_at: string; opening_cash: number; status: string };

export type SystemStatus = {
  ok: boolean;
  code: string | null;
  message: string | null;
  store_name?: string;
};

export type StoreSettings = {
  store_name?: string;
  address?: string;
  phone?: string;
  footer?: string;
  paper?: string;
  show_logo?: string;
  logo?: string;
  tax_enabled?: string;
  tax_rate?: string;
  require_shift?: string;
  require_transfer_ref?: string;
  [key: string]: string | undefined;
};

export type Tier = { min_qty: string; price: number };
export type SellUnit = { id: number; name: string; factor: string };
export type Product = {
  id: number;
  code: string;
  barcode: string | null;
  name: string;
  category_id: number | null;
  category: string | null;
  unit: string | null;
  price: number;
  allow_decimal: boolean;
  stock: string;
  min_stock: string;
  active: boolean;
  tiers: Tier[];
  sell_units: SellUnit[];
};
export type Page<T> = { items: T[]; total: number; page: number; per_page: number; pages: number };
export type Category = { id: number; name: string };

export type Customer = {
  id: number;
  name: string;
  phone: string;
  address: string;
  balance: number;
  price_group?: string;
  credit_limit?: number | null;
};

export type SaleItem = {
  id?: number;
  product_id: number;
  product_code?: string;
  product_name: string;
  qty: string;
  unit_price: number;
  list_price?: number | null;
  price_source?: "normal" | "tier" | "group";
  discount: number;
  line_total: number;
  unit_name?: string | null;
  sold_unit?: string | null;
  sold_unit_qty?: string | null;
  group_discount?: number;
  returned_qty?: string;
  refunded_amount?: number;
};

/** Jawaban checkout / quote / detail transaksi. */
export type SaleResult = {
  id?: number;
  invoice_no?: string;
  sold_at?: string;
  cashier_name?: string;
  customer_id?: number | null;
  customer_name?: string | null;
  method: "cash" | "qris" | "transfer" | "bon";
  payment_ref?: string | null;
  subtotal: number;
  discount: number;
  tax: number;
  rounding: number;
  total: number;
  received?: number;
  change_amount?: number;
  due_date?: string | null;
  status?: "completed" | "void";
  group_discount_total?: number;
  price_group?: string | null;
  items: SaleItem[];
  warnings: string[];
  needs_pin?: { type: "discount" | "credit"; message: string }[];
  // Hanya pada detail transaksi (GET sales/{id})
  cashier_id?: number;
  paid_total?: number;
  returned_total?: number;
  void_reason?: string | null;
  voided_by_name?: string | null;
  shift_closed?: boolean;
  pay_status?: string;
  payments?: {
    id: number;
    amount: number;
    method: string;
    paid_at: string;
    user_name: string | null;
  }[];
  returns?: {
    id: number;
    sale_item_id: number;
    product_name: string;
    qty: string;
    refund_amount: number;
    debt_reduction: number;
    cash_refund: number;
    note: string;
    created_at: string;
    user_name: string | null;
  }[];
};

export type SaleRow = {
  id: number;
  invoice_no: string;
  sold_at: string;
  cashier_id: number;
  cashier_name: string;
  customer_name: string | null;
  method: "cash" | "qris" | "transfer" | "bon";
  total: number;
  returned_total: number;
  net_total: number;
  status: "completed" | "void";
  pay_status: string;
  void_reason: string | null;
  item_count: number;
};
export type SalesPage = Page<SaleRow> & {
  summary: { completed: number; voided: number; gross: number; returned: number; net: number };
};

export type HeldSummary = {
  id: number;
  user_id: number;
  cashier_name: string;
  customer_id: number | null;
  customer_name: string | null;
  label: string;
  item_count: number;
  created_at: string;
};

export type HeldCart = {
  id: number;
  customer_id: number | null;
  items: {
    product_id: number;
    name: string;
    qty: string;
    unit_id: number | null;
    discount: number;
    unit_price: number;
    stock: string;
  }[];
  discount_type: "rp" | "percent";
  discount_value: string | number;
  note: string;
  label: string;
  warnings: string[];
  subtotal: number;
};

export type ShiftSummary = {
  shift: { id: number; opened_at: string } | null;
  sales: {
    id: number;
    invoice_no: string;
    sold_at: string;
    method: string;
    total: number;
    status: string;
    customer_name: string | null;
    item_count: number;
  }[];
  count: number;
};

export type ShiftCloseResult = {
  id: number;
  expected: number;
  counted: number;
  difference: number;
};

export type MigrationPlan = {
  outdated: boolean;
  pending: { version: string; name: string; file: string; statements: number }[];
  backup_dir_in_web_root: boolean;
  backups: { file: string; bytes: number; at: string }[];
};
export type MigrateResult = {
  applied: string[];
  backup: { file: string; bytes: number } | null;
  message: string;
};
