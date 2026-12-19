# Menjalankan Apache XAMPP sementara (port 8098) untuk menguji aturan .htaccess dan smoke test API.
# Pakai:  powershell -File backend\tests\smoke-apache.ps1 -Repo <folder repo>
# Hanya menghentikan proses Apache yang dimulai oleh skrip ini.
param([string]$Repo)
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
$here = Split-Path -Parent $MyInvocation.MyCommand.Path; $scratch = Join-Path $env:TEMP 'kasirku-smoke'; New-Item -ItemType Directory -Force $scratch | Out-Null
$docroot = ($Repo + '\backend').Replace('\', '/')
$conf = "$scratch\httpd-test.conf"
@"
ServerRoot "C:/xampp/apache"
Listen 127.0.0.1:8098
ServerName 127.0.0.1:8098
PidFile "$($scratch.Replace('\','/'))/httpd-test.pid"
ErrorLog "$($scratch.Replace('\','/'))/apache-error.log"
LogLevel warn
LoadModule authz_core_module modules/mod_authz_core.so
LoadModule dir_module modules/mod_dir.so
LoadModule mime_module modules/mod_mime.so
LoadModule log_config_module modules/mod_log_config.so
LoadModule rewrite_module modules/mod_rewrite.so
LoadModule headers_module modules/mod_headers.so
LoadModule php_module "C:/xampp/php/php8apache2_4.dll"
PHPIniDir "C:/xampp/php"
AddHandler application/x-httpd-php .php
DirectoryIndex index.php
DocumentRoot "$docroot"
<Directory "$docroot">
  Options FollowSymLinks
  AllowOverride All
  Require all granted
</Directory>
"@ | Set-Content $conf -Encoding ascii

$env:KASIRKU_CONFIG = "$scratch\smoke-config.php"
$p = Start-Process "C:\xampp\apache\bin\httpd.exe" -ArgumentList @('-f', $conf) -PassThru -WindowStyle Hidden
Start-Sleep -Seconds 3
try {
  if ($p.HasExited) { "Apache gagal start:"; Get-Content "$scratch\apache-error.log" -Tail 10; exit 2 }
  "== Aturan .htaccess (Apache asli)"
  $base = 'http://127.0.0.1:8098/api'
  foreach ($case in @(
      @{ n = 'src/Auth.php diblokir';            u = "$base/src/Auth.php";            want = 403 },
      @{ n = 'src/ (folder) diblokir';            u = "$base/src/";                    want = 403 },
      @{ n = 'bootstrap.php diblokir';            u = "$base/bootstrap.php";           want = 403 },
      @{ n = 'config.example.php diblokir';       u = "$base/config.example.php";      want = 403 },
      @{ n = 'database/schema.sql diblokir';     u = 'http://127.0.0.1:8098/database/schema.sql'; want = 403 },
      @{ n = 'tests/run.php diblokir';           u = 'http://127.0.0.1:8098/tests/run.php'; want = 403 },
      @{ n = 'tools/make-owner.php diblokir';    u = 'http://127.0.0.1:8098/tools/make-owner.php'; want = 403 },
      @{ n = 'rewrite: /api/auth/me -> router';   u = "$base/auth/me";                 want = 401 }
    )) {
    $code = (curl.exe -s -o NUL -w '%{http_code}' $case.u)
    $ok = if ($case.want -eq 'not200') { $code -ne '200' } else { $code -eq [string]$case.want }
    "  " + $(if ($ok) { 'OK   ' } else { 'GAGAL' }) + " $($case.n) (kode $code)"
  }
  $h = curl.exe -s -D - -o NUL "$base/auth/me"
  "  " + $(if ($h -match 'X-Content-Type-Options: nosniff') { 'OK   ' } else { 'GAGAL' }) + ' header nosniff'
  "  " + $(if ($h -match 'Cache-Control: no-store') { 'OK   ' } else { 'GAGAL' }) + ' header no-store'
  $r = curl.exe -s -o NUL -w '%{http_code} %{redirect_url}' -H 'Host: toko.example.com' "$base/auth/me"
  "  " + $(if ($r -match '^301 https://toko\.example\.com/api/auth/me') { 'OK   ' } else { 'GAGAL' }) + " HTTP di domain asli dialihkan ke HTTPS ($r)"
  "== Smoke test API lewat Apache"
  powershell -NoProfile -ExecutionPolicy Bypass -File "$here\smoke-http.ps1" -Repo $Repo -Port 8098 -Base '/api' *>&1 | Select-String -Pattern 'GAGAL|Hasil'
}
finally {
  taskkill /PID $p.Id /T /F | Out-Null
}
"Apache uji dimatikan. Proses httpd tersisa dari saya: " + (@(Get-Process httpd -ErrorAction SilentlyContinue | Where-Object { $_.Id -eq $p.Id }).Count)
