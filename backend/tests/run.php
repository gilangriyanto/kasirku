<?php
// Tes aturan bisnis backend. Butuh database MySQL KHUSUS TES (nama harus berakhiran _test):
//   KASIRKU_TEST_DB_NAME=kasirku_test KASIRKU_TEST_DB_USER=root KASIRKU_TEST_DB_PASS= php backend/tests/run.php
// Tes MENGHAPUS semua tabel di database tersebut. Jangan arahkan ke database sungguhan.
declare(strict_types=1);

require __DIR__ . '/../api/bootstrap.php';

use Kasirku\Auth;
use Kasirku\AuthError;
use Kasirku\CashService;
use Kasirku\Db;
use Kasirku\DebtService;
use Kasirku\DomainError;
use Kasirku\ForbiddenError;
use Kasirku\HeldCartService;
use Kasirku\HistoryService;
use Kasirku\SettingsService;
use Kasirku\Clock;
use Kasirku\ReportService;
use Kasirku\Csv;
use Kasirku\AuditService;
use Kasirku\PurchaseService;
use Kasirku\SaleService;
use Kasirku\Settings;
use Kasirku\ShiftService;
use Kasirku\StockService;
use Kasirku\TooManyAttempts;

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

const PASSWORD = 'Passw0rd!x';

function resetDb(): void
{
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
    Settings::flush();
}

function fixtures(): array
{
    resetDb();
    $now = Db::now();
    $hash = password_hash(PASSWORD, PASSWORD_DEFAULT);
    Db::run("INSERT INTO users (id,name,username,password_hash,role,must_change_password,created_at,updated_at) VALUES (1,'Pemilik','owner',?, 'owner',1,?,?)", [$hash, $now, $now]);
    Db::run("INSERT INTO users (id,name,username,password_hash,role,must_change_password,created_at,updated_at) VALUES (2,'Kasir','kasir',?, 'cashier',0,?,?)", [$hash, $now, $now]);
    Db::run("INSERT INTO products (id,code,name,cost,price,allow_decimal,stock,created_at,updated_at) VALUES (1,'K1','Kabel NYM 2x1.5',3000,5000,1,100,?,?)", [$now, $now]);
    Db::run("INSERT INTO products (id,code,name,cost,price,allow_decimal,stock,created_at,updated_at) VALUES (2,'M1','MCB 10A',18000,25000,0,20,?,?)", [$now, $now]);
    Db::run('INSERT INTO price_tiers (product_id,min_qty,price) VALUES (1,50,4500)');
    Db::run("INSERT INTO customers (id,name,created_at,updated_at) VALUES (1,'Budi',?,?)", [$now, $now]);
    Db::run("INSERT INTO suppliers (id,name,created_at,updated_at) VALUES (1,'CV Sumber',?,?)", [$now, $now]);
    return [
        ['id' => 1, 'name' => 'Pemilik', 'role' => 'owner'],
        ['id' => 2, 'name' => 'Kasir', 'role' => 'cashier'],
    ];
}

function withShifts(array $owner, array $cashier): void
{
    ShiftService::open($owner, 0);
    ShiftService::open($cashier, 200000);
}

function item(int $pid, string|int|float $qty, int $discount = 0): array
{
    return ['product_id' => $pid, 'qty' => $qty, 'discount' => $discount];
}

function stock(int $pid): string
{
    return Db::one('SELECT stock FROM products WHERE id = ?', [$pid])['stock'];
}

function count_of(string $table): int
{
    return (int) Db::one("SELECT COUNT(*) c FROM `$table`")['c'];
}

function eq(mixed $actual, mixed $expected, string $what = ''): void
{
    if ($actual != $expected || gettype($actual) === 'array' && $actual !== $expected) {
        throw new Exception(sprintf('%s: diharapkan %s, didapat %s', $what, var_export($expected, true), var_export($actual, true)));
    }
}

function throws(string $class, callable $fn, string $contains = ''): void
{
    try {
        $fn();
    } catch (Throwable $e) {
        if (!$e instanceof $class) {
            throw new Exception("Diharapkan $class, didapat " . $e::class . ': ' . $e->getMessage());
        }
        if ($contains !== '' && stripos($e->getMessage(), $contains) === false) {
            throw new Exception("Pesan error '" . $e->getMessage() . "' tidak mengandung '$contains'");
        }
        return;
    }
    throw new Exception("Diharapkan $class tetapi tidak ada error");
}

$tests = [];
function t(string $name, callable $fn): void
{
    global $tests;
    $tests[$name] = $fn;
}

t('penjualan tunai: stok berkurang, kas masuk, mutasi, nomor faktur', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    eq($s['total'], 50000, 'total');
    eq($s['change_amount'], 50000, 'kembalian');
    eq(preg_match('/^INV-\d{8}-0001$/', $s['invoice_no']), 1, 'format faktur');
    eq(stock(2), '18.000', 'stok');
    eq((int) Db::one("SELECT amount a FROM cash_entries WHERE direction='in' AND source_type='sale'")['a'], 50000, 'kas');
    eq(Db::one('SELECT qty FROM stock_movements ORDER BY id DESC LIMIT 1')['qty'], '-2.000', 'mutasi');
});

t('qty desimal untuk produk curah, ditolak untuk produk bulat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 20000, 'items' => [item(1, '2.5')]]);
    eq($s['total'], 12500, 'total 2,5 m');
    eq(stock(1), '97.500', 'stok kabel');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'items' => [item(2, '1.5')]]), 'bulat');
});

t('harga bertingkat otomatis pada qty minimum', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 300000, 'items' => [item(1, 50)]]);
    eq($s['total'], 225000, '50 m @4500');
    eq($s['items'][0]['unit_price'], 4500, 'harga satuan');
});

t('checkout atomik: gagal di tengah tidak mengubah apa pun', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 9999999, 'items' => [item(2, 1), item(1, 500)]]), 'Stok');
    eq(stock(2), '20.000', 'stok MCB tetap');
    eq(count_of('sales'), 0, 'tidak ada penjualan');
    eq(count_of('stock_movements'), 0, 'tidak ada mutasi');
});

t('uang kurang ditolak; bon wajib pelanggan; bon tidak masuk kas', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100, 'items' => [item(2, 1)]]), 'belum mencukupi');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'bon', 'items' => [item(2, 1)]]), 'pelanggan');
    $s = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);
    eq($s['received'], 0, 'diterima');
    eq($s['due_date'], date('Y-m-d', strtotime('+30 days')), 'jatuh tempo otomatis 30 hari (keputusan DECISIONS.md)');
    eq(DebtService::customerBalance(1), 25000, 'saldo bon');
    eq(count_of('cash_entries'), 0, 'tanpa kas');
});

t('diskon: kasir dilarang, Pemilik boleh (persen)', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    throws(ForbiddenError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'items' => [item(2, 1, 1000)]]));
    throws(ForbiddenError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'discount_type' => 'percent', 'discount_value' => 5, 'items' => [item(2, 1)]]));
    $s = SaleService::checkout($o, ['method' => 'cash', 'received' => 99999, 'discount_type' => 'percent', 'discount_value' => 10, 'items' => [item(2, 2)]]);
    eq($s['total'], 45000, 'total setelah diskon 10%');
    throws(DomainError::class, fn() => SaleService::checkout($o, ['method' => 'cash', 'received' => 99999, 'discount_type' => 'percent', 'discount_value' => 101, 'items' => [item(2, 1)]]), 'Diskon');
});

t('PPN dan pembulatan; alokasi per baris selalu pas dengan total', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run("UPDATE settings SET v='1' WHERE k='tax_enabled'");
    Db::run("UPDATE settings SET v='500' WHERE k='rounding'");
    Settings::flush();
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 40000, 'items' => [item(1, 1), item(2, 1)]]);
    // subtotal 30000, PPN 3300 -> 33300, dibulatkan ke 500 terdekat -> 33500
    eq($s['tax'], 3300, 'ppn');
    eq($s['total'], 33500, 'total dibulatkan');
    eq($s['rounding'], 200, 'selisih pembulatan');
    $sum = 0;
    foreach ($s['items'] as $i) {
        $sum += (int) $i['paid_line'];
    }
    eq($sum, 33500, 'jumlah alokasi');
});

t('shift wajib aktif untuk berjualan', function () {
    [$o, $c] = fixtures();
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'items' => [item(2, 1)]]), 'shift');
});

t('retur: stok kembali, refund tepat, tidak boleh lebih, kasir dilarang', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 50000, 'items' => [item(2, 2)]]);
    $itemId = (int) $s['items'][0]['id'];
    throws(ForbiddenError::class, fn() => SaleService::returnItem($c, $itemId, 1));
    $r = SaleService::returnItem($o, $itemId, 1);
    eq($r['refund'], 25000, 'refund');
    eq(stock(2), '19.000', 'stok');
    throws(DomainError::class, fn() => SaleService::returnItem($o, $itemId, 2), 'melebihi');
    SaleService::returnItem($o, $itemId, 1);
    eq((int) Db::one('SELECT returned_total r FROM sales WHERE id = ?', [$s['id']])['r'], 50000, 'total retur');
    eq(stock(2), '20.000', 'stok akhir');
});

t('retur parsial dengan diskon: jumlah refund tepat sama dengan yang dibayar', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($o, ['method' => 'cash', 'received' => 99999, 'discount_type' => 'rp', 'discount_value' => 10000, 'items' => [item(2, 3)]]);
    eq($s['total'], 65000, 'total');
    $id = (int) $s['items'][0]['id'];
    $sum = 0;
    for ($i = 0; $i < 3; $i++) {
        $sum += SaleService::returnItem($o, $id, 1)['refund'];
    }
    eq($sum, 65000, 'total refund');
});

t('retur penjualan bon: mengurangi piutang, kelebihan dikembalikan tunai', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 2)]]);
    DebtService::payCustomer($c, 1, 20000);
    eq(DebtService::customerBalance(1), 30000, 'saldo setelah bayar');
    $r = SaleService::returnItem($o, (int) $s['items'][0]['id'], 2);
    eq($r['debt_reduction'], 30000, 'pengurang piutang');
    eq($r['cash_refund'], 20000, 'uang kembali');
    eq(DebtService::customerBalance(1), 0, 'saldo akhir');
});

t('pembelian: HPP rata-rata, hutang tempo, kas keluar bila lunas tunai', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => 1, 'qty' => 100, 'unit_cost' => 4000]]]);
    eq(Db::one('SELECT cost FROM products WHERE id=1')['cost'], '3500.00', 'HPP rata-rata');
    eq(stock(1), '200.000', 'stok');
    eq(DebtService::supplierBalance(1), 400000, 'hutang');
    eq(count_of('cash_entries'), 0, 'tempo tanpa kas');
    PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'paid', 'items' => [['product_id' => 2, 'qty' => 10, 'unit_cost' => 20000]]]);
    eq((int) Db::one("SELECT amount a FROM cash_entries WHERE direction='out'")['a'], 200000, 'kas keluar');
    throws(DomainError::class, fn() => PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 1]]]), 'jatuh tempo');
    throws(ForbiddenError::class, fn() => PurchaseService::create($c, ['supplier_id' => 1, 'status' => 'paid', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 1]]]));
});

t('retur pembelian tempo: stok & hutang turun, tidak boleh lebih', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => 2, 'qty' => 5, 'unit_cost' => 20000]]]);
    $id = (int) $p['items'][0]['id'];
    $r = PurchaseService::returnItem($o, $id, 2);
    eq($r['amount'], 40000, 'nilai retur');
    eq(DebtService::supplierBalance(1), 60000, 'hutang');
    eq(stock(2), '23.000', 'stok');
    throws(DomainError::class, fn() => PurchaseService::returnItem($o, $id, 4), 'tidak valid');
});

t('Pembelian satuan beli: konversi ke satuan dasar, HPP rata-rata per satuan dasar, retur dalam satuan beli', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $k = newProduct($o, ['name' => 'Kabel Uji', 'price' => 6000, 'cost' => 4000, 'stock' => '100', 'sell_units' => [['name' => 'roll', 'factor' => 100]]]);
    $kid = (int) $k['id'];
    $roll = (int) Db::one('SELECT id FROM product_units WHERE product_id = ? AND name = ?', [$kid, 'roll'])['id'];
    // 2 roll @ 450.000 = 900.000 untuk 200 m -> 4.500/m; HPP = (100*4000 + 900000) / 300 = 4333,33
    $p = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => $kid, 'qty' => 2, 'unit_cost' => 450000, 'unit_id' => $roll]]]);
    $it = $p['items'][0];
    eq([$it['qty'], $it['unit_cost'], (int) $it['line_total'], $it['buy_unit'], $it['buy_qty'], $it['buy_unit_cost']], ['200.000', '4500.00', 900000, 'roll', '2.000', '450000.00'], 'baris pembelian');
    eq(stock($kid), '300.000', 'stok dalam satuan dasar');
    eq(Db::one('SELECT cost FROM products WHERE id = ?', [$kid])['cost'], '4333.33', 'HPP rata-rata per satuan dasar');
    eq((int) $p['total'], 900000, 'total');
    // konversi diubah belakangan: snapshot pembelian tidak berubah
    Db::run('UPDATE product_units SET factor = 50 WHERE id = ?', [$roll]);
    // retur 1 roll memakai faktor yang tersimpan (100), bukan faktor sekarang
    $r = PurchaseService::returnItem($o, (int) $it['id'], 1, true);
    eq($r['amount'], 450000, 'nilai retur 1 roll');
    eq(stock($kid), '200.000', 'stok turun 100 m');
    throws(DomainError::class, fn() => PurchaseService::returnItem($o, (int) $it['id'], 1.5, true), 'tidak valid');
    throws(DomainError::class, fn() => PurchaseService::returnItem($o, (int) $it['id'], 2, true), 'tidak valid');
    // item satuan dasar tidak bisa diretur dengan satuan beli
    $q = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => $kid, 'qty' => 10, 'unit_cost' => 5000]]]);
    throws(DomainError::class, fn() => PurchaseService::returnItem($o, (int) $q['items'][0]['id'], 1, true), 'satuan dasar');
    // satuan milik produk lain ditolak; produk tanpa desimal tidak boleh menghasilkan pecahan
    throws(DomainError::class, fn() => PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 1000, 'unit_id' => $roll]]]), 'Satuan beli');
    $n = newProduct($o, ['name' => 'Paku Uji', 'price' => 500, 'cost' => 300, 'allow_decimal' => true, 'stock' => '0', 'sell_units' => [['name' => 'dus', 'factor' => 12.5]]]);
    $dus = (int) Db::one('SELECT id FROM product_units WHERE product_id = ? AND name = ?', [(int) $n['id'], 'dus'])['id'];
    $pp = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => (int) $n['id'], 'qty' => 2, 'unit_cost' => 1000, 'unit_id' => $dus]]]);
    throws(DomainError::class, fn() => PurchaseService::returnItem($o, (int) $pp['items'][0]['id'], '0.001', true), 'pas');
    eq(stock((int) $n['id']), '25.000', '2 dus x 12,5 = 25');
});
t('Transaksi ditahan: stok tidak berkurang, harga dihitung ulang saat dilanjutkan, peringatan (bukan error), kasir hanya melihat miliknya, tidak bisa dibayar dua kali', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $c2 = addUser($o, 'kasir2');
    ShiftService::open($c2, 100000);
    $before = stock(2);
    $h = HeldCartService::hold($c, ['items' => [['product_id' => 2, 'qty' => 2], ['product_id' => 1, 'qty' => 3, 'discount' => 100]], 'label' => 'Pak Budi']);
    eq(stock(2), $before, 'menahan tidak mengurangi stok');
    eq(count(HeldCartService::list($c)), 1, 'kasir melihat miliknya');
    eq(count(HeldCartService::list($c2)), 0, 'kasir lain tidak melihat');
    eq(count(HeldCartService::list($o)), 1, 'Pemilik melihat semua');
    throws(DomainError::class, fn() => HeldCartService::resume($c2, $h['id']), 'tidak ditemukan');
    throws(DomainError::class, fn() => HeldCartService::discard($c2, $h['id']), 'tidak ditemukan');
    $r = HeldCartService::resume($c, $h['id']);
    eq($r['warnings'], [], 'tanpa perubahan: tanpa peringatan');
    // harga berubah, produk lain dinonaktifkan, stok dikurangi habis
    Db::run('UPDATE products SET price = 26000 WHERE id = 2');
    Db::run('UPDATE products SET active = 0 WHERE id = 1');
    $r = HeldCartService::resume($c, $h['id']);
    eq(count($r['items']), 1, 'produk nonaktif dikeluarkan');
    eq($r['items'][0]['unit_price'], 26000, 'harga baru');
    eq(count($r['warnings']), 2, 'dua peringatan: harga berubah, produk nonaktif');
    Db::run('UPDATE products SET stock = 1 WHERE id = 2');
    $r = HeldCartService::resume($c, $h['id']);
    eq(count($r['warnings']), 3, 'plus stok kurang');
    Db::run('UPDATE products SET stock = 50 WHERE id = 2');
    // bayar dengan held_id: keranjang hilang di transaksi yang sama
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'held_id' => $h['id'], 'items' => [item(2, 2)]]);
    eq(count(HeldCartService::list($c)), 0, 'keranjang tahanan habis setelah dibayar');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'held_id' => $h['id'], 'items' => [item(2, 2)]]), 'tidak ditemukan');
    eq(count_of('sales'), 1, 'penjualan kedua dibatalkan seluruhnya');
    // pembayaran gagal -> keranjang tahanan tetap ada
    $h2 = HeldCartService::hold($c, ['items' => [['product_id' => 2, 'qty' => 1]]]);
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 1, 'held_id' => $h2['id'], 'items' => [item(2, 1)]]));
    eq(count(HeldCartService::list($c)), 1, 'gagal bayar: tahanan tetap');
    HeldCartService::discard($c, $h2['id']);
    eq(count(HeldCartService::list($c)), 0, 'dihapus');
    // batas per kasir, validasi, dan Pemilik boleh membuang
    for ($i = 0; $i < HeldCartService::MAX_PER_USER; $i++) {
        HeldCartService::hold($c, ['items' => [['product_id' => 2, 'qty' => 1]]]);
    }
    throws(DomainError::class, fn() => HeldCartService::hold($c, ['items' => [['product_id' => 2, 'qty' => 1]]]), 'ditahan');
    throws(DomainError::class, fn() => HeldCartService::hold($c2, ['items' => []]), 'kosong');
    throws(DomainError::class, fn() => HeldCartService::hold($c2, ['items' => [['product_id' => 2, 'qty' => 0]]]));
    HeldCartService::discard($o, (int) HeldCartService::list($o)[0]['id']);
    eq(count(HeldCartService::list($o)), HeldCartService::MAX_PER_USER - 1, 'Pemilik membuang milik kasir');
});
function rnd_div(int $a, int $b, int $c): int
{
    // round(a*b/c) setengah ke atas, murni integer (pembanding independen terhadap SQL ROUND)
    return intdiv(2 * $a * $b + $c, 2 * $c);
}

function cogs_of(string $qty, string $cost): int
{
    $m = (int) round((float) $qty * 1000);
    $cents = (int) round((float) $cost * 100);
    return intdiv(2 * $m * $cents + 100000, 200000);
}

t('Laporan: angka pasti (penjualan, retur, void, laba, HPP belum diketahui, kasir, stok, hutang-piutang, arus kas), filter, dan hak akses', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p3 = (int) newProduct($o, ['name' => 'Tanpa HPP', 'price' => 10000, 'cost' => 0, 'allow_decimal' => false, 'stock' => '100'])['id'];
    atWib('2026-12-19T10:00:00+07:00', function () use ($o, $c) {
        SaleService::checkout($c, ['method' => 'cash', 'received' => 50000, 'items' => [item(2, 2)]]);               // S1 50.000 (HPP 36.000)
        SaleService::checkout($c, ['method' => 'qris', 'items' => [item(1, 10)]]);                                   // S2 50.000 (HPP 30.000)
        SaleService::checkout($o, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);                 // S3 25.000 bon
        $s4 = SaleService::checkout($c, ['method' => 'cash', 'received' => 25000, 'items' => [item(2, 1)]]);         // S4 dibatalkan
        SaleService::void($o, (int) $s4['id'], 'Salah input');
    });
    $p3 = (int) Db::one("SELECT id FROM products WHERE name = 'Tanpa HPP'")['id'];
    atWib('2026-12-20T10:00:00+07:00', function () use ($o, $c, $p3) {
        SaleService::returnItem($o, (int) Db::one('SELECT id FROM sale_items WHERE sale_id = 1')['id'], 1);          // retur 1 MCB: refund 25.000, HPP 18.000
        SaleService::checkout($c, ['method' => 'cash', 'received' => 30000, 'items' => [item($p3, 3)]]);             // S5 30.000, HPP 0
        Db::run('UPDATE products SET min_stock = 30 WHERE id = 2');

        $r = ReportService::run($o, 'sales', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        eq(array_column($r['rows'], 'period'), ['2026-12-19', '2026-12-20'], 'periode harian');
        eq([$r['rows'][0]['transactions'], $r['rows'][0]['sales'], $r['rows'][0]['returns'], $r['rows'][0]['net']], [3, 125000, 0, 125000], '19 Des');
        eq([$r['rows'][1]['transactions'], $r['rows'][1]['sales'], $r['rows'][1]['returns'], $r['rows'][1]['net']], [1, 30000, 25000, 5000], '20 Des: retur mengurangi pada tanggal retur');
        eq([$r['totals']['transactions'], $r['totals']['sales'], $r['totals']['returns'], $r['totals']['net']], [4, 155000, 25000, 130000], 'total');
        eq($r['totals']['void_count'], 0, 'void tidak ditampilkan bila tidak diminta');
        $rv = ReportService::run($o, 'sales', ['from' => '2026-12-01', 'to' => '2026-12-31', 'include_void' => '1']);
        eq([$rv['totals']['void_count'], $rv['totals']['void_total'], $rv['totals']['net']], [1, 25000, 130000], 'void ditampilkan terpisah, tidak dihitung');
        $m = ReportService::run($o, 'sales', ['from' => '2026-12-01', 'to' => '2026-12-31', 'group' => 'month']);
        eq([count($m['rows']), $m['rows'][0]['period'], $m['rows'][0]['net']], [1, '2026-12', 130000], 'bulanan');
        eq(ReportService::run($o, 'sales', ['from' => '2026-12-01', 'to' => '2026-12-31', 'method' => 'qris'])['totals']['sales'], 50000, 'filter metode');
        eq(ReportService::run($o, 'sales', ['from' => '2026-12-01', 'to' => '2026-12-31', 'cashier_id' => 1])['totals']['sales'], 25000, 'filter kasir (ID)');
        eq(ReportService::run($o, 'sales', ['from' => '2026-12-20', 'to' => '2026-12-20', 'method' => 'cash'])['totals']['net'], 5000, 'tanggal tunggal + metode');
        eq(ReportService::run($o, 'sales', ['from' => '2026-12-20', 'to' => '2026-12-20'])['rows'][0]['period'], '2026-12-20', 'batas akhir tanggal inklusif');
        eq(ReportService::run($o, 'sales', ['from' => '2026-11-01', 'to' => '2026-11-30'])['rows'], [], 'periode kosong');

        $pf = ReportService::run($o, 'profit', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        eq([$pf['totals']['net_sales'], $pf['totals']['cogs'], $pf['totals']['gross_profit']], [130000, 66000, 64000], 'laba kotor = bersih - HPP (retur mengurangi HPP juga)');
        eq([$pf['totals']['unknown_cost_revenue'], $pf['totals']['gross_profit_known']], [30000, 34000], 'HPP belum diketahui dipisah');
        eq([$pf['unknown_cost']['product_count'], $pf['unknown_cost']['products'][0]['name'], $pf['unknown_cost']['products'][0]['revenue']], [1, 'Tanpa HPP', 30000], 'produk HPP 0 ditandai');

        $pr = ReportService::run($o, 'products', ['from' => '2026-12-01', 'to' => '2026-12-31', 'limit' => 2]);
        eq(count($pr['rows']), 2, 'limit');
        eq([$pr['rows'][0]['name'], (float) $pr['rows'][0]['qty']], ['Kabel NYM 2x1.5', 10.0], 'terlaris menurut jumlah');
        $ps = ReportService::run($o, 'products', ['from' => '2026-12-01', 'to' => '2026-12-31', 'by' => 'revenue']);
        eq([$ps['rows'][0]['name'], $ps['rows'][0]['revenue'], $ps['rows'][1]['name'], $ps['rows'][1]['revenue']], ['Kabel NYM 2x1.5', 50000, 'MCB 10A', 50000], 'menurut nilai bersih dari retur (MCB 50.000 setelah retur 25.000 + bon 25.000; seri diurutkan nama)');

        $ca = ReportService::run($o, 'cashiers', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        eq(array_map(fn($r) => [$r['cashier'], $r['transactions'], $r['sales'], $r['returns'], $r['net']], $ca['rows']), [['Kasir', 3, 130000, 25000, 105000], ['Pemilik', 1, 25000, 0, 25000]], 'per kasir');

        $st = ReportService::run($o, 'stock', []);
        eq($st['totals']['value'], 270000 + 18 * 18000 + 0, 'nilai persediaan');
        eq($st['cost_unknown_count'], 1, 'stok HPP belum diketahui ditandai');
        eq(ReportService::run($o, 'stock', ['category_id' => 99999])['rows'], [], 'filter kategori');

        $d = ReportService::run($o, 'debts', []);
        eq([$d['receivable_total'], $d['receivable_overdue'], $d['payable_total']], [25000, 0, 0], 'piutang dari faktur bon terbuka');
        eq($d['rows'][0]['name'], 'Budi', 'rincian per pelanggan');
        Db::run("UPDATE sales SET due_date = '2026-12-01' WHERE method = 'bon'");
        eq(ReportService::run($o, 'debts', [])['receivable_overdue'], 25000, 'lewat jatuh tempo');
        PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2026-12-25', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 18000]]]);
        eq(ReportService::run($o, 'debts', [])['payable_total'], 18000, 'hutang supplier');

        $cf = ReportService::run($o, 'cashflow', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        $ledger = 0;
        foreach (Db::all('SELECT direction, amount FROM cash_entries') as $e) {
            $ledger += $e['direction'] === 'in' ? (int) $e['amount'] : -(int) $e['amount'];
        }
        eq($cf['closing_balance'], $ledger, 'saldo kas laporan = buku kas');
        eq(array_sum(array_column($cf['rows'], 'net')) + $cf['opening_balance'], $ledger, 'selisih per periode konsisten');
        $cat = [];
        foreach ($cf['by_category'] as $x) {
            $cat[$x['category'] . '/' . $x['direction']] = $x['amount'];
        }
        eq($cat['Penjualan Tunai/in'] ?? 0, 105000, 'kas masuk penjualan tunai (S1+S4+S5)');
        eq($cat['Void Penjualan/out'] ?? 0, 25000, 'kas keluar void');

        $db = ReportService::dashboard($o, []);
        eq([$db['today']['sales'], $db['today']['returns'], $db['today']['net_sales'], $db['today']['transactions']], [30000, 25000, 5000, 1], 'dashboard hari ini (WIB)');
        eq($db['today']['unknown_cost_revenue'], 30000, 'dashboard menandai HPP belum diketahui');
        eq(count($db['chart']['points']), 7, 'grafik 7 hari terisi nol');
        eq([$db['chart']['points'][5]['date'], $db['chart']['points'][5]['net'], $db['chart']['points'][6]['net'], $db['chart']['points'][0]['net']], ['2026-12-19', 125000, 5000, 0], 'titik grafik');
        eq(count(ReportService::dashboard($o, ['days' => 30])['chart']['points']), 30, 'grafik 30 hari');
        eq([$db['top_products']['period']['days'], $db['top_products']['period']['from'], $db['top_products']['period']['to']], [7, '2026-12-14', '2026-12-20'], 'periode top produk sama dengan grafik');
        eq(str_contains($db['top_products']['period']['label'], '7 hari terakhir'), true, 'label periode');
        eq(str_contains(ReportService::dashboard($o, ['days' => 14])['top_products']['period']['label'], '14 hari terakhir'), true, 'label ikut pilihan');
        eq(count($db['top_products']['items']) <= 5, true, 'maksimal 5');
        eq($db['low_stock']['count'], 1, 'stok menipis (MCB 18 <= 30)');
        eq([$db['receivable']['total'], $db['receivable']['overdue_total'], $db['receivable']['overdue_invoices']], [25000, 25000, 1], 'piutang & bon jatuh tempo');
        eq($db['unknown_cost_products'], 1, 'jumlah produk HPP belum diketahui');
        throws(DomainError::class, fn() => ReportService::dashboard($o, ['days' => 10]), '7, 14');

        throws(ForbiddenError::class, fn() => ReportService::run($c, 'sales', []));
        throws(ForbiddenError::class, fn() => ReportService::dashboard($c, []));
        throws(ForbiddenError::class, fn() => ReportService::csv($c, 'sales', []));
        throws(DomainError::class, fn() => ReportService::run($o, 'sales', ['from' => '2026-12-31', 'to' => '2026-12-01']), 'Tanggal awal');
        throws(DomainError::class, fn() => ReportService::run($o, 'sales', ['from' => '31-12-2026']), 'tidak valid');
        throws(DomainError::class, fn() => ReportService::run($o, 'sales', ['group' => 'tahun']), 'harian');
        throws(DomainError::class, fn() => ReportService::run($o, 'sales', ['method' => 'kartu']), 'Metode');
        throws(DomainError::class, fn() => ReportService::run($o, 'sales', ['from' => '2020-01-01', 'to' => '2026-12-31']), 'maksimal');
        throws(DomainError::class, fn() => ReportService::run($o, 'rahasia', []), 'tidak dikenal');
    });
});

/** Dunia acak: banyak transaksi campuran. Kembalikan [owner, cashier]. */
function random_world(int $seed, int $days = 100, int $opsPerDay = 4): array
{
    mt_srand($seed);
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\SettingsService::update($o, ['tax_enabled' => 1, 'tax_rate' => 11, 'rounding' => 100]);
    Db::run('UPDATE products SET stock = 1000000');
    $p3 = (int) newProduct($o, ['name' => 'Tanpa HPP', 'price' => 10000, 'cost' => 0, 'allow_decimal' => false, 'stock' => '100000'])['id'];
    $p4 = (int) newProduct($o, ['name' => 'Meteran', 'price' => 12345, 'cost' => 8000.5, 'allow_decimal' => true, 'stock' => '100000'])['id'];
    $pids = [1, 2, $p3, $p4];
    $start = strtotime('2026-10-01');
    for ($d = 0; $d < $days; $d++) {
        $date = date('Y-m-d', $start + $d * 86400);
        for ($k = 0; $k < $opsPerDay; $k++) {
            $iso = sprintf('%sT%02d:%02d:00+07:00', $date, mt_rand(8, 20), mt_rand(0, 59));
            atWib($iso, function () use ($o, $c, $pids) {
                $roll = mt_rand(1, 100);
                try {
                    if ($roll <= 72) {
                        $items = [];
                        foreach ((array) array_rand(array_flip($pids), mt_rand(1, 3)) as $pid) {
                            $pid = (int) $pid;
                            $dec = in_array($pid, [1, $pids[3]], true);
                            $qty = $dec ? mt_rand(1, 400) / 10 : mt_rand(1, 6);
                            $items[] = ['product_id' => $pid, 'qty' => (string) $qty, 'discount' => 0];
                        }
                        $method = ['cash', 'qris', 'transfer', 'bon'][mt_rand(0, 3)];
                        $actor = mt_rand(0, 2) === 0 ? $o : $c;
                        $in = ['method' => $method, 'items' => $items, 'received' => 50000000];
                        if ($method === 'bon') {
                            $in['customer_id'] = 1;
                        }
                        if ($actor['role'] === 'owner' && mt_rand(0, 3) === 0) {
                            $in['discount_type'] = 'rp';
                            $in['discount_value'] = 500;
                        }
                        SaleService::checkout($actor, $in);
                    } elseif ($roll <= 80) {
                        $ids = Db::all("SELECT id FROM sales WHERE status = 'completed'");
                        if ($ids) {
                            SaleService::void($o, (int) $ids[mt_rand(0, count($ids) - 1)]['id'], 'uji acak');
                        }
                    } elseif ($roll <= 92) {
                        $its = Db::all("SELECT si.id, si.qty, si.returned_qty FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.status = 'completed' AND si.qty > si.returned_qty");
                        if ($its) {
                            $it = $its[mt_rand(0, count($its) - 1)];
                            $left = (float) $it['qty'] - (float) $it['returned_qty'];
                            $dec = fmod((float) $it['qty'], 1.0) != 0.0;
                            $q = $dec ? round($left * mt_rand(1, 10) / 10, 1) : mt_rand(1, (int) $left);
                            if ($q > 0) {
                                SaleService::returnItem($o, (int) $it['id'], (string) $q);
                            }
                        }
                    } elseif ($roll <= 97) {
                        $bal = DebtService::customerBalance(1);
                        if ($bal > 0) {
                            DebtService::payCustomer($c, 1, mt_rand(1, $bal), ['cash', 'qris'][mt_rand(0, 1)]);
                        }
                    } else {
                        \Kasirku\CashService::manual($o, mt_rand(0, 1) ? 'in' : 'out', 'Lain-lain', 'uji acak', mt_rand(1000, 90000));
                    }
                } catch (DomainError $e) {
                    // aksi acak yang tidak sah (mis. melebihi saldo) dilewati; yang diuji adalah angka laporannya
                }
            });
        }
    }
    return [$o, $c];
}

function reconcile_world(array $o, int $seed): void
{
    $all = ['from' => '2026-09-01', 'to' => '2027-03-31'];
    $msg = " (seed $seed)";
    // --- hitung ulang SENDIRI dari tabel mentah, tanpa memakai SQL laporan
    $sales = Db::all('SELECT * FROM sales');
    $byId = [];
    foreach ($sales as $s) {
        $byId[(int) $s['id']] = $s;
    }
    $expSales = 0; $expTax = 0; $expN = 0; $expVoid = 0; $expVoidN = 0; $perMonth = []; $perCashier = []; $perMethod = [];
    foreach ($sales as $s) {
        if ($s['status'] === 'void') {
            $expVoid += (int) $s['total']; $expVoidN++;
            continue;
        }
        $expSales += (int) $s['total']; $expTax += (int) $s['tax']; $expN++;
        $m = substr($s['sold_at'], 0, 7);
        $perMonth[$m] = ($perMonth[$m] ?? 0) + (int) $s['total'];
        $perCashier[(int) $s['cashier_id']] = ($perCashier[(int) $s['cashier_id']] ?? 0) + (int) $s['total'];
        $perMethod[$s['method']] = ($perMethod[$s['method']] ?? 0) + (int) $s['total'];
    }
    $expRet = 0; $expRetTax = 0; $expRetCogs = 0; $expRetUnk = 0; $retMonth = [];
    foreach (Db::all('SELECT r.*, si.unit_cost FROM sale_returns r JOIN sale_items si ON si.id = r.sale_item_id') as $r) {
        $s = $byId[(int) $r['sale_id']];
        if ($s['status'] !== 'completed') {
            continue;
        }
        $expRet += (int) $r['refund_amount'];
        $tax = (int) $s['total'] > 0 ? rnd_div((int) $r['refund_amount'], (int) $s['tax'], (int) $s['total']) : 0;
        $expRetTax += $tax;
        $expRetCogs += cogs_of($r['qty'], $r['unit_cost']);
        $expRetUnk += (float) $r['unit_cost'] == 0.0 ? (int) $r['refund_amount'] - $tax : 0;
        $m = substr($r['created_at'], 0, 7);
        $retMonth[$m] = ($retMonth[$m] ?? 0) + (int) $r['refund_amount'];
    }
    $expCogs = 0; $expUnk = 0;
    foreach (Db::all('SELECT si.*, s.total st, s.tax stax FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE s.status = \'completed\'') as $i) {
        $expCogs += cogs_of($i['qty'], $i['unit_cost']);
        if ((float) $i['unit_cost'] == 0.0) {
            $expUnk += (int) $i['paid_line'] - ((int) $i['st'] > 0 ? rnd_div((int) $i['paid_line'], (int) $i['stax'], (int) $i['st']) : 0);
        }
    }

    // --- 1. total penjualan laporan = jumlah faktur - retur - void
    $r = ReportService::run($o, 'sales', $all + ['include_void' => '1']);
    eq([$r['totals']['sales'], $r['totals']['returns'], $r['totals']['net']], [$expSales, $expRet, $expSales - $expRet], 'penjualan/retur/bersih' . $msg);
    eq([$r['totals']['transactions'], $r['totals']['void_count'], $r['totals']['void_total']], [$expN, $expVoidN, $expVoid], 'jumlah transaksi & void' . $msg);
    eq(array_sum(array_column($r['rows'], 'sales')), $expSales, 'jumlah baris harian = total' . $msg);
    eq([$expN > 100, $expVoidN > 0, $expRet > 0], [true, true, true], 'data acak cukup beragam (transaksi=' . $expN . ', void=' . $expVoidN . ', retur=' . $expRet . ')' . $msg);
    $mon = ReportService::run($o, 'sales', $all + ['group' => 'month']);
    foreach ($mon['rows'] as $row) {
        eq([$row['sales'], $row['returns']], [$perMonth[$row['period']] ?? 0, $retMonth[$row['period']] ?? 0], 'bulan ' . $row['period'] . $msg);
    }
    foreach ($perMethod as $method => $sum) {
        eq(ReportService::run($o, 'sales', $all + ['method' => $method])['totals']['sales'], $sum, "metode $method" . $msg);
    }
    $caTot = ReportService::run($o, 'cashiers', $all);
    eq($caTot['totals']['sales'], $expSales, 'jumlah per kasir = total' . $msg);
    eq($caTot['totals']['returns'], $expRet, 'retur per kasir = total' . $msg);
    foreach ($caTot['rows'] as $row) {
        eq($row['sales'], $perCashier[$row['cashier_id']] ?? 0, 'kasir ' . $row['cashier_id'] . $msg);
    }

    // --- 2. laba
    $pf = ReportService::run($o, 'profit', $all);
    $net = $expSales - $expRet;
    eq([$pf['totals']['net_sales'], $pf['totals']['tax'], $pf['totals']['cogs']], [$net, $expTax - $expRetTax, $expCogs - $expRetCogs], 'laba: bersih/PPN/HPP' . $msg);
    eq($pf['totals']['gross_profit'], $net - ($expTax - $expRetTax) - ($expCogs - $expRetCogs), 'laba kotor' . $msg);
    eq($pf['totals']['unknown_cost_revenue'], $expUnk - $expRetUnk, 'pendapatan HPP belum diketahui' . $msg);
    eq(array_sum(array_column($pf['rows'], 'gross_profit')), $pf['totals']['gross_profit'], 'laba per hari dijumlah = total' . $msg);

    // --- 3. saldo kas laporan = buku kas
    $ledger = 0;
    foreach (Db::all('SELECT direction, amount FROM cash_entries') as $e) {
        $ledger += $e['direction'] === 'in' ? (int) $e['amount'] : -(int) $e['amount'];
    }
    $cf = ReportService::run($o, 'cashflow', $all);
    eq($cf['closing_balance'], $ledger, 'saldo kas laporan = buku kas' . $msg);
    $cfMid = ReportService::run($o, 'cashflow', ['from' => '2026-11-01', 'to' => '2026-11-30']);
    eq($cfMid['closing_balance'] - $cfMid['opening_balance'], $cfMid['totals']['net'], 'arus kas satu bulan konsisten' . $msg);
    $before = 0; $upto = 0;
    foreach (Db::all('SELECT direction, amount, entry_at FROM cash_entries') as $e) {
        $v = $e['direction'] === 'in' ? (int) $e['amount'] : -(int) $e['amount'];
        $before += $e['entry_at'] < '2026-11-01 00:00:00' ? $v : 0;
        $upto += $e['entry_at'] < '2026-12-01 00:00:00' ? $v : 0;
    }
    eq([$cfMid['opening_balance'], $cfMid['closing_balance']], [$before, $upto], 'saldo awal/akhir bulan = buku kas dihitung ulang' . $msg);

    // --- 4. piutang laporan = jumlah faktur bon terbuka
    $open = 0;
    foreach ($sales as $s) {
        if ($s['method'] === 'bon' && $s['status'] === 'completed') {
            $open += max(0, (int) $s['total'] - (int) $s['returned_total'] - (int) $s['paid_total']);
        }
    }
    $d = ReportService::run($o, 'debts', []);
    eq($d['receivable_total'], $open, 'piutang = faktur bon terbuka' . $msg);
    eq($d['receivable_total'], DebtService::customerBalance(1), 'piutang = saldo pelanggan' . $msg);
    eq($open > 0, true, 'ada piutang di data acak' . $msg);

    // --- 5. persediaan: nilai = stok x HPP; stok = jumlah mutasi
    $val = 0;
    foreach (Db::all('SELECT stock, cost FROM products WHERE active = 1') as $p) {
        $val += cogs_of($p['stock'], $p['cost']);
    }
    eq(ReportService::run($o, 'stock', [])['totals']['value'], $val, 'nilai persediaan' . $msg);
}

t('Rekonsiliasi laporan dengan data acak (2 seed): penjualan, retur, void, laba, kas, piutang, persediaan', function () {
    foreach ([20261220, 77] as $seed) {
        [$o] = random_world($seed);
        reconcile_world($o, $seed);
    }
});
t('CSV laporan: BOM UTF-8, pemisah ;, angka tanpa ribuan (desimal koma), nama dengan koma/kutip/baris baru, anti rumus', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $tricky = "Kabel \"Super\", 2x1,5; uji\nbaris baru";
    $n = newProduct($o, ['name' => $tricky, 'price' => 1234567, 'cost' => 1000000.5, 'allow_decimal' => true, 'stock' => '1234.5']);
    $f = newProduct($o, ['name' => '=HYPERLINK("http://x")', 'price' => 1000, 'cost' => 500, 'allow_decimal' => false, 'stock' => '3']);
    $raw = ReportService::csv($o, 'stock', [])->body;
    eq(substr($raw, 0, 3), "\xEF\xBB\xBF", 'BOM UTF-8');
    eq(substr_count($raw, "\r\n") >= 4, true, 'akhir baris CRLF');
    $fh = fopen('php://memory', 'w+');
    fwrite($fh, substr($raw, 3));
    rewind($fh);
    $rows = [];
    while (($r = fgetcsv($fh, 0, ';', '"', '')) !== false) {
        $rows[] = $r;
    }
    eq($rows[0], ['Kode', 'Produk', 'Kategori', 'Satuan', 'Stok', 'Harga Beli', 'Nilai', 'Catatan'], 'judul kolom');
    $byName = [];
    foreach (array_slice($rows, 1) as $r) {
        $byName[$r[1]] = $r;
    }
    eq(isset($byName[$tricky]), true, 'nama dengan koma, titik koma, kutip, dan baris baru kembali utuh');
    eq($byName[$tricky][4], '1234,5', 'stok desimal memakai koma, tanpa ribuan');
    eq($byName[$tricky][5], '1000000,5', 'harga beli desimal memakai koma');
    eq($byName[$tricky][6], '1234500617', 'nilai bulat tanpa titik ribuan (1234,5 x 1000000,5)');
    eq(isset($byName["'=HYPERLINK(\"http://x\")"]), true, 'sel teks berawalan = diberi awalan agar tidak jadi rumus');
    eq(array_sum(array_map(fn($r) => str_contains($r[6], '.') || str_contains($r[6], ',') ? 1 : 0, array_slice($rows, 1))), 0, 'tidak ada pemisah ribuan/desimal di kolom uang');
    eq(end($rows)[1], 'Total', 'baris total');
    // unit: Csv langsung
    eq(Csv::cell(-5000, 'money'), '-5000', 'angka negatif');
    eq(Csv::cell('12.500', 'qty'), '12,5', 'qty tanpa nol di belakang');
    eq(Csv::cell('3.000', 'qty'), '3', 'qty bulat');
    eq(Csv::cell('a;b', 'text'), '"a;b"', 'kutip bila ada ;');
    eq(Csv::cell('-x', 'text'), "'-x", 'teks berawalan -');
    eq(Csv::cell(null), '', 'null kosong');
    // semua laporan bisa diekspor
    foreach (['sales', 'profit', 'products', 'cashiers', 'stock', 'debts', 'cashflow'] as $name) {
        $resp = ReportService::csv($o, $name, ['from' => '2026-01-01', 'to' => '2026-12-31']);
        eq([str_starts_with($resp->body, "\xEF\xBB\xBF"), str_starts_with($resp->contentType, 'text/csv'), str_ends_with($resp->filename, '.csv')], [true, true, true], "ekspor $name");
    }
});

t('Audit log: hanya Pemilik; filter pengguna, jenis aksi, entitas, tanggal; urutan terbaru; paginasi', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    atWib('2026-12-10T09:00:00+07:00', function () use ($o, $c) {
        SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    });
    atWib('2026-12-11T09:00:00+07:00', function () use ($o, $c) {
        $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
        SaleService::void($o, (int) $s['id'], 'uji');
    });
    throws(ForbiddenError::class, fn() => AuditService::list($c, []));
    throws(ForbiddenError::class, fn() => AuditService::actions($c));
    $all = AuditService::list($o, []);
    eq($all['total'] >= 4, true, 'ada catatan');
    eq($all['rows'][0]['id'] > $all['rows'][1]['id'], true, 'terbaru dulu');
    $sales = AuditService::list($o, ['action' => 'sale_create']);
    eq([$sales['total'], $sales['rows'][0]['user_name'], $sales['rows'][0]['entity']], [2, 'Kasir', 'sale'], 'filter jenis aksi');
    eq(AuditService::list($o, ['user_id' => 1, 'action' => 'sale_void'])['total'], 1, 'filter pengguna + aksi');
    eq(AuditService::list($o, ['user_id' => 2, 'action' => 'sale_void'])['total'], 0, 'kasir tidak membatalkan');
    eq(AuditService::list($o, ['action' => 'sale_create', 'from' => '2026-12-11', 'to' => '2026-12-11'])['total'], 1, 'filter satu tanggal (inklusif)');
    eq(AuditService::list($o, ['action' => 'sale_create', 'from' => '2026-12-12'])['total'], 0, 'setelah tanggal');
    eq(AuditService::list($o, ['entity' => 'sale', 'entity_id' => '1'])['total'] >= 1, true, 'filter entitas');
    eq(isset($sales['rows'][0]['after']['invoice']), true, 'detail sesudah ter-decode');
    $p = AuditService::list($o, ['per_page' => 2, 'page' => 2]);
    eq([count($p['rows']), $p['page'], $p['per_page']], [2, 2, 2], 'paginasi');
    eq(count(AuditService::list($o, ['per_page' => 100000])['rows']) <= 200, true, 'batas per halaman 200');
    eq(in_array('sale_void', AuditService::actions($o), true), true, 'daftar jenis aksi');
    throws(DomainError::class, fn() => AuditService::list($o, ['from' => 'kemarin']), 'tidak valid');
});
t('pembayaran bon dialokasikan ke faktur tertua; tidak boleh melebihi saldo', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $a = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);
    $b = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 2)]]);
    $r = DebtService::payCustomer($c, 1, 30000);
    eq($r['balance'], 45000, 'sisa saldo');
    eq((int) Db::one('SELECT paid_total p FROM sales WHERE id=?', [$a['id']])['p'], 25000, 'faktur 1 lunas');
    eq((int) Db::one('SELECT paid_total p FROM sales WHERE id=?', [$b['id']])['p'], 5000, 'faktur 2 sebagian');
    throws(DomainError::class, fn() => DebtService::payCustomer($c, 1, 50000), 'melebihi');
    throws(ForbiddenError::class, fn() => DebtService::paySupplier($c, 1, 1000));
});

t('opname: draft tidak mengubah stok; final memakai selisih sehingga penjualan di sela tidak tertimpa', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $cnt = StockService::createCount($o);
    $rows = [['product_id' => 2, 'physical' => 22, 'note' => 'Selisih']];
    StockService::saveCount($o, $cnt['id'], $rows, false);
    eq(stock(2), '20.000', 'draft tidak mengubah stok');
    SaleService::checkout($c, ['method' => 'cash', 'received' => 50000, 'items' => [item(2, 2)]]);
    StockService::saveCount($o, $cnt['id'], $rows, true);
    eq(stock(2), '20.000', 'stok = 18 + (22-20)');
    throws(DomainError::class, fn() => StockService::saveCount($o, $cnt['id'], $rows, true), 'sudah difinalisasi');
});

t('penyesuaian stok manual: alasan wajib, tidak boleh minus, kasir dilarang', function () {
    [$o, $c] = fixtures();
    StockService::adjust($o, 2, -2, 'Rusak');
    eq(stock(2), '18.000', 'stok');
    throws(DomainError::class, fn() => StockService::adjust($o, 2, -999, 'Rusak'), 'minus');
    throws(DomainError::class, fn() => StockService::adjust($o, 2, -1, ' '), 'alasan');
    throws(DomainError::class, fn() => StockService::adjust($o, 2, '0.5', 'x'), 'bulat');
    StockService::adjust($o, 1, '0.5', 'Sisa potongan');
    eq(stock(1), '100.500', 'stok kabel');
    throws(ForbiddenError::class, fn() => StockService::adjust($c, 2, 1, 'x'));
});

t('shift: uang seharusnya = modal + kas tunai; tidak bisa buka dua kali', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    SaleService::checkout($c, ['method' => 'cash', 'received' => 50000, 'items' => [item(2, 2)]]);
    SaleService::checkout($c, ['method' => 'qris', 'items' => [item(2, 1)]]);
    throws(DomainError::class, fn() => ShiftService::open($c, 1000), 'aktif');
    $r = ShiftService::close($c, 240000);
    eq($r['expected'], 250000, 'seharusnya');
    eq($r['difference'], -10000, 'selisih');
    ShiftService::open($c, 100000);
});

t('kas: koreksi lewat entri pembalik, otomatis tidak bisa dikoreksi, kasir dilarang', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $id = CashService::manual($o, 'out', 'Operasional', 'Beli kantong', 10000);
    CashService::reverse($o, $id, 'Salah input');
    throws(DomainError::class, fn() => CashService::reverse($o, $id, 'lagi'), 'sudah dikoreksi');
    SaleService::checkout($c, ['method' => 'cash', 'received' => 50000, 'items' => [item(2, 2)]]);
    $sys = (int) Db::one('SELECT id FROM cash_entries WHERE is_system = 1 LIMIT 1')['id'];
    throws(DomainError::class, fn() => CashService::reverse($o, $sys, 'x'), 'otomatis');
    throws(ForbiddenError::class, fn() => CashService::manual($c, 'in', 'Modal', 'x', 1000));
});

t('produk nonaktif tidak bisa dijual (pengganti hapus produk)', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run('UPDATE products SET active = 0 WHERE id = 2');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'items' => [item(2, 1)]]), 'nonaktif');
    eq(stock(2), '20.000', 'stok tetap');
    eq(count_of('sales'), 0, 'tidak ada penjualan');
});

t('pembayaran hutang supplier: saldo turun, kas keluar, tidak boleh melebihi saldo', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-10', 'items' => [['product_id' => 1, 'qty' => 100, 'unit_cost' => 4000]]]);
    $r = DebtService::paySupplier($o, 1, 150000);
    eq($r['balance'], 250000, 'sisa hutang');
    eq((int) Db::one("SELECT amount a FROM cash_entries WHERE source_type = 'supplier_payment'")['a'], 150000, 'kas keluar');
    throws(DomainError::class, fn() => DebtService::paySupplier($o, 1, 300000), 'melebihi');
});

t('auth: login, sesi, batas percobaan, ganti password', function () {
    fixtures();
    [$user, $token] = Auth::login('owner', PASSWORD);
    eq($user['must_change_password'], true, 'wajib ganti password');
    eq(Auth::userFromToken($token)['username'], 'owner', 'sesi valid');
    Auth::logout($token);
    eq(Auth::userFromToken($token), null, 'sesi dihapus');
    throws(DomainError::class, fn() => Auth::changePassword($user, PASSWORD, '12345678'), 'mudah ditebak');
    throws(DomainError::class, fn() => Auth::changePassword($user, 'salah', 'PasswordBaru99'), 'saat ini salah');
    Auth::changePassword($user, PASSWORD, 'PasswordBaru99');
    eq((int) Db::one('SELECT must_change_password m FROM users WHERE id=1')['m'], 0, 'flag direset');
    throws(AuthError::class, fn() => Auth::login('owner', PASSWORD), 'salah');
    for ($i = 0; $i < 4; $i++) {
        try {
            Auth::login('owner', 'ngawur');
        } catch (AuthError $e) {
        }
    }
    throws(TooManyAttempts::class, fn() => Auth::login('owner', 'PasswordBaru99'), 'Terlalu banyak');
});

// ---------- Idempotency & konkurensi (Langkah 2A) ----------

/** Jalankan beberapa pekerja PHP paralel; tiap pekerja = satu proses terpisah dengan koneksi DB sendiri. */
function spawnWorkers(array $jobs, float $delay = 1.5): array
{
    $ini = php_ini_loaded_file();
    $startAt = microtime(true) + $delay;
    $procs = [];
    foreach ($jobs as $i => $job) {
        $job['start_at'] = $startAt + ($job['offset'] ?? 0);
        $cmd = [PHP_BINARY];
        if ($ini) {
            array_push($cmd, '-c', $ini);
        }
        array_push($cmd, __DIR__ . '/worker.php', json_encode($job));
        $p = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        if (!is_resource($p)) {
            throw new Exception('Gagal menjalankan proses pekerja.');
        }
        $procs[$i] = [$p, $pipes];
    }
    $out = [];
    foreach ($procs as $i => [$p, $pipes]) {
        $stdout = stream_get_contents($pipes[1]);
        $stderr = stream_get_contents($pipes[2]);
        fclose($pipes[1]);
        fclose($pipes[2]);
        proc_close($p);
        $r = json_decode((string) $stdout, true);
        if (!is_array($r)) {
            throw new Exception("Pekerja $i tidak mengembalikan JSON. stdout=[$stdout] stderr=[$stderr]");
        }
        $out[$i] = $r;
    }
    return $out;
}

function idem(array $actor, string $key, array $payload, callable $fn): array
{
    return \Kasirku\Idempotency::execute($actor, $key, \Kasirku\Idempotency::fingerprint('POST', 'sales', json_encode($payload)), $fn);
}

t('Idempotency: permintaan sama dua kali = satu penjualan, respons sama', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]];
    $fn = fn() => SaleService::checkout($c, $p);
    [$code1, $body1, $re1] = idem($c, 'kunci-tes-0001', $p, $fn);
    [$code2, $body2, $re2] = idem($c, 'kunci-tes-0001', $p, $fn);
    eq($re1, false, 'pertama bukan replay');
    eq($re2, true, 'kedua replay');
    eq($body2, $body1, 'isi respons identik');
    eq(count_of('sales'), 1, 'hanya satu penjualan');
    eq(stock(2), 18, 'stok berkurang sekali');
    eq(count_of('cash_entries'), 1, 'kas: hanya satu entri penjualan');
});

t('Idempotency: kunci sama, isi beda ditolak; kunci berbeda = transaksi baru', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p1 = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]];
    $p2 = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 3)]];
    idem($c, 'kunci-tes-0002', $p1, fn() => SaleService::checkout($c, $p1));
    throws(DomainError::class, fn() => idem($c, 'kunci-tes-0002', $p2, fn() => SaleService::checkout($c, $p2)), 'sudah dipakai');
    eq(stock(2), 19, 'permintaan beda tidak dijalankan');
    idem($c, 'kunci-tes-0003', $p1, fn() => SaleService::checkout($c, $p1));
    eq(count_of('sales'), 2, 'kunci baru = penjualan baru');
});

t('Idempotency: gagal lalu coba lagi dengan kunci sama tetap berjalan (tidak ada kunci nyangkut)', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p = ['method' => 'cash', 'received' => 1, 'items' => [item(2, 1)]]; // uang kurang
    throws(DomainError::class, fn() => idem($c, 'kunci-tes-0004', $p, fn() => SaleService::checkout($c, $p)));
    eq(count_of('idempotency_keys'), 0, 'kunci dilepas saat gagal');
    eq(stock(2), 20, 'stok utuh');
    $p['received'] = 25000;
    // payload beda → fingerprint beda, tapi kunci sudah bebas sehingga boleh dipakai ulang
    idem($c, 'kunci-tes-0004', $p, fn() => SaleService::checkout($c, $p));
    eq(count_of('sales'), 1, 'penjualan tercatat');
});

t('Idempotency: kunci dipisah per pengguna; format kunci divalidasi', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]];
    idem($c, 'kunci-sama-001', $p, fn() => SaleService::checkout($c, $p));
    [, , $replay] = idem($o, 'kunci-sama-001', $p, fn() => SaleService::checkout($o, $p));
    eq($replay, false, 'pengguna lain tidak ikut replay');
    eq(count_of('sales'), 2, 'dua penjualan');
    throws(DomainError::class, fn() => idem($c, 'pendek', $p, fn() => 1), 'tidak valid');
    throws(DomainError::class, fn() => idem($c, 'ada spasi dan simbol!!', $p, fn() => 1), 'tidak valid');
});

t('Idempotency: request kedua datang saat yang pertama masih diproses -> satu penjualan, respons sama', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $sale = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]];
    $jobs = [
        ['user_id' => 2, 'key' => 'kunci-konkuren-1', 'sale' => $sale, 'sleep' => 2.0],               // yang pertama: menahan transaksi 2 detik
        ['user_id' => 2, 'key' => 'kunci-konkuren-1', 'sale' => $sale, 'offset' => 0.5],             // datang saat yang pertama masih jalan
        ['user_id' => 2, 'key' => 'kunci-konkuren-1', 'sale' => $sale, 'offset' => 0.8],
    ];
    $r = spawnWorkers($jobs);
    foreach ($r as $i => $x) {
        if (!$x['ok']) {
            throw new Exception("Pekerja $i gagal: " . $x['class'] . ' ' . $x['error']);
        }
    }
    eq(count_of('sales'), 1, 'hanya satu penjualan');
    eq(stock(2), 18, 'stok berkurang sekali');
    eq(count(array_unique(array_column($r, 'body'))), 1, 'semua respons identik');
    eq(count(array_filter($r, fn($x) => $x['replay'] === false)), 1, 'tepat satu yang mengeksekusi');
    eq(count(array_filter($r, fn($x) => $x['replay'] === true)), 2, 'sisanya replay');
});

t('Race: dua kasir menjual barang stok tinggal 1 -> hanya satu berhasil, stok tidak minus', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run('UPDATE products SET stock = 1 WHERE id = 2');
    $sale = ['method' => 'cash', 'received' => 25000, 'items' => [item(2, 1)]];
    $jobs = [];
    for ($i = 0; $i < 6; $i++) {
        $jobs[] = ['user_id' => $i % 2 === 0 ? 1 : 2, 'sale' => $sale];
    }
    $r = spawnWorkers($jobs);
    $ok = array_filter($r, fn($x) => $x['ok']);
    eq(count($ok), 1, 'tepat satu penjualan berhasil');
    foreach ($r as $x) {
        if (!$x['ok'] && stripos($x['error'], 'stok') === false) {
            throw new Exception('Penolakan bukan karena stok: ' . $x['class'] . ' ' . $x['error']);
        }
    }
    eq(stock(2), 0, 'stok tepat 0');
    eq(count_of('sales'), 1, 'satu penjualan tercatat');
    eq((int) Db::one("SELECT COUNT(*) c FROM stock_movements WHERE type='sale'")['c'], 1, 'satu mutasi stok');
});

t('Race: banyak kasir membuat faktur bersamaan -> nomor unik, berurutan, tanpa loncat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $sale = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]];
    $n = 8;
    $jobs = [];
    for ($i = 0; $i < $n; $i++) {
        $jobs[] = ['user_id' => $i % 2 === 0 ? 1 : 2, 'sale' => $sale];
    }
    $r = spawnWorkers($jobs);
    foreach ($r as $i => $x) {
        if (!$x['ok']) {
            throw new Exception("Pekerja $i gagal: " . $x['class'] . ' ' . $x['error']);
        }
    }
    $nums = array_column(Db::all('SELECT invoice_no FROM sales ORDER BY invoice_no'), 'invoice_no');
    eq(count($nums), $n, 'semua penjualan tercatat');
    eq(count(array_unique($nums)), $n, 'nomor faktur unik');
    $seq = array_map(fn($s) => (int) substr($s, -4), $nums);
    eq($seq, range(1, $n), 'berurutan tanpa loncat');
    eq(stock(2), 20 - $n, 'stok tepat');
    eq((int) Db::one("SELECT SUM(amount) s FROM cash_entries WHERE source_type='sale'")['s'], 25000 * $n, 'kas konsisten');
});

// ---------- PIN Pemilik & pengaturan izin (Langkah 2A-3) ----------

function reasonOf(callable $fn): string
{
    try {
        $fn();
    } catch (\Kasirku\PinRequiredError $e) {
        return $e->reason;
    } catch (Throwable $e) {
        return 'lain:' . $e::class;
    }
    return 'tidak-ada-error';
}

function audits(string $action): array
{
    return Db::all('SELECT * FROM audit_log WHERE action = ? ORDER BY id', [$action]);
}

t('PIN: hanya Pemilik, butuh password, PIN lemah ditolak, tersimpan ter-hash', function () {
    [$o, $c] = fixtures();
    throws(ForbiddenError::class, fn() => \Kasirku\PinService::set($c, PASSWORD, '482913'), 'Pemilik');
    throws(DomainError::class, fn() => \Kasirku\PinService::set($o, 'salah', '482913'), 'Password');
    foreach (['1234', '0000', '999999', '654321', '123456', '121212', '123123', '12345', '1234567', 'abcdef', '482 91'] as $weak) {
        throws(DomainError::class, fn() => \Kasirku\PinService::set($o, PASSWORD, $weak));
    }
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $h = Db::one('SELECT pin_hash FROM users WHERE id = 1')['pin_hash'];
    eq($h !== '482913' && password_verify('482913', $h), true, 'PIN ter-hash');
    eq(count(audits('pin_set')), 1, 'pembuatan PIN tercatat');
    eq(str_contains(json_encode(Db::all('SELECT * FROM audit_log')), '482913'), false, 'PIN tidak bocor ke audit');
});

t('Pengaturan izin: hanya Pemilik, nilai divalidasi, perubahan tercatat sebelum/sesudah', function () {
    [$o, $c] = fixtures();
    throws(ForbiddenError::class, fn() => \Kasirku\SettingsService::update($c, ['cashier_void' => 'free']));
    throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['cashier_void' => 'bebas']), 'salah satu');
    throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['cashier_max_discount_pct' => 150]));
    throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['cashier_max_discount_pct' => -1]));
    throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['tidak_ada' => 1]), 'tidak dikenal');
    eq(Settings::str('cashier_return'), 'pin', 'nilai awal aman: retur butuh PIN');
    eq(Settings::str('cashier_void'), 'pin', 'nilai awal aman: void butuh PIN');
    eq(Settings::str('cashier_max_discount_pct'), '0', 'nilai awal aman: diskon kasir 0%');
    \Kasirku\SettingsService::update($o, ['cashier_max_discount_pct' => '7.5', 'cashier_return' => 'off']);
    eq(Settings::str('cashier_max_discount_pct'), '7.5', 'tersimpan');
    eq(Settings::str('cashier_return'), 'off', 'tersimpan');
    $a = audits('settings_update');
    eq(count($a), 1, 'tercatat');
    eq(json_decode($a[0]['before_json'], true)['cashier_return'], 'pin', 'nilai sebelum');
    eq(json_decode($a[0]['after_json'], true)['cashier_return'], 'off', 'nilai sesudah');
});

t('Diskon kasir: di atas batas wajib PIN Pemilik; PIN salah ditolak dan tercatat; berhasil tercatat siapa-siapa', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $disc = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1000)]];
    // belum ada PIN dan belum diminta
    eq(reasonOf(fn() => SaleService::checkout($c, $disc)), 'pin_required', 'tanpa PIN');
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    eq(reasonOf(fn() => SaleService::checkout($c, $disc + ['owner_pin' => '111222'])), 'pin_invalid', 'PIN salah');
    eq(count_of('sales'), 0, 'tidak ada penjualan');
    eq(stock(2), 20, 'stok utuh');
    eq(count(audits('pin_failed')), 1, 'PIN salah tercatat walau transaksi dibatalkan');
    $s = SaleService::checkout($c, $disc + ['owner_pin' => '482913']);
    eq($s['total'], 24000, 'diskon diterapkan');
    $a = audits('pin_approval');
    eq(count($a), 1, 'pemakaian PIN tercatat');
    $after = json_decode($a[0]['after_json'], true);
    eq((int) $a[0]['user_id'], 2, 'kasir yang meminta');
    eq($after['approved_by'], 1, 'Pemilik yang menyetujui');
    eq($after['action'], 'discount', 'jenis tindakan');
    eq((int) $a[0]['entity_id'], (int) $s['id'], 'terkait transaksi');
    // Pemilik sendiri tidak butuh PIN
    SaleService::checkout($o, $disc);
    eq(count(audits('pin_approval')), 1, 'Pemilik tidak membuat catatan persetujuan');
});

t('Diskon kasir: batas persen dari pengaturan (di bawah batas tanpa PIN, di atas wajib PIN)', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    \Kasirku\SettingsService::update($o, ['cashier_max_discount_pct' => 5]);
    // MCB 25000: diskon 1250 = tepat 5% -> boleh; 1251 -> butuh PIN
    $ok = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1250)]]);
    eq($ok['total'], 23750, 'tepat di batas boleh');
    eq(reasonOf(fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1251)]])), 'pin_required', 'lewat batas');
    // diskon transaksi persen
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'discount_type' => 'percent', 'discount_value' => 5, 'items' => [item(2, 1)]]);
    eq(reasonOf(fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'discount_type' => 'percent', 'discount_value' => 6, 'items' => [item(2, 1)]])), 'pin_required', '6% lewat batas');
    // gabungan diskon baris + transaksi dihitung bersama
    eq(reasonOf(fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'discount_type' => 'percent', 'discount_value' => 3, 'items' => [item(2, 1, 750)]])), 'pin_required', 'gabungan > 5%');
    eq(count_of('sales'), 2, 'hanya dua yang lolos');
    eq(count(audits('pin_approval')), 0, 'di bawah batas tidak memakai PIN');
});

t('Retur & void oleh kasir mengikuti pengaturan: pin / off / free; PIN dicatat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $mk = fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]])['items'][0]['id'];
    $id = $mk();
    eq(reasonOf(fn() => SaleService::returnItem($c, $id, 1)), 'pin_required', 'retur tanpa PIN');
    eq(reasonOf(fn() => SaleService::returnItem($c, $id, 1, '', '000999')), 'pin_invalid', 'retur PIN salah');
    eq(stock(2), 18, 'stok belum berubah');
    SaleService::returnItem($c, $id, 1, 'rusak', '482913');
    eq(stock(2), 19, 'retur dengan PIN berhasil');
    $a = audits('pin_approval');
    eq(json_decode($a[0]['after_json'], true)['action'], 'return', 'tercatat sebagai retur');
    \Kasirku\SettingsService::update($o, ['cashier_return' => 'off']);
    $r = reasonOf(fn() => SaleService::returnItem($c, $id, 1, '', '482913'));
    eq($r, 'lain:' . ForbiddenError::class, 'mode off: ditolak walau PIN benar, bukan permintaan PIN');
    \Kasirku\SettingsService::update($o, ['cashier_return' => 'free']);
    SaleService::returnItem($c, $id, 1);
    eq(stock(2), 20, 'mode free: tanpa PIN');
    SaleService::returnItem($o, $mk(), 1); // Pemilik selalu boleh
    eq(count(audits('pin_approval')), 1, 'hanya satu pemakaian PIN yang tercatat');
});

t('PIN salah dibatasi: 5 kali per kasir lalu terkunci, berhasil mereset hitungan', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $disc = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1000)]];
    for ($i = 0; $i < 4; $i++) {
        eq(reasonOf(fn() => SaleService::checkout($c, $disc + ['owner_pin' => '111222'])), 'pin_invalid', "salah ke-$i");
    }
    SaleService::checkout($c, $disc + ['owner_pin' => '482913']); // berhasil -> reset
    for ($i = 0; $i < 5; $i++) {
        eq(reasonOf(fn() => SaleService::checkout($c, $disc + ['owner_pin' => '111222'])), 'pin_invalid', "setelah reset, salah ke-$i");
    }
    throws(\Kasirku\TooManyAttempts::class, fn() => SaleService::checkout($c, $disc + ['owner_pin' => '482913']), 'Terlalu banyak');
    eq(count_of('sales'), 1, 'tidak ada penjualan saat terkunci');
    // Pemilik tidak ikut terkunci
    SaleService::checkout($o, $disc);
    eq(count_of('sales'), 2, 'Pemilik tetap bisa');
});

t('PIN: belum ada PIN yang diatur -> PIN apa pun ditolak', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    eq(reasonOf(fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1000)], 'owner_pin' => '482913'])), 'pin_invalid');
});

// ---------- Void transaksi (Langkah 2A-4) ----------

function drawer(int $shiftId): int
{
    return (int) Db::one("SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END),0) n FROM cash_entries WHERE shift_id = ?", [$shiftId])['n'];
}

t('Void tunai: alasan wajib, stok & kas dibalik, transaksi tetap ada, tidak bisa dua kali', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 3), item(1, '2.5')]]);
    eq(stock(2), 17, 'stok setelah jual');
    $before = drawer(2);
    throws(DomainError::class, fn() => SaleService::void($o, (int) $s['id'], '   '), 'Alasan');
    throws(DomainError::class, fn() => SaleService::void($o, 99999, 'x'), 'tidak ditemukan');
    $r = SaleService::void($o, (int) $s['id'], 'Salah input barang');
    eq($r['status'], 'void', 'status');
    eq(stock(2), 20, 'stok MCB kembali');
    eq(stock(1), 100, 'stok kabel desimal kembali');
    eq(count_of('sales'), 1, 'transaksi tidak dihapus');
    eq(count_of('sale_items'), 2, 'item tidak dihapus');
    $row = Db::one('SELECT * FROM sales WHERE id = ?', [$s['id']]);
    eq($row['status'], 'void', 'status void');
    eq($row['void_reason'], 'Salah input barang', 'alasan tersimpan');
    eq((int) $row['voided_by'], 1, 'siapa yang membatalkan');
    eq(drawer(1), 0, 'Pemilik yang mem-void: laci Pemilik tidak disentuh');
    eq(drawer(2), 0, 'kas keluar dicatat di shift ASAL (kasir, masih terbuka): 87.500 masuk, 87.500 keluar');
    eq($before, 87500, 'sebelum void laci kasir berisi hasil penjualan');
    eq(count_of('cash_entries'), 2, 'entri lama tidak diubah (append-only): satu masuk, satu keluar');
    eq((int) Db::one("SELECT COUNT(*) c FROM stock_movements WHERE type='sale_void'")['c'], 2, 'mutasi stok void');
    throws(DomainError::class, fn() => SaleService::void($o, (int) $s['id'], 'lagi'), 'sudah dibatalkan');
    eq(stock(2), 20, 'stok tidak bertambah dua kali');
    eq(drawer(1) + drawer(2), 0, 'kas tidak keluar dua kali');
    $a = audits('sale_void');
    eq(count($a), 1, 'tercatat di audit');
    eq(json_decode($a[0]['after_json'], true)['reason'], 'Salah input barang', 'alasan di audit');
    throws(DomainError::class, fn() => SaleService::returnItem($o, (int) $s['items'][0]['id'], 1), 'tidak dapat diretur');
});

t('Void setelah retur parsial: hanya sisa yang dibalik, kas tepat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 3)]]);
    SaleService::returnItem($o, (int) $s['items'][0]['id'], 1);
    eq(stock(2), 18, 'setelah retur 1');
    SaleService::void($o, (int) $s['id'], 'batal sisa');
    eq(stock(2), 20, 'sisa 2 kembali, total 20 (bukan 21)');
    eq(drawer(1) + drawer(2), 0, 'kas bersih nol: 75000 masuk, 25000 retur, 50000 void');
});

t('Void QRIS: stok kembali, laci tidak tersentuh', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'qris', 'items' => [item(2, 1)]]);
    $n = count_of('cash_entries');
    $r = SaleService::void($o, (int) $s['id'], 'pelanggan batal');
    eq($r['cash_returned'], 0, 'tidak ada uang keluar dari laci');
    eq(count_of('cash_entries'), $n, 'tidak ada entri kas baru');
    eq(stock(2), 20, 'stok kembali');
});

t('Void bon: piutang hilang, pembayaran tunai yang sudah masuk dikembalikan, bayar bon tidak menyentuhnya lagi', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 2)]]);
    eq(DebtService::customerBalance(1), 50000, 'piutang awal');
    DebtService::payCustomer($c, 1, 20000, 'cash');
    $r = SaleService::void($o, (int) $s['id'], 'salah pelanggan');
    eq($r['cash_returned'], 20000, 'uang yang sudah dibayar dikembalikan');
    eq(DebtService::customerBalance(1), 0, 'piutang nol');
    eq(stock(2), 20, 'stok kembali');
    throws(DomainError::class, fn() => DebtService::payCustomer($c, 1, 1000, 'cash'), 'melebihi');
    eq(drawer(1) + drawer(2), 0, 'kas bersih nol');
});

t('Void oleh kasir: PIN Pemilik (default), tercatat siapa kasir & penyetuju; mode off ditolak', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    eq(reasonOf(fn() => SaleService::void($c, (int) $s['id'], 'salah')), 'pin_required', 'tanpa PIN');
    eq(reasonOf(fn() => SaleService::void($c, (int) $s['id'], 'salah', '000999')), 'pin_invalid', 'PIN salah');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'completed', 'masih selesai');
    throws(DomainError::class, fn() => SaleService::void($c, (int) $s['id'], '', '482913'), 'Alasan');
    SaleService::void($c, (int) $s['id'], 'salah', '482913');
    eq(stock(2), 20, 'stok kembali');
    $a = audits('pin_approval');
    $x = json_decode($a[0]['after_json'], true);
    eq([$x['action'], $x['approved_by'], $x['cashier_id']], ['void', 1, 2], 'kasir 2 disetujui Pemilik 1');
    $s2 = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    \Kasirku\SettingsService::update($o, ['cashier_void' => 'off']);
    eq(reasonOf(fn() => SaleService::void($c, (int) $s2['id'], 'x', '482913')), 'lain:' . ForbiddenError::class, 'mode off');
    \Kasirku\SettingsService::update($o, ['cashier_void' => 'free']);
    SaleService::void($c, (int) $s2['id'], 'bebas');
    eq(stock(2), 20, 'mode free tanpa PIN');
});

t('Void setelah shift ditutup: kasir ditolak walau punya PIN; Pemilik boleh dan tercatat khusus', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    $closed = ShiftService::close($c, 250000);
    throws(ForbiddenError::class, fn() => SaleService::void($c, (int) $s['id'], 'telat', '482913'), 'sudah ditutup');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'completed', 'tetap selesai');
    eq(count(audits('pin_approval')), 0, 'PIN tidak dipakai');
    throws(\Kasirku\CashSourceRequired::class, fn() => SaleService::void($o, (int) $s['id'], 'koreksi Pemilik'), 'sumber uang');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'completed', 'tanpa pilihan sumber: ditolak, tidak ada yang berubah');
    SaleService::void($o, (int) $s['id'], 'koreksi Pemilik', null, 'active_shift');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'void', 'Pemilik berhasil');
    eq(stock(2), 20, 'stok kembali');
    $a = audits('sale_void_closed_shift');
    eq(count($a), 1, 'tercatat khusus');
    eq(json_decode($a[0]['after_json'], true)['shift_was_closed'], true, 'penanda shift sudah ditutup');
    // shift yang sudah ditutup tidak berubah: kas koreksi masuk ke shift aktif Pemilik
    eq(drawer((int) $closed['id']), 50000, 'kas shift tertutup tidak berubah (modal tidak dihitung di kas)');
    eq(drawer(1), -50000, 'koreksi tercatat di shift aktif Pemilik (sumber dipilih)');
});

t('Retur tunai: shift asal masih terbuka -> kas keluar di shift asal, walau pelaku Pemilik atau kasir lain', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    SaleService::returnItem($o, (int) $s['items'][0]['id'], 1);
    eq(drawer(2), 25000, '50.000 masuk, 25.000 retur keluar dari laci kasir (shift asal)');
    eq(drawer(1), 0, 'laci Pemilik tidak disentuh');
    $a = audits('sale_return');
    $x = json_decode($a[0]['after_json'], true);
    eq([$x['cash_source'], $x['cash_shift_id']], ['origin_shift', 2], 'audit: sumber uang = shift asal');
    // sumber yang dikirim diabaikan saat shift asal terbuka
    SaleService::returnItem($o, (int) $s['items'][0]['id'], 1, '', null, 'owner_cash');
    eq(drawer(2), 0, 'tetap di shift asal');
    eq(count_of('cash_entries'), 3, 'tidak ada entri Dana Pemilik');
});

t('Shift asal tertutup: void/retur tunai WAJIB memilih sumber uang; tanpa pilihan ditolak tanpa efek apa pun', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    $closed = ShiftService::close($c, 250000);
    $entries = count_of('cash_entries');
    $item = (int) $s['items'][0]['id'];
    // retur oleh Pemilik tanpa pilihan
    throws(\Kasirku\CashSourceRequired::class, fn() => SaleService::returnItem($o, $item, 1), 'sumber uang');
    throws(\Kasirku\CashSourceRequired::class, fn() => SaleService::void($o, (int) $s['id'], 'batal'), 'sumber uang');
    eq(stock(2), 18, 'stok tidak berubah (transaksi dibatalkan)');
    eq(count_of('cash_entries'), $entries, 'tidak ada entri kas');
    eq(count_of('sale_returns'), 0, 'tidak ada baris retur');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'completed', 'masih selesai');
    throws(DomainError::class, fn() => SaleService::returnItem($o, $item, 1, '', null, 'laci_lain'), 'tidak dikenal');

    // laci shift aktif: harus punya shift aktif
    ShiftService::close($o, 0); // Pemilik tidak punya shift aktif lagi
    throws(DomainError::class, fn() => SaleService::returnItem($o, $item, 1, '', null, 'active_shift'), 'tidak punya shift aktif');
    eq(stock(2), 18, 'tetap tidak berubah');
    ShiftService::open($o, 0);
    $new = ShiftService::activeFor(1);
    SaleService::returnItem($o, $item, 1, '', null, 'active_shift');
    eq(drawer((int) $new['id']), -25000, 'uang keluar dari laci shift aktif pelaku');
    eq(drawer((int) $closed['id']), 50000, 'shift tertutup tidak disentuh');
    eq(stock(2), 19, 'stok kembali');

    // kas Pemilik di luar laci: dua entri tanpa shift, saldo laci tidak berubah, sumbernya tercatat
    $before = ReportService::cashBalance();
    SaleService::returnItem($o, $item, 1, '', null, 'owner_cash');
    eq(ReportService::cashBalance(), $before, 'saldo buku kas tidak berubah (keluar + dana Pemilik)');
    $rows = Db::all("SELECT direction, category, amount, shift_id, source_type, source_id, note FROM cash_entries WHERE shift_id IS NULL ORDER BY id");
    eq(count($rows), 2, 'dua entri tanpa shift');
    eq([$rows[0]['direction'], $rows[0]['category'], (int) $rows[0]['amount']], ['out', 'Retur Penjualan', 25000], 'keluar');
    eq([$rows[1]['direction'], $rows[1]['category'], (int) $rows[1]['amount']], ['in', 'Dana Pemilik', 25000], 'masuk dana Pemilik');
    eq([$rows[0]['source_type'], (int) $rows[0]['source_id']], ['sale_return', (int) $s['id']], 'sumbernya menunjuk transaksi');
    eq(stripos($rows[0]['note'], 'kas Pemilik di luar laci') !== false, true, 'catatan menyebut sumbernya');
    eq(drawer((int) $closed['id']), 50000, 'shift tertutup tetap tidak disentuh');
    $all = audits('sale_return');
    $x = json_decode(end($all)['after_json'], true);
    eq($x['cash_source'], 'owner_cash', 'audit mencatat sumber');
});

t('Shift asal tertutup: kasir hanya bisa laci shift-nya sendiri; kas Pemilik hanya dengan PIN Pemilik yang sah', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $s = SaleService::checkout($o, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 3)]]);
    ShiftService::close($o, 75000); // shift Pemilik (asal) ditutup; kasir masih punya shift aktif
    $item = (int) $s['items'][0]['id'];
    eq(reasonOf(fn() => SaleService::returnItem($c, $item, 1)), 'pin_required', 'retur kasir tetap butuh PIN dulu');
    // dengan PIN tetapi tanpa pilihan sumber
    throws(\Kasirku\CashSourceRequired::class, fn() => SaleService::returnItem($c, $item, 1, '', '482913'));
    // PIN sah + kas Pemilik: boleh
    SaleService::returnItem($c, $item, 1, '', '482913', 'owner_cash');
    eq(count(Db::all('SELECT id FROM cash_entries WHERE shift_id IS NULL')), 2, 'kas Pemilik dicatat');
    // laci kasir sendiri
    SaleService::returnItem($c, $item, 1, '', '482913', 'active_shift');
    eq(drawer(2), -25000, 'laci shift aktif kasir');
    // mode "free": tanpa PIN, kas Pemilik DITOLAK, laci sendiri boleh
    \Kasirku\SettingsService::update($o, ['cashier_return' => 'free']);
    throws(ForbiddenError::class, fn() => SaleService::returnItem($c, $item, 1, '', null, 'owner_cash'), 'Kas Pemilik');
    eq(stock(2), 19, 'stok hanya bertambah untuk retur yang berhasil (dua kali)');
});

t('Penguncian shift tertutup: tidak ada transaksi/kas baru yang masuk, hasil hitung tetap', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    $r = ShiftService::close($c, 240000);
    $sid = (int) $r['id'];
    $snap = fn() => [
        Db::one('SELECT status, expected_cash, counted_cash, closed_at FROM shifts WHERE id = ?', [$sid]),
        (int) Db::one('SELECT COUNT(*) c FROM sales WHERE shift_id = ?', [$sid])['c'],
        drawer($sid),
        (int) Db::one('SELECT COUNT(*) c FROM cash_entries WHERE shift_id = ?', [$sid])['c'],
    ];
    $before = $snap();
    eq($before[0]['status'], 'closed', 'ditutup');
    // 1. dua kali tutup
    throws(DomainError::class, fn() => ShiftService::close($c, 1), 'Tidak ada shift aktif');
    // 2. kasir tanpa shift aktif tidak bisa menjual (tidak menempel ke shift tertutup)
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]), 'Buka shift');
    // 3. kas manual oleh kasir tanpa shift aktif tidak menempel ke shift tertutup
    // (kasir tidak punya izin kas; Pemilik punya shift aktif sendiri)
    CashService::manual($o, 'in', 'Lain', 'Setoran', 1000);
    // 4. void/retur oleh kasir atas transaksi shift tertutup ditolak
    throws(ForbiddenError::class, fn() => SaleService::void($c, (int) $s['id'], 'telat'), 'sudah ditutup');
    // 5. void/retur oleh Pemilik: uang keluar tidak pernah ke shift tertutup
    SaleService::returnItem($o, (int) $s['items'][0]['id'], 1, '', null, 'owner_cash');
    SaleService::void($o, (int) $s['id'], 'koreksi', null, 'owner_cash');
    // 6. shift baru kasir tidak mengubah shift lama
    ShiftService::open($c, 50000);
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    eq($snap(), $before, 'shift tertutup tidak berubah sedikit pun: status, hasil hitung, jumlah transaksi, kas');
});

t('Race: dua permintaan void bersamaan -> hanya satu yang berhasil, stok & kas tidak ganda', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    $r = spawnWorkers([
        ['user_id' => 1, 'void' => (int) $s['id'], 'reason' => 'A'],
        ['user_id' => 1, 'void' => (int) $s['id'], 'reason' => 'B'],
        ['user_id' => 1, 'void' => (int) $s['id'], 'reason' => 'C'],
    ]);
    eq(count(array_filter($r, fn($x) => $x['ok'])), 1, 'tepat satu berhasil');
    foreach ($r as $x) {
        if (!$x['ok'] && stripos($x['error'], 'sudah dibatalkan') === false) {
            throw new Exception('Penolakan salah: ' . $x['error']);
        }
    }
    eq(stock(2), 20, 'stok kembali sekali');
    eq(drawer(1) + drawer(2), 0, 'kas keluar sekali');
});

// ---------- Zona waktu WIB (Langkah 2A-5, audit #3) ----------

function atWib(string $iso, callable $fn): void
{
    $tz = date_default_timezone_get();
    date_default_timezone_set('UTC'); // simulasi server hosting berzona UTC
    \Kasirku\Clock::freeze($iso);
    try {
        $fn();
    } finally {
        \Kasirku\Clock::freeze(null);
        date_default_timezone_set($tz);
    }
}

t('Jam 06.00 WIB (23.00 UTC hari sebelumnya): faktur, waktu jual, jatuh tempo bon, shift memakai tanggal WIB', function () {
    [$o, $c] = fixtures();
    atWib('2026-12-20T06:00:00+07:00', function () use ($o, $c) {
        eq(date('Y-m-d H:i', time()), gmdate('Y-m-d H:i', time()), 'PHP memang berzona UTC di tes ini');
        withShifts($o, $c);
        $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
        eq($s['invoice_no'], 'INV-20261220-0001', 'nomor faktur tanggal 20 (WIB), bukan 19 (UTC)');
        eq($s['sold_at'], '2026-12-20 06:00:00', 'waktu jual WIB');
        $b = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);
        eq($b['invoice_no'], 'INV-20261220-0002', 'urutan lanjut');
        eq($b['due_date'], '2027-01-19', 'jatuh tempo 30 hari dari 20 Des WIB');
        eq(Db::one('SELECT opened_at FROM shifts WHERE id = 2')['opened_at'], '2026-12-20 06:00:00', 'shift dibuka WIB');
        eq(Db::one('SELECT entry_at FROM cash_entries ORDER BY id LIMIT 1')['entry_at'], '2026-12-20 06:00:00', 'kas WIB');
        eq(Db::one('SELECT created_at FROM audit_log ORDER BY id DESC LIMIT 1')['created_at'], '2026-12-20 06:00:00', 'audit WIB');
    });
});

t('Jam 00.30 WIB dan pergantian hari: nomor faktur mulai 0001 lagi di tanggal baru, 23.59 masih tanggal lama', function () {
    [$o, $c] = fixtures();
    atWib('2026-12-20T00:30:00+07:00', function () use ($o, $c) {
        withShifts($o, $c);
        $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
        eq($s['invoice_no'], 'INV-20261220-0001', '00.30 WIB = tanggal 20');
    });
    atWib('2026-12-20T23:59:59+07:00', function () use ($c) {
        $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
        eq($s['invoice_no'], 'INV-20261220-0002', '23.59 WIB masih tanggal 20');
    });
    atWib('2026-12-21T00:00:00+07:00', function () use ($c) {
        $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
        eq($s['invoice_no'], 'INV-20261221-0001', 'lewat tengah malam WIB = tanggal 21, urutan mulai lagi');
    });
});

t('Sesi login memakai jam WIB: masih berlaku sebelum 12 jam, kedaluwarsa sesudahnya', function () {
    fixtures();
    $token = '';
    atWib('2026-12-20T06:00:00+07:00', function () use (&$token) {
        Db::run('UPDATE users SET must_change_password = 0 WHERE id = 1');
        [, $token] = Auth::login('owner', PASSWORD);
        eq(Db::one('SELECT expires_at FROM sessions')['expires_at'], '2026-12-20 18:00:00', 'kedaluwarsa 12 jam WIB');
        eq(Auth::userFromToken($token)['username'], 'owner', 'berlaku');
    });
    atWib('2026-12-20T17:59:00+07:00', function () use ($token) {
        eq(Auth::userFromToken($token)['username'], 'owner', 'masih berlaku 17.59');
    });
    atWib('2026-12-20T18:01:00+07:00', function () use ($token) {
        eq(Auth::userFromToken($token), null, 'kedaluwarsa 18.01');
    });
});

// ---------- Pembersihan berkala ----------

t('Pembersihan: idempotency key > 7 hari, sesi kedaluwarsa, percobaan lama dihapus; yang baru tetap; maksimal 1x per jam', function () {
    [$o, $c] = fixtures();
    atWib('2026-12-20T10:00:00+07:00', function () use ($o) {
        $ins = fn($k, $at) => Db::run('INSERT INTO idempotency_keys (user_id, idem_key, fingerprint, created_at) VALUES (1,?,?,?)', [$k, str_repeat('a', 64), $at]);
        $ins('kunci-lama-0001', '2026-12-12 09:59:00');   // 7 hari + 1 menit
        $ins('kunci-baru-0001', '2026-12-13 10:01:00');   // 6 hari 23 jam
        Db::run("INSERT INTO sessions (id_hash, user_id, csrf, created_at, last_seen, expires_at) VALUES (?,1,'x','2026-12-19 00:00:00','2026-12-19 00:00:00','2026-12-19 12:00:00')", [str_repeat('b', 64)]);
        Db::run("INSERT INTO login_attempts (username, ip, created_at) VALUES ('x','1.1.1.1','2026-12-18 00:00:00'), ('y','1.1.1.1','2026-12-20 09:50:00')");
        eq(\Kasirku\Maintenance::maybeRun(), true, 'jalan pertama kali');
        eq(array_column(Db::all('SELECT idem_key FROM idempotency_keys'), 'idem_key'), ['kunci-baru-0001'], 'hanya yang lama dihapus');
        eq(count_of('sessions'), 0, 'sesi kedaluwarsa dihapus');
        eq(count_of('login_attempts'), 1, 'percobaan lama dihapus');
        $ins('kunci-lama-0002', '2026-12-01 00:00:00');
        eq(\Kasirku\Maintenance::maybeRun(), false, 'belum satu jam: tidak jalan');
        eq(count_of('idempotency_keys'), 2, 'tidak ada pembersihan berulang');
    });
    atWib('2026-12-20T11:01:00+07:00', function () {
        eq(\Kasirku\Maintenance::maybeRun(), true, 'sudah lewat satu jam');
        eq(count_of('idempotency_keys'), 0, 'kunci lama kedua dan kunci yang kini genap 7 hari lebih ikut dihapus');
    });
});

// ---------- Data master: produk (Langkah 2B-1) ----------

use Kasirku\ProductService;

function newProduct(array $o, array $over = []): array
{
    return ProductService::create($o, $over + ['name' => 'Kabel NYY 4x10', 'price' => 12000, 'cost' => 8000, 'allow_decimal' => true]);
}

t('Produk: buat lengkap (kategori, satuan, tier, satuan jual, barcode, stok awal) dan terbaca benar', function () {
    [$o, $c] = fixtures();
    Db::run("INSERT INTO categories (id, name) VALUES (1,'Kabel')");
    Db::run("INSERT INTO units (id, name) VALUES (1,'meter')");
    $p = newProduct($o, [
        'code' => 'KBL-001', 'barcode' => '8991234567890', 'category_id' => 1, 'unit_id' => 1, 'min_stock' => '20', 'stock' => '150.5',
        'tiers' => [['min_qty' => 100, 'price' => 11000], ['min_qty' => 10, 'price' => 11500]],
        'sell_units' => [['name' => 'roll', 'factor' => 100]],
    ]);
    eq($p['code'], 'KBL-001', 'kode');
    eq($p['category'], 'Kabel', 'kategori');
    eq($p['unit'], 'meter', 'satuan dasar');
    eq($p['stock'], '150.500', 'stok awal');
    eq(array_column($p['tiers'], 'min_qty'), ['10.000', '100.000'], 'tier terurut');
    eq($p['sell_units'][0]['factor'], '100.000', 'faktor roll');
    eq($p['cost'], '8000.00', 'Pemilik melihat HPP');
    eq(isset(ProductService::get($c, (int) $p['id'])['cost']), false, 'kasir tidak melihat HPP');
    eq((int) Db::one("SELECT COUNT(*) c FROM stock_movements WHERE type='initial' AND product_id = ?", [$p['id']])['c'], 1, 'mutasi stok awal');
    eq(count(audits('product_create')), 1, 'tercatat');
    $auto = newProduct($o, ['name' => 'Tanpa kode']);
    eq(preg_match('/^P\d{6}$/', $auto['code']), 1, 'kode otomatis');
});

t('Produk: validasi ditolak (desimal pada produk bulat, harga/faktor nol atau minus, ganda, format)', function () {
    [$o, $c] = fixtures();
    $bad = function (array $over, string $contains) use ($o) {
        throws(DomainError::class, fn() => ProductService::create($o, $over + ['name' => 'X', 'price' => 1000, 'cost' => 500, 'allow_decimal' => false, 'code' => 'ZZ' . random_int(1000, 9999)]), $contains);
    };
    $bad(['stock' => '1.5'], 'bulat');
    $bad(['min_stock' => '0.5'], 'bulat');
    $bad(['tiers' => [['min_qty' => '2.5', 'price' => 900]]], 'bulat');
    $bad(['sell_units' => [['name' => 'dus', 'factor' => '12.5']]], 'bulat');
    $bad(['price' => 0], 'lebih dari 0');
    $bad(['price' => -5], 'lebih dari 0');
    $bad(['cost' => -1], 'minus');
    $bad(['stock' => -1], 'minus');
    $bad(['min_stock' => -1], 'minus');
    $bad(['tiers' => [['min_qty' => 5, 'price' => 0]]], 'lebih dari 0');
    $bad(['tiers' => [['min_qty' => 0, 'price' => 900]]], 'lebih dari 0');
    $bad(['tiers' => [['min_qty' => 5, 'price' => 900], ['min_qty' => 5, 'price' => 800]]], 'dua kali');
    $bad(['sell_units' => [['name' => 'dus', 'factor' => 0]]], 'lebih dari 0');
    $bad(['sell_units' => [['name' => 'dus', 'factor' => -2]]], 'lebih dari 0');
    $bad(['sell_units' => [['name' => 'dus', 'factor' => 12], ['name' => 'DUS', 'factor' => 6]]], 'dua kali');
    $bad(['name' => '  '], 'Nama');
    $bad(['barcode' => 'ab c'], 'Barcode');
    $bad(['code' => 'ada spasi'], 'spasi');
    $bad(['category_id' => 999], 'Kategori');
    $bad(['price' => '12.5'], 'bulat');
    ProductService::create($o, ['name' => 'Asli', 'price' => 1000, 'code' => 'DUP-1', 'barcode' => '1111222233334']);
    throws(DomainError::class, fn() => ProductService::create($o, ['name' => 'Kembar', 'price' => 1000, 'code' => 'DUP-1']), 'Kode');
    throws(DomainError::class, fn() => ProductService::create($o, ['name' => 'Kembar', 'price' => 1000, 'code' => 'DUP-2', 'barcode' => '1111222233334']), 'Barcode');
    eq(count_of('products') , 3, 'hanya produk fixtures + satu yang valid');
    // role salah
    throws(ForbiddenError::class, fn() => ProductService::create($c, ['name' => 'X', 'price' => 1000]));
});

t('Produk: kasir tidak bisa mengubah/menonaktifkan/membuat barcode', function () {
    [$o, $c] = fixtures();
    throws(ForbiddenError::class, fn() => ProductService::update($c, 1, ['price' => 1]));
    throws(ForbiddenError::class, fn() => ProductService::setActive($c, 1, false));
    throws(ForbiddenError::class, fn() => ProductService::generateBarcode($c));
    eq(Db::one('SELECT price FROM products WHERE id = 1')['price'], 5000, 'harga utuh');
});

t('Barcode internal EAN-13 berawalan 2: 13 digit, check digit benar, tidak ganda', function () {
    [$o, $c] = fixtures();
    $seen = [];
    for ($i = 0; $i < 25; $i++) {
        $b = ProductService::generateBarcode($o)['barcode'];
        eq(preg_match('/^2\d{12}$/', $b), 1, 'format');
        eq((int) $b[12], ProductService::ean13Check(substr($b, 0, 12)), 'check digit');
        $seen[$b] = true;
        if ($i % 5 === 0) {
            newProduct($o, ['barcode' => $b, 'code' => "G$i"]);
        }
    }
    eq(count($seen), 25, 'unik');
    eq(ProductService::ean13Check('400638133393'), 1, 'contoh EAN-13 baku 4006381333931');
    // dua pembuat bersamaan tidak menghasilkan kode sama (lewat counter)
    $r = spawnWorkers(array_map(fn() => ['user_id' => 1, 'barcode' => true], range(1, 4)));
    $codes = array_column($r, 'barcode');
    eq(count(array_unique($codes)), 4, 'paralel tetap unik');
});

t('Produk: perubahan harga & stok minimum tercatat sebelum/sesudah; tanpa perubahan tidak mencatat', function () {
    [$o, $c] = fixtures();
    ProductService::update($o, 1, ['price' => 5500, 'cost' => '3100', 'tiers' => [['min_qty' => 50, 'price' => 4800]], 'min_stock' => 10]);
    $a = audits('product_price_change');
    eq(count($a), 1, 'perubahan harga');
    $b = json_decode($a[0]['before_json'], true);
    $f = json_decode($a[0]['after_json'], true);
    eq([$b['price'], $f['price']], [5000, 5500], 'harga sebelum/sesudah');
    eq($f['tiers'][0]['price'], 4800, 'tier sesudah');
    eq($b['tiers'][0]['price'], 4500, 'tier sebelum');
    $m = audits('product_min_stock_change');
    eq(count($m), 1, 'stok minimum');
    eq(json_decode($m[0]['after_json'], true)['min_stock'], '10.000', 'nilai baru');
    $n = count_of('audit_log');
    ProductService::update($o, 1, ['price' => 5500, 'name' => 'Kabel NYM 2x1.5']);
    eq(count_of('audit_log'), $n, 'tidak ada perubahan: tidak ada catatan');
    ProductService::update($o, 1, ['name' => 'Kabel NYM 2x2.5']);
    eq(count(audits('product_update')), 1, 'ganti nama tercatat sebagai product_update');
    eq(stock(1), 100, 'stok tidak tersentuh update');
});

t('Produk nonaktif: tidak bisa dijual/dibeli, hilang dari daftar kasir, riwayat tetap benar walau diganti nama', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'paid', 'items' => [['product_id' => 2, 'qty' => 5, 'unit_cost' => 18500]]]);
    ProductService::update($o, 2, ['name' => 'MCB 10A Merek Baru', 'code' => 'M1-BARU']);
    ProductService::setActive($o, 2, false);
    eq(Db::one('SELECT product_name n FROM sale_items WHERE sale_id = ?', [$s['id']])['n'], 'MCB 10A', 'riwayat jual: nama lama');
    eq(Db::one('SELECT product_code n FROM sale_items WHERE sale_id = ?', [$s['id']])['n'], 'M1', 'riwayat jual: kode lama');
    eq(Db::one('SELECT product_name n FROM purchase_items LIMIT 1')['n'], 'MCB 10A', 'riwayat beli: nama saat itu');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]), 'nonaktif');
    throws(DomainError::class, fn() => PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'paid', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 1]]]), 'nonaktif');
    eq(array_column(ProductService::list($c, [])['items'], 'id'), [1], 'kasir hanya melihat yang aktif');
    eq(array_column(ProductService::list($o, ['active' => 'all'])['items'], 'id'), [1, 2], 'Pemilik melihat semua (nama urut)');
    eq(array_column(ProductService::list($o, ['active' => '0'])['items'], 'id'), [2], 'filter nonaktif');
    eq(count(audits('product_deactivate')), 1, 'penonaktifan tercatat');
    // retur atas penjualan lama tetap bisa untuk produk nonaktif (stok kembali)
    SaleService::returnItem($o, (int) $s['items'][0]['id'], 1);
    eq(stock(2), 18 + 5 + 1 - 0, 'retur produk nonaktif berhasil');
    ProductService::setActive($o, 2, true);
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    eq(count(audits('product_activate')), 1, 'aktif lagi tercatat');
    eq(count_of('products'), 2, 'produk tidak pernah dihapus');
});

t('Satuan jual & konversi: jual per roll mengurangi stok satuan dasar; ubah konversi tidak mengubah stok/riwayat; satuan dasar terkunci bila ada riwayat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run("INSERT INTO units (id, name) VALUES (1,'meter'), (2,'roll')");
    Db::run('UPDATE products SET unit_id = 1 WHERE id = 1');
    ProductService::update($o, 1, ['sell_units' => [['name' => 'roll', 'factor' => 100]]]);
    $unitId = (int) ProductService::get($o, 1)['sell_units'][0]['id'];
    $s = SaleService::checkout($o, ['method' => 'cash', 'received' => 2000000, 'items' => [['product_id' => 1, 'qty' => 1, 'unit_id' => $unitId]]]);
    $it = $s['items'][0];
    eq($it['qty'], '100.000', 'qty tersimpan dalam satuan dasar');
    eq([$it['unit_name'], $it['sold_unit'], $it['sold_unit_qty']], ['meter', 'roll', '1.000'], 'snapshot satuan');
    eq($it['unit_price'], 4500, 'tier harga memakai qty dasar (100 m >= 50)');
    eq(stock(1), 0, 'stok berkurang 100 meter');
    // ubah konversi: stok dan riwayat lama tak berubah
    ProductService::update($o, 1, ['sell_units' => [['name' => 'roll', 'factor' => 90], ['name' => 'setengah roll', 'factor' => 45]]]);
    eq(stock(1), 0, 'stok tetap');
    $again = Db::one('SELECT qty, unit_name, sold_unit, sold_unit_qty, unit_price FROM sale_items WHERE id = ?', [$it['id']]);
    eq([$again['qty'], $again['sold_unit'], $again['sold_unit_qty'], $again['unit_price']], ['100.000', 'roll', '1.000', 4500], 'riwayat lama utuh');
    throws(DomainError::class, fn() => ProductService::update($o, 1, ['unit_id' => 2]), 'riwayat stok');
    // produk tanpa riwayat boleh ganti satuan dasar
    $n = newProduct($o, ['name' => 'Baru', 'unit_id' => 1]);
    ProductService::update($o, (int) $n['id'], ['unit_id' => 2]);
    eq(ProductService::get($o, (int) $n['id'])['unit'], 'roll', 'satuan dasar diganti');
    // satuan jual salah
    throws(DomainError::class, fn() => SaleService::checkout($o, ['method' => 'cash', 'received' => 99999, 'items' => [['product_id' => 2, 'qty' => 1, 'unit_id' => $unitId]]]), 'Satuan jual');
    // produk bulat + konversi pecahan ditolak: dus isi 12; 0.5 dus = 6 (ok), 0.3 dus = 3.6 (tolak)
    ProductService::update($o, 2, ['sell_units' => [['name' => 'dus', 'factor' => 12]]]);
    $dus = (int) ProductService::get($o, 2)['sell_units'][0]['id'];
    SaleService::checkout($o, ['method' => 'cash', 'received' => 999999, 'items' => [['product_id' => 2, 'qty' => '0.5', 'unit_id' => $dus]]]);
    eq(stock(2), 14, '0.5 dus = 6 pcs');
    throws(DomainError::class, fn() => SaleService::checkout($o, ['method' => 'cash', 'received' => 999999, 'items' => [['product_id' => 2, 'qty' => '0.3', 'unit_id' => $dus]]]), 'bulat');
    eq(stock(2), 14, 'ditolak tanpa mengubah stok');
});

t('Daftar produk: paginasi, pencarian (kode/barcode/nama), filter, batas per halaman, memakai index', function () {
    [$o, $c] = fixtures();
    Db::run("INSERT INTO categories (id, name) VALUES (1,'Lampu')");
    for ($i = 1; $i <= 120; $i++) {
        ProductService::create($o, ['name' => sprintf('Lampu LED %03d', $i), 'code' => sprintf('LED-%03d', $i), 'price' => 10000 + $i, 'category_id' => 1, 'min_stock' => 5, 'stock' => $i % 7 === 0 ? 2 : 50, 'barcode' => $i === 77 ? '2000000000077' : null]);
    }
    $p = ProductService::list($c, ['q' => 'LED', 'per_page' => 50, 'page' => 3]);
    eq([$p['total'], count($p['items']), $p['pages'], $p['page']], [120, 20, 3, 3], 'halaman 3 dari 120');
    eq($p['items'][0]['name'], 'Lampu LED 101', 'urutan nama');
    eq(count(ProductService::list($c, ['per_page' => 100000])['items']), 100, 'batas 100 per halaman');
    eq(count(ProductService::list($c, ['page' => 999])['items']), 0, 'halaman di luar jangkauan kosong');
    eq(ProductService::list($c, ['barcode' => '2000000000077'])['items'][0]['code'], 'LED-077', 'barcode persis');
    eq(ProductService::list($c, ['q' => 'LED-05'])['total'], 10, 'awalan kode');
    eq(ProductService::list($c, ['q' => 'led 119'])['total'], 1, 'nama tidak peka huruf besar');
    eq(ProductService::list($c, ['q' => '%'])['total'], 0, 'karakter wildcard tidak dianggap pola');
    eq(ProductService::list($o, ['low_stock' => 1, 'category_id' => 1])['total'], 17, 'stok menipis (kelipatan 7 s.d. 119)');
    eq(isset($p['items'][0]['cost']), false, 'kasir tanpa HPP');
    $plan = Db::all('EXPLAIN SELECT id FROM products WHERE barcode = ?', ['2000000000077'])[0];
    eq($plan['key'], 'uq_products_barcode', 'barcode memakai index unik');
    $plan = Db::all('EXPLAIN SELECT id FROM products WHERE code = ?', ['LED-001'])[0];
    eq($plan['key'], 'uq_products_code', 'kode memakai index unik');
});

// ---------- Impor / ekspor CSV produk (Langkah 2B-2) ----------

use Kasirku\ProductCsv;

function csvPreview(array $o, string $csv, bool $update = false): array
{
    return ProductCsv::import($o, $csv, false, $update, null);
}

$CSV_OK = "kode;nama;kategori;satuan;harga_jual;harga_beli;desimal;stok_min;stok;harga_bertingkat;satuan_jual;barcode\n"
    . "KBL-1;Kabel NYM 2x1.5;Kabel;meter;5000;3000;ya;20;100;50:4500|100:4200;roll:100;\n"
    . "MCB-1;MCB 10A;Pengaman;pcs;25000;18000;tidak;5;20;;dus:12;8990001112223\n";

t('CSV impor: pratinjau tidak menyimpan apa pun; konfirmasi menyimpan semua dalam satu transaksi', function () use ($CSV_OK) {
    [$o, $c] = fixtures();
    $before = [count_of('products'), count_of('categories'), count_of('units'), count_of('audit_log')];
    $p = csvPreview($o, $CSV_OK);
    eq([$p['valid'], $p['creates'], $p['updates'], count($p['errors'])], [2, 2, 0, 0], 'pratinjau valid');
    eq($p['new_categories'], ['Kabel', 'Pengaman'], 'kategori baru dilaporkan');
    eq($p['committed'], false, 'belum disimpan');
    eq([count_of('products'), count_of('categories'), count_of('units'), count_of('audit_log')], $before, 'pratinjau tidak mengubah database');
    throws(DomainError::class, fn() => ProductCsv::import($o, $CSV_OK, true, false, 'tokensalah'), 'pratinjau ulang');
    throws(DomainError::class, fn() => ProductCsv::import($o, $CSV_OK . "X;Y;;;1000\n", true, false, $p['confirm_token']), 'berbeda');
    $r = ProductCsv::import($o, $CSV_OK, true, false, $p['confirm_token']);
    eq($r['committed'], true, 'tersimpan');
    eq(count_of('products'), $before[0] + 2, 'dua produk baru');
    $k = Db::one("SELECT * FROM products WHERE code = 'KBL-1'");
    eq([$k['allow_decimal'], $k['stock'], $k['price'], $k['cost']], [1, '100.000', 5000, '3000.00'], 'nilai terisi');
    eq(count(ProductService::get($o, (int) $k['id'])['tiers']), 2, 'tier');
    eq(ProductService::get($o, (int) Db::one("SELECT id FROM products WHERE code='MCB-1'")['id'])['barcode'], '8990001112223', 'barcode');
    eq(count(audits('product_import')), 1, 'impor tercatat');
    throws(ForbiddenError::class, fn() => ProductCsv::import($c, $CSV_OK, false, false, null));
});

t('CSV impor: baris salah dilaporkan beserta alasan; simpan ditolak dan satu pun tidak tersimpan', function () {
    [$o] = fixtures();
    $csv = "kode,nama,kategori,harga_jual,harga_beli,desimal,stok\n"
        . "OK-1,Produk Baik,Lampu,10000,5000,tidak,10\n"            // 2: valid
        . "OK-2,Harga Titik,Lampu,12.500,5000,tidak,0\n"            // 3: harga berformat ribuan
        . "OK-3,Stok Pecahan,Lampu,10000,5000,tidak,1.5\n"          // 4: desimal pada produk bulat
        . "OK-4,Harga Nol,Lampu,0,5000,tidak,0\n"                   // 5
        . "OK-1,Kode Kembar,Lampu,10000,5000,tidak,0\n"             // 6: kode dobel di file
        . "OK-6,,Lampu,10000,5000,tidak,0\n"                        // 7: nama kosong
        . "OK-7,Salah Desimal,Lampu,10000,5000,mungkin,0\n"         // 8
        . "M1,Kode Sudah Ada,Lampu,10000,5000,tidak,0\n"            // 9: sudah ada di toko
        . "OK-9,Valid Lagi,Lampu,9000,5000,ya,2.5\n";               // 10: valid
    $p = csvPreview($o, $csv);
    $byRow = array_column($p['errors'], 'reason', 'row');
    eq(array_keys($byRow), [3, 4, 5, 6, 7, 8, 9], 'baris bermasalah');
    eq(str_contains($byRow[3], 'tanpa titik'), true, 'alasan harga');
    eq(str_contains($byRow[4], 'bulat'), true, 'alasan desimal');
    eq(str_contains($byRow[5], 'lebih dari 0'), true, 'alasan harga nol');
    eq(str_contains($byRow[6], 'muncul lagi'), true, 'alasan kode kembar');
    eq(str_contains($byRow[7], 'Nama'), true, 'alasan nama');
    eq(str_contains($byRow[8], 'ya'), true, 'alasan desimal');
    eq(str_contains($byRow[9], 'sudah ada'), true, 'alasan kode ada');
    eq([$p['valid'], $p['total_rows'], $p['confirm_token']], [2, 9, null], 'ringkasan; tidak ada token saat ada error');
    $n = count_of('products');
    throws(DomainError::class, fn() => ProductCsv::import($o, $csv, true, false, hash('sha256', $csv . '|n')), 'tidak ada data yang disimpan');
    eq([count_of('products'), count_of('categories')], [$n, 0], 'baris valid pun tidak tersimpan; kategori tidak dibuat');
});

t('CSV impor: judul/format (kolom tak dikenal, wajib, koma/titik-koma, BOM, kosong), pembaruan produk lama', function () {
    [$o] = fixtures();
    throws(DomainError::class, fn() => csvPreview($o, "nama;warna;harga_jual\nA;b;1\n"), 'tidak dikenal');
    throws(DomainError::class, fn() => csvPreview($o, "nama;kategori\nA;b\n"), "'harga_jual'");
    throws(DomainError::class, fn() => csvPreview($o, "nama;nama;harga_jual\nA;b;1\n"), 'dobel');
    throws(DomainError::class, fn() => csvPreview($o, "   "), 'kosong');
    throws(DomainError::class, fn() => csvPreview($o, "nama;harga_jual\n"), 'baris data');
    $bom = csvPreview($o, "\xEF\xBB\xBFnama,harga_jual\nA,1000\n");
    eq($bom['valid'], 1, 'BOM + koma');
    // perbarui produk yang sudah ada (kode M1 = MCB, stok 20)
    $csv = "kode;nama;harga_jual;stok\nM1;MCB 10A Baru;26000;999\n";
    $p = csvPreview($o, $csv, true);
    eq([$p['updates'], count($p['errors']), count($p['warnings'])], [1, 0, 1], 'update + peringatan stok diabaikan');
    ProductCsv::import($o, $csv, true, true, $p['confirm_token']);
    $m = Db::one("SELECT name, price, stock, cost FROM products WHERE code='M1'");
    eq([$m['name'], $m['price'], $m['stock'], $m['cost']], ['MCB 10A Baru', 26000, '20.000', '18000.00'], 'nama/harga berubah; stok & HPP (kolom tak ada) tetap');
    eq(count(audits('product_price_change')), 1, 'perubahan harga lewat impor tercatat');
});

t('CSV ekspor: berisi semua produk (juga nonaktif), bisa diimpor ulang tanpa perubahan, aman dari CSV injection', function () {
    [$o, $c] = fixtures();
    newProduct($o, ['name' => '=HYPERLINK("http://x")', 'code' => 'INJ-1', 'allow_decimal' => false, 'barcode' => '5550001112223', 'tiers' => [['min_qty' => 3, 'price' => 9000]], 'sell_units' => [['name' => 'dus', 'factor' => 6]]]);
    ProductService::setActive($o, 2, false);
    throws(ForbiddenError::class, fn() => ProductCsv::export($c));
    $raw = ProductCsv::export($o);
    eq($raw->contentType, 'text/csv; charset=utf-8', 'tipe konten');
    eq(str_starts_with($raw->body, "\xEF\xBB\xBF"), true, 'BOM untuk Excel');
    eq(str_contains($raw->body, "'=HYPERLINK"), true, 'sel berawalan = diberi tanda petik');
    eq(str_contains($raw->body, ";tidak\n"), true, 'produk nonaktif ikut diekspor');
    eq(str_contains($raw->body, '3:9000'), true, 'tier diekspor');
    // impor ulang hasil ekspor: tidak ada perubahan apa pun
    $n = count_of('audit_log');
    $p = csvPreview($o, $raw->body, true);
    eq([count($p['errors']), $p['updates'], $p['creates']], [0, 3, 0], 'round-trip bersih');
    ProductCsv::import($o, $raw->body, true, true, $p['confirm_token']);
    eq(Db::one("SELECT name FROM products WHERE code='INJ-1'")['name'], '=HYPERLINK("http://x")', 'nama asli kembali tanpa tanda petik');
    eq(Db::one('SELECT active FROM products WHERE id = 2')['active'], 0, 'status nonaktif terjaga');
    eq(count_of('audit_log') - $n, 1, 'hanya catatan impor (tidak ada perubahan data)');
    // koma sebagai pemisah
    $comma = ProductCsv::export($o, ',');
    eq(str_contains($comma->body, 'kode,barcode,nama'), true, 'pemisah koma');
    eq(csvPreview($o, $comma->body, true)['valid'], 3, 'koma bisa diimpor');
});

// ---------- Kategori, satuan, pelanggan, supplier (Langkah 2B-3) ----------

use Kasirku\MasterService;

t('Kategori & satuan: CRUD, nama unik, hapus hanya bila tidak dipakai, nonaktif tak bisa dipilih produk baru', function () {
    [$o, $c] = fixtures();
    $cat = MasterService::createSimple($o, 'categories', ['name' => 'Kabel']);
    throws(DomainError::class, fn() => MasterService::createSimple($o, 'categories', ['name' => 'kabel']), 'sudah dipakai');
    throws(DomainError::class, fn() => MasterService::createSimple($o, 'categories', ['name' => ' ']), 'wajib');
    throws(ForbiddenError::class, fn() => MasterService::createSimple($c, 'categories', ['name' => 'X']));
    throws(ForbiddenError::class, fn() => MasterService::deleteSimple($c, 'categories', (int) $cat['id']));
    $ren = MasterService::updateSimple($o, 'categories', (int) $cat['id'], ['name' => 'Kabel Listrik']);
    eq($ren['name'], 'Kabel Listrik', 'rename');
    $unit = MasterService::createSimple($o, 'units', ['name' => 'meter']);
    $p = newProduct($o, ['category_id' => $cat['id'], 'unit_id' => $unit['id']]);
    eq(MasterService::listSimple($c, 'categories', [])[0]['products'], 1, 'jumlah produk');
    throws(DomainError::class, fn() => MasterService::deleteSimple($o, 'categories', (int) $cat['id']), 'Nonaktifkan');
    throws(DomainError::class, fn() => MasterService::deleteSimple($o, 'units', (int) $unit['id']), 'Nonaktifkan');
    MasterService::setActiveSimple($o, 'categories', (int) $cat['id'], false);
    throws(DomainError::class, fn() => newProduct($o, ['category_id' => $cat['id'], 'code' => 'Z9']), 'Kategori');
    eq(ProductService::get($o, (int) $p['id'])['category'], 'Kabel Listrik', 'produk lama tetap tampil kategorinya');
    eq(count(MasterService::listSimple($c, 'categories', [])), 0, 'kasir hanya melihat yang aktif');
    eq(count(MasterService::listSimple($o, 'categories', ['active' => 'all'])), 1, 'Pemilik melihat semua');
    $free = MasterService::createSimple($o, 'categories', ['name' => 'Kosong']);
    eq(MasterService::deleteSimple($o, 'categories', (int) $free['id'])['deleted'], true, 'yang kosong boleh dihapus');
    eq(count(audits('categories_delete')), 1, 'penghapusan tercatat');
});

t('Pelanggan: CRUD, grup harga, validasi, saldo bon, hapus hanya tanpa transaksi, nonaktif tetap di riwayat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $cu = MasterService::createParty($o, 'customers', ['name' => 'Pak Teknisi', 'phone' => '0812-3456-789', 'price_group' => 'teknisi']);
    eq([$cu['price_group'], $cu['balance'], $cu['has_transactions']], ['teknisi', 0, false], 'awal');
    eq(MasterService::createParty($o, 'customers', ['name' => 'Umum Baru'])['price_group'], 'umum', 'default grup umum');
    throws(DomainError::class, fn() => MasterService::createParty($o, 'customers', ['name' => 'X', 'price_group' => 'vip']), 'Grup harga');
    throws(DomainError::class, fn() => MasterService::createParty($o, 'customers', ['name' => 'X', 'phone' => 'abc']), 'telepon');
    throws(DomainError::class, fn() => MasterService::createParty($o, 'customers', ['name' => '']), 'wajib');
    eq(MasterService::createParty($c, 'customers', ['name' => 'Kasir Buat'])['name'], 'Kasir Buat', 'kasir boleh menambah pelanggan secara bawaan');
    \Kasirku\SettingsService::update($o, ['cashier_add_customer' => false]);
    throws(ForbiddenError::class, fn() => MasterService::createParty($c, 'customers', ['name' => 'Kasir Buat 2']), 'Pemilik');
    throws(ForbiddenError::class, fn() => MasterService::updateParty($c, 'customers', 1, ['name' => 'x']));
    throws(ForbiddenError::class, fn() => MasterService::setActiveParty($c, 'customers', 1, false));
    // pengaturan Pemilik: kasir boleh menambah pelanggan baru (tetap tidak boleh ubah/nonaktifkan)
    \Kasirku\SettingsService::update($o, ['cashier_add_customer' => true]);
    $byCashier = MasterService::createParty($c, 'customers', ['name' => 'Dibuat Kasir']);
    eq($byCashier['name'], 'Dibuat Kasir', 'kasir boleh menambah bila diizinkan');
    throws(ForbiddenError::class, fn() => MasterService::updateParty($c, 'customers', (int) $byCashier['id'], ['name' => 'x']));
    // saldo bon & riwayat
    SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 2)]]);
    $b = MasterService::getParty($o, 'customers', 1);
    eq([$b['balance'], $b['has_transactions']], [50000, true], 'saldo bon dari faktur terbuka');
    throws(DomainError::class, fn() => MasterService::deleteParty($o, 'customers', 1), 'riwayat harus tetap utuh');
    MasterService::updateParty($o, 'customers', 1, ['name' => 'Budi Santoso', 'price_group' => 'kontraktor']);
    eq(Db::one('SELECT name FROM customers WHERE id = 1')['name'], 'Budi Santoso', 'ubah nama');
    $a = audits('customer_update');
    eq(json_decode($a[0]['before_json'], true)['name'], 'Budi', 'audit sebelum');
    MasterService::setActiveParty($o, 'customers', 1, false);
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]), 'Pelanggan');
    DebtService::payCustomer($c, 1, 10000, 'cash'); // bon lama tetap bisa dibayar
    eq(MasterService::getParty($o, 'customers', 1)['balance'], 40000, 'bayar bon pelanggan nonaktif tetap jalan');
    eq(count(MasterService::listParty($c, 'customers', [])['items']), 4, 'kasir tidak melihat yang nonaktif (5 pelanggan, 1 nonaktif)');
    eq(MasterService::listParty($o, 'customers', ['active' => 'all'])['total'], 5, 'Pemilik melihat semua');
    eq(MasterService::listParty($o, 'customers', ['group' => 'kontraktor', 'active' => 'all'])['total'], 1, 'filter grup');
    eq(MasterService::listParty($o, 'customers', ['q' => 'santo', 'active' => 'all'])['items'][0]['name'], 'Budi Santoso', 'cari nama');
    $free = MasterService::createParty($o, 'customers', ['name' => 'Salah Ketik']);
    eq(MasterService::deleteParty($o, 'customers', (int) $free['id'])['deleted'], true, 'tanpa transaksi boleh dihapus');
});

t('Supplier: CRUD, saldo hutang, hapus hanya tanpa pembelian, hanya Pemilik', function () {
    [$o, $c] = fixtures();
    throws(ForbiddenError::class, fn() => MasterService::createParty($c, 'suppliers', ['name' => 'X']));
    throws(ForbiddenError::class, fn() => MasterService::listParty($c, 'suppliers', []));
    $s = MasterService::createParty($o, 'suppliers', ['name' => 'PT Terang', 'phone' => '021-5550000', 'address' => 'Jl. Mawar 1']);
    eq(array_key_exists('price_group', $s), false, 'supplier tanpa grup harga');
    PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => '2027-01-15', 'items' => [['product_id' => 2, 'qty' => 10, 'unit_cost' => 18000]]]);
    $x = MasterService::getParty($o, 'suppliers', 1);
    eq([$x['balance'], $x['has_transactions']], [180000, true], 'hutang dari faktur tempo');
    throws(DomainError::class, fn() => MasterService::deleteParty($o, 'suppliers', 1), 'nonaktifkan');
    MasterService::setActiveParty($o, 'suppliers', 1, false);
    throws(DomainError::class, fn() => PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'paid', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 1]]]), 'Supplier');
    DebtService::paySupplier($o, 1, 80000);
    eq(MasterService::getParty($o, 'suppliers', 1)['balance'], 100000, 'bayar hutang supplier nonaktif tetap jalan');
    eq(MasterService::deleteParty($o, 'suppliers', (int) $s['id'])['deleted'], true, 'tanpa pembelian boleh dihapus');
    eq(count(audits('supplier_delete')), 1, 'tercatat');
});

// ---------- Pengguna (Langkah 2B-4) ----------

use Kasirku\UserService;

function addUser(array $o, string $username, string $role = 'cashier', string $name = ''): array
{
    return UserService::create($o, ['name' => $name ?: ucfirst($username), 'username' => $username, 'role' => $role, 'password' => 'Sementara-123']);
}

t('Pengguna: buat dengan password sementara (wajib ganti), validasi, hanya Pemilik, password tidak bocor', function () {
    [$o, $c] = fixtures();
    foreach (['list' => fn() => UserService::list($c, []), 'create' => fn() => addUser($c, 'baru1'), 'get' => fn() => UserService::get($c, 1),
        'update' => fn() => UserService::update($c, 2, ['name' => 'x']), 'reset' => fn() => UserService::resetPassword($c, 1, 'Sementara-123'),
        'active' => fn() => UserService::setActive($c, 1, false)] as $what => $fn) {
        throws(ForbiddenError::class, $fn, '');
    }
    $u = addUser($o, 'Dewi.Kasir', 'cashier', 'Dewi');
    eq([$u['username'], $u['role'], $u['must_change_password'], $u['active']], ['dewi.kasir', 'cashier', true, true], 'username dinormalkan, wajib ganti password');
    throws(DomainError::class, fn() => addUser($o, 'dewi.kasir'), 'sudah dipakai');
    throws(DomainError::class, fn() => addUser($o, 'ab'), 'Username');
    throws(DomainError::class, fn() => addUser($o, 'ada spasi'), 'Username');
    throws(DomainError::class, fn() => UserService::create($o, ['name' => 'X', 'username' => 'xx1', 'role' => 'admin', 'password' => 'Sementara-123']), 'Role');
    throws(DomainError::class, fn() => UserService::create($o, ['name' => 'X', 'username' => 'xx2', 'role' => 'cashier', 'password' => 'pendek']), 'minimal');
    throws(DomainError::class, fn() => UserService::create($o, ['name' => '', 'username' => 'xx3', 'password' => 'Sementara-123']), 'Nama');
    [$user] = Auth::login('dewi.kasir', 'Sementara-123');
    eq($user['must_change_password'], true, 'login pertama diminta ganti password');
    $dump = json_encode(Db::all('SELECT * FROM audit_log')) . json_encode(Db::all('SELECT * FROM idempotency_keys'));
    eq(str_contains($dump, 'Sementara-123'), false, 'password tidak ada di audit');
    eq(count(audits('user_create')), 1, 'pembuatan tercatat');
    eq(isset(UserService::get($o, (int) $u['id'])['password_hash']), false, 'hash tidak dikembalikan');
});

t('Pengguna: ganti nama/username tidak memutus riwayat (snapshot nama di transaksi, ID tetap)', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    [, $token] = Auth::login('kasir', PASSWORD);
    UserService::update($o, 2, ['name' => 'Kasir Senior', 'username' => 'Kasir.Baru']);
    $row = Db::one('SELECT cashier_id, cashier_name FROM sales WHERE id = ?', [$s['id']]);
    eq([(int) $row['cashier_id'], $row['cashier_name']], [2, 'Kasir'], 'struk lama: nama saat transaksi, terikat ID');
    eq((int) Db::one('SELECT user_id FROM shifts WHERE id = 2')['user_id'], 2, 'shift tetap milik ID yang sama');
    eq(Db::one('SELECT name FROM users WHERE id = 2')['name'], 'Kasir Senior', 'nama master berubah');
    eq(Auth::userFromToken($token), null, 'username berubah: sesi lama diakhiri');
    throws(AuthError::class, fn() => Auth::login('kasir', PASSWORD));
    [$u] = Auth::login('kasir.baru', PASSWORD);
    eq($u['id'], 2, 'login dengan username baru, ID sama');
    $s2 = SaleService::checkout(['id' => 2, 'name' => 'Kasir Senior', 'role' => 'cashier'], ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    eq(Db::one('SELECT cashier_name n FROM sales WHERE id = ?', [$s2['id']])['n'], 'Kasir Senior', 'transaksi baru memakai nama baru');
    $a = audits('user_update');
    eq(json_decode($a[0]['before_json'], true), ['name' => 'Kasir', 'username' => 'kasir'], 'audit sebelum');
    throws(DomainError::class, fn() => UserService::update($o, 2, ['username' => 'owner']), 'sudah dipakai');
});

t('Pengguna: Pemilik terakhir tidak boleh dinonaktifkan atau diturunkan; diri sendiri tidak boleh dinonaktifkan', function () {
    [$o, $c] = fixtures();
    throws(DomainError::class, fn() => UserService::update($o, 1, ['role' => 'cashier']), 'Pemilik terakhir');
    throws(DomainError::class, fn() => UserService::setActive($o, 1, false), 'sendiri');
    $b = addUser($o, 'owner2', 'owner');
    $o2 = ['id' => (int) $b['id'], 'name' => 'Owner2', 'role' => 'owner'];
    throws(DomainError::class, fn() => UserService::setActive($o2, (int) $b['id'], false), 'sendiri');
    UserService::setActive($o2, 1, false);                       // dua Pemilik: boleh menonaktifkan yang lain
    throws(DomainError::class, fn() => UserService::setActive($o2, 1, false) && UserService::update($o2, (int) $b['id'], ['role' => 'cashier']), 'Pemilik terakhir');
    UserService::setActive($o2, 1, true);
    UserService::update($o, (int) $b['id'], ['role' => 'cashier']); // satu diturunkan
    throws(DomainError::class, fn() => UserService::update($o, 1, ['role' => 'cashier']), 'Pemilik terakhir');
    $x = addUser($o, 'owner3', 'owner');
    UserService::setActive($o, (int) $x['id'], false);              // Pemilik nonaktif tidak dihitung
    throws(DomainError::class, fn() => UserService::update($o, 1, ['role' => 'cashier']), 'Pemilik terakhir');
    eq(count(audits('user_deactivate')), 2, 'penonaktifan yang berhasil tercatat');
    eq((int) Db::one("SELECT COUNT(*) c FROM users WHERE role = 'owner' AND active = 1")['c'], 1, 'masih ada Pemilik aktif');
});
t('Pengguna: reset password (sesi dicabut, wajib ganti, kunci percobaan dibersihkan), nonaktif tidak bisa login, shift terbuka menahan penonaktifan', function () {
    [$o, $c] = fixtures();
    [, $token] = Auth::login('kasir', PASSWORD);
    for ($i = 0; $i < 5; $i++) {
        try { Auth::login('kasir', 'ngawur'); } catch (AuthError $e) { }
    }
    throws(DomainError::class, fn() => UserService::resetPassword($o, 1, 'Sementara-123'), 'sendiri');
    throws(DomainError::class, fn() => UserService::resetPassword($o, 2, 'pendek'), 'minimal');
    UserService::resetPassword($o, 2, 'Sementara-456');
    eq(Auth::userFromToken($token), null, 'sesi lama dicabut');
    throws(AuthError::class, fn() => Auth::login('kasir', PASSWORD), 'salah');
    [$u] = Auth::login('kasir', 'Sementara-456');
    eq($u['must_change_password'], true, 'wajib ganti password');
    eq(count_of('login_attempts'), 0, 'percobaan salah dibersihkan (reset + login berhasil)');
    eq(str_contains(json_encode(Db::all('SELECT * FROM audit_log')), 'Sementara-456'), false, 'password tidak tercatat');
    // shift terbuka
    ShiftService::open(['id' => 2, 'name' => 'Kasir', 'role' => 'cashier'], 0);
    throws(DomainError::class, fn() => UserService::setActive($o, 2, false), 'shift');
    ShiftService::close(['id' => 2, 'name' => 'Kasir', 'role' => 'cashier'], 0);
    [, $tok2] = Auth::login('kasir', 'Sementara-456');
    UserService::setActive($o, 2, false);
    eq(Auth::userFromToken($tok2), null, 'sesi dicabut saat dinonaktifkan');
    throws(AuthError::class, fn() => Auth::login('kasir', 'Sementara-456'));
    eq(Db::one('SELECT COUNT(*) c FROM users WHERE id = 2')['c'], 1, 'tidak dihapus');
    UserService::setActive($o, 2, true);
    Auth::login('kasir', 'Sementara-456');
    eq(count(audits('user_reset_password')), 1, 'reset tercatat');
});

t('Race: dua Pemilik saling menurunkan bersamaan -> tetap ada minimal satu Pemilik aktif', function () {
    [$o, $c] = fixtures();
    $b = addUser($o, 'owner2', 'owner');
    $r = spawnWorkers([
        ['user_id' => 1, 'user_update' => (int) $b['id'], 'fields' => ['role' => 'cashier']],
        ['user_id' => (int) $b['id'], 'user_update' => 1, 'fields' => ['role' => 'cashier']],
    ]);
    eq(count(array_filter($r, fn($x) => $x['ok'])), 1, 'tepat satu yang berhasil');
    eq((int) Db::one("SELECT COUNT(*) c FROM users WHERE role = 'owner' AND active = 1")['c'], 1, 'tersisa satu Pemilik');
});

// ---------- Pengaturan toko & PIN (Langkah 2B-5) ----------

t('Pengaturan toko: profil, struk, PPN, pembulatan, tempo bon, shift; hanya Pemilik; tervalidasi; tercatat', function () {
    [$o, $c] = fixtures();
    $png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    $s = \Kasirku\SettingsService::update($o, [
        'store_name' => '  Toko Listrik Margo ', 'address' => 'Jl. Raya 12', 'phone' => '0812', 'footer' => 'Terima kasih', 'logo' => $png,
        'paper' => '80mm', 'tax_enabled' => true, 'tax_rate' => '11', 'rounding' => 500, 'bon_due_days' => 14, 'require_shift' => false,
        'show_logo' => '0',
    ]);
    eq([$s['store_name'], $s['paper'], $s['tax_enabled'], $s['rounding'], $s['bon_due_days'], $s['require_shift'], $s['show_logo']], ['Toko Listrik Margo', '80mm', '1', '500', '14', '0', '0'], 'tersimpan & dinormalkan');
    eq(isset($s['maintenance_at']), false, 'data internal tidak ikut ke klien');
    eq(Settings::bool('tax_enabled'), true, 'dipakai server');
    eq(isset(Settings::publicAll()['logo']), true, 'logo tersimpan');
    $a = audits('settings_update');
    eq(count($a), 1, 'satu catatan');
    eq(json_decode($a[0]['after_json'], true)['logo'], '(logo)', 'isi logo tidak ditulis ke audit');
    eq(json_decode($a[0]['before_json'], true)['store_name'], 'Nama Toko', 'nilai sebelum');
    // pengaturan baru dipakai transaksi: PPN 11% + tempo 14 hari
    withShifts($o, $c);
    $sale = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);
    eq($sale['tax'], 2750, 'PPN 11% dari 25000');
    eq([$sale['total'], $sale['rounding']], [28000, 250], 'total + PPN 27750 dibulatkan ke Rp500 terdekat');
    // ditolak
    $bad = fn(array $in, string $c2) => throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, $in), $c2);
    $bad(['store_name' => '  '], 'Nama toko');
    $bad(['paper' => '100mm'], 'kertas');
    $bad(['rounding' => 250], 'Pembulatan');
    $bad(['tax_rate' => 101], 'PPN');
    $bad(['tax_rate' => 'abc'], 'PPN');
    $bad(['bon_due_days' => -1], 'Tempo');
    $bad(['bon_due_days' => 400], 'Tempo');
    $bad(['tax_enabled' => 'mungkin'], 'ya/tidak');
    $bad(['logo' => 'data:image/svg+xml;base64,PHN2Zy8+'], 'bukan SVG');
    $bad(['logo' => 'data:image/png;base64,bukangambar'], 'gambar');
    $bad(['logo' => 'http://x/y.png'], 'Logo');
    $bad(['maintenance_at' => '2099-01-01 00:00:00'], 'tidak dikenal');
    $bad(['store_name' => str_repeat('x', 101)], 'panjang');
    throws(ForbiddenError::class, fn() => \Kasirku\SettingsService::update($c, ['store_name' => 'Retas']));
    eq(Settings::str('store_name'), 'Toko Listrik Margo', 'tidak berubah oleh percobaan gagal');
    $n = count_of('audit_log');
    \Kasirku\SettingsService::update($o, ['paper' => '80mm']);
    eq(count_of('audit_log'), $n, 'tanpa perubahan nilai: tidak ada catatan');
    \Kasirku\SettingsService::update($o, ['logo' => '']);
    eq(Settings::str('logo'), '', 'logo bisa dihapus');
});

t('Ubah PIN Pemilik: wajib password, PIN lama berhenti berlaku, PIN baru dipakai, tercatat', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    throws(DomainError::class, fn() => \Kasirku\PinService::set($o, 'salah-sandi', '735190'), 'Password');
    throws(ForbiddenError::class, fn() => \Kasirku\PinService::set($c, PASSWORD, '735190'));
    \Kasirku\PinService::set($o, PASSWORD, '735190');
    $disc = ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1, 1000)]];
    eq(reasonOf(fn() => SaleService::checkout($c, $disc + ['owner_pin' => '482913'])), 'pin_invalid', 'PIN lama ditolak');
    SaleService::checkout($c, $disc + ['owner_pin' => '735190']);
    eq(count(audits('pin_set')), 2, 'dua kali ubah tercatat');
    eq(count_of('sales'), 1, 'PIN baru berlaku');
});

// ---------- Migrasi skema (Langkah 2B2-3) ----------

use Kasirku\Migrator;

function schemaFingerprint(PDO $pdo, string $db): array
{
    $q = fn(string $sql) => (function () use ($pdo, $sql, $db) { $s = $pdo->prepare($sql); $s->execute([$db]); return $s->fetchAll(PDO::FETCH_NUM); })();
    $cols = $q("SELECT table_name, column_name, column_type, is_nullable, IFNULL(column_default,'<null>'), extra, IFNULL(collation_name,'') FROM information_schema.columns WHERE table_schema = ? AND table_name <> 'schema_migrations' ORDER BY table_name, column_name");
    $idx = $q("SELECT table_name, index_name, non_unique, seq_in_index, column_name, IFNULL(sub_part,0) FROM information_schema.statistics WHERE table_schema = ? AND table_name <> 'schema_migrations' ORDER BY table_name, index_name, seq_in_index");
    $fks = $q("SELECT k.table_name, k.constraint_name, k.column_name, k.referenced_table_name, k.referenced_column_name, r.delete_rule, r.update_rule FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name WHERE k.table_schema = ? ORDER BY k.table_name, k.constraint_name, k.ordinal_position");
    $tabs = $q("SELECT table_name, engine, table_collation FROM information_schema.tables WHERE table_schema = ? AND table_name <> 'schema_migrations' ORDER BY table_name");
    $set = $pdo->query('SELECT k, v FROM settings ORDER BY k')->fetchAll(PDO::FETCH_NUM);
    return compact('cols', 'idx', 'fks', 'tabs', 'set');
}

function tempMigrations(array $files): string
{
    $d = sys_get_temp_dir() . '/kasirku_mig_' . bin2hex(random_bytes(4));
    mkdir($d);
    foreach ($files as $n => $sql) {
        file_put_contents("$d/$n", $sql);
    }
    return $d;
}

function freshPdo(string $db): PDO
{
    $root = new PDO(sprintf('mysql:host=%s;port=%d;charset=utf8mb4', getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost', (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306)), getenv('KASIRKU_TEST_DB_USER') ?: 'root', getenv('KASIRKU_TEST_DB_PASS') ?: '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $root->exec("DROP DATABASE IF EXISTS `$db`");
    $root->exec("CREATE DATABASE `$db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $root->exec("USE `$db`");
    return $root;
}

t('Migrasi: database kosong + semua migrasi = skema yang sama dengan schema.sql (kolom, index, FK, pengaturan awal)', function () {
    fixtures(); // main DB dibuat dari schema.sql
    $main = Db::pdo();
    $mainName = (string) getenv('KASIRKU_TEST_DB_NAME');
    $pdo = freshPdo('kasirku_migrate_test');
    $done = Migrator::run($pdo, __DIR__ . '/../database/migrations');
    eq($done[0], '001', 'baseline jalan pertama');
    $a = schemaFingerprint($main, $mainName);
    $b = schemaFingerprint($pdo, 'kasirku_migrate_test');
    foreach ($a as $part => $rows) {
        if ($rows !== $b[$part]) {
            $diffA = array_map('json_encode', array_udiff($rows, $b[$part], fn($x, $y) => json_encode($x) <=> json_encode($y)));
            $diffB = array_map('json_encode', array_udiff($b[$part], $rows, fn($x, $y) => json_encode($x) <=> json_encode($y)));
            throw new Exception("Beda di $part. Hanya di schema.sql: " . implode(' | ', array_slice($diffA, 0, 3)) . ' ;; hanya di migrasi: ' . implode(' | ', array_slice($diffB, 0, 3)));
        }
    }
    eq(count($a['cols']) > 100, true, 'sidik jari memuat banyak kolom (bukan kosong)');
    // jalan ulang aman
    eq(Migrator::run($pdo, __DIR__ . '/../database/migrations'), [], 'jalan ulang tidak melakukan apa pun');
    eq(array_column(Migrator::status($pdo, __DIR__ . '/../database/migrations'), 'state', 'version')['001'], 'applied', 'status applied');
    $pdo->exec('DROP DATABASE kasirku_migrate_test');
});

t('Migrasi: urutan, checksum (migrasi lama diubah ditolak), kegagalan tidak dicatat selesai, baseline untuk database lama, kunci runner', function () {
    $pdo = freshPdo('kasirku_migrate_test');
    $dir = tempMigrations([
        '001_awal.sql' => "CREATE TABLE users (id INT PRIMARY KEY);\n-- komentar; dengan titik koma\nINSERT INTO users VALUES (1);\n",
        '002_kolom.sql' => "ALTER TABLE users ADD COLUMN nama VARCHAR(20) NULL;\n",
    ]);
    eq(Migrator::run($pdo, $dir), ['001', '002'], 'urut');
    eq($pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(), 1, 'komentar berisi titik koma tidak memecah pernyataan');
    file_put_contents("$dir/003_gagal.sql", "ALTER TABLE users ADD COLUMN ok1 INT NULL;\nALTER TABLE tidak_ada ADD COLUMN x INT;\n");
    throws(RuntimeException::class, fn() => Migrator::run($pdo, $dir), 'pernyataan #2');
    eq(array_column(Migrator::status($pdo, $dir), 'state', 'version')['003'], 'pending', 'yang gagal tidak dicatat selesai');
    file_put_contents("$dir/003_gagal.sql", "ALTER TABLE users ADD COLUMN ok2 INT NULL;\n");
    eq(Migrator::run($pdo, $dir), ['003'], 'diperbaiki lalu dijalankan ulang');
    file_put_contents("$dir/001_awal.sql", "CREATE TABLE users (id INT PRIMARY KEY, x INT);\n");
    throws(RuntimeException::class, fn() => Migrator::run($pdo, $dir), 'isinya berubah');
    eq(array_column(Migrator::status($pdo, $dir), 'state', 'version')['001'], 'changed', 'status changed');
    throws(RuntimeException::class, fn() => Migrator::files(tempMigrations(['salah.sql' => 'x'])), 'tidak valid');
    // database lama (sudah ada tabel, belum ada catatan migrasi): --baseline menandai 001 tanpa menjalankannya
    $old = freshPdo('kasirku_migrate_test');
    $old->exec('CREATE TABLE users (id INT PRIMARY KEY, nama VARCHAR(20) NULL)');
    $dir2 = tempMigrations(['001_awal.sql' => "CREATE TABLE users (id INT PRIMARY KEY);\n", '002_kolom.sql' => "ALTER TABLE users ADD COLUMN umur INT NULL;\n"]);
    eq(Migrator::run($old, $dir2, true), ['002'], 'baseline: hanya 002 dijalankan');
    // runner kedua saat kunci dipegang runner lain
    $other = freshPdo('kasirku_migrate_test');
    $other->query("SELECT GET_LOCK('kasirku_migrate', 1)")->fetchAll();
    $pdo3 = new PDO($pdo->query('SELECT 1')->fetchColumn() ? sprintf('mysql:host=%s;port=%d;dbname=kasirku_migrate_test;charset=utf8mb4', getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost', (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306)) : '', getenv('KASIRKU_TEST_DB_USER') ?: 'root', getenv('KASIRKU_TEST_DB_PASS') ?: '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    throws(RuntimeException::class, fn() => Migrator::run($pdo3, $dir2), 'sedang berjalan');
    $other->query("SELECT RELEASE_LOCK('kasirku_migrate')")->fetchAll();
    $other->exec('DROP DATABASE kasirku_migrate_test');
});

// ---------- Diskon grup, batas bon, bon lewat jatuh tempo (Langkah 2B2-1) ----------

t('Diskon grup: persen per grup (pengaturan Pemilik), harga terendah antara grup dan grosir (tidak ditumpuk), tidak masuk batas diskon kasir, tampil di struk', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run('UPDATE products SET stock = 1000 WHERE id = 1');
    $teknisi = (int) MasterService::createParty($o, 'customers', ['name' => 'Pak Teknisi', 'price_group' => 'teknisi'])['id'];
    throws(ForbiddenError::class, fn() => \Kasirku\SettingsService::update($c, ['group_discount_teknisi' => 10]));
    throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => 101]), 'Diskon grup');
    \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => '10', 'group_discount_kontraktor' => 3.5]);
    eq([Settings::str('group_discount_umum'), Settings::str('group_discount_kontraktor')], ['0', '3.5'], 'awal 0, desimal tersimpan');
    // MCB 25000 tanpa tier: grup 10% = 22500; kasir tanpa PIN (batas diskon 0%) tetap boleh
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'customer_id' => $teknisi, 'items' => [item(2, 2)]]);
    $it = $s['items'][0];
    eq([$it['unit_price'], $it['list_price'], $it['price_source'], $it['group_discount']], [22500, 25000, 'group', 5000], 'baris: harga grup + potongan');
    eq([$s['total'], $s['group_discount_total'], $s['price_group'], $s['discount']], [45000, 5000, 'teknisi', 0], 'struk memuat potongan grup; diskon kasir 0');
    eq(count(audits('pin_approval')), 0, 'diskon grup tidak memakai PIN');
    // pelanggan umum / tanpa pelanggan: harga normal
    eq(SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]])['items'][0]['price_source'], 'normal', 'tanpa pelanggan');
    eq(SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'customer_id' => 1, 'items' => [item(2, 1)]])['items'][0]['unit_price'], 25000, 'grup umum 0%');
    // kabel: list 5000, tier >=50 -> 4500. grup 10% = 4500 (sama: tier), qty 60
    $k = SaleService::checkout($c, ['method' => 'cash', 'received' => 1000000, 'customer_id' => $teknisi, 'items' => [item(1, 60)]])['items'][0];
    eq([$k['unit_price'], $k['price_source']], [4500, 'tier'], 'sama rendah: dianggap grosir, tidak ditumpuk jadi 4050');
    \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => 15]);
    $k = SaleService::checkout($c, ['method' => 'cash', 'received' => 1000000, 'customer_id' => $teknisi, 'items' => [item(1, 60)]])['items'][0];
    eq([$k['unit_price'], $k['price_source'], $k['group_discount']], [4250, 'group', 45000], 'grup 15% (4250) lebih rendah dari grosir (4500)');
    \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => 5]);
    $k = SaleService::checkout($c, ['method' => 'cash', 'received' => 1000000, 'customer_id' => $teknisi, 'items' => [item(1, 60)]])['items'][0];
    eq([$k['unit_price'], $k['price_source'], $k['group_discount']], [4500, 'tier', 0], 'grup 5% (4750) lebih tinggi: tetap grosir');
    $k = SaleService::checkout($c, ['method' => 'cash', 'received' => 1000000, 'customer_id' => $teknisi, 'items' => [item(1, 10)]])['items'][0];
    eq([$k['unit_price'], $k['price_source']], [4750, 'group'], 'qty 10 tanpa grosir: harga grup');
    // diskon kasir tetap dibatasi terhadap harga SETELAH diskon grup
    throws(\Kasirku\PinRequiredError::class, fn() => SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'customer_id' => $teknisi, 'items' => [item(2, 1, 100)]]));
    $old = Db::one('SELECT unit_price FROM sale_items WHERE id = ?', [$s['items'][0]['id']])['unit_price'];
    \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => 50]);
    eq(Db::one('SELECT unit_price FROM sale_items WHERE id = ?', [$s['items'][0]['id']])['unit_price'], $old, 'ubah pengaturan tidak mengubah struk lama');
});

t('Diskon grup: sales/quote menampilkan harga dan potongan yang sama dengan checkout', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run('UPDATE products SET stock = 1000 WHERE id = 1');
    $teknisi = (int) MasterService::createParty($o, 'customers', ['name' => 'Pak Teknisi', 'price_group' => 'teknisi'])['id'];
    \Kasirku\SettingsService::update($o, ['group_discount_teknisi' => '10']);
    $in = ['method' => 'cash', 'customer_id' => $teknisi, 'items' => [item(2, 2)]];
    $q = SaleService::quote($c, $in);
    $it = $q['items'][0];
    eq([$it['unit_price'], $it['list_price'], $it['price_source'], $it['group_discount']], [22500, 25000, 'group', 5000], 'quote: harga grup');
    eq([$q['total'], $q['group_discount_total'], $q['needs_pin']], [45000, 5000, []], 'quote: total, potongan grup, tanpa PIN');
    $s = SaleService::checkout($c, $in + ['received' => 50000]);
    eq([$s['total'], $s['items'][0]['unit_price']], [$q['total'], $it['unit_price']], 'checkout = quote');
});
t('Batas bon: kasir butuh PIN untuk melewati, Pemilik tercatat, hanya Pemilik yang mengatur, tidak lolos dua penjualan bersamaan', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    throws(ForbiddenError::class, fn() => MasterService::updateParty($c, 'customers', 1, ['credit_limit' => 999999]));
    throws(ForbiddenError::class, fn() => MasterService::createParty($c, 'customers', ['name' => 'X', 'credit_limit' => 5000]), 'Pemilik');
    throws(ForbiddenError::class, fn() => MasterService::createParty($c, 'customers', ['name' => 'X', 'price_group' => 'teknisi']), 'Pemilik');
    eq(MasterService::createParty($c, 'customers', ['name' => 'Dasar Saja', 'phone' => '0812345', 'address' => 'Jl A'])['price_group'], 'umum', 'kasir isi data dasar');
    throws(DomainError::class, fn() => MasterService::updateParty($o, 'customers', 1, ['credit_limit' => 0]), 'lebih dari 0');
    throws(DomainError::class, fn() => MasterService::updateParty($o, 'customers', 1, ['credit_limit' => -5]), 'lebih dari 0');
    eq(MasterService::updateParty($o, 'customers', 1, ['credit_limit' => 100000])['credit_limit'], 100000, 'batas diset Pemilik');
    $bon = fn(array $u, int $qty, array $extra = []) => SaleService::checkout($u, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, $qty)]] + $extra);
    $bon($c, 3); // 75000
    eq(reasonOf(fn() => $bon($c, 2)), 'pin_required', '75000 + 50000 > 100000');
    eq(reasonOf(fn() => $bon($c, 2, ['owner_pin' => '000999'])), 'pin_invalid', 'PIN salah');
    eq(DebtService::customerBalance(1), 75000, 'tidak ada penjualan yang lolos');
    $s = $bon($c, 2, ['owner_pin' => '482913']);
    eq(DebtService::customerBalance(1), 125000, 'lolos dengan PIN');
    $a = audits('pin_approval');
    $x = json_decode($a[count($a) - 1]['after_json'], true);
    eq([$x['action'], $x['approved_by'], $x['cashier_id']], ['credit', 1, 2], 'tercatat kasir + penyetuju');
    $own = $bon($o, 1);
    eq(count($own['warnings']), 1, 'Pemilik lolos dengan peringatan');
    eq(count(audits('credit_override_owner')), 1, 'dan tercatat');
    MasterService::updateParty($o, 'customers', 1, ['credit_limit' => null]);
    $bon($c, 5);
    eq(MasterService::getParty($o, 'customers', 1)['credit_limit'], null, 'kosong = tanpa batas');
    eq(count($bon($c, 1)['warnings']), 0, 'tanpa batas: tidak ada peringatan');
});

t('Batas bon: dua kasir menjual bon bersamaan untuk pelanggan yang sama -> hanya satu yang lolos batas', function () {
    [$o, $c] = fixtures();
    $c2 = UserService::create($o, ['name' => 'Kasir 3', 'username' => 'kasir3', 'role' => 'cashier', 'password' => 'Sementara-123']);
    ShiftService::open($o, 0);
    ShiftService::open($c, 0);
    ShiftService::open(['id' => (int) $c2['id'], 'name' => 'Kasir 3', 'role' => 'cashier'], 0);
    MasterService::updateParty($o, 'customers', 1, ['credit_limit' => 100000]);
    $sale = ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 3)]]; // 75000 masing-masing
    $r = spawnWorkers([['user_id' => 2, 'sale' => $sale], ['user_id' => (int) $c2['id'], 'sale' => $sale]]);
    eq(count(array_filter($r, fn($x) => $x['ok'])), 1, 'tepat satu lolos');
    eq(DebtService::customerBalance(1), 75000, 'saldo tidak melewati batas');
});

t('Bon lewat jatuh tempo: kebijakan warn (awal) / block / pin; lunas = tidak dianggap lewat tempo', function () {
    [$o, $c] = fixtures();
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    atWib('2026-10-01T09:00:00+07:00', function () use ($o, $c) {
        withShifts($o, $c);
        SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]); // jatuh tempo 2026-10-31
    });
    atWib('2026-12-20T09:00:00+07:00', function () use ($o, $c) {
        eq(Settings::str('bon_overdue_policy'), 'warn', 'nilai awal: tetap boleh, dengan peringatan');
        $bon = fn(array $u, array $e = []) => SaleService::checkout($u, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]] + $e);
        $s = $bon($c);
        eq(count($s['warnings']), 1, 'warn: lolos + peringatan');
        eq(str_contains($s['warnings'][0], 'lewat jatuh tempo'), true, 'isi peringatan');
        throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['bon_overdue_policy' => 'kacau']), 'warn');
        \Kasirku\SettingsService::update($o, ['bon_overdue_policy' => 'block']);
        throws(DomainError::class, fn() => $bon($c), 'diblokir');
        throws(DomainError::class, fn() => $bon($c, ['owner_pin' => '482913']), 'diblokir');
        eq(count($bon($o)['warnings']), 1, 'block: Pemilik tetap boleh (dengan peringatan)');
        \Kasirku\SettingsService::update($o, ['bon_overdue_policy' => 'pin']);
        eq(reasonOf(fn() => $bon($c)), 'pin_required', 'pin: butuh PIN');
        $bon($c, ['owner_pin' => '482913']);
        eq(count(audits('pin_approval')) >= 1, true, 'pemakaian PIN tercatat');
        // penjualan tunai tidak terpengaruh
        eq(count(SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'customer_id' => 1, 'items' => [item(2, 1)]])['warnings']), 0, 'tunai tidak diperiksa');
        // lunas semua -> tidak lagi lewat tempo
        DebtService::payCustomer($c, 1, DebtService::customerBalance(1), 'cash');
        eq(count($bon($c)['warnings']), 0, 'setelah lunas tidak ada peringatan');
    });
});

// ---------- Keputusan pemilik: tahanan kedaluwarsa, ringkasan shift kasir, quote, migrasi dari web ----------

use Kasirku\SchemaGuard;
use Kasirku\SystemService;
use Kasirku\Installer;
use Kasirku\SqlImport;
use Kasirku\DbBackup;
use Kasirku\Maintenance;

function tmpDir(): string
{
    $d = sys_get_temp_dir() . '/kasirku_t_' . bin2hex(random_bytes(4));
    mkdir($d);
    return $d;
}

function rmTree(string $d): void
{
    foreach (glob($d . '/{,.}*', GLOB_BRACE) ?: [] as $f) {
        if (is_file($f)) {
            unlink($f);
        }
    }
    @rmdir($d);
}

function otherConn(): PDO
{
    return new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost', (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306), getenv('KASIRKU_TEST_DB_NAME')), getenv('KASIRKU_TEST_DB_USER') ?: 'root', getenv('KASIRKU_TEST_DB_PASS') ?: '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
}

t('Tahanan kedaluwarsa: 7 hari (pengaturan), tidak muncul/tidak bisa dilanjutkan, dibersihkan otomatis, 0 = tidak pernah, kasir tak bisa ubah', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    eq(Settings::str('held_expire_days'), '7', 'nilai awal 7 hari');
    throws(ForbiddenError::class, fn() => \Kasirku\SettingsService::update($c, ['held_expire_days' => 1]));
    foreach ([-1, 366, 'x', 1.5] as $bad) {
        throws(DomainError::class, fn() => \Kasirku\SettingsService::update($o, ['held_expire_days' => $bad]), 'Masa berlaku');
    }
    $fresh = (int) HeldCartService::hold($c, ['items' => [item(2, 1)]])['id'];
    $old = (int) HeldCartService::hold($c, ['items' => [item(2, 2)]])['id'];
    $edge = (int) HeldCartService::hold($c, ['items' => [item(2, 3)]])['id'];
    Db::run('UPDATE held_carts SET created_at = ? WHERE id = ?', [date('Y-m-d H:i:s', strtotime('-8 days')), $old]);
    Db::run('UPDATE held_carts SET created_at = ? WHERE id = ?', [date('Y-m-d H:i:s', strtotime('-6 days -23 hours')), $edge]);
    eq(array_column(HeldCartService::list($c), 'id'), [$fresh, $edge], 'kedaluwarsa tidak tampil; 6 hari 23 jam masih berlaku');
    eq(array_column(HeldCartService::list($o), 'id'), [$fresh, $edge], 'Pemilik juga tidak melihat yang kedaluwarsa');
    throws(DomainError::class, fn() => HeldCartService::resume($c, $old), 'kedaluwarsa');
    eq(HeldCartService::resume($c, $edge)['id'], $edge, 'yang belum lewat bisa dilanjutkan');
    // sudah terlanjur dibuka lalu dibayar setelah lewat batas: tetap sah dan keranjang habis
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'held_id' => $old, 'items' => [item(2, 2)]]);
    eq(count_of('sales'), 1, 'penjualan sah');
    eq(Db::one('SELECT COUNT(*) c FROM held_carts WHERE id = ?', [$old])['c'], 0, 'keranjang kedaluwarsa habis dipakai');
    // pembersihan otomatis
    Db::run('UPDATE held_carts SET created_at = ? WHERE id = ?', [date('Y-m-d H:i:s', strtotime('-9 days')), $edge]);
    $r = Maintenance::run();
    eq($r['held_carts'], 1, 'Maintenance menghapus yang kedaluwarsa');
    eq(array_column(Db::all('SELECT id FROM held_carts'), 'id'), [$fresh], 'yang masih berlaku tetap ada');
    eq(count(audits('held_cart_expire')), 1, 'tercatat');
    // 7 -> 30 hari: yang berumur 20 hari valid lagi; 0: tidak pernah
    $x = (int) HeldCartService::hold($c, ['items' => [item(2, 1)]])['id'];
    Db::run('UPDATE held_carts SET created_at = ? WHERE id = ?', [date('Y-m-d H:i:s', strtotime('-20 days')), $x]);
    eq(in_array($x, array_column(HeldCartService::list($c), 'id')), false, 'umur 20 hari, batas 7: tidak tampil');
    \Kasirku\SettingsService::update($o, ['held_expire_days' => 30]);
    eq(in_array($x, array_column(HeldCartService::list($c), 'id')), true, 'batas 30: tampil');
    Db::run('UPDATE held_carts SET created_at = ? WHERE id = ?', [date('Y-m-d H:i:s', strtotime('-400 days')), $x]);
    \Kasirku\SettingsService::update($o, ['held_expire_days' => 0]);
    eq(in_array($x, array_column(HeldCartService::list($c), 'id')), true, '0 = tidak pernah kedaluwarsa');
    eq(Maintenance::run()['held_carts'], 0, 'dan tidak dibersihkan');
    eq(count(audits('settings_update')), 2, 'perubahan pengaturan tercatat');
});

t('Ringkasan shift kasir: hanya transaksinya di shift berjalan; TANPA uang tunai yang diharapkan; tutup shift buta (hitung dulu, selisih sesudahnya)', function () {
    [$o, $c] = fixtures();
    eq(ShiftService::summary($c), ['shift' => null, 'sales' => [], 'count' => 0], 'tanpa shift');
    withShifts($o, $c);
    $a = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    $b = SaleService::checkout($c, ['method' => 'qris', 'items' => [item(2, 2)]]);
    SaleService::checkout($o, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]); // milik Pemilik
    SaleService::void($o, (int) $b['id'], 'salah input');
    $sum = ShiftService::summary($c);
    eq($sum['count'], 2, 'hanya 2 transaksi kasir ini');
    eq(array_column($sum['sales'], 'invoice_no'), [$b['invoice_no'], $a['invoice_no']], 'terbaru dulu');
    eq(array_column($sum['sales'], 'status'), ['void', 'completed'], 'status tampil (void ditandai)');
    eq([$sum['sales'][1]['total'], $sum['sales'][1]['method'], $sum['sales'][1]['item_count']], [25000, 'cash', 1], 'isi baris');
    $json = json_encode($sum);
    foreach (['expected', 'opening', 'counted', 'difference', 'drawer'] as $k) {
        eq(stripos($json, $k), false, "ringkasan tidak memuat '$k'");
    }
    $act = ShiftService::activeFor(2);
    eq($act['expected_cash'], null, 'baris shift aktif tidak membawa angka yang diharapkan');
    // blind count: tutup shift menerima hitungan fisik; selisih baru muncul di hasilnya
    $res = ShiftService::close($c, 200000 + 25000 - 1000);
    eq([$res['expected'], $res['counted'], $res['difference']], [225000, 224000, -1000], 'selisih dihitung server setelah kasir memasukkan hitungannya');
    eq(ShiftService::summary($c)['sales'], [], 'shift sudah tutup: ringkasan kosong');
    ShiftService::open($c, 0);
    eq(ShiftService::summary($c)['count'], 0, 'shift baru tidak membawa transaksi shift lama');
});

t('Hitung ulang (quote): angka sama persis dengan checkout, tidak menyimpan apa pun, tindakan PIN dilaporkan bukan dilempar', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run("UPDATE settings SET v='1' WHERE k='tax_enabled'");
    Db::run("UPDATE settings SET v='500' WHERE k='rounding'");
    Settings::flush();
    $in = ['method' => 'cash', 'items' => [item(1, 60), item(2, 1)], 'customer_id' => 1];
    $auditBefore = count_of('audit_log');
    $q = SaleService::quote($c, $in);
    eq(count_of('sales'), 0, 'quote tidak membuat penjualan');
    eq([stock(1), stock(2)], ['100.000', '20.000'], 'stok utuh');
    eq(count_of('cash_entries') + count_of('stock_movements') + count_of('audit_log') - $auditBefore, 0, 'tidak ada kas/mutasi/audit baru');
    eq(isset($q['invoice_no']), false, 'tidak mengeluarkan nomor faktur');
    $real = SaleService::checkout($c, $in + ['received' => 1000000]);
    eq(preg_match('/-0001$/', $real['invoice_no']), 1, 'nomor faktur tidak terpakai oleh quote');
    foreach (['subtotal', 'tax', 'rounding', 'total', 'discount'] as $k) {
        eq($q[$k], $real[$k], "quote.$k = checkout.$k");
    }
    eq(array_map(fn($i) => [$i['product_id'], $i['unit_price'], $i['line_total'], $i['price_source']], $q['items']),
       array_map(fn($i) => [$i['product_id'], $i['unit_price'], $i['line_total'], $i['price_source']], $real['items']), 'baris sama');
    // diskon di atas batas kasir: dilaporkan, tidak error
    $d = SaleService::quote($c, ['method' => 'cash', 'items' => [item(2, 1, 5000)]]);
    eq(array_column($d['needs_pin'], 'type'), ['discount'], 'butuh PIN diskon');
    eq($d['subtotal'], 20000, 'subtotal setelah diskon tetap dihitung');
    eq(SaleService::quote($o, ['method' => 'cash', 'items' => [item(2, 1, 5000)]])['needs_pin'], [], 'Pemilik tanpa PIN');
    // batas bon
    Db::run('UPDATE customers SET credit_limit = 10000 WHERE id = 1');
    eq(array_column(SaleService::quote($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]])['needs_pin'], 'type'), ['credit'], 'batas bon');
    // kesalahan tetap dilempar seperti checkout
    throws(DomainError::class, fn() => SaleService::quote($c, ['method' => 'cash', 'items' => [item(2, 999)]]), 'Stok');
    throws(DomainError::class, fn() => SaleService::quote($c, ['method' => 'cash', 'items' => [item(2, '1.5')]]), 'bulat');
    throws(DomainError::class, fn() => SaleService::quote($c, ['method' => 'cash', 'items' => []]), 'kosong');
    // quote tidak menghabiskan keranjang tahanan
    $h = (int) HeldCartService::hold($c, ['items' => [item(2, 1)]])['id'];
    SaleService::quote($c, ['method' => 'cash', 'held_id' => $h, 'items' => [item(2, 1)]]);
    eq(Db::one('SELECT COUNT(*) c FROM held_carts WHERE id = ?', [$h])['c'], 1, 'tahanan tetap ada setelah quote');
    throws(ForbiddenError::class, fn() => SaleService::quote(['id' => 9, 'role' => 'nobody'], ['method' => 'cash', 'items' => [item(2, 1)]]));
});

t('Konfirmasi password (reauth): salah ditolak, dibatasi 5 kali', function () {
    [$o, $c] = fixtures();
    Auth::reauthenticate($o, PASSWORD);
    for ($i = 0; $i < 5; $i++) {
        throws(DomainError::class, fn() => Auth::reauthenticate($o, 'salah'), 'Password salah');
    }
    throws(TooManyAttempts::class, fn() => Auth::reauthenticate($o, PASSWORD), '15 menit');
    Auth::reauthenticate($c, PASSWORD); // akun lain tidak ikut terkunci
});

t('Cadangan database lewat PHP: lengkap, terverifikasi, bisa dipulihkan sama persis (teks aneh, null, desimal), folder dijaga', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    Db::run('UPDATE products SET name = ? WHERE id = 1', ["O'Reilly \"kabel\"\nbaris2 \\ 日本 😀 ; -- x"]);
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(1, '2.5'), item(2, 1)]]);
    $dir = tmpDir() . '/cad';
    $b = DbBackup::create(Db::pdo(), $dir, 'Uji Coba!');
    eq(is_file($b['path']), true, 'berkas ada');
    eq(preg_match('/^kasirku-\d{8}-\d{6}-ujicoba-[a-f0-9]{16}\.sql$/', $b['file']), 1, 'nama memuat bagian acak: ' . $b['file']);
    eq($b['tables'] > 20 && $b['rows'] > 5, true, 'tabel dan baris tercatat');
    eq(str_contains((string) file_get_contents($dir . '/.htaccess'), 'Require all denied'), true, '.htaccess tolak semua');
    eq(is_file($dir . '/index.html'), true, 'index.html pelindung');
    eq(count(DbBackup::list($dir)), 1, 'terdaftar');
    // pulihkan ke database lain, bandingkan isi semua tabel
    $r = freshPdo('kasirku_restore_test');
    $r->exec((string) file_get_contents($b['path']));
    $tables = Db::pdo()->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(PDO::FETCH_COLUMN);
    foreach ($tables as $tb) {
        $a = Db::pdo()->query("CHECKSUM TABLE `$tb`")->fetch(PDO::FETCH_NUM)[1];
        $z = $r->query("CHECKSUM TABLE `$tb`")->fetch(PDO::FETCH_NUM)[1];
        if ($a !== $z) {
            throw new Exception("Isi tabel $tb beda setelah dipulihkan");
        }
    }
    eq($r->query('SELECT name FROM products WHERE id = 1')->fetchColumn(), "O'Reilly \"kabel\"\nbaris2 \\ 日本 😀 ; -- x", 'teks aneh utuh');
    $r->exec('DROP DATABASE kasirku_restore_test');
    // berkas terpotong tidak lolos verifikasi
    $cut = $dir . '/potong.sql';
    file_put_contents($cut, substr((string) file_get_contents($b['path']), 0, -80));
    throws(RuntimeException::class, fn() => DbBackup::verify($cut, $b['tables'], $b['rows']), 'Verifikasi');
    // folder tidak bisa dibuat: error jelas, tanpa sisa berkas
    $blocker = tmpDir() . '/file';
    file_put_contents($blocker, 'x');
    throws(RuntimeException::class, fn() => DbBackup::create(Db::pdo(), $blocker . '/dalam', 'x'), 'Folder cadangan');
    rmTree($dir);
});

// ---------- Langkah 4: cadangan/pemulihan dan instalasi ----------

function tableChecksums(): array
{
    $out = [];
    foreach (Db::pdo()->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(PDO::FETCH_NUM) as [$tb]) {
        $out[$tb] = (string) Db::pdo()->query("CHECKSUM TABLE `$tb`")->fetch(PDO::FETCH_NUM)[1];
    }
    ksort($out);
    return $out;
}

function dropAllTables(): void
{
    $pdo = Db::pdo();
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(PDO::FETCH_NUM) as [$tb]) {
        $pdo->exec("DROP TABLE `$tb`");
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
}

t('UJI-TOKO 14: cadangan -> hapus database -> pulihkan: data persis sama dan aplikasi jalan', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    // data "jahat" untuk pemecah SQL: titik koma, kutip, backslash, baris baru, unicode, NULL, teks ala SQL
    Db::run("UPDATE products SET name = ? WHERE id = 2", ["MCB; DROP TABLE users; -- 'x' \\ \"y\"\nbaris 2 ✓ é"]);
    Db::run("INSERT INTO customers (name, credit_limit, created_at, updated_at) VALUES (?, NULL, NOW(), NOW())", ["Toko 'Maju'; \\n \\\\ ``"]);
    $s = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2), item(1, '2.5')]]);
    $dir = tmpDir() . '/cad';
    $b = DbBackup::create(Db::pdo(), $dir, 'harian');
    $before = tableChecksums();
    $counts = SqlImport::counts(Db::pdo());
    eq(DbBackup::inspect($b['path']), $counts, 'penanda cadangan = isi database');

    dropAllTables();
    eq(SqlImport::counts(Db::pdo()), ['tables' => 0, 'rows' => 0], 'database benar-benar kosong');
    $n = SqlImport::run(Db::pdo(), $b['path']);
    eq($n > 20, true, 'pernyataan dijalankan');
    eq(tableChecksums(), $before, 'setiap tabel persis sama (CHECKSUM TABLE)');
    eq(SqlImport::counts(Db::pdo()), $counts, 'jumlah tabel dan baris sama');
    eq(Db::one('SELECT name FROM products WHERE id = 2')['name'], "MCB; DROP TABLE users; -- 'x' \\ \"y\"\nbaris 2 ✓ é", 'teks aneh utuh');
    // aplikasi jalan: login, jual lagi, retur, laporan
    Settings::flush();
    $who = Auth::login('owner', PASSWORD);
    eq($who[0]['username'], 'owner', 'login berhasil setelah pemulihan');
    $s2 = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    eq(preg_match('/-0002$/', $s2['invoice_no']), 1, 'nomor faktur lanjut, tidak mengulang');
    SaleService::void($o, (int) $s['id'], 'uji setelah pulihkan');
    eq(Db::one('SELECT status FROM sales WHERE id = ?', [$s['id']])['status'], 'void', 'void jalan');
    eq(ReportService::cashBalance() >= 0, true, 'laporan kas jalan');
    // berkas terpotong ditolak
    $cut = $dir . '/potong.sql';
    file_put_contents($cut, substr((string) file_get_contents($b['path']), 0, -120));
    throws(RuntimeException::class, fn() => DbBackup::inspect($cut), 'utuh');
    rmTree($dir);
});

t('Rotasi cadangan: harian disimpan N terbaru, jenis lain 10 terbaru per jenis, tak ada yang salah hapus', function () {
    $dir = tmpDir() . '/rot';
    DbBackup::prepareDir($dir);
    for ($d = 1; $d <= 20; $d++) {
        touch(sprintf('%s/kasirku-202601%02d-020000-harian-%s.sql', $dir, $d, str_repeat('a', 16)));
    }
    for ($d = 1; $d <= 12; $d++) {
        touch(sprintf('%s/kasirku-202601%02d-030000-sebelummigrasi-%s.sql', $dir, $d, str_repeat('b', 16)));
    }
    touch($dir . '/catatan.txt');
    $removed = DbBackup::rotate($dir, 14, 10);
    eq(count($removed), 6 + 2, 'enam harian + dua migrasi dihapus');
    $left = array_column(DbBackup::list($dir), 'file');
    eq(count(array_filter($left, fn($f) => str_contains($f, '-harian-'))), 14, '14 harian tersisa');
    eq(in_array('kasirku-20260120-020000-harian-' . str_repeat('a', 16) . '.sql', $left, true), true, 'yang terbaru tetap');
    eq(in_array('kasirku-20260106-020000-harian-' . str_repeat('a', 16) . '.sql', $left, true), false, 'yang terlama dihapus');
    eq(is_file($dir . '/catatan.txt'), true, 'berkas lain tidak disentuh');
    eq([DbBackup::isValidName('kasirku-20260101-020000-harian-' . str_repeat('a', 16) . '.sql'), DbBackup::isValidName('../config.php'), DbBackup::isValidName('kasirku-1.sql')], [true, false, false], 'validasi nama berkas unduhan');
    rmTree($dir);
});

t('Cadangan dari web: hanya Pemilik; unduhan tervalidasi, tercatat di audit', function () {
    [$o, $c] = fixtures();
    $dir = tmpDir() . '/web';
    $cfg = ['backup_dir' => $dir];
    throws(ForbiddenError::class, fn() => SystemService::backupList($c, $cfg), 'Pemilik');
    throws(ForbiddenError::class, fn() => SystemService::backupCreate($c, $cfg), 'Pemilik');
    eq(SystemService::backupList($o, $cfg)['items'], [], 'awal kosong');
    $b = SystemService::backupCreate($o, $cfg);
    eq(count(SystemService::backupList($o, $cfg)['items']), 1, 'tercantum');
    $raw = SystemService::backupDownload($o, $cfg, $b['file']);
    eq([$raw->filename, $raw->body, str_contains((string) file_get_contents((string) $raw->path), DbBackup::END_MARK)], [$b['file'], '', true], 'unduhan = berkas cadangan utuh (dikirim bertahap, bukan dimuat ke memori)');
    throws(DomainError::class, fn() => SystemService::backupDownload($o, $cfg, '../config.php'), 'tidak ditemukan');
    throws(DomainError::class, fn() => SystemService::backupDownload($o, $cfg, 'kasirku-20200101-000000-x-' . str_repeat('0', 16) . '.sql'), 'tidak ditemukan');
    throws(ForbiddenError::class, fn() => SystemService::backupDownload($c, $cfg, $b['file']), 'Pemilik');
    eq([count(audits('db_backup_manual')), count(audits('db_backup_download'))], [1, 1], 'audit');
    // database terlalu besar untuk batas waktu web: ditolak jelas, tanpa berkas setengah jadi, menunjuk ke cadangan cron
    $before = array_column(DbBackup::list($dir), 'file');
    throws(DomainError::class, fn() => SystemService::backupCreate($o, $cfg, -1.0), 'terlalu besar');
    eq(array_column(DbBackup::list($dir), 'file'), $before, 'tidak ada berkas parsial');
    eq(count(glob($dir . '/*.sql')), count($before), 'tidak ada sisa .sql di folder');
    eq(count(audits('db_backup_failed')), 1, 'kegagalan tercatat');
    rmTree($dir);
});

t('Instalasi sekali pakai: database kosong -> migrasi + Pemilik + PIN + config; terkunci; menolak yang kedua', function () {
    fixtures();
    $root = new PDO('mysql:host=localhost;port=3306;charset=utf8mb4', 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $name = 'kasirku_install_test';
    $root->exec("DROP DATABASE IF EXISTS `$name`");
    $root->exec("CREATE DATABASE `$name` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $data = tmpDir() . '/data';
    $docroot = tmpDir() . '/public_html';
    mkdir($docroot);
    $mig = dirname(__DIR__) . '/database/migrations';
    $in = [
        'db_host' => 'localhost', 'db_port' => 3306, 'db_name' => $name, 'db_user' => 'root', 'db_pass' => '',
        'store_name' => 'Toko Margo', 'owner_name' => 'Bu Margo', 'owner_username' => 'margo',
        'owner_password' => 'Rahasia-Kuat-7', 'owner_password2' => 'Rahasia-Kuat-7', 'owner_pin' => '482913',
    ];
    $conn = fn() => new PDO("mysql:host=localhost;dbname=$name;charset=utf8mb4", 'root', '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $restore = function () {
        Db::connect(['host' => getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost', 'port' => (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306), 'name' => getenv('KASIRKU_TEST_DB_NAME'), 'user' => getenv('KASIRKU_TEST_DB_USER') ?: 'root', 'pass' => getenv('KASIRKU_TEST_DB_PASS') ?: '']);
        Settings::flush();
    };
    try {
        // input salah: tidak ada yang tersentuh
        $cases = [
            [['owner_password' => 'pendek', 'owner_password2' => 'pendek'], 'minimal 8'],
            [['owner_password2' => 'Beda-Sandi-9'], 'tidak sama'],
            [['owner_pin' => '123456'], 'terlalu mudah'],
            [['owner_username' => 'a b'], 'Username'],
            [['store_name' => ''], 'Nama toko'],
            [['db_user' => 'tidak_ada_user', 'db_pass' => 'salah'], 'Tidak bisa terhubung'],
        ];
        foreach ($cases as [$over, $msg]) {
            throws(DomainError::class, fn() => Installer::run($over + $in, $data, $mig, $docroot), $msg);
            eq(is_file($data . '/config.php') || Installer::isLocked($data), false, "gagal: tidak ada config/kunci ($msg)");
        }
        // folder data di dalam folder web ditolak
        throws(DomainError::class, fn() => Installer::run($in, $docroot . '/data', $mig, $docroot), 'DI DALAM folder web');
        $restore();
        eq((int) $conn()->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn(), 0, 'database tetap kosong setelah semua penolakan');

        // database tidak kosong ditolak (data tidak disentuh)
        $conn()->exec('CREATE TABLE sisa (id INT)');
        throws(DomainError::class, fn() => Installer::run($in, $data, $mig, $docroot), 'TIDAK kosong');
        $restore();
        eq((int) $conn()->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn(), 1, 'tabel lama tidak dihapus');
        $conn()->exec('DROP TABLE sisa');

        // berhasil
        $r = Installer::run($in, $data, $mig, $docroot);
        $restore();
        eq($r['owner'], 'margo', 'hasil');
        eq(Installer::isLocked($data), true, 'terkunci');
        eq(is_file($data . '/config.php'), true, 'config.php di folder data');
        $cfg = require $data . '/config.php';
        eq([$cfg['db']['name'], $cfg['debug']], [$name, false], 'isi config');
        eq(is_file($data . '/.htaccess') && is_dir($data . '/backups'), true, 'penjaga + folder cadangan');
        $p = $conn();
        $u = $p->query("SELECT name, username, role, active, must_change_password, pin_hash, password_hash FROM users")->fetchAll(PDO::FETCH_ASSOC);
        eq(count($u), 1, 'satu akun');
        eq([$u[0]['role'], $u[0]['username'], (int) $u[0]['must_change_password']], ['owner', 'margo', 0], 'Pemilik pertama');
        eq([password_verify('Rahasia-Kuat-7', $u[0]['password_hash']), password_verify('482913', $u[0]['pin_hash'])], [true, true], 'password dan PIN ter-hash benar');
        eq(str_contains(file_get_contents($data . '/config.php'), 'Rahasia-Kuat-7'), false, 'password Pemilik tidak ada di config');
        eq($p->query("SELECT v FROM settings WHERE k = 'store_name'")->fetchColumn(), 'Toko Margo', 'nama toko');
        $codeMig = count(glob($mig . '/*.sql'));
        eq((int) $p->query('SELECT COUNT(*) FROM schema_migrations')->fetchColumn(), $codeMig, 'semua migrasi tercatat');
        eq((int) $p->query("SELECT COUNT(*) FROM audit_log WHERE action = 'install'")->fetchColumn(), 1, 'tercatat di audit');
        // skema sama dengan schema.sql (instalasi lewat migrasi = snapshot)
        // kedua kali: ditolak
        throws(DomainError::class, fn() => Installer::run($in, $data, $mig, $docroot), 'dikunci');
        $restore();
        eq((int) $conn()->query('SELECT COUNT(*) FROM users')->fetchColumn(), 1, 'tetap satu akun');
    } finally {
        $restore();
        $root->exec("DROP DATABASE IF EXISTS `$name`");
        rmTree(dirname($data));
    }
});

t('Pembaruan database dari web: hanya Pemilik + password, cadangan wajib, pemeliharaan, kunci, audit, gagal tidak merusak', function () {
    [$o, $c] = fixtures();
    $dir = tmpDir() . '/cad';
    $cfg = ['backup_dir' => $dir];
    // tidak ada yang tertunda
    eq(SchemaGuard::outdated(), false, 'instalasi baru dari schema.sql sudah tercatat semua');
    eq(SchemaGuard::writeBlock(), null, 'boleh menulis');
    $none = SystemService::migrate($o, PASSWORD, $cfg);
    eq([$none['applied'], $none['backup']], [[], null], 'tidak ada yang tertunda: tanpa cadangan');
    eq(is_dir($dir), false, 'folder cadangan tidak dibuat bila tidak perlu');

    // buat keadaan "tertinggal": migrasi 005 belum jalan
    Db::run("DELETE FROM schema_migrations WHERE version = '005'");
    Db::run("DELETE FROM settings WHERE k = 'held_expire_days'");
    Settings::flush();
    eq(SchemaGuard::outdated(), true, 'tertinggal terdeteksi');
    eq(SchemaGuard::writeBlock()['code'], 'db_outdated', 'operasi tulis diblokir');
    eq(SystemService::status()['ok'], false, 'status publik');
    $plan = SystemService::plan($o, $cfg);
    eq([$plan['outdated'], array_column($plan['pending'], 'version'), $plan['pending'][0]['statements']], [true, ['005'], 1], 'daftar migrasi yang akan jalan');
    throws(ForbiddenError::class, fn() => SystemService::plan($c, $cfg), 'Pemilik');
    throws(ForbiddenError::class, fn() => SystemService::migrate($c, PASSWORD, $cfg), 'Pemilik');
    throws(DomainError::class, fn() => SystemService::migrate($o, 'salah-sandi', $cfg), 'Password salah');
    eq([SchemaGuard::outdated(), is_dir($dir)], [true, false], 'ditolak: tidak ada cadangan, tidak ada migrasi');

    // cadangan gagal -> migrasi TIDAK dimulai
    $blocker = tmpDir() . '/file';
    file_put_contents($blocker, 'x');
    throws(DomainError::class, fn() => SystemService::migrate($o, PASSWORD, ['backup_dir' => $blocker . '/x']), 'Cadangan database GAGAL');
    eq(SchemaGuard::outdated(), true, 'tetap tertinggal (tidak dijalankan)');
    eq(SchemaGuard::maintenanceUntil(), null, 'pemeliharaan tidak pernah dinyalakan');
    eq(count(audits('db_backup_failed')), 1, 'kegagalan cadangan tercatat');
    eq(count(audits('db_migrate_start')), 0, 'migrasi tidak dimulai');

    // kunci dipegang sesi lain -> ditolak
    $other = otherConn();
    $other->query("SELECT GET_LOCK('kasirku_migrate', 1)")->fetchAll();
    throws(DomainError::class, fn() => SystemService::migrate($o, PASSWORD, $cfg), 'sedang berjalan');
    $other->query("SELECT RELEASE_LOCK('kasirku_migrate')")->fetchAll();
    eq(is_dir($dir), false, 'ditolak karena kunci: tanpa cadangan');

    // migrasi gagal di tengah (pengaturan sudah ada -> INSERT duplikat): cadangan tersimpan, pemeliharaan padam, tetap tertinggal
    Db::run("INSERT INTO settings (k, v) VALUES ('held_expire_days', '7')");
    throws(DomainError::class, fn() => SystemService::migrate($o, PASSWORD, $cfg), 'GAGAL');
    eq(count(DbBackup::list($dir)), 1, 'cadangan sebelum pembaruan tersimpan');
    eq(SchemaGuard::maintenanceUntil(), null, 'pemeliharaan dipadamkan setelah gagal');
    eq(SchemaGuard::outdated(), true, 'tetap tertinggal');
    eq(count(audits('db_migrate_failed')), 1, 'kegagalan tercatat');
    eq(Db::one('SELECT GET_LOCK(?, 0) g', ['kasirku_migrate'])['g'], 1, 'kunci sudah dilepas setelah gagal');
    Db::one("SELECT RELEASE_LOCK('kasirku_migrate') r");

    // berhasil
    Db::run("DELETE FROM settings WHERE k = 'held_expire_days'");
    $ok = SystemService::migrate($o, PASSWORD, $cfg);
    eq($ok['applied'], ['005'], 'migrasi dijalankan');
    eq(Settings::str('held_expire_days'), '7', 'efek migrasi ada');
    eq(SchemaGuard::outdated(), false, 'tidak tertinggal lagi');
    eq(SchemaGuard::writeBlock(), null, 'boleh menulis lagi');
    eq(count(DbBackup::list($dir)), 2, 'satu cadangan per percobaan yang sampai tahap cadangan');
    eq(in_array($ok['backup']['file'], array_column(DbBackup::list($dir), 'file'), true), true, 'cadangan yang dilaporkan ada di daftar (dua cadangan dalam detik yang sama berurutan acak)');
    foreach (['db_backup', 'db_migrate_start', 'db_migrate_done'] as $a) {
        eq(count(audits($a)) >= 1, true, "audit $a");
    }
    eq(SystemService::migrate($o, PASSWORD, $cfg)['applied'], [], 'ulang: tidak ada yang tertunda');
    rmTree($dir);
});

t('Mode pemeliharaan: menolak operasi tulis dengan pesan jelas, berakhir sendiri, tidak bocor ke klien', function () {
    fixtures();
    eq(SchemaGuard::writeBlock(), null);
    SchemaGuard::setMaintenance(60);
    $b = SchemaGuard::writeBlock();
    eq($b['code'], 'maintenance', 'kode');
    eq(str_contains($b['message'], 'diperbarui'), true, 'pesan bahasa Indonesia yang jelas');
    eq(isset(Settings::publicAll()['maintenance_until']), false, 'penanda internal tidak ikut ke klien');
    SchemaGuard::setMaintenance(null);
    eq(SchemaGuard::writeBlock(), null, 'padam');
    Db::run("UPDATE settings SET v = ? WHERE k = 'maintenance_until'", [date('Y-m-d H:i:s', strtotime('-1 minute'))]);
    eq(SchemaGuard::writeBlock(), null, 'kedaluwarsa sendiri (proses mati di tengah jalan tidak mengunci selamanya)');
});

t('schema.sql mencatat semua migrasi (instalasi baru tidak dianggap tertinggal); jalankan tools/sync-schema.php bila menambah migrasi', function () {
    fixtures();
    $rows = Db::all('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    $files = array_map(fn($f) => ['version' => $f['version'], 'name' => $f['name'], 'checksum' => $f['checksum']], Migrator::files(__DIR__ . '/../database/migrations'));
    eq($rows, $files, 'catatan di schema.sql = berkas migrasi (checksum sama)');
});

t('Nomor referensi pembayaran: wajib untuk transfer (pengaturan), opsional untuk QRIS, tersimpan di struk, nama pelanggan di struk', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    eq(Settings::str('require_transfer_ref'), '1', 'awalnya wajib');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'transfer', 'items' => [item(2, 1)]]), 'referensi transfer');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'transfer', 'payment_ref' => '   ', 'items' => [item(2, 1)]]), 'referensi transfer');
    throws(DomainError::class, fn() => SaleService::checkout($c, ['method' => 'transfer', 'payment_ref' => str_repeat('x', 61), 'items' => [item(2, 1)]]), 'terlalu panjang');
    eq(count_of('sales'), 0, 'yang ditolak tidak tersimpan');
    $s = SaleService::checkout($c, ['method' => 'transfer', 'payment_ref' => ' TRF-20261220-001 ', 'customer_id' => 1, 'items' => [item(2, 1)]]);
    eq([$s['payment_ref'], $s['customer_name']], ['TRF-20261220-001', 'Budi'], 'referensi (dipangkas) dan nama pelanggan tersimpan');
    eq(SaleService::get((int) $s['id'])['payment_ref'], 'TRF-20261220-001', 'terbaca lagi dari server (cetak ulang)');
    eq(SaleService::checkout($c, ['method' => 'qris', 'items' => [item(2, 1)]])['payment_ref'], null, 'QRIS: referensi opsional');
    eq(SaleService::checkout($c, ['method' => 'qris', 'payment_ref' => 'QR-1', 'items' => [item(2, 1)]])['payment_ref'], 'QR-1', 'QRIS dengan referensi');
    eq(SaleService::checkout($c, ['method' => 'cash', 'received' => 99999, 'payment_ref' => 'abaikan', 'items' => [item(2, 1)]])['payment_ref'], null, 'tunai: referensi diabaikan');
    // pengaturan Pemilik: tidak wajib
    throws(ForbiddenError::class, fn() => \Kasirku\SettingsService::update($c, ['require_transfer_ref' => 0]));
    \Kasirku\SettingsService::update($o, ['require_transfer_ref' => 0]);
    eq(SaleService::checkout($c, ['method' => 'transfer', 'items' => [item(2, 1)]])['payment_ref'], null, 'tidak wajib bila dimatikan');
    // quote tidak menuntut referensi (belum waktunya membayar)
    \Kasirku\SettingsService::update($o, ['require_transfer_ref' => 1]);
    eq(SaleService::quote($c, ['method' => 'transfer', 'items' => [item(2, 1)]])['total'], 25000, 'quote transfer tanpa referensi tetap menghitung');
    eq(SystemService::status()['store_name'], 'Nama Toko', 'nama toko ikut di status publik (layar login)');
});
$failed = 0;
t('seed-dev.php menolak database non-lokal atau bernama bukan _dev/_test (tanpa menyentuh apa pun)', function () {
    // Hanya memakai nama database yang tidak ada, tanpa --reset: kalau pengaman rusak, skrip gagal terhubung, bukan menghapus data.
    $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'kasirku-seed-' . bin2hex(random_bytes(4));
    mkdir($dir);
    $cfg = $dir . DIRECTORY_SEPARATOR . 'c.php';
    foreach ([
        ['db.hosting-orang.example', 'kasirku_tidak_ada_test'],
        ['10.0.0.5', 'kasirku_tidak_ada_dev'],
        ['127.0.0.1', 'kasirku_tidak_ada'],
        ['localhost', 'cpanel_kasirku_tidak_ada_prod'],
    ] as [$h, $n]) {
        file_put_contents($cfg, "<?php return ['db'=>['host'=>'$h','port'=>3306,'name'=>'$n','user'=>'root','pass'=>''],'debug'=>false];");
        $cmd = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg(dirname(__DIR__) . '/tools/seed-dev.php') . ' 2>&1';
        $p = proc_open($cmd, [1 => ['pipe', 'w']], $pipes, null, ['KASIRKU_CONFIG' => $cfg] + getenv());
        $out = stream_get_contents($pipes[1]);
        $code = proc_close($p);
        eq($code, 1, "ditolak untuk $h/$n");
        eq(str_contains($out, 'DITOLAK'), true, "pesan penolakan untuk $h/$n: $out");
    }
    @unlink($cfg);
    @rmdir($dir);
});

t('Riwayat: daftar transaksi dengan filter, ruang lingkup kasir, ringkasan, CSV, dan detail', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $s1 = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]);
    $s2 = SaleService::checkout($o, ['method' => 'qris', 'items' => [item(1, '2.5')]]);
    $s3 = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 1)]]);
    SaleService::void($o, (int) $s2['id'], 'salah input');
    $own = HistoryService::sales($c, []);
    eq($own['total'], 2, 'kasir hanya melihat transaksinya sendiri');
    $all = HistoryService::sales($o, []);
    eq($all['total'], 3, 'Pemilik melihat semua');
    eq($all['summary']['completed'], 2, 'jumlah selesai');
    eq($all['summary']['voided'], 1, 'jumlah batal');
    eq($all['summary']['gross'], (int) $s1['total'] + (int) $s3['total'], 'bruto tidak menghitung transaksi void');
    eq(HistoryService::sales($o, ['method' => 'bon'])['total'], 1, 'filter metode');
    eq(HistoryService::sales($o, ['status' => 'void'])['items'][0]['pay_status'], 'void', 'status void');
    eq(HistoryService::sales($o, ['cashier_id' => 2])['total'], 2, 'filter kasir');
    eq(HistoryService::sales($o, ['q' => 'Budi'])['total'], 1, 'cari nama pelanggan');
    eq(HistoryService::sales($o, ['from' => Clock::today(), 'to' => Clock::today()])['total'], 3, 'filter tanggal hari ini');
    eq(HistoryService::sales($o, ['from' => '2000-01-01', 'to' => '2000-01-02'])['total'], 0, 'filter tanggal lampau');
    throws(DomainError::class, fn() => HistoryService::sales($o, ['from' => '2026-13-40']), 'tidak valid');
    throws(DomainError::class, fn() => HistoryService::sales($o, ['from' => '2026-02-02', 'to' => '2026-01-01']), 'tidak boleh setelah');
    throws(DomainError::class, fn() => HistoryService::sales($o, ['method' => 'kartu']), 'tidak valid');
    // kasir tidak bisa membuka transaksi kasir lain, kecuali Pemilik mengizinkan lewat pengaturan
    throws(ForbiddenError::class, fn() => HistoryService::sale($c, (int) $s2['id']), 'sendiri');
    $d = HistoryService::sale($o, (int) $s2['id']);
    eq($d['status'], 'void', 'detail void');
    eq($d['void_reason'], 'salah input', 'alasan void');
    eq($d['voided_by_name'], 'Pemilik', 'pembatal');
    SettingsService::update($o, ['cashier_see_all_history' => '1']);
    eq(HistoryService::sales($c, [])['total'], 3, 'pengaturan membuka riwayat semua');
    eq(HistoryService::sale($c, (int) $s2['id'])['invoice_no'], $s2['invoice_no'], 'detail transaksi kasir lain setelah diizinkan');
    // retur sebagian muncul di detail
    $item1 = Db::one('SELECT id FROM sale_items WHERE sale_id = ? LIMIT 1', [$s1['id']]);
    SaleService::returnItem($o, (int) $item1['id'], 1, 'rusak');
    $d1 = HistoryService::sale($o, (int) $s1['id']);
    eq(count($d1['returns']), 1, 'retur tampil');
    eq($d1['returns'][0]['qty'], '1.000', 'jumlah retur');
    eq(HistoryService::sales($o, [])['summary']['returned'], (int) $d1['returned_total'], 'ringkasan retur');
    // CSV: hanya Pemilik
    throws(ForbiddenError::class, fn() => HistoryService::salesCsv($c, []));
    $csv = HistoryService::salesCsv($o, []);
    eq(str_starts_with($csv->body, Csv::BOM), true, 'BOM');
    eq(str_contains($csv->body, $s1['invoice_no']), true, 'faktur ada di CSV');
    eq(str_contains($csv->body, 'salah input'), true, 'alasan batal ada di CSV');
    eq(str_contains($csv->filename, 'riwayat-transaksi'), true, 'nama file');
});

t('Riwayat: faktur bon pelanggan, status jatuh tempo benar, pelanggan baru tidak lewat tempo', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $new = MasterService::createParty($o, 'customers', ['name' => 'Baru']);
    $inv = HistoryService::customerInvoices($o, (int) $new['id']);
    eq($inv['invoices'], [], 'pelanggan baru tanpa faktur');
    eq($inv['overdue_count'], 0, 'tidak lewat tempo');
    eq($inv['customer']['balance'], 0, 'saldo nol');
    $s = SaleService::checkout($c, ['method' => 'bon', 'customer_id' => 1, 'items' => [item(2, 2)]]);
    $inv = HistoryService::customerInvoices($c, 1);
    eq($inv['invoices'][0]['pay_status'], 'belum', 'faktur baru belum dibayar, belum lewat tempo');
    eq($inv['invoices'][0]['due_date'] > Clock::today(), true, 'jatuh tempo di masa depan');
    DebtService::payCustomer($c, 1, 10000);
    eq(HistoryService::customerInvoices($c, 1)['invoices'][0]['pay_status'], 'sebagian', 'dibayar sebagian');
    eq(count(HistoryService::customerInvoices($c, 1)['payments']), 1, 'riwayat pembayaran');
    Db::run('UPDATE sales SET due_date = ? WHERE id = ?', [date('Y-m-d', strtotime('-3 days')), $s['id']]);
    $inv = HistoryService::customerInvoices($c, 1);
    eq($inv['invoices'][0]['pay_status'], 'lewat_tempo', 'lewat tempo setelah tanggal terlewat');
    eq($inv['overdue_count'], 1, 'jumlah lewat tempo');
    eq($inv['overdue_amount'], (int) $s['total'] - 10000, 'nilai lewat tempo = sisa');
    DebtService::payCustomer($c, 1, (int) $s['total'] - 10000);
    eq(HistoryService::customerInvoices($c, 1)['invoices'][0]['pay_status'], 'lunas', 'lunas tidak lagi lewat tempo');
});

t('Shift (Pemilik): daftar semua shift dengan selisih blind count, detail per metode, kasir ditolak', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 2)]]); // MCB 25000 x2 = 50000 tunai
    SaleService::checkout($c, ['method' => 'qris', 'items' => [item(2, 1)]]);
    $void = SaleService::checkout($c, ['method' => 'cash', 'received' => 100000, 'items' => [item(2, 1)]]);
    SaleService::void($o, (int) $void['id'], 'Salah input', null);
    $open = HistoryService::shifts($o, ['status' => 'active']);
    eq(count($open['items']), 2, 'dua shift berjalan (Pemilik dan kasir)');
    $mine = array_values(array_filter($open['items'], fn($s) => $s['user_id'] === (int) $c['id']))[0];
    eq([$mine['status'], $mine['counted_cash'], $mine['difference'], $mine['sales_count'], $mine['void_count']], ['active', null, null, 2, 1], 'shift berjalan: belum ada hitungan fisik');
    // QRIS bukan kas; void tunai oleh Pemilik dicatat di shift asal (laci yang sama secara fisik)
    eq($mine['expected_cash'], 200000 + 50000, 'yang diharapkan live: modal + kas tunai shift ini (void tunai dikeluarkan dari shift asal)');
    $r = ShiftService::close($c, 240000); // kurang 10.000
    eq($r['difference'], -10000, 'selisih saat tutup');
    $closed = HistoryService::shifts($o, ['status' => 'closed', 'user_id' => (int) $c['id']]);
    eq(count($closed['items']), 1, 'filter user + status');
    eq([$closed['items'][0]['expected_cash'], $closed['items'][0]['counted_cash'], $closed['items'][0]['difference']], [250000, 240000, -10000], 'hasil blind count tersimpan');
    $d = HistoryService::shift($o, (int) $mine['id']);
    eq(array_column($d['by_method'], 'total', 'method'), ['cash' => 50000, 'qris' => 25000], 'total per metode (void tidak dihitung)');
    eq(count($d['sales']), 3, 'semua transaksi shift termasuk void');
    throws(ForbiddenError::class, fn() => HistoryService::shifts($c, []));
    throws(ForbiddenError::class, fn() => HistoryService::shift($c, (int) $mine['id']));
    throws(DomainError::class, fn() => HistoryService::shift($o, 99999), 'Shift tidak ditemukan');
    throws(DomainError::class, fn() => HistoryService::shifts($o, ['status' => 'x']), 'tidak valid');
});
t('Riwayat: pembelian, hutang supplier, kas, mutasi stok, dan opname hanya untuk Pemilik', function () {
    [$o, $c] = fixtures();
    withShifts($o, $c);
    $p = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'tempo', 'due_date' => date('Y-m-d', strtotime('-1 day')), 'items' => [['product_id' => 2, 'qty' => 5, 'unit_cost' => 17000]]]);
    $p2 = PurchaseService::create($o, ['supplier_id' => 1, 'status' => 'paid', 'pay_method' => 'cash', 'items' => [['product_id' => 2, 'qty' => 1, 'unit_cost' => 17000]]]);
    $list = HistoryService::purchases($o, []);
    eq($list['total'], 2, 'dua pembelian');
    eq(HistoryService::purchases($o, ['status' => 'tempo'])['total'], 1, 'filter status');
    eq(HistoryService::purchases($o, ['supplier_id' => 1, 'q' => 'PO-'])['total'], 2, 'cari nomor PO');
    $d = HistoryService::purchase($o, (int) $p['id']);
    eq($d['pay_status'], 'lewat_tempo', 'tempo lewat jatuh tempo');
    eq($d['open'], 85000, 'sisa hutang');
    eq(count($d['items']), 1, 'item pembelian');
    eq(HistoryService::purchase($o, (int) $p2['id'])['pay_status'], 'lunas', 'tunai lunas');
    DebtService::paySupplier($o, 1, 85000);
    eq(HistoryService::purchase($o, (int) $p['id'])['pay_status'], 'lunas', 'lunas setelah bayar');
    $sup = HistoryService::supplierInvoices($o, 1);
    eq(count($sup['history']), 2, 'riwayat supplier');
    eq(count($sup['payments']), 1, 'pembayaran supplier');
    // kas
    CashService::manual($o, 'out', 'Listrik', 'Token listrik', 50000);
    $cash = HistoryService::cash($o, []);
    eq($cash['summary']['cash_out'] > 0, true, 'kas keluar tercatat');
    eq($cash['balance'], ReportService::cashBalance(), 'saldo kas dari server');
    $manual = HistoryService::cash($o, ['kind' => 'manual'])['items'][0];
    eq($manual['is_system'], false, 'manual');
    $rev = CashService::reverse($o, (int) $manual['id'], 'salah catat');
    $after = HistoryService::cash($o, ['kind' => 'manual']);
    eq($after['items'][0]['reversal_of'], (int) $manual['id'], 'entri pembalik tampil');
    $orig = array_values(array_filter($after['items'], fn($x) => $x['id'] === (int) $manual['id']))[0];
    eq($orig['reversed_by'], $rev, 'entri asli menandai pembaliknya');
    eq(HistoryService::cash($o, ['kind' => 'system'])['items'][0]['is_system'], true, 'catatan otomatis ditandai');
    // mutasi stok
    StockService::adjust($o, 2, '-1', 'rusak');
    $mv = HistoryService::stockMovements($o, ['product_id' => 2]);
    eq($mv['items'][0]['type'], 'adjustment', 'mutasi terbaru');
    eq(in_array('purchase', $mv['types'], true), true, 'daftar jenis mutasi');
    eq(HistoryService::stockMovements($o, ['product_id' => 2, 'type' => 'purchase'])['total'], 2, 'filter jenis');
    // opname
    $cnt = StockService::createCount($o);
    $detail = HistoryService::stockCount($o, (int) $cnt['id']);
    eq(count($detail['rows']), 2, 'baris opname = produk aktif');
    eq($detail['status'], 'draft', 'status draft');
    eq(count(HistoryService::stockCounts($o)), 1, 'daftar opname');
    // kasir: semua daftar di atas ditolak
    foreach ([
        fn() => HistoryService::purchases($c, []), fn() => HistoryService::purchase($c, (int) $p['id']), fn() => HistoryService::cash($c, []),
        fn() => HistoryService::stockMovements($c, []), fn() => HistoryService::stockCounts($c), fn() => HistoryService::stockCount($c, (int) $cnt['id']),
        fn() => HistoryService::supplierInvoices($c, 1),
    ] as $i => $fn) {
        throws(ForbiddenError::class, $fn, '');
    }
});

// ---------- Data awal client: saldo awal bon/hutang dan stok awal (Langkah 4 penutup) ----------

use Kasirku\OpeningCsv;
use Kasirku\OpeningService;

t('Stok awal dari impor produk tercatat sebagai mutasi "initial", bukan pembelian, dan tidak menyentuh kas', function () {
    [$o] = fixtures();
    $cash = count_of('cash_entries');
    $po = count_of('purchases');
    $csv = "kode;nama;satuan;harga_jual;harga_beli;stok\nSA-1;Kabel Awal;meter;5000;3000;75\n";
    $p = ProductCsv::import($o, $csv, false, false, null);
    ProductCsv::import($o, $csv, true, false, $p['confirm_token']);
    $id = (int) Db::one("SELECT id FROM products WHERE code = 'SA-1'")['id'];
    $mv = Db::all('SELECT type, qty, ref_type, note FROM stock_movements WHERE product_id = ?', [$id]);
    eq([count($mv), $mv[0]['type'], $mv[0]['qty'], $mv[0]['note']], [1, 'initial', '75.000', 'Stok awal'], 'satu mutasi stok awal');
    eq([count_of('purchases'), count_of('cash_entries')], [$po, $cash], 'bukan pembelian, kas tidak berubah');
});

t('Saldo awal bon pelanggan: pratinjau tidak menyimpan; faktur terbuka tanpa efek ke penjualan/laba/kas; dibayar dengan alokasi normal', function () {
    [$o, $c] = fixtures();
    $csv = "nama;telepon;alamat;grup_harga;batas_bon;bon_awal;tanggal_bon;jatuh_tempo\n"
        . "Pak Anwar;0812-111-222;Jl. Mawar 1;teknisi;5000000;1500000;01/12/2026;31/12/2026\n"
        . "Bu Lestari;;;;;0;;\n"
        . "Budi;;;;;400000;2026-11-20;\n"; // Budi sudah ada (fixture) -> hanya bon awal ditambahkan
    $cust0 = count_of('customers');
    $sales0 = count_of('sales');
    $cash0 = count_of('cash_entries');
    $audit0 = count_of('audit_log');
    $rep0 = ReportService::run($o, 'sales', ['from' => '2026-01-01', 'to' => '2026-12-31'])['totals'];
    $hist0 = HistoryService::sales($o, [])['summary'];
    $debt0 = ReportService::run($o, 'debts', [])['receivable_total'];

    $p = OpeningCsv::import($o, 'customers', $csv, false, null);
    eq([$p['valid'], $p['creates'], $p['existing'], $p['opening_count'], $p['opening_total'], count($p['errors'])], [3, 2, 1, 2, 1900000, 0], 'pratinjau');
    eq([count_of('customers'), count_of('sales'), count_of('audit_log')], [$cust0, $sales0, $audit0], 'pratinjau tidak mengubah database');
    throws(DomainError::class, fn() => OpeningCsv::import($o, 'customers', $csv, true, 'tokensalah'), 'pratinjau ulang');
    throws(ForbiddenError::class, fn() => OpeningCsv::import($c, 'customers', $csv, false, null));

    $r = OpeningCsv::import($o, 'customers', $csv, true, $p['confirm_token']);
    eq($r['committed'], true, 'tersimpan');
    eq([count_of('customers'), count_of('sales')], [$cust0 + 2, $sales0 + 2], 'pelanggan baru + 2 faktur saldo awal');
    $anwar = (int) Db::one("SELECT id FROM customers WHERE name = 'Pak Anwar'")['id'];
    $a = Db::one('SELECT * FROM customers WHERE id = ?', [$anwar]);
    eq([$a['price_group'], (int) $a['credit_limit']], ['teknisi', 5000000], 'data pelanggan');
    eq(DebtService::customerBalance($anwar), 1500000, 'saldo bon dari faktur terbuka');
    $inv = Db::one('SELECT * FROM sales WHERE customer_id = ?', [$anwar]);
    eq([$inv['method'], $inv['status'], (int) $inv['is_opening'], $inv['due_date'], substr($inv['sold_at'], 0, 10), $inv['shift_id']], ['bon', 'completed', 1, '2026-12-31', '2026-12-01', null], 'faktur saldo awal');
    eq((int) Db::one('SELECT COUNT(*) c FROM sale_items WHERE sale_id = ?', [$inv['id']])['c'], 0, 'tanpa item (tanpa efek stok)');
    $budi = Db::one("SELECT id FROM customers WHERE name = 'Budi'");
    eq(Db::one('SELECT due_date FROM sales WHERE customer_id = ? AND is_opening = 1', [$budi['id']])['due_date'], '2026-12-20', 'jatuh tempo kosong = tanggal + tempo bon (30 hari)');

    // tidak memengaruhi penjualan/laba/kas
    eq(ReportService::run($o, 'sales', ['from' => '2026-01-01', 'to' => '2026-12-31'])['totals'], $rep0, 'laporan penjualan tidak berubah');
    eq(HistoryService::sales($o, [])['summary'], $hist0, 'riwayat transaksi tidak memuat saldo awal');
    eq(count_of('cash_entries'), $cash0, 'kas tidak berubah');
    eq(ReportService::run($o, 'debts', [])['receivable_total'], $debt0 + 1900000, 'laporan piutang memuatnya');
    eq(count(audits('customer_opening_import')), 1, 'impor tercatat');

    // tidak bisa digandakan dan tidak bisa di-void sebagai penjualan
    $again = OpeningCsv::import($o, 'customers', "nama;bon_awal\nPak Anwar;100000\n", false, null);
    eq(str_contains($again['errors'][0]['reason'], 'sudah punya saldo awal'), true, 'impor kedua ditolak');
    throws(DomainError::class, fn() => SaleService::void($o, (int) $inv['id'], 'salah input'), 'saldo awal');

    // dibayar normal: faktur tertua dulu, kas hanya mencatat pembayarannya
    $pay = DebtService::payCustomer($o, $anwar, 600000, 'cash');
    eq([$pay['balance'], $pay['allocations'][0]['amount']], [900000, 600000], 'alokasi normal');
    eq(count_of('cash_entries'), $cash0 + 1, 'kas bertambah hanya karena pembayaran');
    eq((int) Db::one('SELECT paid_total FROM sales WHERE id = ?', [$inv['id']])['paid_total'], 600000, 'faktur terbayar sebagian');
    eq(ReportService::run($o, 'sales', ['from' => '2026-01-01', 'to' => '2026-12-31'])['totals'], $rep0, 'pembayaran bon awal bukan penjualan');
    DebtService::payCustomer($o, $anwar, 900000, 'transfer');
    eq(DebtService::customerBalance($anwar), 0, 'lunas');
});

t('Saldo awal hutang supplier: faktur tempo terbuka, dibayar alokasi jatuh tempo terdekat, tidak masuk stok/kas/pembelian laporan', function () {
    [$o, $c] = fixtures();
    $csv = "nama;telepon;alamat;hutang_awal;tanggal_hutang;jatuh_tempo\n"
        . "PT Kabel Jaya;021-555;Jakarta;2500000;15/11/2026;15/01/2027\n"
        . "CV Lampu Terang;;;800000;;\n";
    $cash0 = count_of('cash_entries');
    $stock0 = count_of('stock_movements');
    $pay0 = DebtService::supplierBalance(1);
    $p = OpeningCsv::import($o, 'suppliers', $csv, false, null);
    eq([$p['creates'], $p['opening_count'], $p['opening_total']], [2, 2, 3300000], 'pratinjau');
    OpeningCsv::import($o, 'suppliers', $csv, true, $p['confirm_token']);
    $kj = (int) Db::one("SELECT id FROM suppliers WHERE name = 'PT Kabel Jaya'")['id'];
    eq(DebtService::supplierBalance($kj), 2500000, 'saldo hutang dari faktur terbuka');
    $po = Db::one('SELECT * FROM purchases WHERE supplier_id = ?', [$kj]);
    eq([$po['status'], (int) $po['is_opening'], $po['due_date'], $po['pay_method']], ['tempo', 1, '2027-01-15', null], 'faktur hutang awal');
    eq([count_of('cash_entries'), count_of('stock_movements')], [$cash0, $stock0], 'kas dan stok tidak berubah');
    eq(ReportService::run($o, 'debts', [])['payable_total'], $pay0 + 3300000, 'laporan hutang memuatnya');
    $r = DebtService::paySupplier($o, $kj, 1000000, 'cash');
    eq($r['balance'], 1500000, 'dibayar sebagian lewat alokasi normal');
    eq(count_of('cash_entries'), $cash0 + 1, 'kas hanya mencatat pembayaran');
    throws(ForbiddenError::class, fn() => OpeningCsv::import($c, 'suppliers', $csv, false, null));
});

t('Saldo awal CSV: baris salah dilaporkan dengan alasan dan tidak ada yang tersimpan; format tanggal Excel Indonesia', function () {
    [$o] = fixtures();
    $csv = "nama;bon_awal;tanggal_bon;jatuh_tempo;grup_harga\n"
        . "Valid Satu;100000;01/12/2026;31/12/2026;umum\n"
        . "Format Titik;1.500.000;;;\n"
        . "Tanggal Salah;100000;31/02/2026;;\n"
        . "Masa Depan;100000;01/01/2099;;\n"
        . "Tempo Mundur;100000;10/12/2026;01/12/2026;\n"
        . "Grup Aneh;100000;;;vip\n"
        . "Valid Satu;50000;;;\n";
    $before = [count_of('customers'), count_of('sales')];
    $p = OpeningCsv::import($o, 'customers', $csv, false, null);
    $by = array_column($p['errors'], 'reason', 'row');
    eq(array_keys($by), [3, 4, 5, 6, 7, 8], 'baris bermasalah');
    eq(str_contains($by[3], 'tanpa titik'), true, 'alasan format angka');
    eq(str_contains($by[4], 'tidak ada di kalender'), true, 'alasan tanggal');
    eq(str_contains($by[5], 'masa depan'), true, 'alasan masa depan');
    eq(str_contains($by[6], 'sebelum'), true, 'alasan jatuh tempo');
    eq(str_contains($by[7], 'Grup harga'), true, 'alasan grup');
    eq(str_contains($by[8], 'muncul lagi'), true, 'alasan nama kembar');
    eq($p['confirm_token'], null, 'tidak ada token bila ada kesalahan');
    throws(DomainError::class, fn() => OpeningCsv::import($o, 'customers', $csv, true, 'x'), '');
    eq([count_of('customers'), count_of('sales')], $before, 'tidak ada yang tersimpan');
    throws(DomainError::class, fn() => OpeningCsv::import($o, 'customers', "alamat\nx\n", false, null), 'wajib');
    throws(DomainError::class, fn() => OpeningCsv::import($o, 'customers', "nama;hutang_awal\nx;1\n", false, null), 'tidak dikenal');
});
t('Koreksi saldo awal: Pemilik + alasan + PIN; hanya selama belum ada pembayaran; audit sebelum/sesudah; tidak menyentuh kas', function () {
    [$o, $c] = fixtures();
    \Kasirku\PinService::set($o, PASSWORD, '482913');
    $csvC = "nama;bon_awal;tanggal_bon;jatuh_tempo\nPak Koreksi;1000000;01/12/2026;31/12/2026\nBu Bayar;500000;01/12/2026;31/12/2026\n";
    $csvS = "nama;hutang_awal;tanggal_hutang;jatuh_tempo\nPT Koreksi;2000000;01/12/2026;31/12/2026\n";
    $p = OpeningCsv::import($o, 'customers', $csvC, false, null);
    OpeningCsv::import($o, 'customers', $csvC, true, $p['confirm_token']);
    $p = OpeningCsv::import($o, 'suppliers', $csvS, false, null);
    OpeningCsv::import($o, 'suppliers', $csvS, true, $p['confirm_token']);
    $cid = (int) Db::one("SELECT id FROM customers WHERE name = 'Pak Koreksi'")['id'];
    $bid = (int) Db::one("SELECT id FROM customers WHERE name = 'Bu Bayar'")['id'];
    $sid = (int) Db::one("SELECT id FROM suppliers WHERE name = 'PT Koreksi'")['id'];
    $inv = (int) Db::one('SELECT id FROM sales WHERE customer_id = ? AND is_opening = 1', [$cid])['id'];
    $invB = (int) Db::one('SELECT id FROM sales WHERE customer_id = ? AND is_opening = 1', [$bid])['id'];
    $po = (int) Db::one('SELECT id FROM purchases WHERE supplier_id = ? AND is_opening = 1', [$sid])['id'];
    $cash0 = count_of('cash_entries');
    $rep0 = ReportService::run($o, 'sales', ['from' => '2026-01-01', 'to' => '2026-12-31'])['totals'];
    $ok = ['action' => 'update', 'amount' => 1200000, 'due_date' => '15/01/2027', 'reason' => 'salah catat dari buku', 'pin' => '482913'];

    // hak akses, alasan, PIN
    throws(ForbiddenError::class, fn() => OpeningService::correct($c, 'customers', $inv, $ok));
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['reason' => ' '] + $ok), 'Alasan');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['action' => 'hapus'] + $ok), 'tindakan');
    throws(\Kasirku\PinRequiredError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['pin' => ''] + $ok), 'PIN');
    throws(\Kasirku\PinRequiredError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['pin' => '111111'] + $ok), 'salah');
    eq(DebtService::customerBalance($cid), 1000000, 'tanpa PIN sah tidak ada yang berubah');

    // ubah nominal + jatuh tempo, tercatat sebelum/sesudah
    $r = OpeningService::correct($o, 'customers', $inv, $ok);
    eq([$r['total'], $r['due_date'], $r['balance']], [1200000, '2027-01-15', 1200000], 'hasil koreksi');
    $a = audits('opening_update')[0];
    eq(str_contains(json_encode($a), '1000000') && str_contains(json_encode($a), '1200000') && str_contains(json_encode($a), 'salah catat dari buku'), true, 'audit memuat sebelum, sesudah, alasan');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['amount' => 1200000, 'due_date' => '2027-01-15'] + $ok), 'Tidak ada yang berubah');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['amount' => 0] + $ok), 'lebih dari 0');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $inv, ['due_date' => '2026-11-01'] + $ok), 'sebelum tanggal');

    // sudah ada pembayaran: ditolak jelas
    DebtService::payCustomer($o, $bid, 100000, 'cash');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $invB, $ok), 'sudah ada pembayaran');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $invB, ['action' => 'cancel'] + $ok), 'sudah ada pembayaran');
    eq(DebtService::customerBalance($bid), 400000, 'saldo tidak berubah');

    // hutang supplier: ubah, lalu batalkan; batal dua kali ditolak
    $r = OpeningService::correct($o, 'suppliers', $po, ['amount' => 1800000] + $ok);
    eq([$r['total'], $r['balance']], [1800000, 1800000], 'hutang diubah');
    $r = OpeningService::correct($o, 'suppliers', $po, ['action' => 'cancel', 'reason' => 'tidak jadi', 'pin' => '482913']);
    eq([$r['balance'], count(audits('opening_cancel'))], [0, 1], 'hutang dibatalkan dan tercatat');
    throws(DomainError::class, fn() => OpeningService::correct($o, 'suppliers', $po, ['action' => 'cancel', 'reason' => 'x', 'pin' => '482913']), 'sudah dibatalkan');
    // bon dibatalkan: saldo 0, tidak masuk daftar faktur terbuka, boleh diimpor ulang dengan nilai benar
    OpeningService::correct($o, 'customers', $inv, ['action' => 'cancel', 'reason' => 'pelanggan salah orang', 'pin' => '482913']);
    eq(DebtService::customerBalance($cid), 0, 'bon dibatalkan');
    $p = OpeningCsv::import($o, 'customers', "nama;bon_awal\nPak Koreksi;750000\n", false, null);
    eq([count($p['errors']), $p['opening_total']], [0, 750000], 'setelah dibatalkan boleh diimpor ulang');
    // kas dan laporan penjualan tidak tersentuh oleh koreksi (kas hanya bertambah oleh pembayaran Rp 100.000 tadi)
    eq(count_of('cash_entries'), $cash0 + 1, 'kas hanya karena pembayaran');
    eq(ReportService::run($o, 'sales', ['from' => '2026-01-01', 'to' => '2026-12-31'])['totals'], $rep0, 'laporan penjualan tidak berubah');
    // bukan faktur saldo awal
    $normal = Db::insert("INSERT INTO sales (invoice_no, sold_at, cashier_id, cashier_name, method, subtotal, total, status) VALUES ('INV-X-0001', '2026-12-01 10:00:00', 1, 'Pemilik', 'cash', 1000, 1000, 'completed')");
    throws(DomainError::class, fn() => OpeningService::correct($o, 'customers', $normal, $ok), 'bukan saldo awal');
});
foreach ($tests as $name => $fn) {
    if ((getenv('KASIRKU_ONLY') ?: '') !== '' && stripos($name, (string) getenv('KASIRKU_ONLY')) === false) {
        continue; // jalankan sebagian tes: KASIRKU_ONLY=kata (hanya untuk pengembangan)
    }
    try {
        $fn();
        echo "  OK    $name\n";
    } catch (Throwable $e) {
        $failed++;
        echo "  GAGAL $name\n        " . $e->getMessage() . "\n        @ " . basename($e->getFile()) . ':' . $e->getLine() . "\n";
    }
}
$ran = (getenv('KASIRKU_ONLY') ?: '') === '' ? count($tests) : count(array_filter(array_keys($tests), fn($n) => stripos($n, (string) getenv('KASIRKU_ONLY')) !== false));
echo "\n" . ($ran - $failed) . '/' . $ran . " tes lulus\n";
exit($failed ? 1 : 0);
