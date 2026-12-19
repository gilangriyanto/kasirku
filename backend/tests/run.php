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

$failed = 0;
foreach ($tests as $name => $fn) {
    try {
        $fn();
        echo "  OK    $name\n";
    } catch (Throwable $e) {
        $failed++;
        echo "  GAGAL $name\n        " . $e->getMessage() . "\n        @ " . basename($e->getFile()) . ':' . $e->getLine() . "\n";
    }
}
echo "\n" . (count($tests) - $failed) . '/' . count($tests) . " tes lulus\n";
exit($failed ? 1 : 0);
