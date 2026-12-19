<?php
declare(strict_types=1);

namespace Kasirku;

/** Satu-satunya tempat harga jual satuan dihitung (kasir, transaksi ditahan, pratinjau). */
final class Pricing
{
    /** Diskon grup pelanggan dalam basis point (1% = 100). Pengaturan group_discount_<grup>, awal 0. */
    public static function groupBp(?string $group): int
    {
        if ($group === null || !in_array($group, MasterService::GROUPS, true)) {
            return 0;
        }
        $v = Settings::str('group_discount_' . $group, '0');
        return is_numeric($v) ? max(0, min(10000, (int) round((float) $v * 100))) : 0;
    }

    /**
     * Harga satuan untuk jumlah $qMilli. Bila harga grosir (tier) dan diskon grup sama-sama berlaku,
     * dipakai yang TERENDAH (tidak ditumpuk).
     * @return array{price:int,list:int,source:string} source: normal | tier | group
     */
    public static function unitPrice(array $product, int $qMilli, int $groupBp = 0): array
    {
        $list = (int) $product['price'];
        $tier = Db::one(
            'SELECT price FROM price_tiers WHERE product_id = ? AND min_qty <= ? ORDER BY min_qty DESC LIMIT 1',
            [(int) $product['id'], Num::str($qMilli)]
        );
        $t = $tier ? (int) $tier['price'] : $list;
        $g = $groupBp > 0 ? (int) round($list * (10000 - $groupBp) / 10000) : $list;
        if ($g < $t) {
            return ['price' => $g, 'list' => $list, 'source' => 'group'];
        }
        return ['price' => $t, 'list' => $list, 'source' => $t < $list ? 'tier' : 'normal'];
    }
}
