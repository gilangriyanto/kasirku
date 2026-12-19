-- 003: pembelian dalam satuan beli (dus, roll). Stok, qty, dan unit_cost tetap dalam satuan dasar;
-- kolom buy_* adalah catatan satuan beli saat transaksi (snapshot, tidak berubah walau konversi diubah).
ALTER TABLE purchase_items
  ADD COLUMN buy_unit VARCHAR(50) NULL,
  ADD COLUMN buy_factor DECIMAL(12,3) NULL,
  ADD COLUMN buy_qty DECIMAL(12,3) NULL,
  ADD COLUMN buy_unit_cost DECIMAL(14,2) NULL;