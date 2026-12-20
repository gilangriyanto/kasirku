<?php
// DATA CONTOH UNTUK PENGEMBANGAN. Jangan pernah dijalankan di produksi.
//
//   php backend/tools/seed-dev.php            -> isi database dev yang masih KOSONG
//   php backend/tools/seed-dev.php --reset    -> hapus semua tabel, buat ulang dari schema.sql, lalu isi
//
// Pengaman (semua harus terpenuhi, kalau tidak skrip berhenti tanpa menyentuh apa pun):
//   1. hanya lewat command line (tidak bisa dipanggil dari web);
//   2. host database harus komputer ini (localhost / 127.0.0.1 / ::1);
//   3. nama database harus berakhiran _dev atau _test;
//   4. tanpa --reset, database harus kosong (belum ada produk dan pengguna).
// Folder backend/tools dilindungi .htaccess dan TIDAK ikut diunggah ke hosting (lihat backend/README.md).
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../api/bootstrap.php';

const SEED_OWNER = ['name' => 'Pemilik Toko', 'username' => 'pemilik', 'password' => 'Pemilik-Dev1'];
const SEED_CASHIER = ['name' => 'Kasir Satu', 'username' => 'kasir', 'password' => 'Kasir-Dev1'];
const SEED_PIN = '482915';

function fail(string $msg): never
{
    fwrite(STDERR, "DITOLAK: $msg\n");
    exit(1);
}

$reset = in_array('--reset', $argv, true);
$cfg = kasirku_load_config();
$db = $cfg['db'] ?? [];
$host = strtolower((string) ($db['host'] ?? ''));
$name = (string) ($db['name'] ?? '');

if (!in_array($host, ['localhost', '127.0.0.1', '::1'], true)) {
    fail("host database '$host' bukan komputer lokal. Skrip ini hanya untuk database di laptop pengembangan.");
}
if (!preg_match('/_(dev|test)$/', $name)) {
    fail("nama database '$name' tidak berakhiran _dev atau _test.");
}

$pdo = new PDO(
    sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $db['host'], (int) ($db['port'] ?? 3306), $name),
    (string) $db['user'],
    (string) $db['pass'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
);
$pdo->exec("SET time_zone = '+07:00'");

if ($reset) {
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($pdo->query('SHOW FULL TABLES WHERE Table_type = "BASE TABLE"')->fetchAll(PDO::FETCH_NUM) as [$t]) {
        $pdo->exec('DROP TABLE `' . $t . '`');
    }
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    $pdo->exec((string) file_get_contents(__DIR__ . '/../database/schema.sql'));
    echo "Database $name dibuat ulang dari schema.sql.\n";
}

$has = static function (string $table) use ($pdo): bool {
    try {
        return (int) $pdo->query("SELECT COUNT(*) FROM `$table`")->fetchColumn() > 0;
    } catch (PDOException) {
        fail("tabel '$table' belum ada. Impor backend/database/schema.sql lebih dulu, atau jalankan dengan --reset.");
    }
};
if ($has('products') || $has('users')) {
    fail("database '$name' sudah berisi data. Pakai --reset bila memang ingin mengulang dari nol.");
}

$now = date('Y-m-d H:i:s');
$ins = static function (string $table, array $row) use ($pdo): int {
    $cols = implode(',', array_map(static fn($c) => "`$c`", array_keys($row)));
    $qs = implode(',', array_fill(0, count($row), '?'));
    $pdo->prepare("INSERT INTO `$table` ($cols) VALUES ($qs)")->execute(array_values($row));
    return (int) $pdo->lastInsertId();
};

$pdo->beginTransaction();

// Pengaturan toko
$set = static fn(string $k, string $v) => $pdo->prepare('UPDATE settings SET v = ? WHERE k = ?')->execute([$v, $k]);
$set('store_name', 'Toko Listrik Contoh');
$set('address', 'Jl. Raya Contoh No. 12, Cilacap');
$set('phone', '0812-0000-0000');
$set('cashier_max_discount_pct', '5');
$set('group_discount_teknisi', '10');
$set('rounding', '500');

// Akun
$user = static fn(array $u, string $role, ?string $pin) => $ins('users', [
    'name' => $u['name'], 'username' => $u['username'], 'password_hash' => password_hash($u['password'], PASSWORD_DEFAULT),
    'role' => $role, 'active' => 1, 'must_change_password' => 0,
    'pin_hash' => $pin === null ? null : password_hash($pin, PASSWORD_DEFAULT),
    'created_at' => $now, 'updated_at' => $now,
]);
$user(SEED_OWNER, 'owner', SEED_PIN);
$user(SEED_CASHIER, 'cashier', null);

// Kategori dan satuan
$cat = [];
foreach (['Kabel', 'Proteksi (MCB)', 'Penerangan', 'Stop Kontak & Saklar', 'Pipa & Fitting', 'Paku & Baut', 'Aksesori'] as $c) {
    $cat[$c] = $ins('categories', ['name' => $c, 'active' => 1]);
}
$unit = [];
foreach (['m', 'kg', 'pcs', 'batang', 'roll', 'dus'] as $u) {
    $unit[$u] = $ins('units', ['name' => $u, 'active' => 1]);
}

// [kode, barcode, nama, kategori, satuan, HPP, harga, desimal, stok minimum, stok, satuan jual [[nama, faktor]], harga bertingkat [[min qty, harga]]]
$products = [
    ['KBL-NYM-215', '8991001000015', 'Kabel NYM 2x1,5 mm (Eterna)', 'Kabel', 'm', 6200, 7500, 1, 100, 450, [['roll', 100]], [[10, 7200], [50, 6900], [100, 6700]]],
    ['KBL-NYM-225', '8991001000022', 'Kabel NYM 2x2,5 mm (Eterna)', 'Kabel', 'm', 9800, 11500, 1, 100, 300, [['roll', 100]], [[10, 11000], [50, 10600], [100, 10300]]],
    ['KBL-NYM-325', '8991001000039', 'Kabel NYM 3x2,5 mm (Eterna)', 'Kabel', 'm', 13800, 16000, 1, 50, 200, [['roll', 50]], [[10, 15500], [50, 15000]]],
    ['KBL-NYA-15', '8991001000046', 'Kabel NYA 1x1,5 mm (Supreme)', 'Kabel', 'm', 3300, 4000, 1, 100, 600, [['roll', 100]], [[10, 3800], [100, 3600]]],
    ['KBL-NYAF-25', '8991001000053', 'Kabel Serabut NYAF 1x2,5 mm', 'Kabel', 'm', 5200, 6500, 1, 100, 250, [['roll', 100]], [[50, 6100]]],
    ['PKU-5CM', '8991002000012', 'Paku 5 cm (curah)', 'Paku & Baut', 'kg', 16500, 22000, 1, 10, 45, [], [[5, 20000], [25, 18500]]],
    ['PKU-7CM', '8991002000029', 'Paku 7 cm (curah)', 'Paku & Baut', 'kg', 16000, 21000, 1, 10, 40, [], [[5, 19500], [25, 18000]]],
    ['PKU-BTN', '8991002000036', 'Paku Beton 2 inci', 'Paku & Baut', 'kg', 27000, 35000, 1, 5, 18, [], [[5, 32000]]],
    ['MCB-1P-10', '8991003000011', 'MCB 1 Phase 10A (Schneider)', 'Proteksi (MCB)', 'pcs', 38000, 52000, 0, 10, 60, [['dus', 12]], [[12, 47000], [24, 45000]]],
    ['MCB-1P-16', '8991003000028', 'MCB 1 Phase 16A (Schneider)', 'Proteksi (MCB)', 'pcs', 38000, 52000, 0, 10, 55, [['dus', 12]], [[12, 47000], [24, 45000]]],
    ['MCB-2P-16', '8991003000035', 'MCB 2 Phase 16A (Schneider)', 'Proteksi (MCB)', 'pcs', 92000, 120000, 0, 5, 24, [], [[6, 112000]]],
    ['LMP-LED-9', '8991004000010', 'Lampu LED 9 Watt Putih', 'Penerangan', 'pcs', 12500, 18000, 0, 24, 120, [['dus', 12]], [[12, 15500], [48, 14500]]],
    ['LMP-LED-15', '8991004000027', 'Lampu LED 15 Watt Putih', 'Penerangan', 'pcs', 21000, 29000, 0, 24, 72, [['dus', 12]], [[12, 26000]]],
    ['LMP-TL-18', '8991004000034', 'Lampu TL LED 18 Watt 120 cm', 'Penerangan', 'pcs', 24000, 33000, 0, 12, 40, [], [[10, 30000]]],
    ['SKT-IN-1', '8991005000019', 'Saklar Tunggal Inbow', 'Stop Kontak & Saklar', 'pcs', 6500, 10000, 0, 20, 90, [], [[12, 8500]]],
    ['STK-IN-1', '8991005000026', 'Stop Kontak Inbow 1 Lubang', 'Stop Kontak & Saklar', 'pcs', 7500, 11500, 0, 20, 85, [], [[12, 9800]]],
    ['STK-ARD-4', '8991005000033', 'Stop Kontak Arde Kabel 4 Lubang 5 m', 'Stop Kontak & Saklar', 'pcs', 42000, 59000, 0, 5, 30, [], [[6, 54000]]],
    ['PIP-PVC-34', '8991006000018', 'Pipa PVC 3/4 inci AW (4 m)', 'Pipa & Fitting', 'batang', 21000, 29000, 0, 20, 100, [], [[10, 26500], [30, 25000]]],
    ['PIP-PVC-12', '8991006000025', 'Pipa Conduit PVC 5/8 inci (4 m)', 'Pipa & Fitting', 'batang', 6500, 9500, 0, 30, 150, [], [[20, 8500], [50, 8000]]],
    ['FIT-KLEM-58', '8991006000032', 'Klem Pipa Conduit 5/8 inci', 'Pipa & Fitting', 'pcs', 250, 500, 0, 200, 800, [['dus', 100]], [[100, 400]]],
    ['LKB-ISO', '8991007000017', 'Lakban Isolasi Listrik Nitto', 'Aksesori', 'pcs', 4500, 7000, 0, 20, 70, [], [[12, 6000]]],
    ['FIT-LAMP-E27', '8991007000024', 'Fitting Lampu Gantung E27', 'Aksesori', 'pcs', 3800, 6500, 0, 20, 60, [], [[12, 5500]]],
];

foreach ($products as [$code, $barcode, $pname, $pcat, $punit, $cost, $price, $dec, $min, $stock, $sells, $tiers]) {
    $pid = $ins('products', [
        'code' => $code, 'barcode' => $barcode, 'name' => $pname, 'category_id' => $cat[$pcat], 'unit_id' => $unit[$punit],
        'cost' => $cost, 'price' => $price, 'allow_decimal' => $dec, 'min_stock' => $min, 'stock' => $stock,
        'active' => 1, 'created_at' => $now, 'updated_at' => $now,
    ]);
    foreach ($sells as [$sname, $factor]) {
        $ins('product_units', ['product_id' => $pid, 'name' => $sname, 'factor' => $factor]);
        if (!isset($unit[$sname])) {
            $unit[$sname] = $ins('units', ['name' => $sname, 'active' => 1]);
        }
    }
    foreach ($tiers as [$tq, $tp]) {
        $ins('price_tiers', ['product_id' => $pid, 'min_qty' => $tq, 'price' => $tp]);
    }
}

// Pelanggan: [nama, telepon, alamat, grup harga, batas bon]
foreach ([
    ['Bu Sari', '0813-1111-0001', 'Kel. Tegalreja, Cilacap', 'umum', null],
    ['Pak Budi (Teknisi Listrik)', '0813-1111-0002', 'Kel. Sidanegara, Cilacap', 'teknisi', null],
    ['Pak Joko (Teknisi Listrik)', '0813-1111-0003', 'Kec. Kesugihan, Cilacap', 'teknisi', 500000],
    ['CV Karya Mandiri (Kontraktor)', '0813-1111-0004', 'Jl. Gatot Subroto 45, Cilacap', 'kontraktor', 1000000],
    ['PT Bangun Jaya Abadi (Kontraktor)', '0813-1111-0005', 'Jl. Jend. Sudirman 101, Cilacap', 'kontraktor', 5000000],
] as [$cn, $cp, $ca, $cg, $cl]) {
    $ins('customers', ['name' => $cn, 'phone' => $cp, 'address' => $ca, 'price_group' => $cg, 'credit_limit' => $cl, 'active' => 1, 'created_at' => $now, 'updated_at' => $now]);
}

$ins('suppliers', ['name' => 'CV Sumber Listrik Jaya', 'phone' => '0281-000000', 'address' => 'Jl. Pasar Besar 8, Purwokerto', 'active' => 1, 'created_at' => $now, 'updated_at' => $now]);

$pdo->commit();

echo "\nData contoh dimasukkan ke database '$name':\n";
echo '  ' . count($products) . " produk (kabel per meter dan roll, paku per kg, MCB, lampu, stop kontak, pipa), 5 pelanggan, 1 supplier.\n\n";
echo "Akun (hanya untuk laptop pengembangan):\n";
printf("  Pemilik : %s / %s   (PIN Pemilik %s)\n", SEED_OWNER['username'], SEED_OWNER['password'], SEED_PIN);
printf("  Kasir   : %s / %s\n", SEED_CASHIER['username'], SEED_CASHIER['password']);
echo "\nBatas diskon kasir 5%; diskon lebih besar meminta PIN Pemilik. Teknisi mendapat diskon grup 10%.\n";
