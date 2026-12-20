-- KasirKu â€” skema database (MySQL 5.7+ / MariaDB 10.3+)
-- Impor lewat phpMyAdmin pada database kosong. Jangan diimpor ke database yang sudah berisi data.
-- Uang disimpan sebagai bilangan bulat rupiah. Kuantitas DECIMAL(12,3) (mendukung meter/kg).

SET NAMES utf8mb4;

CREATE TABLE settings (
  k VARCHAR(50) NOT NULL PRIMARY KEY,
  v TEXT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO settings (k, v) VALUES
  ('store_name', 'Nama Toko'),
  ('address', ''),
  ('phone', ''),
  ('footer', 'Terima kasih. Selamat berbelanja kembali!'),
  ('paper', '58mm'),
  ('show_logo', '1'),
  ('logo', ''),
  ('tax_enabled', '0'),
  ('tax_rate', '11'),
  ('rounding', '0'),
  ('require_shift', '1'),
  ('bon_due_days', '30'),
  ('cashier_max_discount_pct', '0'),
  ('cashier_return', 'pin'),
  ('cashier_void', 'pin'),
  ('cashier_add_customer', '1'),
  ('group_discount_umum', '0'),
  ('group_discount_teknisi', '0'),
  ('group_discount_kontraktor', '0'),
  ('bon_overdue_policy', 'warn'),
  ('held_expire_days', '7'),
  ('require_transfer_ref', '1'),
  ('cashier_see_all_history', '0'),
  ('maintenance_at', '2000-01-01 00:00:00');

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  username VARCHAR(50) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('owner','cashier') NOT NULL DEFAULT 'cashier',
  active TINYINT(1) NOT NULL DEFAULT 1,
  must_change_password TINYINT(1) NOT NULL DEFAULT 1,
  pin_hash VARCHAR(255) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sessions (
  id_hash CHAR(64) NOT NULL PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  csrf VARCHAR(64) NOT NULL,
  created_at DATETIME NOT NULL,
  last_seen DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  ip VARCHAR(45) NOT NULL DEFAULT '',
  ua VARCHAR(255) NOT NULL DEFAULT '',
  KEY ix_sessions_user (user_id),
  KEY ix_sessions_exp (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE login_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(50) NOT NULL,
  ip VARCHAR(45) NOT NULL,
  created_at DATETIME NOT NULL,
  KEY ix_attempts_user (username, created_at),
  KEY ix_attempts_ip (ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_units_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(64) NOT NULL,
  barcode VARCHAR(32) NULL,
  name VARCHAR(150) NOT NULL,
  category_id BIGINT UNSIGNED NULL,
  unit_id BIGINT UNSIGNED NULL,
  cost DECIMAL(14,2) NOT NULL DEFAULT 0,
  price BIGINT NOT NULL DEFAULT 0,
  allow_decimal TINYINT(1) NOT NULL DEFAULT 0,
  min_stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  stock DECIMAL(12,3) NOT NULL DEFAULT 0,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  UNIQUE KEY uq_products_code (code),
  UNIQUE KEY uq_products_barcode (barcode),
  KEY ix_products_name (name),
  KEY ix_products_active_name (active, name),
  KEY ix_products_category (category_id),
  CONSTRAINT ck_products_stock CHECK (stock >= 0),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
  CONSTRAINT fk_products_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Satuan jual (roll, dus, ...) dengan faktor konversi ke satuan dasar produk: 1 roll = 100 meter -> factor 100.
-- Stok dan riwayat selalu dalam satuan dasar; faktor hanya dipakai saat memasukkan jumlah.
CREATE TABLE product_units (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(50) NOT NULL,
  factor DECIMAL(12,3) NOT NULL,
  UNIQUE KEY uq_product_units (product_id, name),
  CONSTRAINT fk_product_units_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Harga bertingkat: harga dipakai otomatis bila qty >= min_qty (menggantikan "grosir" manual).
CREATE TABLE price_tiers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT UNSIGNED NOT NULL,
  min_qty DECIMAL(12,3) NOT NULL,
  price BIGINT NOT NULL,
  UNIQUE KEY uq_tiers (product_id, min_qty),
  CONSTRAINT fk_tiers_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  price_group ENUM('umum','teknisi','kontraktor') NOT NULL DEFAULT 'umum',
  credit_limit BIGINT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  KEY ix_customers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE suppliers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  phone VARCHAR(30) NOT NULL DEFAULT '',
  address VARCHAR(255) NOT NULL DEFAULT '',
  active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  KEY ix_suppliers_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- active_user_id berisi user_id selama shift aktif, NULL saat ditutup:
-- unique key di kolom ini menjamin satu kasir hanya punya satu shift aktif.
CREATE TABLE shifts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  opened_at DATETIME NOT NULL,
  opening_cash BIGINT NOT NULL DEFAULT 0,
  closed_at DATETIME NULL,
  expected_cash BIGINT NULL,
  counted_cash BIGINT NULL,
  status ENUM('active','closed') NOT NULL DEFAULT 'active',
  active_user_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uq_shifts_active (active_user_id),
  KEY ix_shifts_user (user_id, opened_at),
  CONSTRAINT fk_shifts_user FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE counters (
  name VARCHAR(40) NOT NULL PRIMARY KEY,
  value BIGINT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sales (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  invoice_no VARCHAR(30) NOT NULL,
  sold_at DATETIME NOT NULL,
  cashier_id BIGINT UNSIGNED NOT NULL,
  cashier_name VARCHAR(100) NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  shift_id BIGINT UNSIGNED NULL,
  method ENUM('cash','qris','transfer','bon') NOT NULL,
  subtotal BIGINT NOT NULL,
  discount BIGINT NOT NULL DEFAULT 0,
  tax BIGINT NOT NULL DEFAULT 0,
  rounding BIGINT NOT NULL DEFAULT 0,
  total BIGINT NOT NULL,
  received BIGINT NOT NULL DEFAULT 0,
  change_amount BIGINT NOT NULL DEFAULT 0,
  paid_total BIGINT NOT NULL DEFAULT 0,
  returned_total BIGINT NOT NULL DEFAULT 0,
  due_date DATE NULL,
  status ENUM('completed','void') NOT NULL DEFAULT 'completed',
  note VARCHAR(255) NOT NULL DEFAULT '',
  price_group VARCHAR(20) NULL,
  voided_at DATETIME NULL,
  voided_by BIGINT UNSIGNED NULL,
  void_reason VARCHAR(255) NULL,
  payment_ref VARCHAR(60) NULL,
  is_opening TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_sales_invoice (invoice_no),
  KEY ix_sales_date (sold_at),
  KEY ix_sales_customer (customer_id, method),
  KEY ix_sales_shift (shift_id),
  KEY ix_sales_report (status, sold_at, cashier_id, method, total, tax),
  KEY ix_sales_method_status (method, status),
  CONSTRAINT fk_sales_cashier FOREIGN KEY (cashier_id) REFERENCES users (id),
  CONSTRAINT fk_sales_customer FOREIGN KEY (customer_id) REFERENCES customers (id),
  CONSTRAINT fk_sales_shift FOREIGN KEY (shift_id) REFERENCES shifts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nama, kode, harga dan HPP disalin (snapshot) saat transaksi.
-- paid_line = bagian item dari total akhir (sudah termasuk diskon transaksi, pajak, pembulatan).
CREATE TABLE sale_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sale_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  product_code VARCHAR(64) NOT NULL,
  product_name VARCHAR(150) NOT NULL,
  qty DECIMAL(12,3) NOT NULL,
  unit_price BIGINT NOT NULL,
  unit_cost DECIMAL(14,2) NOT NULL,
  discount BIGINT NOT NULL DEFAULT 0,
  line_total BIGINT NOT NULL,
  list_price BIGINT NULL,
  price_source VARCHAR(10) NOT NULL DEFAULT 'normal',
  group_discount BIGINT NOT NULL DEFAULT 0,
  unit_name VARCHAR(50) NULL,
  sold_unit VARCHAR(50) NULL,
  sold_unit_qty DECIMAL(12,3) NULL,
  paid_line BIGINT NOT NULL,
  returned_qty DECIMAL(12,3) NOT NULL DEFAULT 0,
  refunded_amount BIGINT NOT NULL DEFAULT 0,
  KEY ix_sale_items_sale (sale_id),
  KEY ix_sale_items_product (product_id),
  KEY ix_sale_items_report (sale_id, product_id, qty, unit_cost, paid_line, returned_qty, refunded_amount),
  KEY ix_sale_items_nocost (unit_cost, sale_id),
  CONSTRAINT fk_sale_items_sale FOREIGN KEY (sale_id) REFERENCES sales (id),
  CONSTRAINT fk_sale_items_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_returns (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sale_id BIGINT UNSIGNED NOT NULL,
  sale_item_id BIGINT UNSIGNED NOT NULL,
  qty DECIMAL(12,3) NOT NULL,
  refund_amount BIGINT NOT NULL,
  debt_reduction BIGINT NOT NULL DEFAULT 0,
  cash_refund BIGINT NOT NULL DEFAULT 0,
  note VARCHAR(255) NOT NULL DEFAULT '',
  user_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  KEY ix_sale_returns_sale (sale_id),
  KEY ix_sale_returns_date (created_at),
  CONSTRAINT fk_sale_returns_sale FOREIGN KEY (sale_id) REFERENCES sales (id),
  CONSTRAINT fk_sale_returns_item FOREIGN KEY (sale_item_id) REFERENCES sale_items (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE sale_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  sale_id BIGINT UNSIGNED NOT NULL,
  amount BIGINT NOT NULL,
  method ENUM('cash','qris','transfer') NOT NULL,
  paid_at DATETIME NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  KEY ix_sale_payments_sale (sale_id),
  CONSTRAINT fk_sale_payments_sale FOREIGN KEY (sale_id) REFERENCES sales (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  po_no VARCHAR(30) NOT NULL,
  supplier_id BIGINT UNSIGNED NOT NULL,
  purchased_at DATETIME NOT NULL,
  status ENUM('paid','tempo') NOT NULL,
  pay_method ENUM('cash','qris','transfer') NULL,
  due_date DATE NULL,
  total BIGINT NOT NULL,
  paid_total BIGINT NOT NULL DEFAULT 0,
  returned_total BIGINT NOT NULL DEFAULT 0,
  user_id BIGINT UNSIGNED NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  is_opening TINYINT(1) NOT NULL DEFAULT 0,
  UNIQUE KEY uq_purchases_po (po_no),
  KEY ix_purchases_supplier (supplier_id, status),
  CONSTRAINT fk_purchases_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  purchase_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  product_code VARCHAR(64) NULL,
  product_name VARCHAR(150) NULL,
  qty DECIMAL(12,3) NOT NULL,
  unit_cost DECIMAL(14,2) NOT NULL,
  line_total BIGINT NOT NULL,
  returned_qty DECIMAL(12,3) NOT NULL DEFAULT 0,
  returned_amount BIGINT NOT NULL DEFAULT 0,
  buy_unit VARCHAR(50) NULL,
  buy_factor DECIMAL(12,3) NULL,
  buy_qty DECIMAL(12,3) NULL,
  buy_unit_cost DECIMAL(14,2) NULL,
  KEY ix_purchase_items_purchase (purchase_id),
  CONSTRAINT fk_purchase_items_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id),
  CONSTRAINT fk_purchase_items_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE purchase_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  purchase_id BIGINT UNSIGNED NOT NULL,
  amount BIGINT NOT NULL,
  method ENUM('cash','qris','transfer') NOT NULL,
  paid_at DATETIME NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  KEY ix_purchase_payments_purchase (purchase_id),
  CONSTRAINT fk_purchase_payments_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_movements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  product_id BIGINT UNSIGNED NOT NULL,
  qty DECIMAL(12,3) NOT NULL,
  type VARCHAR(30) NOT NULL,
  ref_type VARCHAR(30) NULL,
  ref_id BIGINT UNSIGNED NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  user_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL,
  KEY ix_movements_product (product_id, created_at),
  CONSTRAINT fk_movements_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE stock_counts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  count_no VARCHAR(30) NOT NULL,
  status ENUM('draft','final') NOT NULL DEFAULT 'draft',
  created_at DATETIME NOT NULL,
  finalized_at DATETIME NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  UNIQUE KEY uq_counts_no (count_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- snapshot_qty = stok sistem saat sesi dibuka. Saat final: stok baru = stok sekarang + (fisik - snapshot).
CREATE TABLE stock_count_rows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  count_id BIGINT UNSIGNED NOT NULL,
  product_id BIGINT UNSIGNED NOT NULL,
  snapshot_qty DECIMAL(12,3) NOT NULL,
  physical_qty DECIMAL(12,3) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  UNIQUE KEY uq_count_rows (count_id, product_id),
  CONSTRAINT fk_count_rows_count FOREIGN KEY (count_id) REFERENCES stock_counts (id) ON DELETE CASCADE,
  CONSTRAINT fk_count_rows_product FOREIGN KEY (product_id) REFERENCES products (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Buku kas fisik (laci). Append-only: koreksi dibuat sebagai entri pembalik (reversal_of).
CREATE TABLE cash_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  entry_at DATETIME NOT NULL,
  direction ENUM('in','out') NOT NULL,
  category VARCHAR(50) NOT NULL,
  note VARCHAR(255) NOT NULL DEFAULT '',
  amount BIGINT NOT NULL,
  shift_id BIGINT UNSIGNED NULL,
  source_type VARCHAR(30) NULL,
  source_id BIGINT UNSIGNED NULL,
  is_system TINYINT(1) NOT NULL DEFAULT 0,
  reversal_of BIGINT UNSIGNED NULL,
  user_id BIGINT UNSIGNED NULL,
  UNIQUE KEY uq_cash_reversal (reversal_of),
  KEY ix_cash_date (entry_at),
  KEY ix_cash_shift (shift_id),
  CONSTRAINT ck_cash_amount CHECK (amount > 0),
  CONSTRAINT fk_cash_shift FOREIGN KEY (shift_id) REFERENCES shifts (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE held_carts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  customer_id BIGINT UNSIGNED NULL,
  payload LONGTEXT NOT NULL,
  created_at DATETIME NOT NULL,
  KEY ix_held_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NULL,
  action VARCHAR(50) NOT NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id VARCHAR(40) NOT NULL DEFAULT '',
  before_json TEXT NULL,
  after_json TEXT NULL,
  ip VARCHAR(45) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  KEY ix_audit_entity (entity, entity_id),
  KEY ix_audit_date (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Idempotency key: permintaan yang sama dikirim dua kali = satu catatan + respons yang sama.
-- Baris dibuat di dalam transaksi bisnis yang sama (rollback = kunci lepas). Dibersihkan setelah 7 hari.
CREATE TABLE idempotency_keys (
  user_id BIGINT UNSIGNED NOT NULL,
  idem_key VARCHAR(64) NOT NULL,
  fingerprint CHAR(64) NOT NULL,
  response_code SMALLINT NULL,
  response_body MEDIUMTEXT NULL,
  created_at DATETIME NOT NULL,
  PRIMARY KEY (user_id, idem_key),
  KEY ix_idem_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- BEGIN schema_migrations (dibuat oleh tools/sync-schema.php; jangan diedit manual)
CREATE TABLE schema_migrations (
  version CHAR(3) NOT NULL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  checksum CHAR(64) NOT NULL,
  applied_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES
  ('001', 'baseline', '1963c5f6c207131ea64aef3679d59920fa3b5b4e0f8cab8628d10c0f7cfdde1f', NOW()),
  ('002', 'diskon_grup_batas_bon', '2dc1904a2a914ea2ba1d1fb50a0921d9cf91968b75c594c18c777a766d36f943', NOW()),
  ('003', 'satuan_beli', '3a59d84c3ddc94df8f516aa462e477c1003166782136048b8d44308c788a0783', NOW()),
  ('004', 'indeks_laporan', '2c82cb5359e715f32ddb766f7ebbe9ea96dfba811c9214bb8eecd3b3dff91529', NOW()),
  ('005', 'tahanan_kedaluwarsa', 'b54c830f4cf25ffc038f6af00173eb4ed3127e9576a435236e944d6d6d44d0ff', NOW()),
  ('006', 'referensi_pembayaran', 'b249318e77ca5865d509b492c80fda4f6f672fa16135bd1abe1200d455531e01', NOW()),
  ('007', 'riwayat_kasir', '19ba18b234ae4160de0cffe1cef0d9bbabf9db2b7d79b44a88b5b30ee6512cd3', NOW()),
  ('008', 'saldo_awal', 'ba980227807880555ca42f7073ad9cbd7050186ee32e22dbd8a34e147ecf22aa', NOW());
-- END schema_migrations
