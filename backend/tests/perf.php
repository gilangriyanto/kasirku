<?php
// Ukur kecepatan laporan pada data besar (default 50.000 transaksi setahun).
//   KASIRKU_TEST_DB_NAME=kasirku_test php backend/tests/perf.php [--sales=50000] [--budget=2000]
// MENGHAPUS semua tabel di database tes (nama harus berakhiran _test). Keluar dengan kode 1 bila ada laporan melewati anggaran (ms).
declare(strict_types=1);

require __DIR__ . '/../api/bootstrap.php';

use Kasirku\Db;
use Kasirku\ReportService;
use Kasirku\AuditService;

$dbName = getenv('KASIRKU_TEST_DB_NAME') ?: '';
if (!str_ends_with($dbName, '_test')) {
    fwrite(STDERR, "Set KASIRKU_TEST_DB_NAME ke database khusus tes (nama berakhiran _test).\n");
    exit(2);
}
Db::connect([
    'host' => getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost',
    'port' => (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306),
    'name' => $dbName,
    'user' => getenv('KASIRKU_TEST_DB_USER') ?: 'root',
    'pass' => getenv('KASIRKU_TEST_DB_PASS') ?: '',
]);
$opt = ['sales' => 50000, 'budget' => 2000];
foreach (array_slice($argv, 1) as $a) {
    if (preg_match('/^--(sales|budget)=(\d+)$/', $a, $m)) {
        $opt[$m[1]] = (int) $m[2];
    }
}

// Skema lewat jalur migrasi (sama seperti produksi), supaya index migrasi ikut terukur.
$pdo = Db::pdo();
$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
foreach ($pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $t) {
    $pdo->exec('DROP TABLE `' . $t . '`');
}
$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
$sql = preg_replace('/^\s*--.*$/m', '', file_get_contents(__DIR__ . '/../database/schema.sql'));
foreach (preg_split('/;\s*\n/', $sql) as $stmt) {
    if (trim($stmt) !== '') {
        $pdo->exec($stmt);
    }
}
\Kasirku\Settings::flush();

mt_srand(2026);
$t0 = microtime(true);
$hash = password_hash('x', PASSWORD_DEFAULT);
$now = '2026-12-20 08:00:00';
$pdo->exec("INSERT INTO users (id,name,username,password_hash,role,must_change_password,created_at,updated_at) VALUES (1,'Pemilik','owner','$hash','owner',0,'$now','$now'),(2,'Kasir A','a','$hash','cashier',0,'$now','$now'),(3,'Kasir B','b','$hash','cashier',0,'$now','$now'),(4,'Kasir C','c','$hash','cashier',0,'$now','$now')");
$pdo->exec("INSERT INTO suppliers (id,name,created_at,updated_at) VALUES (1,'CV Sumber','$now','$now')");

foreach (array_chunk(range(1, 2000), 500) as $chunk) {
    $vals = [];
    foreach ($chunk as $i) {
        $cost = $i % 17 === 0 ? 0 : mt_rand(500, 90000);
        $vals[] = sprintf("(%d,'P%05d','Produk %d',%d,%d,1,10,%d,1,'%s','%s')", $i, $i, $i, $cost, (int) ($cost * 1.3) + 1000, mt_rand(0, 300), $now, $now);
    }
    $pdo->exec('INSERT INTO products (id,code,name,cost,price,allow_decimal,min_stock,stock,active,created_at,updated_at) VALUES ' . implode(',', $vals));
}
$cust = [];
for ($i = 1; $i <= 300; $i++) {
    $cust[] = "($i,'Pelanggan $i','$now','$now')";
}
$pdo->exec('INSERT INTO customers (id,name,created_at,updated_at) VALUES ' . implode(',', $cust));

$N = $opt['sales'];
$saleId = 0;
$itemId = 0;
$start = strtotime('2026-01-01');
$methods = ['cash', 'cash', 'cash', 'qris', 'transfer', 'bon'];
$sRows = [];
$iRows = [];
$cRows = [];
$rRows = [];
$flushS = function () use ($pdo, &$sRows, &$iRows, &$cRows, &$rRows) {
    if ($sRows) {
        $pdo->exec('INSERT INTO sales (id,invoice_no,sold_at,cashier_id,cashier_name,customer_id,method,subtotal,discount,tax,rounding,total,received,change_amount,paid_total,returned_total,due_date,status) VALUES ' . implode(',', $sRows));
        $pdo->exec('INSERT INTO sale_items (id,sale_id,product_id,product_code,product_name,qty,unit_price,unit_cost,discount,line_total,paid_line,returned_qty,refunded_amount) VALUES ' . implode(',', $iRows));
        if ($cRows) {
            $pdo->exec('INSERT INTO cash_entries (entry_at,direction,category,note,amount,is_system,user_id) VALUES ' . implode(',', $cRows));
        }
        if ($rRows) {
            $pdo->exec('INSERT INTO sale_returns (sale_id,sale_item_id,qty,refund_amount,debt_reduction,cash_refund,user_id,created_at) VALUES ' . implode(',', $rRows));
        }
        $sRows = $iRows = $cRows = $rRows = [];
    }
};
for ($n = 1; $n <= $N; $n++) {
    $saleId++;
    $ts = $start + (int) (($n / $N) * 354 * 86400) + mt_rand(0, 40000);
    $at = date('Y-m-d H:i:s', $ts);
    $cashier = mt_rand(2, 4);
    $method = $methods[mt_rand(0, 5)];
    $void = mt_rand(1, 100) <= 2;
    $subtotal = 0;
    $lines = mt_rand(1, 5);
    $items = [];
    for ($k = 0; $k < $lines; $k++) {
        $pid = mt_rand(1, 2000);
        $qty = mt_rand(1, 20);
        $price = mt_rand(1500, 120000);
        $cost = $pid % 17 === 0 ? 0 : (int) ($price * 0.75);
        $line = $price * $qty;
        $subtotal += $line;
        $items[] = [$pid, $qty, $price, $cost, $line];
    }
    $tax = (int) round($subtotal * 0.11);
    $total = $subtotal + $tax;
    $cust = $method === 'bon' ? mt_rand(1, 300) : 'NULL';
    $paid = $method === 'bon' ? ($n % 3 === 0 ? $total : 0) : $total;
    $due = $method === 'bon' ? "'" . date('Y-m-d', $ts + 30 * 86400) . "'" : 'NULL';
    $sRows[] = sprintf("(%d,'INV-%08d','%s',%d,'Kasir %d',%s,'%s',%d,0,%d,0,%d,%d,0,%d,0,%s,'%s')", $saleId, $n, $at, $cashier, $cashier, $cust, $method, $subtotal, $tax, $total, $total, $paid, $due, $void ? 'void' : 'completed');
    foreach ($items as [$pid, $qty, $price, $cost, $line]) {
        $itemId++;
        $iRows[] = sprintf("(%d,%d,%d,'P%05d','Produk %d',%d,%d,%d,0,%d,%d,0,0)", $itemId, $saleId, $pid, $pid, $pid, $qty, $price, $cost, $line, (int) round($line * $total / $subtotal));
        if (!$void && mt_rand(1, 100) <= 3) {
            $rRows[] = sprintf("(%d,%d,1,%d,0,%d,1,'%s')", $saleId, $itemId, $price, $price, date('Y-m-d H:i:s', $ts + 3600));
        }
    }
    if ($method === 'cash' && !$void) {
        $cRows[] = sprintf("('%s','in','Penjualan Tunai','INV',%d,1,%d)", $at, $total, $cashier);
    }
    if ($n % 500 === 0) {
        $flushS();
    }
}
$flushS();
$pdo->exec("INSERT INTO audit_log (user_id, action, entity, entity_id, created_at) SELECT cashier_id, 'sale_create', 'sale', id, sold_at FROM sales");
$pdo->exec("UPDATE sales s SET returned_total = COALESCE((SELECT SUM(refund_amount) FROM sale_returns r WHERE r.sale_id = s.id), 0)");
printf("Data dibuat dalam %.1f detik: %d penjualan, %d item, %d retur, %d catatan kas, %d audit.\n", microtime(true) - $t0,
    (int) Db::one('SELECT COUNT(*) c FROM sales')['c'], (int) Db::one('SELECT COUNT(*) c FROM sale_items')['c'],
    (int) Db::one('SELECT COUNT(*) c FROM sale_returns')['c'], (int) Db::one('SELECT COUNT(*) c FROM cash_entries')['c'],
    (int) Db::one('SELECT COUNT(*) c FROM audit_log')['c']);
$pdo->query('ANALYZE TABLE sales, sale_items, sale_returns, cash_entries, audit_log, products')->fetchAll();

\Kasirku\Clock::freeze('2026-12-20T12:00:00+07:00');
$owner = ['id' => 1, 'name' => 'Pemilik', 'role' => 'owner'];
$year = ['from' => '2026-01-01', 'to' => '2026-12-31'];
$cases = [
    'Penjualan harian (setahun)' => fn() => ReportService::run($owner, 'sales', $year),
    'Penjualan bulanan' => fn() => ReportService::run($owner, 'sales', $year + ['group' => 'month']),
    'Laba kotor harian' => fn() => ReportService::run($owner, 'profit', $year),
    'Produk terlaris (top 10)' => fn() => ReportService::run($owner, 'products', $year),
    'Penjualan per kasir' => fn() => ReportService::run($owner, 'cashiers', $year),
    'Stok & nilai (2000 produk)' => fn() => ReportService::run($owner, 'stock', []),
    'Hutang-piutang' => fn() => ReportService::run($owner, 'debts', []),
    'Arus kas harian' => fn() => ReportService::run($owner, 'cashflow', $year),
    'Dashboard (30 hari)' => fn() => ReportService::dashboard($owner, ['days' => 30]),
    'Ekspor CSV penjualan' => fn() => ReportService::csv($owner, 'sales', $year),
    'Audit log halaman 1' => fn() => AuditService::list($owner, ['action' => 'sale_create']),
    'Audit log filter tanggal+user' => fn() => AuditService::list($owner, ['user_id' => 2, 'from' => '2026-06-01', 'to' => '2026-06-30']),
];
$fail = 0;
printf("\n%-34s %10s\n", 'Laporan', 'ms');
foreach ($cases as $name => $fn) {
    $fn(); // pemanasan
    $best = INF;
    for ($i = 0; $i < 3; $i++) {
        $t = microtime(true);
        $fn();
        $best = min($best, (microtime(true) - $t) * 1000);
    }
    $over = $best > $opt['budget'];
    $fail += $over ? 1 : 0;
    printf("%-34s %10.0f %s\n", $name, $best, $over ? '  <-- LEBIH DARI ANGGARAN' : '');
}
printf("\nAnggaran per laporan: %d ms. %s\n", $opt['budget'], $fail ? "$fail laporan melewati anggaran." : 'Semua dalam anggaran.');
exit($fail ? 1 : 0);
