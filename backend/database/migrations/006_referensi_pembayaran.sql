-- Nomor referensi pembayaran (transfer / QRIS) pada penjualan; wajib untuk transfer (pengaturan Pemilik, awal ya).
ALTER TABLE sales ADD COLUMN payment_ref VARCHAR(60) NULL;
INSERT INTO settings (k, v) VALUES ('require_transfer_ref', '1');
