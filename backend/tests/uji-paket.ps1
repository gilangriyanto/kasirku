# Menguji PAKET DEPLOY seperti di hosting: zip diekstrak ke <tmp>\kasirku-host\public_html, disajikan Apache XAMPP kedua
# (port 8190), lalu dipasang lewat halaman instalasi (HTTP) ke database KOSONG kasirku_e2e_test.
# Pakai:  powershell -File backend\tests\uji-paket.ps1 -Repo <repo> [-Action up|down|checks]
#   up     : ekstrak zip + start Apache + instalasi via HTTP + pemeriksaan .htaccess (Apache tetap menyala)
#   down   : matikan Apache yang dimulai skrip ini
# Setelah "up": jalankan e2e penuh dengan  $env:E2E_BASE_URL='http://127.0.0.1:8190'; npx playwright test
param([string]$Repo, [string]$Action = 'up', [string]$Zip = '')
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
$host_ = Join-Path $env:TEMP 'kasirku-host'
$web = "$host_\public_html"
$pidFile = "$host_\httpd.pid"
$port = 8190
$base = "http://127.0.0.1:$port"
$pass = 0; $fail = 0
function Check($name, $cond, $detail = '') { if ($cond) { $script:pass++; "  OK    $name" } else { $script:fail++; "  GAGAL $name  $detail" } }
function Code($url, $extra = @()) { (& curl.exe -s -o NUL -w '%{http_code}' @extra $url) }

if ($Action -eq 'down') {
  if (Test-Path $pidFile) { $id = [int](Get-Content $pidFile); taskkill /PID $id /T /F | Out-Null; Remove-Item $pidFile }
  "Apache paket dimatikan."; exit 0
}

if (-not $Zip) { $Zip = (Get-ChildItem "$Repo\dist-paket\kasirku-*.zip" | Select-Object -First 1).FullName }
if (Test-Path $host_) { Remove-Item $host_ -Recurse -Force }
New-Item -ItemType Directory -Force $web | Out-Null
tar -xf $Zip -C $web
$key = (Get-Content "$web\install\kunci.php" -Raw) -replace "(?s).*return '([^']+)'.*", '$1'
"Paket: $Zip"

# database kosong
mysql -u root -e "DROP DATABASE IF EXISTS kasirku_e2e_test; CREATE DATABASE kasirku_e2e_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

$conf = "$host_\httpd.conf"
$h = $host_.Replace('\','/')
@"
ServerRoot "C:/xampp/apache"
Listen 127.0.0.1:$port
ServerName 127.0.0.1:$port
PidFile "$h/httpd.pid"
ErrorLog "$h/apache-error.log"
LogLevel warn
LoadModule authz_core_module modules/mod_authz_core.so
LoadModule dir_module modules/mod_dir.so
LoadModule mime_module modules/mod_mime.so
LoadModule log_config_module modules/mod_log_config.so
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule headers_module modules/mod_headers.so
LoadModule expires_module modules/mod_expires.so
LoadModule php_module "C:/xampp/php/php8apache2_4.dll"
PHPIniDir "C:/xampp/php"
AddHandler application/x-httpd-php .php
DocumentRoot "$($web.Replace('\','/'))"
<Directory "$($web.Replace('\','/'))">
  Options FollowSymLinks
  AllowOverride All
  Require all granted
</Directory>
"@ | Set-Content $conf -Encoding ascii
$p = Start-Process "C:\xampp\apache\bin\httpd.exe" -ArgumentList @('-f', $conf) -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 3
if ($p.HasExited) { "Apache gagal start:"; Get-Content "$host_\apache-error.log" -Tail 10; exit 2 }
$p.Id | Set-Content $pidFile

"== Aturan .htaccess (sebelum instalasi)"
Check 'beranda (index.html) 200' ((Code "$base/") -eq '200')
Check 'SPA fallback: /kasir -> 200 index.html' ((Code "$base/kasir") -eq '200')
Check 'SPA fallback: /laporan/penjualan -> 200' ((Code "$base/laporan/penjualan") -eq '200')
Check 'api/src/Auth.php diblokir' ((Code "$base/api/src/Auth.php") -eq '403')
Check 'api/bootstrap.php diblokir' ((Code "$base/api/bootstrap.php") -eq '403')
Check 'api/migrations/ diblokir' ((Code "$base/api/migrations/001_init.sql") -in '403','404')
Check 'api/tools/backup.php diblokir' ((Code "$base/api/tools/backup.php") -eq '403')
Check 'api/tools/ restore diblokir' ((Code "$base/api/tools/restore.php") -eq '403')
Check '/.htaccess tidak terbaca' ((Code "$base/.htaccess") -eq '403')
Check 'HTTP di domain asli dialihkan ke HTTPS' ((& curl.exe -s -o NUL -w '%{http_code} %{redirect_url}' -H 'Host: toko.example.com' "$base/kasir") -match '^301 https://toko\.example\.com/kasir')
$hdr = & curl.exe -s -D - -o NUL "$base/"
Check 'header nosniff' ($hdr -match 'X-Content-Type-Options: nosniff')
Check 'index.html no-cache' ($hdr -match 'Cache-Control: no-cache')
Check 'install/ terbuka sebelum instalasi' ((Code "$base/install/") -eq '200')

"== Instalasi lewat HTTP ke database kosong"
$fields = @('--data-urlencode', "install_key=$key", '--data-urlencode', 'db_host=127.0.0.1', '--data-urlencode', 'db_port=3306', '--data-urlencode', 'db_name=kasirku_e2e_test',
  '--data-urlencode', 'db_user=root', '--data-urlencode', 'db_pass=', '--data-urlencode', 'store_name=Toko Uji Paket', '--data-urlencode', 'owner_name=Pemilik Uji',
  '--data-urlencode', 'owner_username=pemilik', '--data-urlencode', 'owner_password=Pemilik-Dev1', '--data-urlencode', 'owner_password2=Pemilik-Dev1', '--data-urlencode', 'owner_pin=482915')
$bad = (& curl.exe -s -w '|%{http_code}' --data-urlencode 'install_key=salah-salah-salah-1' --data-urlencode 'db_host=127.0.0.1' "$base/install/")
Check 'kunci instalasi salah ditolak' ($bad -notmatch 'berhasil' -and (Test-Path "$host_\kasirku_data\install.lock") -eq $false)
$res = (& curl.exe -s -w '|%{http_code}' @fields "$base/install/")
Check 'instalasi berhasil (HTTP 200)' ($res -match '\|200$' -and $res -match 'berhasil|selesai') $res.Substring([Math]::Max(0,$res.Length-300))
Check 'install.lock ada di folder data (luar public_html)' (Test-Path "$host_\kasirku_data\install.lock")
Check 'config.php ada di folder data' (Test-Path "$host_\kasirku_data\config.php")
Check 'config.php TIDAK ada di public_html' (-not (Test-Path "$web\api\config.php"))
$res2 = (& curl.exe -s -w '|%{http_code}' @fields "$base/install/")
Check 'instalasi kedua ditolak (terkunci 403, atau folder install sudah terhapus 404)' ($res2 -match '\|(403|404)$' -and $res2 -notmatch 'berhasil')
Check 'tabel terbentuk' ([int](mysql -u root -N -B -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='kasirku_e2e_test'") -gt 20)
Check 'api tanpa login -> 401 dari router' ((Code "$base/api/auth/me") -eq '401')
'{"username":"pemilik","password":"Pemilik-Dev1"}' | Set-Content "$host_\login.json" -Encoding ascii
Check 'login Pemilik lewat API paket' ((& curl.exe -s -o NUL -w '%{http_code}' -H 'Content-Type: application/json' --data-binary "@$host_\login.json" "$base/api/auth/login") -eq '200')
Check 'folder install terhapus sendiri setelah sukses' (-not (Test-Path "$web\install\index.php"))
Check 'folder data tak terjangkau web (tidak ada isi config)' ((& curl.exe -s "$base/kasirku_data/config.php") -notmatch "'pass'|password")

"Hasil: $pass lulus, $fail gagal. (Apache paket tetap menyala di $base; matikan dengan -Action down)"
if ($fail -gt 0) { exit 1 }
