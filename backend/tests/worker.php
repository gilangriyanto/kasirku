<?php
// Proses pekerja untuk tes konkurensi (dijalankan paralel oleh run.php lewat proc_open). Bukan untuk produksi.
declare(strict_types=1);

require __DIR__ . '/../api/bootstrap.php';

use Kasirku\Db;
use Kasirku\Idempotency;
use Kasirku\SaleService;

$dbName = getenv('KASIRKU_TEST_DB_NAME') ?: '';
if (!str_ends_with($dbName, '_test')) {
    fwrite(STDERR, "Hanya untuk database _test\n");
    exit(2);
}
Db::connect([
    'host' => getenv('KASIRKU_TEST_DB_HOST') ?: 'localhost',
    'port' => (int) (getenv('KASIRKU_TEST_DB_PORT') ?: 3306),
    'name' => $dbName,
    'user' => getenv('KASIRKU_TEST_DB_USER') ?: 'root',
    'pass' => getenv('KASIRKU_TEST_DB_PASS') ?: '',
]);

$job = json_decode((string) ($argv[1] ?? '{}'), true, 512, JSON_THROW_ON_ERROR);
$actor = Db::one('SELECT id, name, role FROM users WHERE id = ?', [(int) $job['user_id']]);

// Gerbang start: semua pekerja menunggu waktu yang sama supaya benar-benar bertabrakan.
$startAt = (float) ($job['start_at'] ?? 0);
while (microtime(true) < $startAt) {
    usleep(1000);
}

try {
    if (isset($job['user_update'])) {
        $r = \Kasirku\UserService::update($actor, (int) $job['user_update'], $job['fields']);
        echo json_encode(['ok' => true, 'user' => $r]);
        exit(0);
    }
    if (!empty($job['barcode'])) {
        echo json_encode(['ok' => true, 'barcode' => \Kasirku\ProductService::generateBarcode($actor)['barcode']]);
        exit(0);
    }
    if (isset($job['void'])) {
        $r = SaleService::void($actor, (int) $job['void'], (string) ($job['reason'] ?? 'uji'));
        echo json_encode(['ok' => true, 'void' => $r]);
        exit(0);
    }
    $run = function () use ($actor, $job) {
        $result = SaleService::checkout($actor, $job['sale']);
        if (!empty($job['sleep'])) {
            Db::run('SELECT SLEEP(?)', [(float) $job['sleep']]); // tahan transaksi tetap terbuka
        }
        return $result;
    };
    if (isset($job['key'])) {
        $raw = json_encode($job['sale']);
        [$code, $body, $replay] = Idempotency::execute($actor, $job['key'], Idempotency::fingerprint('POST', 'sales', $raw), $run);
        echo json_encode(['ok' => true, 'code' => $code, 'body' => $body, 'replay' => $replay]);
    } else {
        $r = $run();
        echo json_encode(['ok' => true, 'invoice' => $r['invoice_no'] ?? null, 'id' => $r['id'] ?? null]);
    }
} catch (Throwable $e) {
    echo json_encode(['ok' => false, 'class' => $e::class, 'error' => $e->getMessage()]);
}
