<?php
declare(strict_types=1);

use Kasirku\AuditService;
use Kasirku\Auth;
use Kasirku\HeldCartService;
use Kasirku\HistoryService;
use Kasirku\ReportService;
use Kasirku\AuthError;
use Kasirku\CashService;
use Kasirku\ConflictError;
use Kasirku\Idempotency;
use Kasirku\DebtService;
use Kasirku\Db;
use Kasirku\DomainError;
use Kasirku\ForbiddenError;
use Kasirku\Permissions;
use Kasirku\PurchaseService;
use Kasirku\SaleService;
use Kasirku\SchemaGuard;
use Kasirku\SystemService;
use Kasirku\Maintenance;
use Kasirku\MasterService;
use Kasirku\PinRequiredError;
use Kasirku\CashSourceRequired;
use Kasirku\OpeningCsv;
use Kasirku\OpeningService;
use Kasirku\ProductCsv;
use Kasirku\ProductService;
use Kasirku\RawResponse;
use Kasirku\PinService;
use Kasirku\Settings;
use Kasirku\SettingsService;
use Kasirku\ShiftService;
use Kasirku\UserService;
use Kasirku\StockService;
use Kasirku\TooManyAttempts;

// Error PHP hanya ke log server, tidak pernah ke pengunjung.
ini_set('display_errors', '0');
ini_set('log_errors', '1');

require __DIR__ . '/bootstrap.php';

function respond(int $status, array $data): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR);
    exit;
}

/** Kirim JSON yang sudah jadi (dipakai untuk replay idempotency, supaya isinya persis sama). */
function respond_raw(int $status, string $json): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo $json;
    exit;
}

function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
}

function set_session_cookie(string $token, int $expires): void
{
    setcookie(Auth::COOKIE, $token, [
        'expires' => $expires,
        'path' => '/',
        'secure' => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

$debug = false;
try {
    $cfg = kasirku_load_config();
    $debug = (bool) ($cfg['debug'] ?? false);
    Db::connect($cfg['db']);

    // ---- path & body ----
    $path = $_GET['r'] ?? null;
    if ($path === null) {
        $uri = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
        $base = rtrim(str_replace('\\', '/', dirname((string) $_SERVER['SCRIPT_NAME'])), '/');
        $path = $base !== '' && strncmp($uri, $base, strlen($base)) === 0 ? substr($uri, strlen($base)) : $uri;
    }
    $path = trim((string) $path, '/');
    if (str_starts_with($path, 'index.php')) {
        $path = trim(substr($path, 9), '/');
    }
    $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

    $body = [];
    $raw = '';
    if ($method === 'POST') {
        $raw = file_get_contents('php://input');
        if ($raw !== false && strlen($raw) > 1_500_000) {
            respond(413, ['error' => 'Permintaan terlalu besar.']);
        }
        if ($raw !== false && $raw !== '') {
            $body = json_decode($raw, true);
            if (!is_array($body)) {
                respond(400, ['error' => 'Format JSON tidak valid.']);
            }
        }
    }

    // ---- daftar endpoint: [metode, pola, handler(user, params, body)] ----
    $routes = [
        ['POST', '#^auth/login$#', null],
        ['GET', '#^auth/me$#', fn($u) => ['user' => $u, 'shift' => ShiftService::activeFor($u['id']), 'system' => SystemService::status()]],
        ['GET', '#^system/status$#', null],
        ['GET', '#^system/plan$#', fn($u) => SystemService::plan($u, $cfg)],
        ['GET', '#^backups$#', fn($u) => SystemService::backupList($u, $cfg)],
        ['POST', '#^backups$#', fn($u) => SystemService::backupCreate($u, $cfg)],
        ['GET', '#^backups/([A-Za-z0-9._-]+)$#', fn($u, $p) => SystemService::backupDownload($u, $cfg, (string) $p[0])],
        ['POST', '#^system/migrate$#', null],
        ['POST', '#^auth/logout$#', null],
        ['POST', '#^auth/password$#', null],

        ['POST', '#^auth/pin$#', function ($u, $p, $b) { PinService::set($u, (string) ($b['password'] ?? ''), (string) ($b['pin'] ?? '')); return ['ok' => true]; }],

        ['GET', '#^settings$#', fn($u) => Settings::publicAll()],
        ['POST', '#^settings$#', fn($u, $p, $b) => SettingsService::update($u, $b)],
        ['GET', '#^products$#', fn($u, $p, $b, $q) => ProductService::list($u, $q)],
        ['POST', '#^products$#', fn($u, $p, $b) => ProductService::create($u, $b)],
        ['GET', '#^products/export$#', fn($u, $p, $b, $q) => ProductCsv::export($u, (string) ($q['delimiter'] ?? ';'))],
        ['POST', '#^(customers|suppliers)/import$#', fn($u, $p, $b) => OpeningCsv::import($u, (string) $p[0], (string) ($b['csv'] ?? ''), ($b['mode'] ?? 'preview') === 'commit', isset($b['confirm_token']) ? (string) $b['confirm_token'] : null)],
        ['POST', '#^openings/(customers|suppliers)/(\d+)/correct$#', fn($u, $p, $b) => OpeningService::correct($u, (string) $p[0], (int) $p[1], $b)],
        ['POST', '#^products/import$#', fn($u, $p, $b) => ProductCsv::import($u, (string) ($b['csv'] ?? ''), ($b['mode'] ?? 'preview') === 'commit', !empty($b['update_existing']), isset($b['confirm_token']) ? (string) $b['confirm_token'] : null)],
        ['POST', '#^products/barcode$#', fn($u) => ProductService::generateBarcode($u)],
        ['GET', '#^products/(\d+)$#', fn($u, $p) => ProductService::get($u, (int) $p[0])],
        ['POST', '#^products/(\d+)$#', fn($u, $p, $b) => ProductService::update($u, (int) $p[0], $b)],
        ['POST', '#^products/(\d+)/active$#', fn($u, $p, $b) => ProductService::setActive($u, (int) $p[0], (bool) ($b['active'] ?? false))],

        ['GET', '#^categories$#', fn($u, $p, $b, $q) => MasterService::listSimple($u, 'categories', $q)],
        ['POST', '#^categories$#', fn($u, $p, $b) => MasterService::createSimple($u, 'categories', $b)],
        ['POST', '#^categories/(\d+)$#', fn($u, $p, $b) => MasterService::updateSimple($u, 'categories', (int) $p[0], $b)],
        ['POST', '#^categories/(\d+)/active$#', fn($u, $p, $b) => MasterService::setActiveSimple($u, 'categories', (int) $p[0], (bool) ($b['active'] ?? false))],
        ['POST', '#^categories/(\d+)/delete$#', fn($u, $p) => MasterService::deleteSimple($u, 'categories', (int) $p[0])],
        ['GET', '#^units$#', fn($u, $p, $b, $q) => MasterService::listSimple($u, 'units', $q)],
        ['POST', '#^units$#', fn($u, $p, $b) => MasterService::createSimple($u, 'units', $b)],
        ['POST', '#^units/(\d+)$#', fn($u, $p, $b) => MasterService::updateSimple($u, 'units', (int) $p[0], $b)],
        ['POST', '#^units/(\d+)/active$#', fn($u, $p, $b) => MasterService::setActiveSimple($u, 'units', (int) $p[0], (bool) ($b['active'] ?? false))],
        ['POST', '#^units/(\d+)/delete$#', fn($u, $p) => MasterService::deleteSimple($u, 'units', (int) $p[0])],

        ['GET', '#^customers$#', fn($u, $p, $b, $q) => MasterService::listParty($u, 'customers', $q)],
        ['POST', '#^customers$#', fn($u, $p, $b) => MasterService::createParty($u, 'customers', $b)],
        ['GET', '#^customers/(\d+)$#', fn($u, $p) => MasterService::getParty($u, 'customers', (int) $p[0])],
        ['GET', '#^customers/(\d+)/invoices$#', fn($u, $p) => HistoryService::customerInvoices($u, (int) $p[0])],
        ['POST', '#^customers/(\d+)$#', fn($u, $p, $b) => MasterService::updateParty($u, 'customers', (int) $p[0], $b)],
        ['POST', '#^customers/(\d+)/active$#', fn($u, $p, $b) => MasterService::setActiveParty($u, 'customers', (int) $p[0], (bool) ($b['active'] ?? false))],
        ['POST', '#^customers/(\d+)/delete$#', fn($u, $p) => MasterService::deleteParty($u, 'customers', (int) $p[0])],
        ['GET', '#^suppliers$#', fn($u, $p, $b, $q) => MasterService::listParty($u, 'suppliers', $q)],
        ['POST', '#^suppliers$#', fn($u, $p, $b) => MasterService::createParty($u, 'suppliers', $b)],
        ['GET', '#^suppliers/(\d+)$#', fn($u, $p) => MasterService::getParty($u, 'suppliers', (int) $p[0])],
        ['GET', '#^suppliers/(\d+)/invoices$#', fn($u, $p) => HistoryService::supplierInvoices($u, (int) $p[0])],
        ['POST', '#^suppliers/(\d+)$#', fn($u, $p, $b) => MasterService::updateParty($u, 'suppliers', (int) $p[0], $b)],
        ['POST', '#^suppliers/(\d+)/active$#', fn($u, $p, $b) => MasterService::setActiveParty($u, 'suppliers', (int) $p[0], (bool) ($b['active'] ?? false))],
        ['POST', '#^suppliers/(\d+)/delete$#', fn($u, $p) => MasterService::deleteParty($u, 'suppliers', (int) $p[0])],
        ['GET', '#^users$#', fn($u, $p, $b, $q) => UserService::list($u, $q)],
        ['POST', '#^users$#', fn($u, $p, $b) => UserService::create($u, $b)],
        ['GET', '#^users/(\d+)$#', fn($u, $p) => UserService::get($u, (int) $p[0])],
        ['POST', '#^users/(\d+)$#', fn($u, $p, $b) => UserService::update($u, (int) $p[0], $b)],
        ['POST', '#^users/(\d+)/password$#', fn($u, $p, $b) => UserService::resetPassword($u, (int) $p[0], (string) ($b['password'] ?? ''))],
        ['POST', '#^users/(\d+)/active$#', fn($u, $p, $b) => UserService::setActive($u, (int) $p[0], (bool) ($b['active'] ?? false))],
        ['GET', '#^shifts$#', fn($u, $p, $b, $q) => HistoryService::shifts($u, $q)],
        ['GET', '#^shifts/(\d+)$#', fn($u, $p) => HistoryService::shift($u, (int) $p[0])],
        ['GET', '#^shifts/summary$#', fn($u) => ShiftService::summary($u)],
        ['GET', '#^shifts/active$#', fn($u) => ['shift' => ShiftService::activeFor($u['id'])]],
        ['POST', '#^shifts/open$#', fn($u, $p, $b) => ShiftService::open($u, $b['opening_cash'] ?? null)],
        ['POST', '#^shifts/close$#', fn($u, $p, $b) => ShiftService::close($u, $b['counted_cash'] ?? null)],

        ['POST', '#^sales$#', fn($u, $p, $b) => SaleService::checkout($u, $b)],
        ['POST', '#^sales/quote$#', null],
        ['GET', '#^sales$#', fn($u, $p, $b, $q) => ($q['format'] ?? '') === 'csv' ? HistoryService::salesCsv($u, $q) : HistoryService::sales($u, $q)],
        ['GET', '#^sales/(\d+)$#', fn($u, $p) => HistoryService::sale($u, (int) $p[0])],
        ['POST', '#^sales/(\d+)/void$#', fn($u, $p, $b) => SaleService::void($u, (int) $p[0], (string) ($b['reason'] ?? ''), isset($b['owner_pin']) ? (string) $b['owner_pin'] : null, isset($b['cash_source']) ? (string) $b['cash_source'] : null)],
        ['POST', '#^sales/items/(\d+)/return$#', fn($u, $p, $b) => SaleService::returnItem($u, (int) $p[0], $b['qty'] ?? null, (string) ($b['note'] ?? ''), isset($b['owner_pin']) ? (string) $b['owner_pin'] : null, isset($b['cash_source']) ? (string) $b['cash_source'] : null)],

        ['POST', '#^held$#', fn($u, $p, $b) => HeldCartService::hold($u, $b)],
        ['GET', '#^held$#', fn($u) => HeldCartService::list($u)],
        ['GET', '#^held/(\d+)$#', fn($u, $p) => HeldCartService::resume($u, (int) $p[0])],
        ['POST', '#^held/(\d+)/discard$#', fn($u, $p) => HeldCartService::discard($u, (int) $p[0])],

        ['GET', '#^dashboard$#', fn($u, $p, $b, $q) => ReportService::dashboard($u, $q)],
        ['GET', '#^reports/([a-z]+)$#', function ($u, $p, $b, $q) {
            if (($q['format'] ?? '') === 'csv') {
                return ReportService::csv($u, $p[0], $q);
            }
            return ReportService::run($u, $p[0], $q);
        }],
        ['GET', '#^audit$#', fn($u, $p, $b, $q) => AuditService::list($u, $q)],
        ['GET', '#^audit/actions$#', fn($u) => AuditService::actions($u)],

        ['GET', '#^purchases$#', fn($u, $p, $b, $q) => HistoryService::purchases($u, $q)],
        ['GET', '#^purchases/(\d+)$#', fn($u, $p) => HistoryService::purchase($u, (int) $p[0])],
        ['POST', '#^purchases$#', fn($u, $p, $b) => PurchaseService::create($u, $b)],
        ['POST', '#^purchases/items/(\d+)/return$#', fn($u, $p, $b) => PurchaseService::returnItem($u, (int) $p[0], $b['qty'] ?? null, ($b['unit'] ?? null) === 'buy')],

        ['GET', '#^stock/movements$#', fn($u, $p, $b, $q) => HistoryService::stockMovements($u, $q)],
        ['GET', '#^stock/counts$#', fn($u) => HistoryService::stockCounts($u)],
        ['GET', '#^stock/counts/(\d+)$#', fn($u, $p) => HistoryService::stockCount($u, (int) $p[0])],
        ['POST', '#^stock/adjust$#', fn($u, $p, $b) => StockService::adjust($u, (int) ($b['product_id'] ?? 0), $b['qty'] ?? null, (string) ($b['reason'] ?? ''))],
        ['POST', '#^stock/counts$#', fn($u) => StockService::createCount($u)],
        ['POST', '#^stock/counts/(\d+)/save$#', fn($u, $p, $b) => StockService::saveCount($u, (int) $p[0], (array) ($b['rows'] ?? []), (bool) ($b['final'] ?? false))],

        ['POST', '#^debts/customers/(\d+)/pay$#', fn($u, $p, $b) => DebtService::payCustomer($u, (int) $p[0], $b['amount'] ?? null, (string) ($b['method'] ?? 'cash'))],
        ['POST', '#^debts/suppliers/(\d+)/pay$#', fn($u, $p, $b) => DebtService::paySupplier($u, (int) $p[0], $b['amount'] ?? null, (string) ($b['method'] ?? 'cash'))],

        ['GET', '#^cash$#', fn($u, $p, $b, $q) => HistoryService::cash($u, $q)],
        ['POST', '#^cash$#', fn($u, $p, $b) => ['id' => CashService::manual($u, (string) ($b['direction'] ?? ''), (string) ($b['category'] ?? ''), (string) ($b['note'] ?? ''), $b['amount'] ?? null)]],
        ['POST', '#^cash/(\d+)/reverse$#', fn($u, $p, $b) => ['id' => CashService::reverse($u, (int) $p[0], (string) ($b['reason'] ?? ''))]],
    ];

    $matched = null;
    $query = $_GET;
    unset($query['r']);
    $params = [];
    $pathKnown = false;
    foreach ($routes as $i => [$m, $pattern]) {
        if (preg_match($pattern, $path, $mm)) {
            $pathKnown = true;
            if ($m === $method) {
                $matched = $i;
                $params = array_slice($mm, 1);
                break;
            }
        }
    }
    if ($matched === null) {
        respond($pathKnown ? 405 : 404, ['error' => $pathKnown ? 'Metode tidak diizinkan.' : 'Endpoint tidak ditemukan.']);
    }

    // ---- endpoint tanpa sesi / khusus sesi ----
    if ($path === 'auth/login') {
        [$user, $token] = Auth::login((string) ($body['username'] ?? ''), (string) ($body['password'] ?? ''));
        set_session_cookie($token, time() + 12 * 3600);
        respond(200, ['data' => ['user' => $user]]);
    }

    if ($path === 'system/status') {
        respond(200, ['data' => SystemService::status()]);
    }

    $user = Auth::currentUser();
    if ($user === null) {
        throw new AuthError('Silakan login terlebih dahulu.');
    }
    if ($method !== 'GET') {
        Auth::checkCsrf($user);
    }

    if ($path === 'auth/logout') {
        Auth::logout((string) ($_COOKIE[Auth::COOKIE] ?? ''));
        set_session_cookie('', time() - 3600);
        respond(200, ['data' => ['ok' => true]]);
    }
    if ($path === 'auth/password') {
        Auth::changePassword($user, (string) ($body['current'] ?? ''), (string) ($body['new'] ?? ''), (string) ($_COOKIE[Auth::COOKIE] ?? ''));
        respond(200, ['data' => ['ok' => true]]);
    }

    // Akun dengan password awal wajib menggantinya dulu
    if ($user['must_change_password'] && $path !== 'auth/me') {
        respond(403, ['error' => 'Anda harus mengganti password terlebih dahulu.', 'code' => 'must_change_password']);
    }

    // Database tertinggal dari kode / sedang dimigrasi: tolak SEMUA operasi tulis (kecuali menjalankan pembaruannya sendiri).
    if ($method !== 'GET' && $path !== 'system/migrate' && ($block = SchemaGuard::writeBlock()) !== null) {
        respond(503, ['error' => $block['message'], 'code' => $block['code']]);
    }
    if ($path === 'system/migrate') {
        respond(200, ['data' => SystemService::migrate($user, (string) ($body['password'] ?? ''), $cfg)]);
    }
    if ($path === 'sales/quote') {
        // hitung ulang saja, tidak menyimpan apa pun: tidak memakai Idempotency-Key
        respond(200, ['data' => SaleService::quote($user, $body)]);
    }

    if ($method === 'POST' && $path === 'backups') {
        // Membuat cadangan memakai snapshot transaksinya sendiri, jadi tidak boleh dibungkus transaksi Idempotency
        // (itu memutus snapshot dan membuat respons 500). Mengulang hanya menghasilkan satu berkas cadangan lagi: aman.
        respond(200, ['data' => SystemService::backupCreate($user, $cfg)]);
    }

    $handler = $routes[$matched][2];
    if ($method === 'GET') {
        $out = $handler($user, $params, $body, $query);
        if ($out instanceof RawResponse) {
            http_response_code(200);
            header('Content-Type: ' . $out->contentType);
            header('Content-Disposition: attachment; filename="' . $out->filename . '"');
            if ($out->path !== null) {
                while (ob_get_level() > 0) {
                    ob_end_clean();
                }
                header('Content-Length: ' . (string) filesize($out->path));
                readfile($out->path);
                exit;
            }
            echo $out->body;
            exit;
        }
        respond(200, ['data' => $out]);
    }

    // Semua operasi yang mengubah data wajib punya Idempotency-Key (kecuali auth/*, ditangani di atas).
    Maintenance::maybeRun();
    $key = trim((string) ($_SERVER['HTTP_IDEMPOTENCY_KEY'] ?? ''));
    if ($key === '') {
        respond(400, [
            'error' => 'Header Idempotency-Key wajib untuk operasi yang mengubah data. Aplikasi akan membuatnya otomatis; jika Anda melihat pesan ini, perbarui aplikasi.',
            'code' => 'idempotency_key_required',
        ]);
    }
    [$code, $json, $replay] = Idempotency::execute(
        $user,
        $key,
        Idempotency::fingerprint($method, $path, $raw),
        fn() => $handler($user, $params, $body, $query)
    );
    if ($replay) {
        header('Idempotent-Replay: true');
    }
    respond_raw($code, $json);
} catch (AuthError $e) {
    respond(401, ['error' => $e->getMessage()]);
} catch (PinRequiredError $e) {
    respond(403, ['error' => $e->getMessage(), 'code' => $e->reason]);
} catch (ForbiddenError $e) {
    respond(403, ['error' => $e->getMessage()]);
} catch (TooManyAttempts $e) {
    respond(429, ['error' => $e->getMessage()]);
} catch (ConflictError $e) {
    respond(409, ['error' => $e->getMessage(), 'code' => 'in_progress']);
} catch (CashSourceRequired $e) {
    respond(422, ['error' => $e->getMessage(), 'code' => 'cash_source_required']);
} catch (DomainError $e) {
    respond(422, ['error' => $e->getMessage()]);
} catch (Throwable $e) {
    error_log('[kasirku] ' . $e::class . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    respond(500, ['error' => $debug ? $e->getMessage() : 'Terjadi kesalahan pada server.']);
}
