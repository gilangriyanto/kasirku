# Smoke test lapisan HTTP (router, cookie, CSRF, hak akses). MENGHAPUS & MEMBUAT ULANG database kasirku_test.
# Pakai:  powershell -File backend\tests\smoke-http.ps1 -Repo <folder repo>
# Tanpa -Base: memakai server bawaan PHP. Dengan -Base /api -Port 8098: memakai server web yang sudah berjalan.
param([string]$Repo, [int]$Port = 8099, [string]$Base = "")
$ErrorActionPreference = 'Stop'
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
$scratch = Join-Path $env:TEMP 'kasirku-smoke'; New-Item -ItemType Directory -Force $scratch | Out-Null
$pass = 0; $fail = 0
function Check($name, $cond, $detail = '') {
  if ($cond) { $script:pass++; "  OK    $name" } else { $script:fail++; "  GAGAL $name  $detail" }
}
function Call($method, $path, $body = $null, $csrf = $null, $session = $null, $idem = $null) {
  $h = @{}; if ($csrf) { $h['X-CSRF-Token'] = $csrf }
  # Semua POST non-auth wajib Idempotency-Key: dibuat otomatis, kecuali -idem 'none' (tes sengaja tanpa kunci) atau diberi nilai sendiri.
  if ($method -eq 'POST' -and $path -notlike '/auth/*' -and $idem -ne 'none') { $h['Idempotency-Key'] = $(if ($idem) { $idem } else { 'smk-' + [guid]::NewGuid().ToString('N') }) }
  $args = @{ Uri = "http://127.0.0.1:$Port$Base$path"; Method = $method; UseBasicParsing = $true; Headers = $h }
  if ($null -ne $body) { $args.Body = ($body | ConvertTo-Json -Depth 8 -Compress); $args.ContentType = 'application/json' }
  if ($session) { if (-not $csrf) { $session.Headers.Remove('X-CSRF-Token') | Out-Null }; if (-not $h.ContainsKey('Idempotency-Key')) { $session.Headers.Remove('Idempotency-Key') | Out-Null }; $args.WebSession = $session }
  try { $r = Invoke-WebRequest @args; $code = [int]$r.StatusCode; $text = $r.Content; $hdr = $r.Headers }
  catch {
    $resp = $_.Exception.Response
    if (-not $resp) { throw }
    $code = [int]$resp.StatusCode; $text = (New-Object IO.StreamReader($resp.GetResponseStream())).ReadToEnd(); if (-not $text -and $_.ErrorDetails) { $text = $_.ErrorDetails.Message }; $hdr = $resp.Headers
  }
  $json = $null; try { $json = $text | ConvertFrom-Json } catch {}
  [pscustomobject]@{ Code = $code; Json = $json; Text = $text; Headers = $hdr }
}

# --- siapkan database tes
mysql -u root -e "DROP DATABASE IF EXISTS kasirku_test; CREATE DATABASE kasirku_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
Get-Content "$Repo\backend\database\schema.sql" -Raw -Encoding utf8 | mysql -u root kasirku_test
php "$Repo\backend\tools\make-owner.php" "Pemilik Uji" owner "Sandi-Awal-1" | mysql -u root kasirku_test
php "$Repo\backend\tools\make-owner.php" "Kasir Uji" kasir "Sandi-Kasir-1" | mysql -u root kasirku_test
mysql -u root kasirku_test -e "UPDATE users SET role='cashier', must_change_password=0 WHERE username='kasir'; INSERT INTO products (code,name,cost,price,stock,created_at,updated_at) VALUES ('M1','MCB 10A',18000,25000,20,NOW(),NOW()); INSERT INTO suppliers (name,created_at,updated_at) VALUES ('CV Uji',NOW(),NOW());"

$cfg = "$scratch\smoke-config.php"
"<?php return ['db'=>['host'=>'127.0.0.1','port'=>3306,'name'=>'kasirku_test','user'=>'root','pass'=>''],'debug'=>false];" | Set-Content $cfg -Encoding ascii
$env:KASIRKU_CONFIG = $cfg

$srv = $null
if ($Base -eq '') {
  $srv = Start-Process php -ArgumentList @('-S', "127.0.0.1:$Port", '-t', "$Repo\backend") -PassThru -WindowStyle Hidden -RedirectStandardError "$scratch\php-server.log"
  Start-Sleep -Seconds 2
  $Base = '/api'
}
try {
  "== Tanpa sesi"
  $r = Call GET '/auth/me';              Check 'GET auth/me tanpa login -> 401' ($r.Code -eq 401) "kode=$($r.Code) $($r.Text)"
  $r = Call GET '/tidak-ada';            Check 'endpoint tak dikenal -> 404' ($r.Code -eq 404)
  $r = Call GET '/auth/login';           Check 'GET ke endpoint login -> 405' ($r.Code -eq 405)
  $r = Call POST '/auth/login' @{ username = 'owner'; password = 'salah' }
  Check 'login salah -> 401' ($r.Code -eq 401)
  Check 'pesan error bahasa Indonesia' ($r.Json.error -match 'salah')

  "== Pemilik: login & password sementara"
  $ow = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $r = Call POST '/auth/login' @{ username = 'owner'; password = 'Sandi-Awal-1' } $null $ow
  Check 'login benar -> 200' ($r.Code -eq 200) "kode=$($r.Code) $($r.Text)"
  $csrf = $r.Json.data.user.csrf
  Check 'respons login memuat token CSRF' ($csrf -match '^[a-f0-9]{32}$')
  Check 'wajib ganti password' ($r.Json.data.user.must_change_password -eq $true)
  $setCookie = [string]$r.Headers['Set-Cookie']
  Check 'cookie sesi HttpOnly' ($setCookie -match 'HttpOnly') $setCookie
  Check 'cookie sesi SameSite=Lax' ($setCookie -match 'SameSite=Lax') $setCookie
  Check 'password tidak bocor di respons' ($r.Text -notmatch 'password_hash|Sandi-Awal')
  $r = Call GET '/products' $null $null $ow
  Check 'sebelum ganti password: produk diblokir 403 + kode' ($r.Code -eq 403 -and $r.Json.code -eq 'must_change_password')
  $r = Call POST '/auth/password' @{ current = 'Sandi-Awal-1'; new = 'Sandi-Baru-99' } $null $ow
  Check 'ganti password tanpa CSRF -> 403' ($r.Code -eq 403)
  $r = Call POST '/auth/password' @{ current = 'Sandi-Awal-1'; new = '12345678' } $csrf $ow
  Check 'password lemah -> 422' ($r.Code -eq 422)
  $r = Call POST '/auth/password' @{ current = 'Sandi-Awal-1'; new = 'Sandi-Baru-99' } $csrf $ow
  Check 'ganti password dengan CSRF -> 200' ($r.Code -eq 200) "kode=$($r.Code) $($r.Text)"
  $r = Call GET '/products' $null $null $ow
  Check 'setelah ganti password: produk 200' ($r.Code -eq 200)
  Check 'Pemilik melihat HPP (cost)' ($r.Json.data.items[0].cost -ne $null)
  $r = Call POST '/products' @{ name = 'Kabel Uji'; price = 12000; cost = 8000; allow_decimal = $true; stock = '10.5'; tiers = @(@{ min_qty = 10; price = 11000 }); sell_units = @(@{ name = 'roll'; factor = 100 }) } $csrf $ow
  Check 'Pemilik membuat produk -> 200' ($r.Code -eq 200 -and $r.Json.data.code -match '^P\d{6}$' -and $r.Json.data.sell_units[0].name -eq 'roll') $r.Text
  $prodId = $r.Json.data.id
  $r = Call POST '/products' @{ name = 'Kabel Uji'; price = 0 } $csrf $ow
  Check 'harga 0 -> 422' ($r.Code -eq 422)
  $r = Call POST '/products/barcode' @{} $csrf $ow
  Check 'pembuat barcode EAN-13 -> 200' ($r.Code -eq 200 -and $r.Json.data.barcode -match '^2\d{12}$')
  $r = Call POST "/products/$prodId/active" @{ active = $false } $csrf $ow
  Check 'nonaktifkan produk -> 200, tidak dihapus' ($r.Code -eq 200 -and $r.Json.data.active -eq $false)
  $x = Invoke-WebRequest -Uri "http://127.0.0.1:$Port$Base/products/export" -WebSession $ow -UseBasicParsing
  $r = Call POST '/users' @{ name = 'Kasir Dua'; username = 'kasir2'; role = 'cashier'; password = 'Sementara-123' } $csrf $ow
  Check 'Pemilik membuat pengguna -> 200, tanpa password di respons' ($r.Code -eq 200 -and $r.Json.data.must_change_password -eq $true -and $r.Text -notmatch 'Sementara|password_hash') $r.Text
  $r = Call POST '/users/1' @{ role = 'cashier' } $csrf $ow
  Check 'menurunkan Pemilik terakhir -> 422' ($r.Code -eq 422 -and $r.Json.error -match 'terakhir')
  $r = Call GET '/users' $null $null $ow
  Check 'daftar pengguna' ($r.Code -eq 200 -and $r.Json.data.Count -ge 3)
  $r = Call POST '/customers' @{ name = 'Pelanggan Uji'; price_group = 'kontraktor' } $csrf $ow
  Check 'Pemilik membuat pelanggan -> 200' ($r.Code -eq 200 -and $r.Json.data.price_group -eq 'kontraktor')
  Check 'ekspor CSV produk -> text/csv + unduhan' ($x.StatusCode -eq 200 -and $x.Headers['Content-Type'] -match 'text/csv' -and $x.Headers['Content-Disposition'] -match 'attachment' -and $x.Content -match 'kode;barcode;nama')
  $csvText = "nama;harga_jual`nImpor Uji;1500`n"
  $r = Call POST '/products/import' @{ csv = $csvText; mode = 'preview' } $csrf $ow
  Check 'impor CSV pratinjau -> token konfirmasi' ($r.Code -eq 200 -and $r.Json.data.creates -eq 1 -and $r.Json.data.confirm_token)
  $tok = $r.Json.data.confirm_token
  $r = Call POST '/products/import' @{ csv = $csvText; mode = 'commit'; confirm_token = $tok } $csrf $ow
  Check 'impor CSV simpan -> 200' ($r.Code -eq 200 -and $r.Json.data.committed -eq $true) $r.Text
  "== Transaksi lewat HTTP"
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 1 }) } $csrf $ow
  Check 'jual tanpa shift -> 422 minta buka shift' ($r.Code -eq 422 -and $r.Json.error -match 'shift')
  $r = Call POST '/shifts/open' @{ opening_cash = 100000 } $csrf $ow
  Check 'buka shift -> 200' ($r.Code -eq 200) $r.Text
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 2 }) } $csrf $ow
  Check 'jual tunai -> 200' ($r.Code -eq 200) $r.Text
  Check 'nomor faktur berformat' ($r.Json.data.invoice_no -match '^INV-\d{8}-0001$')
  Check 'total 50000, kembali 50000' ($r.Json.data.total -eq 50000 -and $r.Json.data.change_amount -eq 50000)
  $sale2 = @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 1 }) }
  $r1 = Call POST '/sales' $sale2 $csrf $ow 'idem-smoke-ulang-1'
  $r2 = Call POST '/sales' $sale2 $csrf $ow 'idem-smoke-ulang-1'
  Check 'kirim ulang dengan Idempotency-Key sama -> respons sama, header replay' ($r1.Code -eq 200 -and $r2.Code -eq 200 -and $r1.Json.data.invoice_no -eq $r2.Json.data.invoice_no -and [string]$r2.Headers['Idempotent-Replay'] -eq 'true') "$($r1.Text) // $($r2.Text)"
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 2 }) } $csrf $ow 'idem-smoke-ulang-1'
  Check 'kunci sama, isi beda -> 422' ($r.Code -eq 422 -and $r.Json.error -match 'sudah dipakai')
  $r = Call POST '/sales' $sale2 $csrf $ow 'none'
  Check 'POST tanpa Idempotency-Key -> 400 + kode' ($r.Code -eq 400 -and $r.Json.code -eq 'idempotency_key_required')
  $r = Call POST '/cash' @{ direction = 'in'; category = 'Lain'; amount = 1000; note = 'x' } $csrf $ow 'none'
  Check 'kas tanpa Idempotency-Key -> 400' ($r.Code -eq 400)
  $r = Call POST '/sales' $sale2 $csrf $ow 'pendek'
  Check 'Idempotency-Key tidak valid -> 422' ($r.Code -eq 422)
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 1 }) } $null $ow
  Check 'POST tanpa CSRF -> 403' ($r.Code -eq 403)
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 999 }) } $csrf $ow
  Check 'stok kurang -> 422 + pesan jelas' ($r.Code -eq 422 -and $r.Json.error -match 'Stok')
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 'abc' }) } $csrf $ow
  Check 'qty bukan angka -> 422 (bukan 500)' ($r.Code -eq 422)
  $r = $null; try { Invoke-WebRequest -Uri "http://127.0.0.1:$Port$Base/sales" -Method POST -Body '{rusak' -ContentType 'application/json' -Headers @{ 'X-CSRF-Token' = $csrf } -WebSession $ow -UseBasicParsing | Out-Null } catch { $r = [int]$_.Exception.Response.StatusCode }
  Check 'JSON rusak -> 400' ($r -eq 400) "kode=$r"

  "== Kasir: hak akses di server"
  $ks = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $r = Call POST '/auth/login' @{ username = 'kasir'; password = 'Sandi-Kasir-1' } $null $ks
  Check 'login kasir -> 200' ($r.Code -eq 200)
  $kc = $r.Json.data.user.csrf
  $r = Call GET '/products' $null $null $ks
  Check 'kasir tidak melihat HPP' ($r.Code -eq 200 -and $null -eq $r.Json.data.items[0].cost -and $r.Json.data.total -ge 1)
  $r = Call POST '/products' @{ name = 'X'; price = 1000 } $kc $ks
  Check 'kasir membuat produk -> 403' ($r.Code -eq 403)
  $r = Call GET '/users' $null $null $ks
  Check 'kasir membuka daftar pengguna -> 403' ($r.Code -eq 403)
  $r = Call POST '/users/1/password' @{ password = 'Sementara-123' } $kc $ks
  Check 'kasir reset password -> 403' ($r.Code -eq 403)
  $r = Call GET '/customers' $null $null $ks
  Check 'kasir membaca pelanggan -> 200' ($r.Code -eq 200)
  $r = Call GET '/products?q=MCB&per_page=5' $null $null $ks
  Check 'pencarian + paginasi lewat query string' ($r.Code -eq 200 -and $r.Json.data.per_page -eq 5 -and $r.Json.data.items[0].code -eq 'M1')
  $r = Call POST '/purchases' @{ supplier_id = 1; status = 'paid'; items = @(@{ product_id = 1; qty = 1; unit_cost = 1 }) } $kc $ks
  Check 'kasir membuat pembelian -> 403' ($r.Code -eq 403)
  $r = Call POST '/stock/adjust' @{ product_id = 1; qty = 5; reason = 'x' } $kc $ks
  Check 'kasir menyesuaikan stok -> 403' ($r.Code -eq 403)
  $r = Call POST '/cash' @{ direction = 'in'; category = 'Modal'; note = 'x'; amount = 1000 } $kc $ks
  Check 'kasir mencatat kas manual -> 403' ($r.Code -eq 403)
  $r = Call POST '/shifts/open' @{ opening_cash = 50000 } $kc $ks
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; discount_type = 'percent'; discount_value = 10; items = @(@{ product_id = 1; qty = 1 }) } $kc $ks
  Check 'kasir memberi diskon langsung ke API -> 403' ($r.Code -eq 403)
  $r = Call POST '/sales/items/1/return' @{ qty = 1 } $kc $ks
  Check 'kasir retur langsung ke API -> 403' ($r.Code -eq 403)

  "== Transaksi ditahan, laporan, dashboard, audit (Pemilik) dan batasan kasir"
  $d1 = (Get-Date).AddDays(-30).ToString('yyyy-MM-dd'); $d2 = (Get-Date).AddDays(2).ToString('yyyy-MM-dd')
  $r = Call POST '/held' @{ items = @(@{ product_id = 1; qty = 1 }); label = 'Pak Uji' } $kc $ks
  Check 'kasir menahan transaksi -> 200' ($r.Code -eq 200 -and $r.Json.data.id -ge 1) $r.Text
  $heldId = $r.Json.data.id
  $r = Call GET '/held' $null $null $ks
  Check 'kasir melihat tahanannya' ($r.Code -eq 200 -and @($r.Json.data).Count -eq 1 -and $r.Json.data[0].label -eq 'Pak Uji')
  $r = Call GET '/held' $null $null $ow
  Check 'Pemilik melihat semua tahanan' ($r.Code -eq 200 -and @($r.Json.data).Count -eq 1 -and $r.Json.data[0].cashier_name)
  $r = Call GET "/held/$heldId" $null $null $ks
  Check 'melanjutkan tahanan: harga dihitung ulang' ($r.Code -eq 200 -and $r.Json.data.items.Count -eq 1 -and $r.Json.data.items[0].unit_price -eq 25000) $r.Text
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; held_id = $heldId; items = @(@{ product_id = 1; qty = 1 }) } $kc $ks
  Check 'bayar dengan held_id -> 200' ($r.Code -eq 200) $r.Text
  $r = Call GET "/held/$heldId" $null $null $ks
  Check 'tahanan hilang setelah dibayar -> 422' ($r.Code -eq 422)

  $r = Call GET "/reports/sales?from=$d1&to=$d2" $null $null $ks
  Check 'kasir membuka laporan -> 403' ($r.Code -eq 403)
  $r = Call GET '/dashboard' $null $null $ks
  Check 'kasir membuka dashboard -> 403' ($r.Code -eq 403)
  $r = Call GET '/audit' $null $null $ks
  Check 'kasir membuka audit log -> 403' ($r.Code -eq 403)
  foreach ($name in 'sales','profit','products','cashiers','stock','debts','cashflow') {
    $r = Call GET "/reports/${name}?from=$d1&to=$d2" $null $null $ow
    Check "laporan $name -> 200" ($r.Code -eq 200 -and $r.Json.data.title -and $r.Json.data.columns) $r.Text
  }
  $r = Call GET "/reports/sales?from=$d1&to=$d2" $null $null $ow
  Check 'laporan penjualan memuat transaksi tadi' ($r.Json.data.totals.transactions -ge 1 -and $r.Json.data.totals.sales -ge 25000)
  $r = Call GET '/reports/sales?from=2099-12-31&to=2020-01-01' $null $null $ow
  Check 'rentang tanggal terbalik -> 422' ($r.Code -eq 422)
  $x = Invoke-WebRequest -Uri "http://127.0.0.1:$Port$Base/reports/sales?format=csv&from=$d1&to=$d2" -WebSession $ow -UseBasicParsing
  Check 'ekspor CSV laporan -> text/csv, BOM, pemisah ;' ($x.StatusCode -eq 200 -and $x.Headers['Content-Type'] -match 'text/csv' -and $x.Headers['Content-Disposition'] -match 'laporan-sales' -and $x.Content[0] -eq [char]0xFEFF -and $x.Content -match 'Periode;Transaksi;Penjualan')
  $r = Call GET '/dashboard?days=14' $null $null $ow
  Check 'dashboard -> 200 dengan grafik 14 hari dan label periode' ($r.Code -eq 200 -and $r.Json.data.chart.points.Count -eq 14 -and $r.Json.data.top_products.period.label -match '14 hari terakhir') $r.Text
  $r = Call GET '/audit?action=sale_create&per_page=5' $null $null $ow
  Check 'audit log Pemilik -> 200 terfilter' ($r.Code -eq 200 -and $r.Json.data.total -ge 1 -and $r.Json.data.rows[0].action -eq 'sale_create')
  $r = Call GET '/audit/actions' $null $null $ow
  Check 'daftar jenis aksi audit' ($r.Code -eq 200 -and $r.Json.data -contains 'sale_create')
  "== Langkah 3A: quote, ringkasan shift, status sistem, pembaruan database"
  $r = Call POST '/sales/quote' @{ method = 'cash'; items = @(@{ product_id = 1; qty = 2 }) } $kc $ks 'none'
  Check 'quote tanpa Idempotency-Key diterima (hanya hitung) dan total dari server' ($r.Code -eq 200 -and $r.Json.data.total -eq 50000 -and -not $r.Json.data.invoice_no) $r.Text
  $r = Call POST '/sales/quote' @{ method = 'cash'; items = @(@{ product_id = 1; qty = 999 }) } $kc $ks
  Check 'quote stok kurang -> 422 pesan Indonesia' ($r.Code -eq 422 -and $r.Json.error -match 'Stok')
  $r = Call POST '/sales/quote' @{ method = 'cash'; items = @(@{ product_id = 1; qty = 1 }) } $null $ks
  Check 'quote tanpa CSRF -> 403' ($r.Code -eq 403)
  $r = Call GET '/shifts/summary' $null $null $ks
  Check 'ringkasan shift kasir: daftar transaksi, tanpa uang diharapkan' ($r.Code -eq 200 -and $r.Json.data.count -ge 1 -and $r.Text -notmatch 'expected|opening') $r.Text
  $r = Call GET '/system/status'
  Check 'status sistem publik (tanpa login)' ($r.Code -eq 200 -and $r.Json.data.ok -eq $true)
  $r = Call GET '/auth/me' $null $null $ks
  Check 'auth/me memuat status sistem' ($r.Code -eq 200 -and $r.Json.data.system.ok -eq $true)
  $r = Call GET '/system/plan' $null $null $ks
  Check 'kasir membuka rencana pembaruan -> 403' ($r.Code -eq 403)
  $r = Call POST '/system/migrate' @{ password = 'Sandi-Kasir-1' } $kc $ks
  Check 'kasir menjalankan pembaruan -> 403' ($r.Code -eq 403)
  mysql -u root kasirku_test -e "DELETE FROM schema_migrations WHERE version='005'; DELETE FROM settings WHERE k='held_expire_days';"
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 1 }) } $kc $ks
  Check 'database tertinggal: operasi tulis -> 503 db_outdated' ($r.Code -eq 503 -and $r.Json.code -eq 'db_outdated' -and $r.Json.error -match 'Database perlu diperbarui') $r.Text
  $r = Call GET '/auth/me' $null $null $ks
  Check 'database tertinggal: membaca tetap bisa, status memberi tahu frontend' ($r.Code -eq 200 -and $r.Json.data.system.code -eq 'db_outdated')
  $r = Call GET '/system/status'
  Check 'status publik menampilkan db_outdated' ($r.Json.data.ok -eq $false -and $r.Json.data.code -eq 'db_outdated')
  $r = Call GET '/system/plan' $null $null $ow
  Check 'Pemilik melihat daftar migrasi yang akan jalan' ($r.Code -eq 200 -and $r.Json.data.pending[0].version -eq '005') $r.Text
  $r = Call POST '/system/migrate' @{ password = 'salah-sekali' } $csrf $ow
  Check 'pembaruan dengan password salah -> 422' ($r.Code -eq 422 -and $r.Json.error -match 'Password salah')
  $r = Call POST '/system/migrate' @{ password = 'Sandi-Baru-99' } $csrf $ow
  Check 'pembaruan Pemilik + password -> 200, cadangan dibuat, migrasi 005 jalan' ($r.Code -eq 200 -and $r.Json.data.applied -contains '005' -and $r.Json.data.backup.file -match '^kasirku-.*\.sql$') $r.Text
  $r = Call POST '/sales' @{ method = 'cash'; received = 100000; items = @(@{ product_id = 1; qty = 1 }) } $kc $ks
  Check 'setelah pembaruan: transaksi normal lagi' ($r.Code -eq 200) $r.Text
  $bk = Get-ChildItem (Join-Path $Repo 'kasirku_data\backups') -Filter 'kasirku-*.sql' -ErrorAction SilentlyContinue | Select-Object -First 1
  Check 'berkas cadangan ada di folder cadangan' ($null -ne $bk)
  if ($bk) { $x = $null; try { $x = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/kasirku_data/backups/$($bk.Name)" -UseBasicParsing } catch { }; Check 'cadangan tidak terjangkau dari web (tidak berisi SQL)' ($null -eq $x -or $x.Content -notmatch 'CREATE TABLE') }
  "== Logout"
  $r = Call POST '/auth/logout' $null $csrf $ow
  Check 'logout -> 200' ($r.Code -eq 200)
  $r = Call GET '/auth/me' $null $null $ow
  Check 'setelah logout sesi tidak berlaku -> 401' ($r.Code -eq 401)
}
finally {
  if ($srv) { Stop-Process -Id $srv.Id -Force -ErrorAction SilentlyContinue }
}
"`nHasil smoke test HTTP: $pass lulus, $fail gagal"
if ($fail -gt 0) { exit 1 }
