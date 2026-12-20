<?php
// KasirKu - pemeriksa kompatibilitas hosting. Unggah BERKAS INI SAJA ke public_html (atau folder subdomain),
// buka https://domain-anda/cek.php, lalu baca hasilnya. Tidak mengubah apa pun selain berkas sementara di
// folder "cek-uji". SETELAH DIPAKAI: tekan tombol "Hapus cek.php sekarang" (atau hapus lewat File Manager).
declare(strict_types=1);

ini_set('display_errors', '0');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex, nofollow');

const MIN_PHP = '8.1.0';

function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** @return array{0:string,1:string,2:string,3:string} [kelompok, pemeriksaan, status OK|MASALAH|PERINGATAN, penjelasan] */
function row(string $group, string $name, string $status, string $note): array
{
    return [$group, $name, $status, $note];
}

function sizeToBytes(string $v): int
{
    $v = trim($v);
    if ($v === '' || $v === '-1') {
        return PHP_INT_MAX;
    }
    $n = (int) $v;
    return match (strtolower(substr($v, -1))) {
        'g' => $n * 1024 ** 3,
        'm' => $n * 1024 ** 2,
        'k' => $n * 1024,
        default => $n,
    };
}

$uji = __DIR__ . '/cek-uji';
$self = __FILE__;

// ---- hapus diri sendiri ----
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && ($_POST['aksi'] ?? '') === 'hapus') {
    foreach (glob($uji . '/*') ?: [] as $f) {
        @unlink($f);
    }
    @unlink($uji . '/.htaccess');
    @rmdir($uji);
    $ok = @unlink($self);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><meta charset="utf-8"><title>cek.php</title><body style="font-family:sans-serif;max-width:560px;margin:40px auto">'
        . ($ok ? '<h2 style="color:#17562c">cek.php sudah dihapus.</h2><p>Aman. Lanjutkan ke langkah berikutnya di panduan deploy.</p>'
               : '<h2 style="color:#8a1f1f">cek.php GAGAL dihapus otomatis.</h2><p><b>Hapus berkas cek.php dan folder cek-uji lewat cPanel &gt; File Manager sekarang.</b></p>')
        . '</body>';
    exit;
}

// ---- siapkan uji rewrite (diperiksa oleh browser lewat JavaScript) ----
$rewritePrepared = false;
if (!is_dir($uji)) {
    @mkdir($uji, 0755);
}
if (is_dir($uji) && is_writable($uji)) {
    $rewritePrepared = @file_put_contents($uji . '/.htaccess', "RewriteEngine On\nRewriteRule ^probe$ ok.txt [L]\n") !== false
        && @file_put_contents($uji . '/ok.txt', 'OK-REWRITE') !== false;
}

$rows = [];

// ---- PHP ----
$phpOk = version_compare(PHP_VERSION, MIN_PHP, '>=');
$rows[] = row('PHP', 'Versi PHP', $phpOk ? 'OK' : 'MASALAH', PHP_VERSION . ($phpOk ? ' (minimal ' . MIN_PHP . ')' : ' terlalu lama. Pilih PHP 8.1 atau lebih baru di cPanel > MultiPHP Manager.'));
foreach (['pdo' => 'PDO', 'pdo_mysql' => 'PDO MySQL (pdo_mysql)', 'mbstring' => 'mbstring', 'json' => 'JSON'] as $ext => $label) {
    $has = extension_loaded($ext);
    $rows[] = row('PHP', 'Ekstensi ' . $label, $has ? 'OK' : 'MASALAH', $has ? 'aktif' : 'TIDAK aktif. Aktifkan di cPanel > Select PHP Version / MultiPHP INI Editor (ekstensi), atau minta penyedia hosting.');
}
$rows[] = row('PHP', 'Password hashing (bcrypt)', function_exists('password_hash') && defined('PASSWORD_DEFAULT') ? 'OK' : 'MASALAH', 'dipakai untuk menyimpan password dan PIN dengan aman');
$rows[] = row('PHP', 'Pembangkit acak aman (random_bytes)', function_exists('random_bytes') ? 'OK' : 'MASALAH', 'dipakai untuk token sesi');
$tzOk = in_array('Asia/Jakarta', timezone_identifiers_list(), true);
$rows[] = row('PHP', 'Zona waktu Asia/Jakarta (WIB)', $tzOk ? 'OK' : 'MASALAH', $tzOk ? 'tersedia' : 'tidak tersedia; tanggal transaksi bisa salah');
$disabled = array_filter(array_map('trim', explode(',', (string) ini_get('disable_functions'))));
$need = array_values(array_intersect(['set_time_limit', 'ini_set', 'file_put_contents', 'fopen', 'flock', 'unlink', 'mkdir', 'realpath', 'password_hash'], $disabled));
$rows[] = row('PHP', 'Fungsi yang dibutuhkan tidak dimatikan', $need ? 'MASALAH' : 'OK', $need ? 'dimatikan oleh hosting: ' . implode(', ', $need) : 'tidak ada yang dimatikan');
$mem = sizeToBytes((string) ini_get('memory_limit'));
$rows[] = row('PHP', 'Batas memori (memory_limit)', $mem >= 128 * 1024 ** 2 ? 'OK' : 'PERINGATAN', (string) ini_get('memory_limit') . ($mem >= 128 * 1024 ** 2 ? '' : ' (disarankan minimal 128M; naikkan di MultiPHP INI Editor)'));
$exec = (int) ini_get('max_execution_time');
$rows[] = row('PHP', 'Batas waktu proses (max_execution_time)', ($exec === 0 || $exec >= 30) ? 'OK' : 'PERINGATAN', $exec === 0 ? 'tanpa batas' : $exec . ' detik' . ($exec >= 30 ? '' : ' (disarankan minimal 30)'));
$up = sizeToBytes((string) ini_get('upload_max_filesize'));
$post = sizeToBytes((string) ini_get('post_max_size'));
$limit = min($up, $post);
$rows[] = row('PHP', 'Batas unggah berkas (impor CSV produk)', ($limit >= 2 * 1024 ** 2 && ini_get('file_uploads')) ? 'OK' : 'PERINGATAN', 'upload_max_filesize=' . ini_get('upload_max_filesize') . ', post_max_size=' . ini_get('post_max_size') . ($limit >= 2 * 1024 ** 2 ? '' : ' (disarankan minimal 2M agar impor 500 produk lancar)'));

// ---- server & alamat ----
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
$rows[] = row('Server', 'Halaman dibuka lewat HTTPS', $https ? 'OK' : 'MASALAH', $https ? 'aman' : 'Anda membuka lewat http://. Aktifkan SSL (cPanel > SSL/TLS Status > Run AutoSSL), lalu buka ulang dengan https://. Kasir TIDAK boleh dipakai tanpa HTTPS.');
$sapi = PHP_SAPI;
$rows[] = row('Server', 'Jenis PHP', 'OK', $sapi . ' | ' . (string) ($_SERVER['SERVER_SOFTWARE'] ?? 'tidak diketahui'));
if (function_exists('apache_get_modules')) {
    $mods = apache_get_modules();
    $rows[] = row('Server', 'Apache mod_rewrite', in_array('mod_rewrite', $mods, true) ? 'OK' : 'MASALAH', in_array('mod_rewrite', $mods, true) ? 'aktif' : 'tidak aktif; aplikasi tidak bisa membuka halaman selain beranda');
}
$rows[] = row('Server', 'Aturan .htaccess dibaca (uji rewrite)', $rewritePrepared ? 'MENUNGGU' : 'PERINGATAN', $rewritePrepared ? 'sedang diuji oleh browser...' : 'folder cek-uji tidak bisa ditulisi; periksa izin folder');

// ---- folder ----
$docRoot = rtrim(str_replace('\\', '/', __DIR__), '/');
$parts = explode('/', $docRoot);
$i = array_search('public_html', $parts, true);
$dataDir = ($i !== false && $i > 0) ? implode('/', array_slice($parts, 0, $i)) . '/kasirku_data' : str_replace('\\', '/', dirname(__DIR__)) . '/kasirku_data';
if (is_file($docRoot . '/api/bootstrap.php')) {
    require_once $docRoot . '/api/bootstrap.php';
    $dataDir = kasirku_data_dir();
}
$rows[] = row('Folder', 'Folder web (tempat berkas ini)', is_writable(__DIR__) ? 'OK' : 'PERINGATAN', $docRoot . (is_writable(__DIR__) ? ' (bisa ditulisi)' : ' (tidak bisa ditulisi; ekstraksi zip lewat File Manager tetap bisa, tetapi periksa izin)'));
$parent = dirname($dataDir);
if (is_dir($dataDir)) {
    $inWeb = str_starts_with(strtolower(rtrim((string) realpath($dataDir), '/\\') . '/'), strtolower(rtrim((string) realpath(__DIR__), '/\\') . '/'));
    $rows[] = row('Folder', 'Folder data (rahasia, cadangan)', (is_writable($dataDir) && !$inWeb) ? 'OK' : 'MASALAH', $dataDir . ($inWeb ? ' berada DI DALAM folder web: pindahkan ke luar public_html' : (is_writable($dataDir) ? ' (sudah ada, bisa ditulisi)' : ' ada tetapi tidak bisa ditulisi')));
} else {
    $can = is_dir($parent) && is_writable($parent);
    $rows[] = row('Folder', 'Folder data (rahasia, cadangan)', $can ? 'OK' : 'MASALAH', $dataDir . ($can ? ' belum ada; akan dibuat otomatis oleh instalasi (folder induk bisa ditulisi)' : ' belum ada dan folder induknya TIDAK bisa ditulisi. Buat folder bernama kasirku_data lewat File Manager di luar public_html.'));
}
$tmpOk = is_writable(sys_get_temp_dir());
$rows[] = row('Folder', 'Folder sementara PHP', $tmpOk ? 'OK' : 'PERINGATAN', sys_get_temp_dir());

// ---- database (opsional) ----
$dbRows = [];
$dbPosted = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && ($_POST['aksi'] ?? '') === 'db';
$f = ['host' => 'localhost', 'port' => '3306', 'name' => '', 'user' => ''];
if ($dbPosted) {
    foreach ($f as $k => $_) {
        $f[$k] = trim((string) ($_POST[$k] ?? $f[$k]));
    }
    $pass = (string) ($_POST['pass'] ?? '');
    try {
        if (!extension_loaded('pdo_mysql')) {
            throw new RuntimeException('Ekstensi pdo_mysql tidak aktif.');
        }
        $pdo = new PDO(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', $f['host'], (int) $f['port'], $f['name']), $f['user'], $pass, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $dbRows[] = row('Database', 'Koneksi ke database', 'OK', 'berhasil terhubung ke "' . $f['name'] . '"');
        $v = (string) $pdo->query('SELECT VERSION()')->fetchColumn();
        $maria = stripos($v, 'mariadb') !== false;
        preg_match('/(\d+)\.(\d+)\.(\d+)/', $v, $m);
        $n = $m ? (int) $m[1] * 10000 + (int) $m[2] * 100 + (int) $m[3] : 0;
        $vOk = $maria ? $n >= 100300 : $n >= 50700;
        $dbRows[] = row('Database', 'Versi MySQL/MariaDB', $vOk ? 'OK' : 'MASALAH', $v . ($vOk ? '' : ' terlalu lama (butuh MySQL 5.7+ atau MariaDB 10.3+)'));
        $inno = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.engines WHERE engine = 'InnoDB' AND support IN ('YES','DEFAULT')")->fetchColumn();
        $dbRows[] = row('Database', 'Mesin InnoDB (transaksi aman)', $inno ? 'OK' : 'MASALAH', $inno ? 'tersedia' : 'tidak tersedia');
        $tables = (int) $pdo->query('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();
        $dbRows[] = row('Database', 'Database kosong (untuk instalasi baru)', $tables === 0 ? 'OK' : 'PERINGATAN', $tables === 0 ? 'kosong' : "berisi $tables tabel. Instalasi hanya mau jalan di database KOSONG; ini normal bila KasirKu sudah terpasang.");
        try {
            $pdo->exec('CREATE TABLE kasirku_cek_tmp (id INT PRIMARY KEY, v VARCHAR(20)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
            $pdo->exec("INSERT INTO kasirku_cek_tmp VALUES (1, 'x')");
            $pdo->exec('ALTER TABLE kasirku_cek_tmp ADD COLUMN w INT NULL');
            $pdo->exec('CREATE INDEX i_w ON kasirku_cek_tmp (w)');
            $pdo->exec('DROP TABLE kasirku_cek_tmp');
            $dbRows[] = row('Database', 'Hak akses (buat/ubah/isi/hapus tabel, indeks)', 'OK', 'cukup');
        } catch (Throwable $e) {
            @$pdo->exec('DROP TABLE IF EXISTS kasirku_cek_tmp');
            $dbRows[] = row('Database', 'Hak akses (buat/ubah/isi/hapus tabel, indeks)', 'MASALAH', 'user database belum punya semua hak. Di cPanel > MySQL Databases, tambahkan user ke database dengan "ALL PRIVILEGES". (' . mb_substr($e->getMessage(), 0, 120) . ')');
        }
        try {
            $lock = (int) $pdo->query("SELECT GET_LOCK('kasirku_cek', 1)")->fetchColumn();
            $pdo->query("SELECT RELEASE_LOCK('kasirku_cek')")->fetchAll();
            $dbRows[] = row('Database', 'Kunci (GET_LOCK) untuk pembaruan database', $lock === 1 ? 'OK' : 'PERINGATAN', $lock === 1 ? 'berfungsi' : 'tidak berfungsi');
        } catch (Throwable $e) {
            $dbRows[] = row('Database', 'Kunci (GET_LOCK) untuk pembaruan database', 'MASALAH', mb_substr($e->getMessage(), 0, 120));
        }
        try {
            $pdo->exec('START TRANSACTION WITH CONSISTENT SNAPSHOT');
            $pdo->exec('COMMIT');
            $dbRows[] = row('Database', 'Cadangan konsisten (snapshot transaksi)', 'OK', 'didukung');
        } catch (Throwable $e) {
            $dbRows[] = row('Database', 'Cadangan konsisten (snapshot transaksi)', 'MASALAH', mb_substr($e->getMessage(), 0, 120));
        }
        $cs = (string) $pdo->query("SELECT @@character_set_database")->fetchColumn();
        $dbRows[] = row('Database', 'Karakter database', 'OK', $cs . ' (instalasi memakai utf8mb4 untuk tabelnya sendiri)');
    } catch (Throwable $e) {
        $dbRows[] = row('Database', 'Koneksi ke database', 'MASALAH', 'gagal: ' . mb_substr($e->getMessage(), 0, 200) . '. Periksa nama database, user, dan password (cPanel > MySQL Databases).');
    }
}

$all = array_merge($rows, $dbRows);
$bad = count(array_filter($all, fn($r) => $r[2] === 'MASALAH'));
$warn = count(array_filter($all, fn($r) => $r[2] === 'PERINGATAN'));
?><!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>Cek hosting | KasirKu</title>
<style>
body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f4f6fb;color:#16213e;margin:0;padding:20px}
main{max-width:860px;margin:0 auto}
h1{color:#14306b;margin:0 0 4px}.sub{color:#51607f;margin:0 0 14px}
.big{background:#b3261e;color:#fff;border-radius:10px;padding:16px 18px;margin:14px 0;font-size:16px;line-height:1.4}
.sum{border-radius:10px;padding:14px 18px;margin:14px 0;font-weight:600}
.sum.ok{background:#e7f7ec;color:#17562c;border:1px solid #8fd1a4}.sum.bad{background:#fdecec;color:#8a1f1f;border:1px solid #e9a4a4}.sum.warn{background:#fff6dd;color:#6b4e00;border:1px solid #e8c766}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 1px 8px rgba(20,40,90,.08);margin-bottom:18px}
th,td{padding:9px 12px;text-align:left;border-bottom:1px solid #eef1f8;font-size:14px;vertical-align:top}
th{background:#14306b;color:#fff}.g{background:#eef1f8;font-weight:700;color:#14306b}
.s{font-weight:700;white-space:nowrap}.s.OK{color:#17803d}.s.MASALAH{color:#b3261e}.s.PERINGATAN{color:#a86b00}.s.MENUNGGU{color:#51607f}
form.db{background:#fff;border-radius:10px;padding:16px;box-shadow:0 1px 8px rgba(20,40,90,.08);margin-bottom:18px}
label{display:block;font-weight:600;font-size:13px;margin:8px 0 3px}input{width:100%;box-sizing:border-box;padding:8px;border:1px solid #b9c3d9;border-radius:6px}
.cols{display:flex;gap:10px}.cols>div{flex:1}
button{background:#14306b;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:15px;font-weight:600;cursor:pointer;margin-top:12px}
button.del{background:#b3261e}
</style></head><body><main>
<h1>Cek kompatibilitas hosting</h1>
<p class="sub">KasirKu | dibuka <?= h(date('d-m-Y H:i')) ?> WIB</p>
<div class="big"><b>PENTING:</b> berkas <code>cek.php</code> menampilkan informasi server. <b>Hapus setelah selesai dipakai</b> (tombol merah di bawah, atau lewat File Manager). Jangan dibiarkan di server.</div>
<?php if ($bad > 0) : ?>
<div class="sum bad">Hasil: ADA <?= $bad ?> MASALAH yang harus diperbaiki sebelum memasang KasirKu. Lihat baris merah di bawah.</div>
<?php elseif ($warn > 0) : ?>
<div class="sum warn">Hasil: tidak ada masalah besar, tetapi ada <?= $warn ?> peringatan. Sebaiknya diperbaiki.</div>
<?php else : ?>
<div class="sum ok">Hasil: SEMUA OK<?= $dbRows ? '' : ' (untuk bagian yang sudah diperiksa; uji database di bawah juga disarankan)' ?>.</div>
<?php endif; ?>
<table id="hasil"><thead><tr><th>Pemeriksaan</th><th>Hasil</th><th>Keterangan</th></tr></thead><tbody>
<?php $last = ''; foreach ($all as [$g, $n, $s, $note]) : if ($g !== $last) : $last = $g; ?>
<tr><td class="g" colspan="3"><?= h($g) ?></td></tr>
<?php endif; ?>
<tr<?= $n === 'Aturan .htaccess dibaca (uji rewrite)' ? ' id="rw"' : '' ?>><td><?= h($n) ?></td><td class="s <?= h($s) ?>"><?= h($s) ?></td><td><?= h($note) ?></td></tr>
<?php endforeach; ?>
</tbody></table>

<form class="db" method="post" autocomplete="off">
<b>Uji database (opsional, disarankan)</b>
<p class="sub">Isi data database dari cPanel &gt; MySQL Databases. Tidak ada yang disimpan; hanya dipakai untuk menguji lalu dibuang.</p>
<input type="hidden" name="aksi" value="db">
<div class="cols"><div><label>Host</label><input name="host" value="<?= h($f['host']) ?>"></div><div><label>Port</label><input name="port" value="<?= h($f['port']) ?>"></div></div>
<label>Nama database</label><input name="name" value="<?= h($f['name']) ?>" required>
<label>User database</label><input name="user" value="<?= h($f['user']) ?>" required>
<label>Password database</label><input name="pass" type="password" autocomplete="new-password">
<button type="submit">Uji database</button>
</form>

<form method="post" onsubmit="return confirm('Hapus cek.php dari server sekarang?');">
<input type="hidden" name="aksi" value="hapus">
<button class="del" type="submit">Hapus cek.php sekarang</button>
</form>
</main>
<script>
(function () {
  var row = document.getElementById('rw');
  if (!row) return;
  var cell = row.children[1], note = row.children[2];
  function set(s, t) { cell.textContent = s; cell.className = 's ' + s; note.textContent = t; }
  if (cell.textContent.trim() !== 'MENUNGGU') return;
  fetch('cek-uji/probe', { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
    if (t.trim() === 'OK-REWRITE') set('OK', 'aturan .htaccess (mod_rewrite) berfungsi');
    else set('MASALAH', 'aturan .htaccess TIDAK dibaca. Minta penyedia hosting mengaktifkan AllowOverride/mod_rewrite.');
  }).catch(function () { set('MASALAH', 'uji rewrite gagal dijalankan.'); });
})();
</script>
</body></html>
