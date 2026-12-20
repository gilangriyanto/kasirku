-- Transaksi ditahan kedaluwarsa otomatis (pengaturan Pemilik, awal 7 hari; 0 = tidak pernah).
INSERT INTO settings (k, v) VALUES ('held_expire_days', '7');
