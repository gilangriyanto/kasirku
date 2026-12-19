<?php
declare(strict_types=1);

namespace Kasirku;

final class CatalogService
{
    /** Daftar produk aktif untuk kasir. Harga beli (HPP) hanya terlihat oleh Pemilik. */
    public static function products(array $actor): array
    {
        Permissions::require($actor, 'product.read');
        $owner = $actor['role'] === 'owner';
        $tiers = [];
        foreach (Db::all('SELECT product_id, min_qty, price FROM price_tiers ORDER BY product_id, min_qty') as $t) {
            $tiers[(int) $t['product_id']][] = ['min_qty' => $t['min_qty'], 'price' => (int) $t['price']];
        }
        $out = [];
        $sql = 'SELECT p.*, c.name AS category, u.name AS unit FROM products p
                LEFT JOIN categories c ON c.id = p.category_id
                LEFT JOIN units u ON u.id = p.unit_id
                WHERE p.active = 1 ORDER BY p.name';
        foreach (Db::all($sql) as $p) {
            $row = [
                'id' => (int) $p['id'],
                'code' => $p['code'],
                'name' => $p['name'],
                'category' => $p['category'],
                'unit' => $p['unit'],
                'price' => (int) $p['price'],
                'allow_decimal' => (bool) (int) $p['allow_decimal'],
                'stock' => $p['stock'],
                'min_stock' => $p['min_stock'],
                'tiers' => $tiers[(int) $p['id']] ?? [],
            ];
            if ($owner) {
                $row['cost'] = $p['cost'];
            }
            $out[] = $row;
        }
        return $out;
    }
}
