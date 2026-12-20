<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Transaksi ditahan: keranjang disimpan di server (per kasir; Pemilik melihat semua).
 * Menahan TIDAK mengurangi stok dan tidak mengunci harga. Saat dilanjutkan, harga dihitung ulang dan perubahan
 * (produk nonaktif, harga berubah, stok kurang) dikembalikan sebagai peringatan, bukan error.
 * Pembayaran tetap lewat SaleService::checkout (dengan held_id agar keranjang terhapus di transaksi yang sama).
 */
final class HeldCartService
{
    public const MAX_PER_USER = 20;

    /** Batas waktu terlama yang masih berlaku (null = tidak pernah kedaluwarsa). Pengaturan held_expire_days, awal 7 hari. */
    public static function cutoff(): ?string
    {
        $days = Settings::int('held_expire_days', 7);
        return $days > 0 ? Clock::now()->modify('-' . $days . ' days')->format('Y-m-d H:i:s') : null;
    }

    /** Hapus tahanan yang sudah kedaluwarsa (dipanggil Maintenance). Mengembalikan jumlah yang dihapus. */
    public static function purgeExpired(): int
    {
        $cut = self::cutoff();
        if ($cut === null) {
            return 0;
        }
        $n = Db::run('DELETE FROM held_carts WHERE created_at < ?', [$cut]);
        if ($n > 0) {
            Audit::log(null, 'held_cart_expire', 'held_cart', '', null, ['deleted' => $n]);
        }
        return $n;
    }

    /** Input: items[{product_id, qty, unit_id?, discount?}], customer_id?, discount_type?, discount_value?, note?, label? */
    public static function hold(array $actor, array $in): array
    {
        Permissions::require($actor, 'sale.create');
        return Db::tx(function () use ($actor, $in) {
            $raw = $in['items'] ?? null;
            if (!is_array($raw) || !$raw) {
                throw new DomainError('Keranjang masih kosong, tidak ada yang bisa ditahan.');
            }
            if ((int) Db::one('SELECT COUNT(*) c FROM held_carts WHERE user_id = ? AND created_at >= ?', [$actor['id'], self::cutoff() ?? '2000-01-01 00:00:00'])['c'] >= self::MAX_PER_USER) {
                throw new DomainError('Sudah ada ' . self::MAX_PER_USER . ' transaksi ditahan. Lanjutkan atau hapus sebagian dulu.');
            }
            $customerId = null;
            $customer = null;
            if (!empty($in['customer_id'])) {
                $customerId = (int) $in['customer_id'];
                $customer = Db::one('SELECT id, price_group FROM customers WHERE id = ? AND active = 1', [$customerId]);
                if (!$customer) {
                    throw new DomainError('Pelanggan tidak ditemukan.');
                }
            }
            $groupBp = Pricing::groupBp($customer['price_group'] ?? null);
            $items = [];
            foreach ($raw as $it) {
                if (!is_array($it)) {
                    throw new DomainError('Item keranjang tidak valid.');
                }
                $pid = (int) ($it['product_id'] ?? 0);
                $q = Num::milli($it['qty'] ?? null);
                $d = Num::money($it['discount'] ?? 0, 'Diskon item');
                if ($pid <= 0 || $q <= 0 || $d < 0) {
                    throw new DomainError('Item keranjang tidak valid (produk, jumlah, atau diskon).');
                }
                $p = Db::one('SELECT * FROM products WHERE id = ? AND active = 1', [$pid]);
                if (!$p) {
                    throw new DomainError('Produk tidak ditemukan atau sudah nonaktif.');
                }
                $unitId = (int) ($it['unit_id'] ?? 0);
                $base = self::baseQty($pid, $q, $unitId);
                $items[] = [
                    'product_id' => $pid,
                    'qty' => Num::str($q),
                    'unit_id' => $unitId > 0 ? $unitId : null,
                    'discount' => $d,
                    'name' => $p['name'],
                    'price_at_hold' => Pricing::unitPrice($p, $base, $groupBp)['price'],
                ];
            }
            $type = (string) ($in['discount_type'] ?? 'rp');
            $dv = $in['discount_value'] ?? 0;
            if (!in_array($type, ['rp', 'percent'], true) || !is_numeric($dv) || (float) $dv < 0) {
                throw new DomainError('Diskon tidak valid.');
            }
            $payload = [
                'items' => $items,
                'discount_type' => $type,
                'discount_value' => $dv,
                'note' => substr(trim((string) ($in['note'] ?? '')), 0, 255),
                'label' => substr(trim((string) ($in['label'] ?? '')), 0, 60),
            ];
            $id = Db::insert(
                'INSERT INTO held_carts (user_id, customer_id, payload, created_at) VALUES (?,?,?,?)',
                [$actor['id'], $customerId, json_encode($payload, JSON_UNESCAPED_UNICODE), Db::now()]
            );
            Audit::log($actor, 'held_cart_create', 'held_cart', $id, null, ['items' => count($items)]);
            return ['id' => $id, 'items' => count($items)];
        });
    }

    /** Kasir: miliknya saja. Pemilik: semua (dengan nama kasir). */
    public static function list(array $actor): array
    {
        Permissions::require($actor, 'sale.create');
        $owner = $actor['role'] === 'owner';
        $rows = Db::all(
            'SELECT h.id, h.user_id, u.name AS cashier_name, h.customer_id, c.name AS customer_name, h.payload, h.created_at
             FROM held_carts h JOIN users u ON u.id = h.user_id LEFT JOIN customers c ON c.id = h.customer_id'
            . ' WHERE h.created_at >= ?' . ($owner ? '' : ' AND h.user_id = ?') . ' ORDER BY h.created_at DESC, h.id DESC',
            $owner ? [self::cutoff() ?? '2000-01-01 00:00:00'] : [self::cutoff() ?? '2000-01-01 00:00:00', $actor['id']]
        );
        return array_map(function ($r) {
            $pl = json_decode((string) $r['payload'], true) ?: [];
            return [
                'id' => (int) $r['id'], 'user_id' => (int) $r['user_id'], 'cashier_name' => $r['cashier_name'],
                'customer_id' => $r['customer_id'] === null ? null : (int) $r['customer_id'], 'customer_name' => $r['customer_name'],
                'label' => $pl['label'] ?? '', 'item_count' => count($pl['items'] ?? []), 'created_at' => $r['created_at'],
            ];
        }, $rows);
    }

    /**
     * Membuka keranjang tahanan (baca saja; tidak mengubah apa pun). Harga dihitung ulang dengan harga SEKARANG.
     * @return array{id:int,customer_id:?int,items:array,discount_type:string,discount_value:mixed,note:string,label:string,warnings:array,subtotal:int}
     */
    public static function resume(array $actor, int $id): array
    {
        $h = self::owned($actor, $id);
        $pl = json_decode((string) $h['payload'], true) ?: [];
        $customer = $h['customer_id'] !== null ? Db::one('SELECT id, name, price_group FROM customers WHERE id = ? AND active = 1', [(int) $h['customer_id']]) : null;
        $warnings = [];
        if ($h['customer_id'] !== null && !$customer) {
            $warnings[] = 'Pelanggan pada transaksi ini sudah nonaktif; pilih pelanggan lain atau lanjutkan tanpa pelanggan.';
        }
        $groupBp = Pricing::groupBp($customer['price_group'] ?? null);
        $out = [];
        $subtotal = 0;
        foreach ($pl['items'] ?? [] as $it) {
            $p = Db::one('SELECT * FROM products WHERE id = ?', [(int) $it['product_id']]);
            if (!$p || !(int) $p['active']) {
                $warnings[] = ($it['name'] ?? 'Produk') . ' sudah nonaktif dan dikeluarkan dari keranjang.';
                continue;
            }
            $q = Num::milli($it['qty']);
            $base = self::baseQty((int) $p['id'], $q, (int) ($it['unit_id'] ?? 0), true);
            if ($base === null) {
                $warnings[] = 'Satuan jual ' . $p['name'] . ' sudah tidak ada; dikeluarkan dari keranjang.';
                continue;
            }
            $pr = Pricing::unitPrice($p, $base, $groupBp);
            if ((int) $it['price_at_hold'] !== $pr['price']) {
                $warnings[] = 'Harga ' . $p['name'] . ' berubah: Rp' . number_format((int) $it['price_at_hold'], 0, ',', '.') . ' menjadi Rp' . number_format($pr['price'], 0, ',', '.') . ' per satuan dasar. Harga baru dipakai.';
            }
            if ($base > Num::milli($p['stock'])) {
                $warnings[] = 'Stok ' . $p['name'] . ' kurang (tersedia ' . rtrim(rtrim((string) $p['stock'], '0'), '.') . '). Kurangi jumlahnya sebelum membayar.';
            }
            $gross = Num::line($pr['price'], $base);
            $subtotal += max(0, $gross - (int) $it['discount']);
            $out[] = [
                'product_id' => (int) $p['id'], 'name' => $p['name'], 'qty' => Num::str($q), 'unit_id' => $it['unit_id'] ?? null,
                'discount' => (int) $it['discount'], 'unit_price' => $pr['price'], 'price_source' => $pr['source'], 'stock' => $p['stock'],
            ];
        }
        if (!$out) {
            $warnings[] = 'Semua produk di transaksi ini sudah tidak tersedia.';
        }
        return [
            'id' => (int) $h['id'], 'customer_id' => $customer ? (int) $customer['id'] : null, 'items' => $out,
            'discount_type' => $pl['discount_type'] ?? 'rp', 'discount_value' => $pl['discount_value'] ?? 0,
            'note' => $pl['note'] ?? '', 'label' => $pl['label'] ?? '', 'warnings' => $warnings, 'subtotal' => $subtotal,
        ];
    }

    public static function discard(array $actor, int $id): array
    {
        return Db::tx(function () use ($actor, $id) {
            $h = self::owned($actor, $id, true);
            Db::run('DELETE FROM held_carts WHERE id = ?', [$id]);
            Audit::log($actor, 'held_cart_discard', 'held_cart', $id, ['owner' => (int) $h['user_id']], null);
            return ['ok' => true];
        });
    }

    /** Dipanggil SaleService::checkout di transaksi yang sama: keranjang tahanan habis saat penjualan sah. */
    public static function consume(array $actor, int $id): void
    {
        // kedaluwarsa tidak menghalangi: keranjang yang sudah terlanjur dibuka lalu dibayar tetap sah
        $h = self::owned($actor, $id, true, true);
        Db::run('DELETE FROM held_carts WHERE id = ?', [(int) $h['id']]);
    }

    private static function owned(array $actor, int $id, bool $lock = false, bool $ignoreExpiry = false): array
    {
        Permissions::require($actor, 'sale.create');
        $h = Db::one('SELECT * FROM held_carts WHERE id = ?' . ($lock ? ' FOR UPDATE' : ''), [$id]);
        if (!$h || ($actor['role'] !== 'owner' && (int) $h['user_id'] !== (int) $actor['id'])) {
            // kasir lain tidak boleh tahu bahwa keranjangnya ada
            throw new DomainError('Transaksi tahanan tidak ditemukan (mungkin sudah dibayar, dihapus, atau kedaluwarsa).');
        }
        $cut = self::cutoff();
        if (!$ignoreExpiry && $cut !== null && $h['created_at'] < $cut) {
            throw new DomainError('Transaksi tahanan ini sudah kedaluwarsa (lebih dari ' . Settings::int('held_expire_days', 7) . ' hari) dan tidak bisa dilanjutkan. Buat transaksi baru.');
        }
        return $h;
    }

    /** Qty dalam satuan dasar. $soft=true: kembalikan null bila satuan hilang (bukan error). */
    private static function baseQty(int $pid, int $q, int $unitId, bool $soft = false): ?int
    {
        if ($unitId <= 0) {
            return $q;
        }
        $u = Db::one('SELECT factor FROM product_units WHERE id = ? AND product_id = ?', [$unitId, $pid]);
        if (!$u) {
            if ($soft) {
                return null;
            }
            throw new DomainError('Satuan jual tidak ditemukan untuk produk ini.');
        }
        $prod = $q * Num::milli($u['factor']);
        if ($prod % 1000 !== 0) {
            if ($soft) {
                return null;
            }
            throw new DomainError('Hasil konversi satuan tidak valid (lebih dari 3 angka desimal).');
        }
        return intdiv($prod, 1000);
    }
}
