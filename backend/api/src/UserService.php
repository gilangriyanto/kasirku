<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Pengelolaan akun pengguna (hanya Pemilik). Password tidak pernah dikembalikan, dicatat, atau disimpan di
 * respons idempotency: Pemilik yang mengetik password sementara, server hanya menyimpan hash-nya.
 * Riwayat terikat ke ID pengguna (bukan nama), dan transaksi menyimpan snapshot nama kasir.
 */
final class UserService
{
    private const ROLES = ['owner', 'cashier'];

    public static function list(array $actor, array $q): array
    {
        Permissions::require($actor, 'user.manage');
        $where = ($q['active'] ?? 'all') === '1' ? 'WHERE active = 1' : (($q['active'] ?? 'all') === '0' ? 'WHERE active = 0' : '');
        return array_map([self::class, 'present'], Db::all("SELECT * FROM users $where ORDER BY active DESC, role, name, id"));
    }

    public static function get(array $actor, int $id): array
    {
        Permissions::require($actor, 'user.manage');
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$id]);
        if (!$u) {
            throw new DomainError('Pengguna tidak ditemukan.');
        }
        return self::present($u);
    }

    private static function present(array $u): array
    {
        return [
            'id' => (int) $u['id'], 'name' => $u['name'], 'username' => $u['username'], 'role' => $u['role'],
            'active' => (bool) (int) $u['active'], 'must_change_password' => (bool) (int) $u['must_change_password'],
            'has_pin' => $u['pin_hash'] !== null,
        ];
    }

    public static function create(array $actor, array $in): array
    {
        Permissions::require($actor, 'user.manage');
        $name = self::name($in['name'] ?? '');
        $username = self::username($in['username'] ?? '');
        $role = self::role($in['role'] ?? 'cashier');
        $password = (string) ($in['password'] ?? '');
        Auth::assertStrong($password);
        return Db::tx(function () use ($actor, $name, $username, $role, $password) {
            self::assertFreeUsername($username, null);
            $now = Db::now();
            $id = Db::insert(
                'INSERT INTO users (name, username, password_hash, role, must_change_password, created_at, updated_at) VALUES (?,?,?,?,1,?,?)',
                [$name, $username, password_hash($password, PASSWORD_DEFAULT), $role, $now, $now]
            );
            Audit::log($actor, 'user_create', 'user', $id, null, ['name' => $name, 'username' => $username, 'role' => $role]);
            return self::get($actor, $id);
        });
    }

    /** Ubah nama, username, atau role. Riwayat tidak terputus karena terikat ke ID. */
    public static function update(array $actor, int $id, array $in): array
    {
        Permissions::require($actor, 'user.manage');
        return Db::tx(function () use ($actor, $id, $in) {
            $old = self::lockWithOwners($id);
            $name = array_key_exists('name', $in) ? self::name($in['name']) : $old['name'];
            $username = array_key_exists('username', $in) ? self::username($in['username']) : $old['username'];
            $role = array_key_exists('role', $in) ? self::role($in['role']) : $old['role'];
            self::assertFreeUsername($username, $id);
            $demote = $old['role'] === 'owner' && $role !== 'owner';
            if ($demote && (int) $old['active'] === 1) {
                self::assertNotLastOwner($id, 'diturunkan menjadi kasir');
            }
            $before = [];
            $after = [];
            foreach (['name' => $name, 'username' => $username, 'role' => $role] as $k => $v) {
                if ($old[$k] !== $v) {
                    $before[$k] = $old[$k];
                    $after[$k] = $v;
                }
            }
            if ($after) {
                Db::run('UPDATE users SET name = ?, username = ?, role = ?, pin_hash = ?, updated_at = ? WHERE id = ?', [$name, $username, $role, $demote ? null : $old['pin_hash'], Db::now(), $id]);
                if (isset($after['username'])) {
                    Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]); // username berubah: login ulang
                }
                Audit::log($actor, 'user_update', 'user', $id, $before, $after);
            }
            return self::get($actor, $id);
        });
    }

    /** Pemilik menetapkan password sementara; pengguna wajib menggantinya saat login berikutnya. */
    public static function resetPassword(array $actor, int $id, string $password): array
    {
        Permissions::require($actor, 'user.manage');
        if ($id === (int) $actor['id']) {
            throw new DomainError('Untuk mengganti password Anda sendiri, gunakan menu Ganti Password.');
        }
        Auth::assertStrong($password);
        return Db::tx(function () use ($actor, $id, $password) {
            $u = Db::one('SELECT * FROM users WHERE id = ? FOR UPDATE', [$id]);
            if (!$u) {
                throw new DomainError('Pengguna tidak ditemukan.');
            }
            Db::run('UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = ? WHERE id = ?', [password_hash($password, PASSWORD_DEFAULT), Db::now(), $id]);
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]);
            Db::run('DELETE FROM login_attempts WHERE username = ? OR username = ?', [$u['username'], 'pin:' . $id]);
            Audit::log($actor, 'user_reset_password', 'user', $id, null, ['username' => $u['username']]);
            return self::get($actor, $id);
        });
    }

    public static function setActive(array $actor, int $id, bool $active): array
    {
        Permissions::require($actor, 'user.manage');
        return Db::tx(function () use ($actor, $id, $active) {
            $old = self::lockWithOwners($id);
            if ((int) $old['active'] === (int) $active) {
                return self::get($actor, $id);
            }
            if (!$active) {
                if ($id === (int) $actor['id']) {
                    throw new DomainError('Anda tidak bisa menonaktifkan akun Anda sendiri.');
                }
                if ($old['role'] === 'owner') {
                    self::assertNotLastOwner($id, 'dinonaktifkan');
                }
                if (ShiftService::activeFor($id)) {
                    throw new DomainError('Pengguna ini masih punya shift yang terbuka. Minta ia menutup shift dulu (uang laci harus dihitung).');
                }
                Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]);
            }
            Db::run('UPDATE users SET active = ?, updated_at = ? WHERE id = ?', [(int) $active, Db::now(), $id]);
            Audit::log($actor, $active ? 'user_activate' : 'user_deactivate', 'user', $id, ['active' => (bool) $old['active']], ['active' => $active]);
            return self::get($actor, $id);
        });
    }

    // ---------------------------------------------------------------- helper

    /** Kunci baris target dan semua Pemilik aktif (urut id) supaya dua perubahan bersamaan tidak saling melewati aturan "Pemilik terakhir". */
    private static function lockWithOwners(int $id): array
    {
        $rows = Db::all("SELECT * FROM users WHERE id = ? OR (role = 'owner' AND active = 1) ORDER BY id FOR UPDATE", [$id]);
        foreach ($rows as $r) {
            if ((int) $r['id'] === $id) {
                return $r;
            }
        }
        throw new DomainError('Pengguna tidak ditemukan.');
    }

    private static function assertNotLastOwner(int $id, string $verb): void
    {
        $others = (int) Db::one("SELECT COUNT(*) c FROM users WHERE role = 'owner' AND active = 1 AND id <> ?", [$id])['c'];
        if ($others < 1) {
            throw new DomainError("Pemilik terakhir tidak boleh $verb. Jadikan pengguna lain sebagai Pemilik dulu.");
        }
    }

    private static function name(mixed $v): string
    {
        $v = trim((string) $v);
        if ($v === '' || mb_strlen($v) > 100) {
            throw new DomainError('Nama wajib diisi (maksimal 100 karakter).');
        }
        return $v;
    }

    private static function username(mixed $v): string
    {
        $v = mb_strtolower(trim((string) $v));
        if (!preg_match('/^[a-z0-9._-]{3,50}$/', $v)) {
            throw new DomainError('Username 3 sampai 50 karakter: huruf kecil, angka, titik, minus, atau garis bawah.');
        }
        return $v;
    }

    private static function role(mixed $v): string
    {
        if (!in_array($v, self::ROLES, true)) {
            throw new DomainError('Role harus owner (Pemilik) atau cashier (Kasir).');
        }
        return (string) $v;
    }

    private static function assertFreeUsername(string $username, ?int $exceptId): void
    {
        if (Db::one('SELECT id FROM users WHERE username = ? AND id <> ?', [$username, $exceptId ?? 0])) {
            throw new DomainError("Username '$username' sudah dipakai.");
        }
    }
}