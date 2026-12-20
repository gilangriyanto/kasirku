<?php
// Salin file ini menjadi config.php lalu isi sesuai database di cPanel.
// Lebih aman lagi: simpan sebagai ../kasirku-config.php (satu level DI LUAR public_html).
// JANGAN pernah meng-commit config.php ke git.
return [
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'cpanelusername_kasirku',
        'user' => 'cpanelusername_kasirku',
        'pass' => 'GANTI_DENGAN_PASSWORD_DATABASE',
    ],
    // Folder cadangan database (dibuat otomatis sebelum pembaruan skema). Isi path DI LUAR public_html, mis. '/home/USER/kasirku_data/backups'.
    // Bila dikosongkan, dipakai <folder data>/backups (folder data = kasirku_data sejajar public_html, lihat bootstrap.php).
    // 'backup_dir' => '/home/cpanelusername/kasirku_data/backups',
    // true hanya saat pengembangan: menampilkan pesan error teknis di respons API.
    'debug' => false,
];
