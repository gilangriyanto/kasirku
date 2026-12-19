<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Data master produk. Produk tidak pernah dihapus, hanya dinonaktifkan.
 * Stok dan riwayat selalu dalam satuan dasar; satuan jual (roll, dus) hanya konversi saat input.
 */
final class ProductService
{
    public const PER_PAGE_MAX = 100;
    private const FIELDS_PRICE = ['price', 'cost', 'tiers'];

    // ---------------------------------------------------------------- baca

    /** Daftar berpaginasi. Kasir hanya melihat produk aktif dan tanpa harga beli. */
    public static function list(array $actor, array $q): array
    {
        Permissions::require($actor, 'product.read');
        $owner = ($actor['role'] ?? '') === 'owner';
        $page = max(1, (int) ($q['page'] ?? 1));
        $per = min(self::PER_PAGE_MAX, max(1, (int) ($q['per_page'] ?? 25)));
        $where = [];
        $params = [];

        $active = (string) ($q['active'] ?? '1');
        if (!$owner || $active === '1') {
            $where[] = 'p.active = 1';
        } elseif ($active === '0') {
            $where[] = 'p.active = 0';
        }
        $term = trim((string) ($q['q'] ?? ''));
        if ($term !== '') {
            $like = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term);
            // kode/barcode: cocok persis atau awalan (memakai index); nama: mengandung kata
            $where[] = '(p.barcode = ? OR p.code = ? OR p.code LIKE ? OR p.name LIKE ?)';
            array_push($params, $term, $term, $like . '%', '%' . $like . '%');
        }
        if (!empty($q['barcode'])) {
            $where[] = 'p.barcode = ?';
            $params[] = (string) $q['barcode'];
        }
        if (!empty($q['category_id'])) {
            $where[] = 'p.category_id = ?';
            $params[] = (int) $q['category_id'];
        }
        if (!empty($q['low_stock'])) {
            $where[] = 'p.min_stock > 0 AND p.stock <= p.min_stock';
        }
        $w = $where ? 'WHERE ' . implode(' AND ', $where) : '';
        $total = (int) Db::one("SELECT COUNT(*) c FROM products p $w", $params)['c'];
        $rows = Db::all(
            "SELECT p.*, c.name AS category, u.name AS unit FROM products p
             LEFT JOIN categories c ON c.id = p.category_id
             LEFT JOIN units u ON u.id = p.unit_id
             $w ORDER BY p.name, p.id LIMIT $per OFFSET " . (($page - 1) * $per),
            $params
        );
        return [
            'items' => self::decorate($rows, $owner),
            'total' => $total,
            'page' => $page,
            'per_page' => $per,
            'pages' => max(1, (int) ceil($total / $per)),
        ];
    }

    public static function get(array $actor, int $id): array
    {
        Permissions::require($actor, 'product.read');
        $row = Db::one(
            'SELECT p.*, c.name AS category, u.name AS unit FROM products p
             LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN units u ON u.id = p.unit_id WHERE p.id = ?',
            [$id]
        );
        if (!$row) {
            throw new DomainError('Produk tidak ditemukan.');
        }
        return self::decorate([$row], ($actor['role'] ?? '') === 'owner')[0];
    }

    private static function decorate(array $rows, bool $owner): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(fn($r) => (int) $r['id'], $rows);
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $tiers = [];
        foreach (Db::all("SELECT product_id, min_qty, price FROM price_tiers WHERE product_id IN ($marks) ORDER BY min_qty", $ids) as $t) {
            $tiers[(int) $t['product_id']][] = ['min_qty' => $t['min_qty'], 'price' => (int) $t['price']];
        }
        $units = [];
        foreach (Db::all("SELECT id, product_id, name, factor FROM product_units WHERE product_id IN ($marks) ORDER BY factor, name", $ids) as $u) {
            $units[(int) $u['product_id']][] = ['id' => (int) $u['id'], 'name' => $u['name'], 'factor' => $u['factor']];
        }
        $used = [];
        foreach (Db::all("SELECT DISTINCT product_id FROM stock_movements WHERE product_id IN ($marks)", $ids) as $m) {
            $used[(int) $m['product_id']] = true;
        }
        $out = [];
        foreach ($rows as $p) {
            $id = (int) $p['id'];
            $r = [
                'id' => $id,
                'code' => $p['code'],
                'barcode' => $p['barcode'],
                'name' => $p['name'],
                'category_id' => $p['category_id'] === null ? null : (int) $p['category_id'],
                'category' => $p['category'],
                'unit_id' => $p['unit_id'] === null ? null : (int) $p['unit_id'],
                'unit' => $p['unit'],
                'price' => (int) $p['price'],
                'allow_decimal' => (bool) (int) $p['allow_decimal'],
                'stock' => $p['stock'],
                'min_stock' => $p['min_stock'],
                'active' => (bool) (int) $p['active'],
                'tiers' => $tiers[$id] ?? [],
                'sell_units' => $units[$id] ?? [],
                'has_history' => isset($used[$id]),
            ];
            if ($owner) {
                $r['cost'] = $p['cost'];
            }
            $out[] = $r;
        }
        return $out;
    }

    // ---------------------------------------------------------------- tulis

    public static function create(array $actor, array $in): array
    {
        Permissions::require($actor, 'product.manage');
        return Db::tx(function () use ($actor, $in) {
            $f = self::normalize($in, null);
            $now = Db::now();
            if ($f['code'] === '') {
                do {
                    $f['code'] = 'P' . str_pad((string) Counter::next('PRODUK'), 6, '0', STR_PAD_LEFT);
                } while (Db::one('SELECT id FROM products WHERE code = ?', [$f['code']]));
            }
            self::assertUnique($f['code'], $f['barcode'], null);
            try {
                $id = Db::insert(
                    'INSERT INTO products (code, barcode, name, category_id, unit_id, cost, price, allow_decimal, min_stock, stock, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
                    [$f['code'], $f['barcode'], $f['name'], $f['category_id'], $f['unit_id'], Num::dec2($f['cost']), $f['price'], $f['allow_decimal'], Num::str($f['min_stock']), Num::str($f['stock']), $now, $now]
                );
            } catch (\PDOException $e) {
                throw self::duplicate($e);
            }
            self::writeChildren($id, $f);
            if ($f['stock'] > 0) {
                Db::run(
                    "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'initial', 'product', ?, 'Stok awal', ?, ?)",
                    [$id, Num::str($f['stock']), $id, $actor['id'], $now]
                );
            }
            Audit::log($actor, 'product_create', 'product', $id, null, self::snapshot($f));
            return self::get($actor, $id);
        });
    }

    /** Ubah sebagian atau seluruh field. tiers / sell_units, bila dikirim, MENGGANTI seluruh daftar. */
    public static function update(array $actor, int $id, array $in): array
    {
        Permissions::require($actor, 'product.manage');
        return Db::tx(function () use ($actor, $id, $in) {
            $cur = Db::lockProducts([$id])[$id] ?? null;
            if (!$cur) {
                throw new DomainError('Produk tidak ditemukan.');
            }
            $before = self::loadFull($id);
            $f = self::normalize($in, $before);
            $hasHistory = (bool) Db::one('SELECT id FROM stock_movements WHERE product_id = ? LIMIT 1', [$id]);
            if ($hasHistory && $f['unit_id'] !== $before['unit_id']) {
                throw new DomainError('Satuan dasar tidak bisa diubah karena produk ini sudah punya riwayat stok. Buat produk baru dengan satuan yang benar, atau ubah satuan jual/konversinya.');
            }
            self::assertUnique($f['code'], $f['barcode'], $id);
            try {
                Db::run(
                    'UPDATE products SET code=?, barcode=?, name=?, category_id=?, unit_id=?, cost=?, price=?, allow_decimal=?, min_stock=?, updated_at=? WHERE id=?',
                    [$f['code'], $f['barcode'], $f['name'], $f['category_id'], $f['unit_id'], Num::dec2($f['cost']), $f['price'], $f['allow_decimal'], Num::str($f['min_stock']), Db::now(), $id]
                );
            } catch (\PDOException $e) {
                throw self::duplicate($e);
            }
            if (array_key_exists('tiers', $in) || array_key_exists('sell_units', $in)) {
                if (array_key_exists('tiers', $in)) {
                    Db::run('DELETE FROM price_tiers WHERE product_id = ?', [$id]);
                }
                self::writeChildren($id, $f, array_key_exists('tiers', $in), array_key_exists('sell_units', $in));
            }
            $after = self::loadFull($id);
            self::auditDiff($actor, $id, $before, $after);
            return self::get($actor, $id);
        });
    }

    public static function setActive(array $actor, int $id, bool $active): array
    {
        Permissions::require($actor, 'product.manage');
        return Db::tx(function () use ($actor, $id, $active) {
            if (!(Db::lockProducts([$id])[$id] ?? null)) {
                throw new DomainError('Produk tidak ditemukan.');
            }
            $was = (int) Db::one('SELECT active FROM products WHERE id = ?', [$id])['active'];
            if ($was !== (int) $active) {
                Db::run('UPDATE products SET active = ?, updated_at = ? WHERE id = ?', [(int) $active, Db::now(), $id]);
                Audit::log($actor, $active ? 'product_activate' : 'product_deactivate', 'product', $id, ['active' => (bool) $was], ['active' => $active]);
            }
            return self::get($actor, $id);
        });
    }

    /** Kode internal EAN-13 berawalan 2 (rentang yang dicadangkan untuk pemakaian internal toko). */
    public static function generateBarcode(array $actor): array
    {
        Permissions::require($actor, 'product.manage');
        return Db::tx(function () {
            do {
                $body = '2' . str_pad((string) Counter::next('EAN'), 11, '0', STR_PAD_LEFT);
                $code = $body . self::ean13Check($body);
            } while (Db::one('SELECT id FROM products WHERE barcode = ?', [$code]));
            return ['barcode' => $code];
        });
    }

    public static function ean13Check(string $first12): int
    {
        $sum = 0;
        for ($i = 0; $i < 12; $i++) {
            $sum += (int) $first12[$i] * ($i % 2 === 0 ? 1 : 3);
        }
        return (10 - $sum % 10) % 10;
    }

    // ---------------------------------------------------------------- validasi

    /**
     * Gabungkan masukan dengan data lama (untuk update) lalu validasi. Mengembalikan field siap simpan.
     * Kuantitas dalam milli (int), uang int, cost float.
     */
    public static function normalize(array $in, ?array $old): array
    {
        $pick = fn(string $k, mixed $default) => array_key_exists($k, $in) ? $in[$k] : ($old[$k] ?? $default);

        $name = trim((string) $pick('name', ''));
        if ($name === '' || mb_strlen($name) > 150) {
            throw new DomainError('Nama produk wajib diisi (maksimal 150 karakter).');
        }
        $code = trim((string) $pick('code', ''));
        if (mb_strlen($code) > 64 || preg_match('/\s/', $code)) {
            throw new DomainError('Kode produk maksimal 64 karakter dan tidak boleh mengandung spasi.');
        }
        if ($old !== null && $code === '') {
            throw new DomainError('Kode produk tidak boleh dikosongkan.');
        }
        $barcode = $pick('barcode', null);
        $barcode = $barcode === null ? '' : trim((string) $barcode);
        if ($barcode !== '' && !preg_match('/^[A-Za-z0-9-]{4,32}$/', $barcode)) {
            throw new DomainError('Barcode 4 sampai 32 karakter huruf/angka/minus tanpa spasi.');
        }
        $decimal = (int) (bool) $pick('allow_decimal', false);

        $price = Num::money($pick('price', null), 'Harga jual');
        if ($price <= 0) {
            throw new DomainError('Harga jual harus lebih dari 0.');
        }
        $cost = Num::cost($pick('cost', 0), 'Harga beli');

        $minStock = Num::milli($pick('min_stock', 0));
        if ($minStock < 0) {
            throw new DomainError('Stok minimum tidak boleh minus.');
        }
        $stock = 0;
        if ($old === null) {
            $stock = Num::milli($in['stock'] ?? 0);
            if ($stock < 0) {
                throw new DomainError('Stok awal tidak boleh minus.');
            }
        }
        $whole = fn(int $m, string $what) => (!$decimal && $m % 1000 !== 0)
            ? throw new DomainError("$what harus bilangan bulat karena produk ini tidak boleh berqty desimal.")
            : null;
        $whole($minStock, 'Stok minimum');
        $whole($stock, 'Stok awal');
        if ($old !== null && !$decimal && Num::milli($old['stock']) % 1000 !== 0) {
            throw new DomainError('Stok saat ini berisi pecahan; selesaikan dulu sebelum menonaktifkan qty desimal.');
        }

        $categoryId = self::refId('categories', $pick('category_id', null), $old['category_id'] ?? null, 'Kategori');
        $unitId = self::refId('units', $pick('unit_id', null), $old['unit_id'] ?? null, 'Satuan');

        $tiers = [];
        $seen = [];
        foreach ((array) $pick('tiers', []) as $t) {
            if (!is_array($t)) {
                throw new DomainError('Harga bertingkat tidak valid.');
            }
            $m = Num::milli($t['min_qty'] ?? null);
            $p = Num::money($t['price'] ?? null, 'Harga bertingkat');
            if ($m <= 0 || $p <= 0) {
                throw new DomainError('Harga bertingkat: jumlah minimal dan harga harus lebih dari 0.');
            }
            $whole($m, 'Jumlah minimal harga bertingkat');
            if (isset($seen[$m])) {
                throw new DomainError('Harga bertingkat: jumlah minimal ' . Num::str($m) . ' muncul dua kali.');
            }
            $seen[$m] = true;
            $tiers[] = ['min_qty' => $m, 'price' => $p];
        }
        if (count($tiers) > 20) {
            throw new DomainError('Maksimal 20 harga bertingkat per produk.');
        }
        usort($tiers, fn($a, $b) => $a['min_qty'] <=> $b['min_qty']);

        $units = [];
        $names = [];
        foreach ((array) $pick('sell_units', []) as $u) {
            if (!is_array($u)) {
                throw new DomainError('Satuan jual tidak valid.');
            }
            $n = trim((string) ($u['name'] ?? ''));
            if ($n === '' || mb_strlen($n) > 50) {
                throw new DomainError('Nama satuan jual wajib diisi (maksimal 50 karakter).');
            }
            $fm = Num::milli($u['factor'] ?? null);
            if ($fm <= 0) {
                throw new DomainError("Faktor konversi satuan '$n' harus lebih dari 0.");
            }
            $whole($fm, "Faktor konversi satuan '$n'");
            $key = mb_strtolower($n);
            if (isset($names[$key])) {
                throw new DomainError("Satuan jual '$n' muncul dua kali.");
            }
            $names[$key] = true;
            $units[] = ['name' => $n, 'factor' => $fm];
        }
        if (count($units) > 10) {
            throw new DomainError('Maksimal 10 satuan jual per produk.');
        }

        return [
            'code' => $code, 'barcode' => $barcode === '' ? null : $barcode, 'name' => $name,
            'category_id' => $categoryId, 'unit_id' => $unitId, 'cost' => $cost, 'price' => $price,
            'allow_decimal' => $decimal, 'min_stock' => $minStock, 'stock' => $stock,
            'tiers' => $tiers, 'sell_units' => $units,
        ];
    }

    private static function refId(string $table, mixed $given, mixed $current, string $label): ?int
    {
        if ($given === null || $given === '' || $given === 0 || $given === '0') {
            return null;
        }
        $id = (int) $given;
        if ($current !== null && $id === (int) $current) {
            return $id; // tidak berubah: boleh walau sudah dinonaktifkan
        }
        if (!Db::one("SELECT id FROM `$table` WHERE id = ? AND active = 1", [$id])) {
            throw new DomainError("$label tidak ditemukan atau sudah nonaktif.");
        }
        return $id;
    }

    private static function assertUnique(string $code, ?string $barcode, ?int $exceptId): void
    {
        $x = $exceptId ?? 0;
        if (Db::one('SELECT id FROM products WHERE code = ? AND id <> ?', [$code, $x])) {
            throw new DomainError("Kode produk '$code' sudah dipakai produk lain.");
        }
        if ($barcode !== null && Db::one('SELECT id FROM products WHERE barcode = ? AND id <> ?', [$barcode, $x])) {
            throw new DomainError("Barcode '$barcode' sudah dipakai produk lain.");
        }
        if ($barcode !== null && Db::one('SELECT id FROM products WHERE code = ? AND id <> ?', [$barcode, $x])) {
            throw new DomainError("Barcode '$barcode' sama dengan kode produk lain.");
        }
    }

    private static function duplicate(\PDOException $e): \Throwable
    {
        if (($e->errorInfo[1] ?? 0) === 1062) {
            return new DomainError('Kode atau barcode sudah dipakai produk lain.');
        }
        return $e;
    }

    private static function writeChildren(int $id, array $f, bool $tiers = true, bool $units = true): void
    {
        if ($tiers) {
            foreach ($f['tiers'] as $t) {
                Db::run('INSERT INTO price_tiers (product_id, min_qty, price) VALUES (?,?,?)', [$id, Num::str($t['min_qty']), $t['price']]);
            }
        }
        if ($units) {
            Db::run('DELETE FROM product_units WHERE product_id = ?', [$id]);
            foreach ($f['sell_units'] as $u) {
                Db::run('INSERT INTO product_units (product_id, name, factor) VALUES (?,?,?)', [$id, $u['name'], Num::str($u['factor'])]);
            }
        }
    }

    // ---------------------------------------------------------------- audit

    private static function snapshot(array $f): array
    {
        return [
            'code' => $f['code'], 'barcode' => $f['barcode'], 'name' => $f['name'], 'category_id' => $f['category_id'], 'unit_id' => $f['unit_id'],
            'price' => $f['price'], 'cost' => Num::dec2($f['cost']), 'allow_decimal' => (bool) $f['allow_decimal'],
            'min_stock' => Num::str($f['min_stock']), 'stock' => Num::str($f['stock']),
            'tiers' => array_map(fn($t) => ['min_qty' => Num::str($t['min_qty']), 'price' => $t['price']], $f['tiers']),
            'sell_units' => array_map(fn($u) => ['name' => $u['name'], 'factor' => Num::str($u['factor'])], $f['sell_units']),
        ];
    }

    /** Bentuk datar produk (untuk membandingkan sebelum/sesudah). */
    private static function loadFull(int $id): array
    {
        $p = Db::one('SELECT * FROM products WHERE id = ?', [$id]);
        $tiers = Db::all('SELECT min_qty, price FROM price_tiers WHERE product_id = ? ORDER BY min_qty', [$id]);
        $units = Db::all('SELECT name, factor FROM product_units WHERE product_id = ? ORDER BY factor, name', [$id]);
        return [
            'code' => $p['code'], 'barcode' => $p['barcode'], 'name' => $p['name'],
            'category_id' => $p['category_id'] === null ? null : (int) $p['category_id'],
            'unit_id' => $p['unit_id'] === null ? null : (int) $p['unit_id'],
            'price' => (int) $p['price'], 'cost' => $p['cost'], 'allow_decimal' => (bool) (int) $p['allow_decimal'],
            'min_stock' => $p['min_stock'], 'stock' => $p['stock'],
            'tiers' => array_map(fn($t) => ['min_qty' => $t['min_qty'], 'price' => (int) $t['price']], $tiers),
            'sell_units' => array_map(fn($u) => ['name' => $u['name'], 'factor' => $u['factor']], $units),
        ];
    }

    private static function auditDiff(array $actor, int $id, array $before, array $after): void
    {
        $changed = [];
        foreach ($after as $k => $v) {
            if ($k === 'stock') {
                continue;
            }
            $a = in_array($k, ['cost', 'min_stock'], true) ? (float) $before[$k] : $before[$k];
            $b = in_array($k, ['cost', 'min_stock'], true) ? (float) $v : $v;
            if ($a != $b) {
                $changed[] = $k;
            }
        }
        if (!$changed) {
            return;
        }
        $pick = fn(array $src, array $keys) => array_intersect_key($src, array_flip($keys));
        $priceKeys = array_values(array_intersect($changed, self::FIELDS_PRICE));
        $rest = array_values(array_diff($changed, self::FIELDS_PRICE, ['min_stock']));
        if ($priceKeys) {
            Audit::log($actor, 'product_price_change', 'product', $id, $pick($before, $priceKeys), $pick($after, $priceKeys));
        }
        if (in_array('min_stock', $changed, true)) {
            Audit::log($actor, 'product_min_stock_change', 'product', $id, ['min_stock' => $before['min_stock']], ['min_stock' => $after['min_stock']]);
        }
        if ($rest) {
            Audit::log($actor, 'product_update', 'product', $id, $pick($before, $rest), $pick($after, $rest));
        }
    }
}