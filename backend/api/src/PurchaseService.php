<?php
declare(strict_types=1);

namespace Kasirku;

final class PurchaseService
{
    /** Input: supplier_id, items[{product_id, qty, unit_cost}], status ('paid'|'tempo'), due_date?, pay_method?, note? */
    public static function create(array $actor, array $in): array
    {
        Permissions::require($actor, 'purchase.create');
        return Db::tx(function () use ($actor, $in) {
            $supplierId = (int) ($in['supplier_id'] ?? 0);
            if (!Db::one('SELECT id FROM suppliers WHERE id = ? AND active = 1', [$supplierId])) {
                throw new DomainError('Pilih supplier.');
            }
            $status = (string) ($in['status'] ?? 'paid');
            if (!in_array($status, ['paid', 'tempo'], true)) {
                throw new DomainError('Status pembayaran tidak valid.');
            }
            $due = null;
            if ($status === 'tempo') {
                $due = (string) ($in['due_date'] ?? '');
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $due) || strtotime($due) === false) {
                    throw new DomainError('Tanggal jatuh tempo wajib untuk pembelian tempo.');
                }
            }
            $payMethod = null;
            if ($status === 'paid') {
                $payMethod = (string) ($in['pay_method'] ?? 'cash');
                if (!in_array($payMethod, ['cash', 'qris', 'transfer'], true)) {
                    throw new DomainError('Metode pembayaran tidak valid.');
                }
            }
            $raw = $in['items'] ?? null;
            if (!is_array($raw) || !$raw) {
                throw new DomainError('Pilih produk yang dibeli.');
            }
            $parsed = [];
            foreach ($raw as $it) {
                $pid = (int) ($it['product_id'] ?? 0);
                $q = Num::milli($it['qty'] ?? null);
                if ($pid <= 0 || $q <= 0) {
                    throw new DomainError('Jumlah minimal lebih dari 0.');
                }
                $parsed[] = ['pid' => $pid, 'q' => $q, 'cost' => Num::cost($it['unit_cost'] ?? null)];
            }
            $products = Db::lockProducts(array_column($parsed, 'pid'));
            // keadaan stok & HPP berjalan, supaya baris produk sama diproses berurutan
            $state = [];
            foreach ($products as $id => $p) {
                $state[$id] = ['stock' => Num::milli($p['stock']), 'cost' => (float) $p['cost']];
            }

            $now = Db::now();
            $poNo = Counter::number('PO');
            $shift = ShiftService::activeFor((int) $actor['id']);
            $total = 0;
            $rows = [];
            foreach ($parsed as $l) {
                $p = $products[$l['pid']] ?? null;
                if (!$p || !(int) $p['active']) {
                    throw new DomainError('Produk tidak ditemukan atau nonaktif.');
                }
                if (!(int) $p['allow_decimal'] && $l['q'] % 1000 !== 0) {
                    throw new DomainError($p['name'] . ' hanya dapat dibeli dalam jumlah bulat.');
                }
                $lineTotal = Num::line($l['cost'], $l['q']);
                $total += $lineTotal;
                // HPP rata-rata bergerak
                $s = &$state[$l['pid']];
                $newStock = $s['stock'] + $l['q'];
                $s['cost'] = $s['stock'] > 0
                    ? round(($s['stock'] * $s['cost'] + $l['q'] * $l['cost']) / $newStock, 2)
                    : $l['cost'];
                $s['stock'] = $newStock;
                unset($s);
                $rows[] = $l + ['line' => $lineTotal];
            }

            $purchaseId = Db::insert(
                'INSERT INTO purchases (po_no, supplier_id, purchased_at, status, pay_method, due_date, total, paid_total, user_id, note) VALUES (?,?,?,?,?,?,?,?,?,?)',
                [$poNo, $supplierId, $now, $status, $payMethod, $due, $total, $status === 'paid' ? $total : 0, $actor['id'], substr(trim((string) ($in['note'] ?? '')), 0, 255)]
            );
            foreach ($rows as $r) {
                Db::insert(
                    'INSERT INTO purchase_items (purchase_id, product_id, product_code, product_name, qty, unit_cost, line_total) VALUES (?,?,?,?,?,?,?)',
                    [$purchaseId, $r['pid'], $products[$r['pid']]['code'], $products[$r['pid']]['name'], Num::str($r['q']), Num::dec2($r['cost']), $r['line']]
                );
                Db::run(
                    "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'purchase', 'purchase', ?, ?, ?, ?)",
                    [$r['pid'], Num::str($r['q']), $purchaseId, $poNo, $actor['id'], $now]
                );
            }
            foreach ($state as $pid => $s) {
                Db::run('UPDATE products SET stock = ?, cost = ?, updated_at = ? WHERE id = ?', [Num::str($s['stock']), Num::dec2($s['cost']), $now, $pid]);
            }
            if ($status === 'paid' && $payMethod === 'cash') {
                CashService::system('out', 'Pembelian', $poNo, $total, $shift['id'] ?? null, 'purchase', $purchaseId, (int) $actor['id']);
            }
            Audit::log($actor, 'purchase_create', 'purchase', $purchaseId, null, ['po' => $poNo, 'total' => $total, 'status' => $status]);
            return Db::one('SELECT * FROM purchases WHERE id = ?', [$purchaseId]) + [
                'items' => Db::all('SELECT * FROM purchase_items WHERE purchase_id = ?', [$purchaseId]),
            ];
        });
    }

    public static function returnItem(array $actor, int $purchaseItemId, mixed $qtyIn): array
    {
        Permissions::require($actor, 'purchase.return');
        return Db::tx(function () use ($actor, $purchaseItemId, $qtyIn) {
            $item = Db::one('SELECT * FROM purchase_items WHERE id = ? FOR UPDATE', [$purchaseItemId]);
            if (!$item) {
                throw new DomainError('Item pembelian tidak ditemukan.');
            }
            $purchase = Db::one('SELECT * FROM purchases WHERE id = ? FOR UPDATE', [$item['purchase_id']]);
            $product = Db::lockProducts([(int) $item['product_id']])[(int) $item['product_id']] ?? null;
            if (!$purchase || !$product) {
                throw new DomainError('Data pembelian tidak ditemukan.');
            }
            $q = Num::milli($qtyIn);
            $boughtQ = Num::milli($item['qty']);
            $retQ = Num::milli($item['returned_qty']);
            if ($q <= 0 || $q > $boughtQ - $retQ || $q > Num::milli($product['stock'])) {
                throw new DomainError('Jumlah retur tidak valid atau stok tidak mencukupi.');
            }
            if (!(int) $product['allow_decimal'] && $q % 1000 !== 0) {
                throw new DomainError('Jumlah retur harus bilangan bulat.');
            }
            $lineTotal = (int) $item['line_total'];
            $already = (int) $item['returned_amount'];
            $amount = ($retQ + $q === $boughtQ) ? $lineTotal - $already : (int) round($lineTotal * $q / $boughtQ);
            $amount = max(0, min($amount, $lineTotal - $already));

            $outstanding = max(0, (int) $purchase['total'] - (int) $purchase['returned_total'] - (int) $purchase['paid_total']);
            $debtReduction = min($amount, $outstanding);
            $cashIn = $amount - $debtReduction;
            $now = Db::now();
            $shift = ShiftService::activeFor((int) $actor['id']);

            Db::run('UPDATE purchase_items SET returned_qty = returned_qty + ?, returned_amount = returned_amount + ? WHERE id = ?', [Num::str($q), $amount, $purchaseItemId]);
            Db::run('UPDATE purchases SET returned_total = returned_total + ? WHERE id = ?', [$amount, $purchase['id']]);
            Db::run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [Num::str($q), $now, $product['id']]);
            Db::run(
                "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'purchase_return', 'purchase', ?, ?, ?, ?)",
                [$product['id'], Num::str(-$q), $purchase['id'], $purchase['po_no'], $actor['id'], $now]
            );
            if ($cashIn > 0 && ($purchase['pay_method'] === null || $purchase['pay_method'] === 'cash')) {
                CashService::system('in', 'Retur Pembelian', $purchase['po_no'], $cashIn, $shift['id'] ?? null, 'purchase_return', (int) $purchase['id'], (int) $actor['id']);
            }
            Audit::log($actor, 'purchase_return', 'purchase', (int) $purchase['id'], null, ['item' => $purchaseItemId, 'qty' => Num::str($q), 'amount' => $amount]);
            return ['amount' => $amount, 'debt_reduction' => $debtReduction, 'cash_in' => $cashIn];
        });
    }
}
