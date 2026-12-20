-- Saldo awal bon pelanggan dan hutang supplier (data awal dari buku lama): faktur biasa di sistem faktur terbuka
-- (dibayar dengan alokasi normal) yang ditandai is_opening=1 agar TIDAK masuk laporan penjualan/laba dan tidak menyentuh kas.
ALTER TABLE sales ADD COLUMN is_opening TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE purchases ADD COLUMN is_opening TINYINT(1) NOT NULL DEFAULT 0;
