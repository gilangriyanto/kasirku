<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Autentikasi berbasis token sesi acak di cookie httpOnly.
 * Di database hanya disimpan hash SHA-256 token, bukan token aslinya.
 */
final class Auth
{
    public const COOKIE = 'kasirku_sid';
    private const TTL = 12 * 3600;
    private const MAX_PAIR_FAILS = 5;     // per username + IP dalam 15 menit
    private const MAX_IP_FAILS = 30;      // per IP dalam 15 menit (toko berbagi satu IP)
    public const MIN_PASSWORD = 8;

    public static function ip(): string
    {
        return substr((string) ($_SERVER['REMOTE_ADDR'] ?? 'cli'), 0, 45);
    }

    /** @return array{0: array, 1: string} [user, token] */
    public static function login(string $username, string $password): array
    {
        $username = trim($username);
        $ip = self::ip();
        $since = Clock::now()->modify('-900 seconds')->format('Y-m-d H:i:s');
        $pair = (int) Db::one('SELECT COUNT(*) c FROM login_attempts WHERE created_at >= ? AND username = ? AND ip = ?', [$since, $username, $ip])['c'];
        $byIp = (int) Db::one('SELECT COUNT(*) c FROM login_attempts WHERE created_at >= ? AND ip = ?', [$since, $ip])['c'];
        if ($pair >= self::MAX_PAIR_FAILS || $byIp >= self::MAX_IP_FAILS) {
            throw new TooManyAttempts('Terlalu banyak percobaan login. Coba lagi dalam 15 menit.');
        }

        $user = $username === '' ? null : Db::one('SELECT * FROM users WHERE username = ?', [$username]);
        if (!$user || !(int) $user['active'] || !password_verify($password, $user['password_hash'])) {
            Db::run('INSERT INTO login_attempts (username, ip, created_at) VALUES (?,?,?)', [substr($username, 0, 50), $ip, Db::now()]);
            throw new AuthError('Username atau password salah, atau akun tidak aktif.');
        }

        Db::run('DELETE FROM login_attempts WHERE username = ?', [$username]);
        if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
            Db::run('UPDATE users SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), $user['id']]);
        }
        $token = bin2hex(random_bytes(32));
        $csrf = bin2hex(random_bytes(16));
        $now = Db::now();
        Db::run(
            'INSERT INTO sessions (id_hash, user_id, csrf, created_at, last_seen, expires_at, ip, ua) VALUES (?,?,?,?,?,?,?,?)',
            [
                hash('sha256', $token), $user['id'], $csrf, $now, $now,
                Clock::now()->modify('+' . self::TTL . ' seconds')->format('Y-m-d H:i:s'), $ip, substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 255),
            ]
        );
        if (random_int(1, 50) === 1) {
            Db::run('DELETE FROM sessions WHERE expires_at < ?', [$now]);
        }
        Audit::log(['id' => $user['id']], 'login', 'user', (int) $user['id']);
        return [self::publicUser($user, $csrf), $token];
    }

    public static function userFromToken(string $token): ?array
    {
        if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
            return null;
        }
        $row = Db::one(
            'SELECT s.csrf, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?',
            [hash('sha256', $token)]
        );
        if (!$row || !(int) $row['active'] || $row['expires_at'] < Db::now()) {
            return null;
        }
        return self::publicUser($row, $row['csrf']);
    }

    public static function currentUser(): ?array
    {
        return self::userFromToken((string) ($_COOKIE[self::COOKIE] ?? ''));
    }

    public static function logout(string $token): void
    {
        Db::run('DELETE FROM sessions WHERE id_hash = ?', [hash('sha256', $token)]);
    }

    public static function checkCsrf(array $user): void
    {
        $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
        if ($user['csrf'] === null || !hash_equals((string) $user['csrf'], $sent)) {
            throw new ForbiddenError('Token keamanan tidak valid. Muat ulang halaman.');
        }
    }

    public static function changePassword(array $user, string $current, string $new, ?string $keepToken = null): void
    {
        $row = Db::one('SELECT password_hash FROM users WHERE id = ?', [$user['id']]);
        if (!$row || !password_verify($current, $row['password_hash'])) {
            throw new DomainError('Password saat ini salah.');
        }
        self::assertStrong($new);
        if ($new === $current) {
            throw new DomainError('Password baru harus berbeda dari yang lama.');
        }
        Db::tx(function () use ($user, $new, $keepToken) {
            Db::run(
                'UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?',
                [password_hash($new, PASSWORD_DEFAULT), Db::now(), $user['id']]
            );
            if ($keepToken !== null) {
                Db::run('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?', [$user['id'], hash('sha256', $keepToken)]);
            } else {
                Db::run('DELETE FROM sessions WHERE user_id = ?', [$user['id']]);
            }
            Audit::log($user, 'password_change', 'user', (int) $user['id']);
        });
    }

    /**
     * Konfirmasi password untuk tindakan berbahaya (mis. perbarui database). Dibatasi 5 salah per 15 menit per akun.
     * @throws DomainError bila salah, TooManyAttempts bila terlalu sering salah
     */
    public static function reauthenticate(array $user, string $password): void
    {
        $tag = 'reauth:' . (int) $user['id'];
        $since = Clock::now()->modify('-900 seconds')->format('Y-m-d H:i:s');
        if ((int) Db::one('SELECT COUNT(*) c FROM login_attempts WHERE created_at >= ? AND username = ?', [$since, $tag])['c'] >= self::MAX_PAIR_FAILS) {
            throw new TooManyAttempts('Terlalu banyak password salah. Coba lagi dalam 15 menit.');
        }
        $row = Db::one('SELECT password_hash FROM users WHERE id = ?', [$user['id']]);
        if ($password === '' || !$row || !password_verify($password, $row['password_hash'])) {
            Db::run('INSERT INTO login_attempts (username, ip, created_at) VALUES (?,?,?)', [$tag, self::ip(), Db::now()]);
            throw new DomainError('Password salah. Masukkan password akun Anda untuk melanjutkan.');
        }
        Db::run('DELETE FROM login_attempts WHERE username = ?', [$tag]);
    }

    public static function assertStrong(string $password): void
    {
        if (mb_strlen($password) < self::MIN_PASSWORD) {
            throw new DomainError('Password minimal ' . self::MIN_PASSWORD . ' karakter.');
        }
        if (in_array(strtolower($password), ['12345678', 'password', '123456789', 'qwertyui'], true)) {
            throw new DomainError('Password terlalu mudah ditebak.');
        }
    }

    private static function publicUser(array $row, ?string $csrf): array
    {
        return [
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'username' => $row['username'],
            'role' => $row['role'],
            'must_change_password' => (bool) (int) $row['must_change_password'],
            'csrf' => $csrf,
        ];
    }
}
