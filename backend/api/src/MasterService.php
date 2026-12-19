<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Data master selain produk: kategori, satuan dasar, pelanggan, supplier.
 * Aturan umum: yang sudah punya transaksi tidak bisa dihapus, hanya dinonaktifkan; yang belum bisa dihapus.
 */
final class MasterService
{
    public const GROUPS = ['umum', 'teknisi', 'kontraktor'];

    // ---------------------------------------------------------------- kategori & satuan

    public static function listSimple(array $actor, string $table, array $q): array
    {
        Permissions::require($actor, 'product.read');
        self::assertSimple($table);
        $owner = ($actor['role'] ?? '') === 'owner';
        $where = $owner && ($q['active'] ?? '1') === 'all' ? '' : ($owner && ($q['active'] ?? '') === '0' ? 'WHERE t.active = 0' : 'WHERE t.active = 1');
        return Db::all(
            "SELECT t.id, t.name, t.active, (SELECT COUNT(*) FROM products p WHERE p." . self::simpleRef($table) . " = t.id) AS products FROM `$table` t $where ORDER BY t.name",
            []
        );
    }

    private static function simpleRef(string $table): string
    {
        return $table === 'categories' ? 'category_id' : 'unit_id';
    }

    private static function assertSimple(string $table): void
    {
        if (!in_array($table, ['categories', 'units'], true)) {
            throw new \LogicException('Tabel tidak dikenal.');
        }
    }

    public static function createSimple(array $actor, string $table, array $in): array
    {
        Permissions::require($actor, 'master.manage');
        self::assertSimple($table);
        $name = self::name($in['name'] ?? '', $table === 'categories' ? 'Kategori' : 'Satuan', 80);
        return Db::tx(function () use ($actor, $table, $name) {
            self::assertFreeName($table, $name, null);
            $id = Db::insert("INSERT INTO `$table` (name) VALUES (?)", [$name]);
            Audit::log($actor, $table . '_create', $table, $id, null, ['name' => $name]);
            return self::oneSimple($table, $id);
        });
    }

    public static function updateSimple(array $actor, string $table, int $id, array $in): array
    {
        Permissions::require($actor, 'master.manage');
        self::assertSimple($table);
        $name = self::name($in['name'] ?? '', $table === 'categories' ? 'Kategori' : 'Satuan', 80);
        return Db::tx(function () use ($actor, $table, $id, $name) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            self::assertFreeName($table, $name, $id);
            if ($old['name'] !== $name) {
                Db::run("UPDATE `$table` SET name = ? WHERE id = ?", [$name, $id]);
                Audit::log($actor, $table . '_update', $table, $id, ['name' => $old['name']], ['name' => $name]);
            }
            return self::oneSimple($table, $id);
        });
    }

    public static function setActiveSimple(array $actor, string $table, int $id, bool $active): array
    {
        Permissions::require($actor, 'master.manage');
        self::assertSimple($table);
        return Db::tx(function () use ($actor, $table, $id, $active) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            if ((int) $old['active'] !== (int) $active) {
                Db::run("UPDATE `$table` SET active = ? WHERE id = ?", [(int) $active, $id]);
                Audit::log($actor, $table . ($active ? '_activate' : '_deactivate'), $table, $id, ['active' => (bool) $old['active']], ['active' => $active]);
            }
            return self::oneSimple($table, $id);
        });
    }

    public static function deleteSimple(array $actor, string $table, int $id): array
    {
        Permissions::require($actor, 'master.manage');
        self::assertSimple($table);
        return Db::tx(function () use ($actor, $table, $id) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            $n = (int) Db::one('SELECT COUNT(*) c FROM products WHERE ' . self::simpleRef($table) . ' = ?', [$id])['c'];
            if ($n > 0) {
                throw new DomainError("'{$old['name']}' dipakai $n produk, jadi tidak bisa dihapus. Nonaktifkan saja.");
            }
            Db::run("DELETE FROM `$table` WHERE id = ?", [$id]);
            Audit::log($actor, $table . '_delete', $table, $id, ['name' => $old['name']], null);
            return ['deleted' => true];
        });
    }

    private static function oneSimple(string $table, int $id): array
    {
        return Db::one(
            "SELECT t.id, t.name, t.active, (SELECT COUNT(*) FROM products p WHERE p." . self::simpleRef($table) . " = t.id) AS products FROM `$table` t WHERE t.id = ?",
            [$id]
        );
    }

    private static function assertFreeName(string $table, string $name, ?int $exceptId): void
    {
        if (Db::one("SELECT id FROM `$table` WHERE name = ? AND id <> ?", [$name, $exceptId ?? 0])) {
            throw new DomainError("Nama '$name' sudah dipakai.");
        }
    }

    // ---------------------------------------------------------------- pelanggan & supplier

    /** @param 'customers'|'suppliers' $table */
    public static function listParty(array $actor, string $table, array $q): array
    {
        Permissions::require($actor, $table === 'customers' ? 'customer.read' : 'supplier.manage');
        self::assertParty($table);
        $owner = ($actor['role'] ?? '') === 'owner';
        $page = max(1, (int) ($q['page'] ?? 1));
        $per = min(100, max(1, (int) ($q['per_page'] ?? 25)));
        $where = [];
        $params = [];
        $active = (string) ($q['active'] ?? '1');
        if (!$owner || $active === '1') {
            $where[] = 't.active = 1';
        } elseif ($active === '0') {
            $where[] = 't.active = 0';
        }
        $term = trim((string) ($q['q'] ?? ''));
        if ($term !== '') {
            $like = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term);
            $where[] = '(t.name LIKE ? OR t.phone LIKE ?)';
            array_push($params, '%' . $like . '%', $like . '%');
        }
        if ($table === 'customers' && !empty($q['group'])) {
            $where[] = 't.price_group = ?';
            $params[] = (string) $q['group'];
        }
        $w = $where ? 'WHERE ' . implode(' AND ', $where) : '';
        $total = (int) Db::one("SELECT COUNT(*) c FROM `$table` t $w", $params)['c'];
        $rows = Db::all("SELECT t.* FROM `$table` t $w ORDER BY t.name, t.id LIMIT $per OFFSET " . (($page - 1) * $per), $params);
        return [
            'items' => self::decorateParty($table, $rows),
            'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per)),
        ];
    }

    public static function getParty(array $actor, string $table, int $id): array
    {
        Permissions::require($actor, $table === 'customers' ? 'customer.read' : 'supplier.manage');
        self::assertParty($table);
        $row = Db::one("SELECT * FROM `$table` WHERE id = ?", [$id]);
        if (!$row) {
            throw new DomainError('Data tidak ditemukan.');
        }
        return self::decorateParty($table, [$row])[0];
    }

    private static function assertParty(string $table): void
    {
        if (!in_array($table, ['customers', 'suppliers'], true)) {
            throw new \LogicException('Tabel tidak dikenal.');
        }
    }

    /** Menambahkan saldo bon/hutang (dihitung dari faktur terbuka) dan penanda riwayat transaksi. */
    private static function decorateParty(string $table, array $rows): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(fn($r) => (int) $r['id'], $rows);
        $marks = implode(',', array_fill(0, count($ids), '?'));
        if ($table === 'customers') {
            $bal = Db::all("SELECT customer_id id, SUM(GREATEST(0, total - returned_total - paid_total)) b FROM sales WHERE method = 'bon' AND status = 'completed' AND customer_id IN ($marks) GROUP BY customer_id", $ids);
            $used = Db::all("SELECT DISTINCT customer_id id FROM sales WHERE customer_id IN ($marks)", $ids);
        } else {
            $bal = Db::all("SELECT supplier_id id, SUM(GREATEST(0, total - returned_total - paid_total)) b FROM purchases WHERE status = 'tempo' AND supplier_id IN ($marks) GROUP BY supplier_id", $ids);
            $used = Db::all("SELECT DISTINCT supplier_id id FROM purchases WHERE supplier_id IN ($marks)", $ids);
        }
        $bal = array_column($bal, 'b', 'id');
        $used = array_flip(array_column($used, 'id'));
        $out = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $row = [
                'id' => $id, 'name' => $r['name'], 'phone' => $r['phone'], 'address' => $r['address'],
                'active' => (bool) (int) $r['active'],
                'balance' => (int) ($bal[$id] ?? 0),
                'has_transactions' => isset($used[$id]),
            ];
            if ($table === 'customers') {
                $row['price_group'] = $r['price_group'];
                $row['credit_limit'] = $r['credit_limit'] === null ? null : (int) $r['credit_limit'];
            }
            $out[] = $row;
        }
        return $out;
    }

    public static function createParty(array $actor, string $table, array $in): array
    {
        self::assertParty($table);
        if ($table === 'customers') {
            self::requireCustomerWrite($actor, true, $in);
        } else {
            Permissions::require($actor, 'supplier.manage');
        }
        $f = self::partyFields($table, $in, null);
        return Db::tx(function () use ($actor, $table, $f) {
            $now = Db::now();
            if ($table === 'customers') {
                $id = Db::insert('INSERT INTO customers (name, phone, address, price_group, credit_limit, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', [$f['name'], $f['phone'], $f['address'], $f['price_group'], $f['credit_limit'], $now, $now]);
            } else {
                $id = Db::insert('INSERT INTO suppliers (name, phone, address, created_at, updated_at) VALUES (?,?,?,?,?)', [$f['name'], $f['phone'], $f['address'], $now, $now]);
            }
            Audit::log($actor, rtrim($table, 's') . '_create', rtrim($table, 's'), $id, null, $f);
            return self::getParty($actor, $table, $id);
        });
    }

    public static function updateParty(array $actor, string $table, int $id, array $in): array
    {
        self::assertParty($table);
        if ($table === 'customers') {
            self::requireCustomerWrite($actor, false, $in);
        } else {
            Permissions::require($actor, 'supplier.manage');
        }
        return Db::tx(function () use ($actor, $table, $id, $in) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            $f = self::partyFields($table, $in, $old);
            $cols = $table === 'customers' ? ['name', 'phone', 'address', 'price_group', 'credit_limit'] : ['name', 'phone', 'address'];
            $before = [];
            $after = [];
            foreach ($cols as $c) {
                if ((string) $old[$c] !== (string) $f[$c]) {
                    $before[$c] = $old[$c];
                    $after[$c] = $f[$c];
                }
            }
            if ($after) {
                $sets = implode(', ', array_map(fn($c) => "$c = ?", array_keys($after)));
                Db::run("UPDATE `$table` SET $sets, updated_at = ? WHERE id = ?", [...array_values($after), Db::now(), $id]);
                Audit::log($actor, rtrim($table, 's') . '_update', rtrim($table, 's'), $id, $before, $after);
            }
            return self::getParty($actor, $table, $id);
        });
    }

    public static function setActiveParty(array $actor, string $table, int $id, bool $active): array
    {
        self::assertParty($table);
        Permissions::require($actor, $table === 'customers' ? 'customer.manage' : 'supplier.manage');
        return Db::tx(function () use ($actor, $table, $id, $active) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            if ((int) $old['active'] !== (int) $active) {
                Db::run("UPDATE `$table` SET active = ?, updated_at = ? WHERE id = ?", [(int) $active, Db::now(), $id]);
                Audit::log($actor, rtrim($table, 's') . ($active ? '_activate' : '_deactivate'), rtrim($table, 's'), $id, ['active' => (bool) $old['active']], ['active' => $active]);
            }
            return self::getParty($actor, $table, $id);
        });
    }

    public static function deleteParty(array $actor, string $table, int $id): array
    {
        self::assertParty($table);
        Permissions::require($actor, $table === 'customers' ? 'customer.manage' : 'supplier.manage');
        return Db::tx(function () use ($actor, $table, $id) {
            $old = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$old) {
                throw new DomainError('Data tidak ditemukan.');
            }
            $has = $table === 'customers'
                ? (Db::one('SELECT id FROM sales WHERE customer_id = ? LIMIT 1', [$id]) || Db::one('SELECT id FROM held_carts WHERE customer_id = ? LIMIT 1', [$id]))
                : Db::one('SELECT id FROM purchases WHERE supplier_id = ? LIMIT 1', [$id]);
            if ($has) {
                throw new DomainError("'{$old['name']}' sudah punya transaksi, jadi tidak bisa dihapus (riwayat harus tetap utuh). Nonaktifkan saja.");
            }
            Db::run("DELETE FROM `$table` WHERE id = ?", [$id]);
            Audit::log($actor, rtrim($table, 's') . '_delete', rtrim($table, 's'), $id, ['name' => $old['name']], null);
            return ['deleted' => true];
        });
    }

    /** Kasir boleh membuat pelanggan hanya bila Pemilik mengaktifkan pengaturan cashier_add_customer. */
    private static function requireCustomerWrite(array $actor, bool $creating, array $in = []): void
    {
        if (($actor['role'] ?? '') === 'owner') {
            return;
        }
        if ($creating && Settings::bool('cashier_add_customer', false) && Permissions::can($actor, 'sale.create')) {
            // kasir hanya mengisi data dasar: nama, telepon, alamat
            if ((isset($in['price_group']) && $in['price_group'] !== 'umum') || (isset($in['credit_limit']) && $in['credit_limit'] !== '')) {
                throw new ForbiddenError('Grup harga dan batas bon hanya dapat diatur oleh Pemilik. Kasir hanya mengisi nama, telepon, dan alamat.');
            }
            return;
        }
        throw new ForbiddenError('Hanya Pemilik yang dapat mengelola data pelanggan.');
    }

    private static function partyFields(string $table, array $in, ?array $old): array
    {
        $pick = fn(string $k, string $d = '') => array_key_exists($k, $in) ? $in[$k] : ($old[$k] ?? $d);
        $name = self::name($pick('name'), $table === 'customers' ? 'Nama pelanggan' : 'Nama supplier', 120);
        $phone = trim((string) $pick('phone'));
        if ($phone !== '' && !preg_match('/^[0-9+\-\s()]{5,30}$/', $phone)) {
            throw new DomainError('Nomor telepon hanya boleh berisi angka, spasi, +, -, dan tanda kurung (5 sampai 30 karakter).');
        }
        $address = trim((string) $pick('address'));
        if (mb_strlen($address) > 255) {
            throw new DomainError('Alamat maksimal 255 karakter.');
        }
        $f = ['name' => $name, 'phone' => $phone, 'address' => $address];
        if ($table === 'customers') {
            $g = (string) $pick('price_group', 'umum');
            if (!in_array($g, self::GROUPS, true)) {
                throw new DomainError('Grup harga harus salah satu dari: ' . implode(', ', self::GROUPS) . '.');
            }
            $f['price_group'] = $g;
            if (array_key_exists('credit_limit', $in)) {
                $cl = $in['credit_limit'];
                if ($cl === null || $cl === '') {
                    $f['credit_limit'] = null;
                } else {
                    $cl = Num::money($cl, 'Batas bon');
                    if ($cl <= 0) {
                        throw new DomainError('Batas bon harus lebih dari 0 (kosongkan untuk tanpa batas).');
                    }
                    $f['credit_limit'] = $cl;
                }
            } else {
                $f['credit_limit'] = $old['credit_limit'] ?? null;
            }
        }
        return $f;
    }

    private static function name(mixed $v, string $label, int $max): string
    {
        $v = trim((string) $v);
        if ($v === '' || mb_strlen($v) > $max) {
            throw new DomainError("$label wajib diisi (maksimal $max karakter).");
        }
        return $v;
    }
}