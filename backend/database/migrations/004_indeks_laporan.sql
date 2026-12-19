-- 004: index untuk laporan pada data besar (diukur dengan tests/perf.php, 50.000 transaksi setahun).
-- Index "cover" memuat kolom yang dibaca laporan sehingga tidak perlu membaca baris tabel satu per satu.
ALTER TABLE sale_returns ADD INDEX ix_sale_returns_date (created_at);
ALTER TABLE sales ADD INDEX ix_sales_report (status, sold_at, cashier_id, method, total, tax);
ALTER TABLE sales ADD INDEX ix_sales_method_status (method, status);
ALTER TABLE sale_items ADD INDEX ix_sale_items_report (sale_id, product_id, qty, unit_cost, paid_line, returned_qty, refunded_amount);
ALTER TABLE sale_items ADD INDEX ix_sale_items_nocost (unit_cost, sale_id);