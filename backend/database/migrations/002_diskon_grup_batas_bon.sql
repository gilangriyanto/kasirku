-- Diskon grup pelanggan, batas bon, kebijakan bon lewat jatuh tempo; kasir boleh menambah pelanggan.
INSERT INTO settings (k, v) VALUES
  ('group_discount_umum', '0'),
  ('group_discount_teknisi', '0'),
  ('group_discount_kontraktor', '0'),
  ('bon_overdue_policy', 'warn');
UPDATE settings SET v = '1' WHERE k = 'cashier_add_customer';
ALTER TABLE customers ADD COLUMN credit_limit BIGINT NULL;
ALTER TABLE sales ADD COLUMN price_group VARCHAR(20) NULL;
ALTER TABLE sale_items ADD COLUMN list_price BIGINT NULL;
ALTER TABLE sale_items ADD COLUMN price_source VARCHAR(10) NOT NULL DEFAULT 'normal';
ALTER TABLE sale_items ADD COLUMN group_discount BIGINT NOT NULL DEFAULT 0;