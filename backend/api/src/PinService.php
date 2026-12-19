<?php
declare(strict_types=1);

namespace Kasirku;

/** PIN Pemilik: dipakai untuk menyetujui diskon/retur/void oleh kasir. Disimpan ter-hash, tidak pernah ditampilkan. */
final class PinService
{
    public static function set(array $actor, string $password, string $pin): void
    {
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat mengatur PIN.');
        }
        $row = Db::one('SELECT password_hash FROM users WHERE id = ? AND active = 1', [(int) $actor['id']]);
        if (!$row || !password_verify($password, (string) $row['password_hash'])) {
            throw new DomainError('Password saat ini salah.');
        }
        self::assertValid($pin);
        Db::tx(function () use ($actor, $pin) {
            Db::run('UPDATE users SET pin_hash = ?, updated_at = ? WHERE id = ?', [password_hash($pin, PASSWORD_DEFAULT), Db::now(), (int) $actor['id']]);
            Audit::log($actor, 'pin_set', 'user', (int) $actor['id']);
        });
    }

    public static function assertValid(string $pin): void
    {
        if (!preg_match('/^\d{4,8}$/', $pin)) {
            throw new DomainError('PIN harus 4 sampai 8 angka.');
        }
        $weak = preg_match('/^(\d)\1+$/', $pin)
            || str_contains('0123456789', $pin)
            || str_contains('9876543210', $pin);
        if ($weak) {
            throw new DomainError('PIN terlalu mudah ditebak (misalnya 1234 atau 0000). Pilih PIN lain.');
        }
    }
}
