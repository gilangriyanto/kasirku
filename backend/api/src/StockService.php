<?php
declare(strict_types=1);

namespace Kasirku;

final class StockService
{
    /** Penyesuaian manual: $delta positif menambah, negatif mengurangi. */
    public static function adjust(array $actor, int $productId, mixed $delta, string $reason): array
    {
        Permissions::require($actor, 'stock.adjust');
        $reason = trim($reason);
        if ($reason === '') {
            throw new DomainError('Pilih produk dan isi alasan penyesuaian.');
        }
        $d = Num::milli($delta);
        return Db::tx(function () use ($actor, $productId, $d, $reason) {
            $p = Db::lockProducts([$productId])[$productId] ?? null;
            if (!$p) {
                throw new DomainError('Pilih produk dan isi alasan penyesuaian.');
            }
            if ($d === 0 || (!(int) $p['allow_decimal'] && $d % 1000 !== 0)) {
                throw new DomainError('Jumlah tidak boleh nol dan harus bulat untuk produk ini.');
            }
            $before = Num::milli($p['stock']);
            if ($before + $d < 0) {
                throw new DomainError('Stok akhir tidak boleh minus.');
            }
            $now = Db::now();
            Db::run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', [Num::str($before + $d), $now, $productId]);
            Db::run(
                "INSERT INTO stock_movements (product_id, qty, type, ref_type, note, user_id, created_at) VALUES (?,?, 'adjustment', 'manual', ?, ?, ?)",
                [$productId, Num::str($d), substr($reason, 0, 255), $actor['id'], $now]
            );
            Audit::log($actor, 'stock_adjust', 'product', $productId, ['stock' => Num::str($before)], ['stock' => Num::str($before + $d), 'reason' => $reason]);
            return ['stock' => Num::str($before + $d)];
        });
    }

    /** Buka sesi opname: mengambil snapshot stok semua produk aktif. */
    public static function createCount(array $actor): array
    {
        Permissions::require($actor, 'stock.count');
        return Db::tx(function () use ($actor) {
            $no = Counter::number('OP');
            $id = Db::insert("INSERT INTO stock_counts (count_no, status, created_at, user_id) VALUES (?, 'draft', ?, ?)", [$no, Db::now(), $actor['id']]);
            Db::run(
                'INSERT INTO stock_count_rows (count_id, product_id, snapshot_qty, physical_qty) SELECT ?, id, stock, stock FROM products WHERE active = 1',
                [$id]
            );
            return ['id' => $id, 'count_no' => $no];
        });
    }

    /**
     * Simpan hitungan fisik. rows: [{product_id, physical, note?}].
     * Final: stok baru = stok sekarang + (fisik - snapshot), sehingga penjualan yang terjadi selama
     * penghitungan tidak tertimpa.
     */
    public static function saveCount(array $actor, int $countId, array $rows, bool $final): array
    {
        Permissions::require($actor, 'stock.count');
        return Db::tx(function () use ($actor, $countId, $rows, $final) {
            $count = Db::one('SELECT * FROM stock_counts WHERE id = ? FOR UPDATE', [$countId]);
            if (!$count) {
                throw new DomainError('Sesi opname tidak ditemukan.');
            }
            if ($count['status'] === 'final') {
                throw new DomainError('Opname ini sudah difinalisasi.');
            }
            $parsed = [];
            foreach ($rows as $r) {
                $pid = (int) ($r['product_id'] ?? 0);
                $phys = Num::milli($r['physical'] ?? null);
                if ($phys < 0) {
                    throw new DomainError('Stok fisik tidak boleh minus.');
                }
                $parsed[$pid] = ['phys' => $phys, 'note' => substr(trim((string) ($r['note'] ?? '')), 0, 255)];
            }
            $existing = [];
            foreach (Db::all('SELECT * FROM stock_count_rows WHERE count_id = ?', [$countId]) as $row) {
                $existing[(int) $row['product_id']] = $row;
            }
            foreach ($parsed as $pid => $r) {
                if (!isset($existing[$pid])) {
                    throw new DomainError('Produk tidak termasuk dalam sesi opname ini.');
                }
                Db::run('UPDATE stock_count_rows SET physical_qty = ?, note = ? WHERE count_id = ? AND product_id = ?', [Num::str($r['phys']), $r['note'], $countId, $pid]);
            }
            if (!$final) {
                return ['status' => 'draft'];
            }

            $products = Db::lockProducts(array_keys($existing));
            $now = Db::now();
            $changed = 0;
            foreach (Db::all('SELECT * FROM stock_count_rows WHERE count_id = ?', [$countId]) as $row) {
                $pid = (int) $row['product_id'];
                $p = $products[$pid] ?? null;
                if (!$p) {
                    continue;
                }
                $delta = Num::milli($row['physical_qty']) - Num::milli($row['snapshot_qty']);
                if ($delta === 0) {
                    continue;
                }
                $new = Num::milli($p['stock']) + $delta;
                if ($new < 0) {
                    throw new DomainError('Stok akhir ' . $p['name'] . ' menjadi minus. Periksa kembali hitungan fisik.');
                }
                Db::run('UPDATE products SET stock = ?, updated_at = ? WHERE id = ?', [Num::str($new), $now, $pid]);
                Db::run(
                    "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'opname', 'count', ?, ?, ?, ?)",
                    [$pid, Num::str($delta), $countId, $row['note'] !== '' ? $row['note'] : $count['count_no'], $actor['id'], $now]
                );
                $changed++;
            }
            Db::run("UPDATE stock_counts SET status = 'final', finalized_at = ? WHERE id = ?", [$now, $countId]);
            Audit::log($actor, 'stock_count_final', 'stock_count', $countId, null, ['changed' => $changed]);
            return ['status' => 'final', 'changed' => $changed];
        });
    }
}
