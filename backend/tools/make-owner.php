<?php
// Membuat SQL untuk akun Pemilik pertama. Jalankan di komputer sendiri (bukan di hosting):
//   php make-owner.php "Nama Pemilik" username "PasswordSementara123"
// Salin hasilnya ke tab SQL di phpMyAdmin. Password hanya sementara: wajib diganti saat login pertama.
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("Jalankan lewat command line.\n");
}
[, $name, $username, $password] = $argv + [null, null, null, null];
if (!$name || !$username || !$password) {
    exit("Pemakaian: php make-owner.php \"Nama\" username \"Password\"\n");
}
if (strlen($password) < 8) {
    exit("Password minimal 8 karakter.\n");
}
if (!preg_match('/^[A-Za-z0-9._-]{3,50}$/', $username)) {
    exit("Username hanya huruf, angka, titik, minus, underscore (3-50 karakter).\n");
}
$q = static fn(string $s): string => "'" . str_replace(["\\", "'"], ["\\\\", "''"], $s) . "'";
$now = date('Y-m-d H:i:s');
echo "INSERT INTO users (name, username, password_hash, role, active, must_change_password, created_at, updated_at) VALUES ("
    . $q($name) . ', ' . $q($username) . ', ' . $q(password_hash($password, PASSWORD_DEFAULT))
    . ", 'owner', 1, 1, '$now', '$now');\n";
