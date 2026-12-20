<?php
// Halaman instalasi KasirKu: SEKALI PAKAI. Setelah berhasil, halaman ini mengunci dirinya permanen
// (berkas install.lock di folder data, di luar public_html) dan berusaha menghapus dirinya sendiri.
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '1');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');

function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function page(string $title, string $body, int $status = 200): never
{
    http_response_code($status);
    echo '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">'
        . '<title>' . h($title) . ' | KasirKu</title><style>'
        . 'body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f4f6fb;color:#16213e;margin:0;padding:24px}'
        . 'main{max-width:620px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;box-shadow:0 2px 14px rgba(20,40,90,.1)}'
        . 'h1{margin:0 0 4px;font-size:24px;color:#14306b}h2{font-size:16px;margin:22px 0 6px;color:#14306b}p.sub{color:#51607f;margin:0 0 18px}'
        . 'label{display:block;font-weight:600;margin:12px 0 4px;font-size:14px}input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #b9c3d9;border-radius:8px;font-size:15px}'
        . '.row{display:flex;gap:12px}.row>div{flex:1}.hint{font-size:12px;color:#51607f;margin-top:3px}'
        . 'button{margin-top:22px;background:#14306b;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:16px;font-weight:600;cursor:pointer;width:100%}'
        . '.err{background:#fdecec;border:1px solid #e9a4a4;color:#8a1f1f;border-radius:8px;padding:12px;margin:14px 0}'
        . '.ok{background:#e7f7ec;border:1px solid #8fd1a4;color:#17562c;border-radius:8px;padding:12px;margin:14px 0}'
        . '.warn{background:#fff6dd;border:1px solid #e8c766;color:#6b4e00;border-radius:8px;padding:12px;margin:14px 0}'
        . 'code{background:#eef1f8;padding:1px 5px;border-radius:4px}</style></head><body><main>'
        . $body . '</main></body></html>';
    exit;
}

$apiDir = is_file(__DIR__ . '/../api/bootstrap.php') ? __DIR__ . '/../api' : null;
if ($apiDir === null) {
    page('Paket tidak lengkap', '<h1>Paket tidak lengkap</h1><div class="err">Folder <code>api</code> tidak ditemukan di sebelah folder <code>install</code>. Ekstrak ulang berkas zip KasirKu ke folder web (public_html).</div>', 500);
}
require $apiDir . '/bootstrap.php';

$dataDir = kasirku_data_dir();
if (Kasirku\Installer::isLocked($dataDir)) {
    page('Instalasi sudah selesai', '<h1>Instalasi sudah selesai</h1><div class="warn"><b>Halaman ini terkunci permanen.</b> KasirKu sudah terpasang di server ini, jadi instalasi tidak bisa dijalankan lagi.<br>Bila folder <code>install</code> masih ada, hapus lewat cPanel &gt; File Manager.</div><p><a href="/login">Buka halaman login</a></p>', 403);
}

$keyFile = __DIR__ . '/kunci.php';
$key = is_file($keyFile) ? require $keyFile : null;
if (!is_string($key) || strlen($key) < 16) {
    page('Paket tidak lengkap', '<h1>Paket tidak lengkap</h1><div class="err">Berkas <code>install/kunci.php</code> tidak ada. Ekstrak ulang berkas zip KasirKu.</div>', 500);
}

$f = [];
$error = '';
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    foreach (['install_key', 'db_host', 'db_port', 'db_name', 'db_user', 'db_pass', 'store_name', 'owner_name', 'owner_username', 'owner_password', 'owner_password2', 'owner_pin'] as $k) {
        $f[$k] = (string) ($_POST[$k] ?? '');
    }
    if (!hash_equals($key, trim($f['install_key']))) {
        sleep(2);
        $error = 'Kunci instalasi salah. Kunci ada di berkas kunci-instalasi.txt yang dibuat bersama berkas zip.';
    } else {
        try {
            $r = Kasirku\Installer::run($f, $dataDir, kasirku_migrations_dir(), (string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
            // kunci sudah terpasang; hapus halaman ini bila bisa
            $deleted = @unlink($keyFile);
            $deleted = @unlink(__FILE__) && $deleted;
            @rmdir(__DIR__);
            page(
                'Instalasi berhasil',
                '<h1>Instalasi berhasil</h1><div class="ok">KasirKu terpasang. Akun Pemilik: <b>' . h($r['owner']) . '</b>. Database: ' . $r['tables'] . ' tabel, ' . count($r['migrations']) . ' migrasi dijalankan (' . h($r['mysql']) . ').</div>'
                . '<div class="warn"><b>Halaman instalasi sudah terkunci permanen.</b> ' . ($deleted ? 'Folder install juga sudah terhapus.' : 'Hapus folder <code>install</code> lewat File Manager bila masih ada (tetap tidak bisa dijalankan lagi).') . '</div>'
                . '<h2>Langkah berikutnya</h2><ol><li><a href="/login">Masuk ke KasirKu</a> dengan akun Pemilik tadi.</li>'
                . '<li>Pasang cron cadangan harian (lihat panduan docs/DEPLOY.md, langkah 7).</li>'
                . '<li>Buat akun kasir di menu <b>Pengguna</b>, lalu atur <b>Pengaturan</b> toko.</li></ol>'
                . '<p class="hint">Rahasia database disimpan di <code>' . h($r['data_dir']) . '/config.php</code> (di luar folder web).</p>'
            );
        } catch (Kasirku\DomainError $e) {
            $error = $e->getMessage();
        } catch (Throwable $e) {
            error_log('[kasirku] install: ' . $e->getMessage());
            $error = 'Terjadi kesalahan tak terduga. Periksa catatan error server (error_log) atau hubungi pengembang.';
        }
    }
}

$v = static fn(string $k, string $d = ''): string => h($f[$k] ?? $d);
$body = '<h1>Instalasi KasirKu</h1><p class="sub">Dilakukan sekali. Setelah selesai, halaman ini terkunci selamanya.</p>';
if ($error !== '') {
    $body .= '<div class="err" role="alert">' . h($error) . '</div>';
}
$body .= '<div class="hint">Folder data (rahasia &amp; cadangan, di luar folder web): <code>' . h($dataDir) . '</code></div>'
    . '<form method="post" autocomplete="off">'
    . '<h2>0. Kunci instalasi</h2><label for="install_key">Kunci instalasi</label><input id="install_key" name="install_key" required value="' . $v('install_key') . '">'
    . '<div class="hint">Dari berkas <b>kunci-instalasi.txt</b> (dibuat saat paket dibuat). Mencegah orang lain memasang lebih dulu.</div>'
    . '<h2>1. Database (dari cPanel &gt; MySQL Databases)</h2>'
    . '<div class="row"><div><label for="db_host">Host</label><input id="db_host" name="db_host" value="' . $v('db_host', 'localhost') . '"></div>'
    . '<div><label for="db_port">Port</label><input id="db_port" name="db_port" inputmode="numeric" value="' . $v('db_port', '3306') . '"></div></div>'
    . '<label for="db_name">Nama database</label><input id="db_name" name="db_name" required value="' . $v('db_name') . '">'
    . '<label for="db_user">User database</label><input id="db_user" name="db_user" required value="' . $v('db_user') . '">'
    . '<label for="db_pass">Password database</label><input id="db_pass" name="db_pass" type="password" autocomplete="new-password">'
    . '<h2>2. Toko</h2><label for="store_name">Nama toko</label><input id="store_name" name="store_name" required maxlength="100" value="' . $v('store_name') . '">'
    . '<h2>3. Akun Pemilik pertama</h2>'
    . '<label for="owner_name">Nama Pemilik</label><input id="owner_name" name="owner_name" required value="' . $v('owner_name') . '">'
    . '<label for="owner_username">Username</label><input id="owner_username" name="owner_username" required value="' . $v('owner_username') . '">'
    . '<div class="row"><div><label for="owner_password">Password (min. 8 karakter)</label><input id="owner_password" name="owner_password" type="password" required autocomplete="new-password"></div>'
    . '<div><label for="owner_password2">Ulangi password</label><input id="owner_password2" name="owner_password2" type="password" required autocomplete="new-password"></div></div>'
    . '<label for="owner_pin">PIN Pemilik (6 angka)</label><input id="owner_pin" name="owner_pin" type="password" inputmode="numeric" maxlength="6" required autocomplete="off">'
    . '<div class="hint">PIN dipakai menyetujui diskon, retur, atau void oleh kasir. Jangan pakai 123456 atau angka berulang.</div>'
    . '<button type="submit">Pasang KasirKu</button></form>';
page('Instalasi', $body);
