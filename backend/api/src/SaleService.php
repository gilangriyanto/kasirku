<?php
declare(strict_types=1);

namespace Kasirku;

final class SaleService
{
    public const METHODS = ['cash', 'qris', 'transfer', 'bon'];

    /**
     * Input: items[{product_id, qty, discount?}], customer_id?, method, received?,
     *        discount_type ('rp'|'percent'), discount_value, note?
     */
    public static function checkout(array $actor, array $in, bool $quote = false): array
    {
        Permissions::require($actor, 'sale.create');
        return Db::tx(function () use ($actor, $in, $quote) {
            $needsPin = []; // hanya mode quote: tindakan yang nanti butuh PIN Pemilik
            $isOwner = $actor['role'] === 'owner';
            $method = (string) ($in['method'] ?? '');
            if (!in_array($method, self::METHODS, true)) {
                throw new DomainError('Metode pembayaran tidak valid.');
            }
            $raw = $in['items'] ?? null;
            if (!is_array($raw) || !$raw) {
                throw new DomainError('Keranjang masih kosong.');
            }
            $ref = trim((string) ($in['payment_ref'] ?? ''));
            if (mb_strlen($ref) > 60) {
                throw new DomainError('Nomor referensi terlalu panjang (maksimal 60 karakter).');
            }
            if ($method === 'transfer' && $ref === '' && !$quote && Settings::bool('require_transfer_ref', true)) {
                throw new DomainError('Isi nomor referensi transfer (lihat bukti transfer pelanggan).');
            }
            $paymentRef = in_array($method, ['qris', 'transfer'], true) && $ref !== '' ? $ref : null;

            $want = [];
            foreach ($raw as $it) {
                if (!is_array($it)) {
                    throw new DomainError('Item keranjang tidak valid.');
                }
                $pid = (int) ($it['product_id'] ?? 0);
                if ($pid <= 0) {
                    throw new DomainError('Produk tidak valid.');
                }
                $q = Num::milli($it['qty'] ?? null);
                if ($q <= 0) {
                    throw new DomainError('Jumlah harus lebih dari 0.');
                }
                $d = Num::money($it['discount'] ?? 0, 'Diskon item');
                if ($d < 0) {
                    throw new DomainError('Diskon tidak boleh minus.');
                }
                $unit = null;
                if (isset($it['unit_id']) && $it['unit_id'] !== '' && $it['unit_id'] !== null) {
                    $u = Db::one('SELECT name, factor FROM product_units WHERE id = ? AND product_id = ?', [(int) $it['unit_id'], $pid]);
                    if (!$u) {
                        throw new DomainError('Satuan jual tidak ditemukan untuk produk ini.');
                    }
                    $prod = $q * Num::milli($u['factor']);
                    if ($prod % 1000 !== 0) {
                        throw new DomainError('Hasil konversi satuan tidak valid (lebih dari 3 angka desimal).');
                    }
                    $unit = ['name' => $u['name'], 'qty' => Num::str($q)];
                    $q = intdiv($prod, 1000);
                }
                if (isset($want[$pid])) {
                    $unit = null; // produk yang sama di dua baris keranjang digabung: satuan jual tidak disimpan
                    $want[$pid]['unit'] = null;
                }
                $want[$pid] ??= ['q' => 0, 'd' => 0, 'unit' => $unit];
                $want[$pid]['q'] += $q;
                $want[$pid]['d'] += $d;
            }

            $shift = ShiftService::activeFor((int) $actor['id']);
            if (!$shift && Settings::bool('require_shift', true)) {
                throw new DomainError('Buka shift kasir terlebih dahulu.');
            }

            $customerId = null;
            $customer = null;
            if (!empty($in['customer_id'])) {
                $customerId = (int) $in['customer_id'];
                // bon: kunci baris pelanggan supaya dua penjualan bon bersamaan tidak sama-sama lolos batas bon
                $customer = Db::one('SELECT id, name, price_group, credit_limit FROM customers WHERE id = ? AND active = 1' . ($method === 'bon' ? ' FOR UPDATE' : ''), [$customerId]);
                if (!$customer) {
                    throw new DomainError('Pelanggan tidak ditemukan.');
                }
            }
            if ($method === 'bon' && !$customerId) {
                throw new DomainError('Pilih pelanggan untuk pembayaran bon.');
            }

            $ids = array_keys($want);
            sort($ids);
            $groupBp = Pricing::groupBp($customer['price_group'] ?? null);
            $products = Db::lockProducts($ids);
            $lines = [];
            $subtotal = 0;
            $grossSum = 0;
            foreach ($ids as $pid) {
                $p = $products[$pid] ?? null;
                if (!$p || !(int) $p['active']) {
                    throw new DomainError('Produk tidak ditemukan atau sudah nonaktif.');
                }
                $q = $want[$pid]['q'];
                if (!(int) $p['allow_decimal'] && $q % 1000 !== 0) {
                    throw new DomainError($p['name'] . ' hanya dapat dijual dalam jumlah bulat.');
                }
                if ($q > Num::milli($p['stock'])) {
                    throw new DomainError('Stok ' . $p['name'] . ' tidak mencukupi.');
                }
                $pr = Pricing::unitPrice($p, $q, $groupBp);
                $price = $pr['price'];
                $gross = Num::line($price, $q);
                $groupDisc = $pr['source'] === 'group' ? Num::line($pr['list'], $q) - $gross : 0;
                $d = $want[$pid]['d'];
                if ($d > $gross) {
                    throw new DomainError('Diskon melebihi harga produk.');
                }
                $net = $gross - $d;
                $subtotal += $net;
                $grossSum += $gross;
                $lines[] = ['p' => $p, 'q' => $q, 'price' => $price, 'd' => $d, 'net' => $net, 'unit' => $want[$pid]['unit'] ?? null, 'list' => $pr['list'], 'source' => $pr['source'], 'gdisc' => $groupDisc];
            }

            // Diskon transaksi
            $type = (string) ($in['discount_type'] ?? 'rp');
            $dv = $in['discount_value'] ?? 0;
            if (!is_numeric($dv) || (float) $dv < 0) {
                throw new DomainError('Diskon tidak valid.');
            }
            if ($type === 'percent') {
                if ((float) $dv > 100) {
                    throw new DomainError('Diskon melebihi subtotal.');
                }
                $reduction = (int) round($subtotal * (float) $dv / 100);
            } elseif ($type === 'rp') {
                $reduction = Num::money($dv, 'Diskon');
                if ($reduction > $subtotal) {
                    throw new DomainError('Diskon melebihi subtotal.');
                }
            } else {
                throw new DomainError('Jenis diskon tidak valid.');
            }

            // Diskon di atas batas kasir (pengaturan cashier_max_discount_pct, awal 0%) wajib PIN Pemilik.
            $totalDiscount = $reduction;
            foreach ($lines as $l) {
                $totalDiscount += $l['d'];
            }
            $approvedBy = null;
            if ($quote && $totalDiscount > 0 && !$isOwner && !Approval::discountWithinLimit($totalDiscount, $grossSum)) {
                $needsPin[] = ['type' => 'discount', 'message' => 'Diskon ini melebihi batas kasir; butuh PIN Pemilik saat membayar.'];
            } elseif ($totalDiscount > 0 && !$isOwner && !Approval::discountWithinLimit($totalDiscount, $grossSum)) {
                $approvedBy = Approval::authorize($actor, 'discount', isset($in['owner_pin']) ? (string) $in['owner_pin'] : null, 'sale', 'baru', [
                    'discount' => $totalDiscount,
                    'gross' => $grossSum,
                ]);
            }
            $net = $subtotal - $reduction;
            $tax = Settings::bool('tax_enabled') ? (int) round($net * Settings::int('tax_rate', 11) / 100) : 0;
            $total0 = $net + $tax;
            $step = Settings::int('rounding', 0);
            $total = $step > 0 ? (int) (round($total0 / $step) * $step) : $total0;
            $rounding = $total - $total0;

            if ($method === 'cash') {
                $received = $quote ? $total : Num::money($in['received'] ?? 0, 'Uang diterima');
                if ($received < $total) {
                    throw new DomainError('Uang diterima belum mencukupi.');
                }
            } elseif ($method === 'bon') {
                $received = 0;
            } else {
                $received = $total;
            }
            $change = $method === 'cash' ? $received - $total : 0;

            // Batas bon & bon lewat jatuh tempo (pengaturan Pemilik). Kasir butuh PIN Pemilik untuk melewati.
            $warnings = [];
            $creditNeeds = [];
            if ($method === 'bon') {
                $balance = DebtService::customerBalance($customerId, true);
                if ($customer['credit_limit'] !== null && $balance + $total > (int) $customer['credit_limit']) {
                    $creditNeeds[] = 'Saldo bon ' . $customer['name'] . ' Rp' . number_format($balance, 0, ',', '.') . ' + transaksi ini Rp' . number_format($total, 0, ',', '.')
                        . ' melebihi batas bon Rp' . number_format((int) $customer['credit_limit'], 0, ',', '.') . '.';
                }
                $od = Db::one(
                    "SELECT COUNT(*) c, MIN(due_date) d FROM sales WHERE customer_id = ? AND method = 'bon' AND status = 'completed' AND due_date < ? AND total - returned_total - paid_total > 0 FOR UPDATE",
                    [$customerId, Clock::today()]
                );
                if ((int) $od['c'] > 0) {
                    $msg = $customer['name'] . ' punya ' . $od['c'] . ' bon lewat jatuh tempo (tertua ' . $od['d'] . ').';
                    $policy = Settings::str('bon_overdue_policy', 'warn');
                    if ($policy === 'warn' || $isOwner && $policy === 'block') {
                        $warnings[] = $msg;
                    } elseif ($policy === 'block') {
                        throw new DomainError($msg . ' Penjualan bon baru diblokir sampai bon lama dibayar.');
                    } else {
                        $creditNeeds[] = $msg;
                    }
                }
            }
            $creditApprover = null;
            $creditOverride = false;
            if ($creditNeeds) {
                if ($quote && !$isOwner) {
                    $needsPin[] = ['type' => 'credit', 'message' => implode(' ', $creditNeeds)];
                } elseif ($isOwner) {
                    $creditOverride = true;
                    $warnings = array_merge($warnings, $creditNeeds);
                } else {
                    $creditApprover = Approval::authorize($actor, 'credit', isset($in['owner_pin']) ? (string) $in['owner_pin'] : null, 'sale', 'baru', ['reasons' => $creditNeeds], implode(' ', $creditNeeds));
                }
            }

            $now = Db::now();
            $invoice = Counter::number('INV');
            $due = $method === 'bon' ? Clock::now()->modify('+' . max(0, Settings::int('bon_due_days', 14)) . ' days')->format('Y-m-d') : null;
            $saleId = Db::insert(
                'INSERT INTO sales (invoice_no, sold_at, cashier_id, cashier_name, customer_id, shift_id, method, subtotal, discount, tax, rounding, total, received, change_amount, due_date, note, price_group, payment_ref)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                [
                    $invoice, $now, $actor['id'], $actor['name'], $customerId, $shift['id'] ?? null, $method,
                    $subtotal, $reduction, $tax, $rounding, $total, $received, $change, $due,
                    substr(trim((string) ($in['note'] ?? '')), 0, 255),
                    $groupBp > 0 ? $customer['price_group'] : null,
                    $paymentRef,
                ]
            );

            // Alokasi total akhir ke tiap baris (kumulatif, jumlahnya selalu pas = total)
            $cumNet = 0;
            $cumPaid = 0;
            foreach ($lines as $l) {
                $cumNet += $l['net'];
                $target = $subtotal > 0 ? (int) round($total * $cumNet / $subtotal) : 0;
                $paidLine = $target - $cumPaid;
                $cumPaid = $target;
                $p = $l['p'];
                Db::insert(
                    'INSERT INTO sale_items (sale_id, product_id, product_code, product_name, qty, unit_price, unit_cost, discount, line_total, unit_name, sold_unit, sold_unit_qty, list_price, price_source, group_discount, paid_line)
                     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                    [$saleId, $p['id'], $p['code'], $p['name'], Num::str($l['q']), $l['price'], $p['cost'], $l['d'], $l['net'],
                        $p['unit_id'] ? (Db::one('SELECT name FROM units WHERE id = ?', [$p['unit_id']])['name'] ?? null) : null,
                        $l['unit']['name'] ?? null, $l['unit']['qty'] ?? null, $l['list'], $l['source'], $l['gdisc'], $paidLine]
                );
                Db::run('UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ?', [Num::str($l['q']), $now, $p['id']]);
                Db::run(
                    "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'sale', 'sale', ?, ?, ?, ?)",
                    [$p['id'], Num::str(-$l['q']), $saleId, $invoice, $actor['id'], $now]
                );
            }

            if ($method === 'cash') {
                CashService::system('in', 'Penjualan Tunai', $invoice, $total, $shift['id'] ?? null, 'sale', $saleId, (int) $actor['id']);
            }
            if ($approvedBy !== null) {
                Approval::record($actor, $approvedBy, 'discount', 'sale', $saleId, ['invoice' => $invoice, 'discount' => $totalDiscount, 'gross' => $grossSum]);
            }
            if ($creditApprover !== null) {
                Approval::record($actor, $creditApprover, 'credit', 'sale', $saleId, ['invoice' => $invoice, 'reasons' => $creditNeeds]);
            }
            if ($creditOverride) {
                Audit::log($actor, 'credit_override_owner', 'sale', $saleId, null, ['invoice' => $invoice, 'reasons' => $creditNeeds]);
            }
            if (!$quote && !empty($in['held_id'])) {
                // keranjang tahanan habis di transaksi yang sama; dibayar dua kali dengan held_id sama -> ditolak
                HeldCartService::consume($actor, (int) $in['held_id']);
            }
            if (!$quote) {
                Audit::log($actor, 'sale_create', 'sale', $saleId, null, ['invoice' => $invoice, 'total' => $total, 'method' => $method]);
            }
            $out = self::get($saleId);
            $out['warnings'] = $warnings;
            if ($quote) {
                $out['needs_pin'] = $needsPin;
                throw new QuoteDone($out); // batalkan semua yang tertulis di atas (nomor faktur, stok, kas)
            }
            return $out;
        });
    }

    /**
     * Hitung ulang keranjang di SERVER tanpa menyimpan apa pun: harga (grosir/grup), diskon, PPN, pembulatan, total, kembalian.
     * Sumber angka final untuk layar kasir. Aturan sama persis dengan checkout (dijalankan lalu di-rollback).
     * Kesalahan (stok kurang, diskon > harga, produk nonaktif, dll.) dilempar seperti checkout.
     * Tindakan yang butuh PIN Pemilik dikembalikan di needs_pin, tidak dilempar.
     */
    public static function quote(array $actor, array $in): array
    {
        try {
            self::checkout($actor, $in, true);
        } catch (QuoteDone $q) {
            $r = $q->result;
            unset($r['invoice_no']);
            return $r;
        }
        throw new \LogicException('quote tidak selesai');
    }

    public static function get(int $id): ?array
    {
        $s = Db::one('SELECT s.*, c.name AS customer_name FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.id = ?', [$id]);
        if (!$s) {
            return null;
        }
        $s['items'] = Db::all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id', [$id]);
        $s['group_discount_total'] = array_sum(array_map(fn($i) => (int) $i['group_discount'], $s['items']));
        return $s;
    }

    /**
     * Catat uang tunai yang KELUAR karena void/retur, di laci yang benar.
     *  - Shift asal transaksi masih terbuka: dicatat di shift asal (laci fisiknya sama).
     *  - Shift asal sudah ditutup (atau transaksi tanpa shift): pelaku WAJIB memilih $cashSource:
     *      'active_shift' = laci shift pelaku yang sedang aktif;
     *      'owner_cash'   = kas Pemilik di luar laci (hanya Pemilik, atau kasir dengan PIN Pemilik yang sah di permintaan ini).
     *    Kas Pemilik dicatat sebagai dua entri tanpa shift (keluar karena void/retur + masuk "Dana Pemilik"),
     *    keduanya menunjuk transaksi sumbernya, sehingga saldo laci tidak berubah.
     * Mengembalikan keterangan untuk audit.
     */
    private static function cashOut(array $actor, array $sale, int $amount, string $category, string $sourceType, ?string $cashSource, ?array $approvedBy): array
    {
        $origin = $sale['shift_id'] === null ? null : Db::one('SELECT id, status FROM shifts WHERE id = ? FOR UPDATE', [$sale['shift_id']]);
        $uid = (int) $actor['id'];
        $saleId = (int) $sale['id'];
        if ($origin !== null && $origin['status'] === 'active') {
            CashService::system('out', $category, $sale['invoice_no'], $amount, (int) $origin['id'], $sourceType, $saleId, $uid);
            return ['cash_source' => 'origin_shift', 'cash_shift_id' => (int) $origin['id']];
        }
        if ($cashSource === 'active_shift') {
            $shift = ShiftService::activeFor($uid);
            if (!$shift) {
                throw new DomainError('Anda tidak punya shift aktif. Buka shift dulu, atau minta Pemilik memakai kas Pemilik di luar laci.');
            }
            CashService::system('out', $category, $sale['invoice_no'], $amount, (int) $shift['id'], $sourceType, $saleId, $uid);
            return ['cash_source' => 'active_shift', 'cash_shift_id' => (int) $shift['id']];
        }
        if ($cashSource === 'owner_cash') {
            if (($actor['role'] ?? '') !== 'owner' && $approvedBy === null) {
                throw new ForbiddenError('Kas Pemilik di luar laci hanya bisa dipilih oleh Pemilik atau dengan PIN Pemilik. Pilih laci shift Anda, atau minta Pemilik.');
            }
            CashService::system('out', $category, $sale['invoice_no'] . ' (dibayar dari kas Pemilik di luar laci)', $amount, null, $sourceType, $saleId, $uid);
            CashService::system('in', 'Dana Pemilik', $sale['invoice_no'] . ' (pengganti ' . strtolower($category) . ')', $amount, null, $sourceType, $saleId, $uid);
            return ['cash_source' => 'owner_cash', 'cash_shift_id' => null];
        }
        if ($cashSource !== null && $cashSource !== '') {
            throw new DomainError('Sumber uang tidak dikenal. Pilih laci shift aktif atau kas Pemilik.');
        }
        throw new CashSourceRequired('Shift asal transaksi ini sudah ditutup. Pilih sumber uang yang dikembalikan ke pelanggan: laci shift Anda yang sedang aktif, atau kas Pemilik di luar laci.');
    }

    /** Retur satu item penjualan (hanya Pemilik). */
    public static function returnItem(array $actor, int $saleItemId, mixed $qtyIn, string $note = '', ?string $pin = null, ?string $cashSource = null): array
    {
        Permissions::require($actor, 'sale.return');
        return Db::tx(function () use ($actor, $saleItemId, $qtyIn, $note, $pin, $cashSource) {
            $item = Db::one('SELECT * FROM sale_items WHERE id = ? FOR UPDATE', [$saleItemId]);
            if (!$item) {
                throw new DomainError('Item transaksi tidak ditemukan.');
            }
            $sale = Db::one('SELECT * FROM sales WHERE id = ? FOR UPDATE', [$item['sale_id']]);
            if (!$sale || $sale['status'] !== 'completed') {
                throw new DomainError('Transaksi tidak dapat diretur.');
            }
            $approvedBy = Approval::authorize($actor, 'return', $pin, 'sale', (int) $sale['id'], ['invoice' => $sale['invoice_no'], 'item' => $saleItemId]);
            $products = Db::lockProducts([(int) $item['product_id']]);
            $product = $products[(int) $item['product_id']] ?? null;
            if (!$product) {
                throw new DomainError('Produk tidak ditemukan.');
            }

            $q = Num::milli($qtyIn);
            $soldQ = Num::milli($item['qty']);
            $retQ = Num::milli($item['returned_qty']);
            if ($q <= 0 || $q > $soldQ - $retQ) {
                throw new DomainError('Jumlah retur melebihi jumlah yang dibeli.');
            }
            if (!(int) $product['allow_decimal'] && $q % 1000 !== 0) {
                throw new DomainError('Jumlah retur harus bilangan bulat.');
            }

            $paid = (int) $item['paid_line'];
            $already = (int) $item['refunded_amount'];
            $refund = ($retQ + $q === $soldQ) ? $paid - $already : (int) round($paid * $q / $soldQ);
            $refund = max(0, min($refund, $paid - $already));

            $debtReduction = 0;
            if ($sale['method'] === 'bon') {
                $outstanding = max(0, (int) $sale['total'] - (int) $sale['returned_total'] - (int) $sale['paid_total']);
                $debtReduction = min($refund, $outstanding);
            }
            $cashRefund = $refund - $debtReduction;
            $now = Db::now();

            Db::run(
                'UPDATE sale_items SET returned_qty = returned_qty + ?, refunded_amount = refunded_amount + ? WHERE id = ?',
                [Num::str($q), $refund, $saleItemId]
            );
            Db::run('UPDATE sales SET returned_total = returned_total + ? WHERE id = ?', [$refund, $sale['id']]);
            Db::run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [Num::str($q), $now, $product['id']]);
            Db::run(
                "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'sale_return', 'sale', ?, ?, ?, ?)",
                [$product['id'], Num::str($q), $sale['id'], $sale['invoice_no'], $actor['id'], $now]
            );
            Db::run(
                'INSERT INTO sale_returns (sale_id, sale_item_id, qty, refund_amount, debt_reduction, cash_refund, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
                [$sale['id'], $saleItemId, Num::str($q), $refund, $debtReduction, $cashRefund, substr(trim($note), 0, 255), $actor['id'], $now]
            );
            $cashInfo = ['cash_source' => null, 'cash_shift_id' => null];
            if ($cashRefund > 0 && in_array($sale['method'], ['cash', 'bon'], true)) {
                $cashInfo = self::cashOut($actor, $sale, $cashRefund, 'Retur Penjualan', 'sale_return', $cashSource, $approvedBy);
            }
            if ($approvedBy !== null) {
                Approval::record($actor, $approvedBy, 'return', 'sale', (int) $sale['id'], ['invoice' => $sale['invoice_no'], 'item' => $saleItemId, 'qty' => Num::str($q)]);
            }
            Audit::log($actor, 'sale_return', 'sale', (int) $sale['id'], null, ['item' => $saleItemId, 'qty' => Num::str($q), 'refund' => $refund, 'cash_refund' => $cashRefund] + $cashInfo);
            return ['refund' => $refund, 'debt_reduction' => $debtReduction, 'cash_refund' => $cashRefund];
        });
    }

    /**
     * Batalkan (void) transaksi: alasan wajib, stok dan kas dibalik otomatis, transaksi TIDAK dihapus.
     * Tidak bisa dua kali. Bila shift asal sudah ditutup, hanya Pemilik yang boleh (dan tercatat khusus).
     * Kasir mengikuti pengaturan cashier_void (pin / off / free).
     */
    public static function void(array $actor, int $saleId, string $reason, ?string $pin = null, ?string $cashSource = null): array
    {
        Permissions::require($actor, 'sale.void');
        $reason = trim($reason);
        if ($reason === '') {
            throw new DomainError('Alasan pembatalan wajib diisi.');
        }
        return Db::tx(function () use ($actor, $saleId, $reason, $pin, $cashSource) {
            $sale = Db::one('SELECT * FROM sales WHERE id = ? FOR UPDATE', [$saleId]);
            if (!$sale) {
                throw new DomainError('Transaksi tidak ditemukan.');
            }
            if ($sale['status'] === 'void') {
                throw new DomainError('Transaksi ini sudah dibatalkan sebelumnya.');
            }
            if ((int) ($sale['is_opening'] ?? 0) === 1) {
                throw new DomainError('Ini saldo awal bon dari data lama, bukan penjualan, jadi tidak bisa di-void. Bayar lewat halaman Pelanggan.');
            }
            $isOwner = ($actor['role'] ?? '') === 'owner';
            $closedShift = false;
            if ($sale['shift_id'] !== null) {
                $sh = Db::one('SELECT status FROM shifts WHERE id = ?', [$sale['shift_id']]);
                $closedShift = $sh !== null && $sh['status'] === 'closed';
            }
            if ($closedShift && !$isOwner) {
                throw new ForbiddenError('Shift transaksi ini sudah ditutup, jadi tidak bisa dibatalkan oleh kasir. Minta Pemilik membatalkannya.');
            }
            $approvedBy = Approval::authorize($actor, 'void', $pin, 'sale', $saleId, ['invoice' => $sale['invoice_no'], 'reason' => $reason]);

            $items = Db::all('SELECT * FROM sale_items WHERE sale_id = ? ORDER BY id FOR UPDATE', [$saleId]);
            $ids = array_map(fn($i) => (int) $i['product_id'], $items);
            sort($ids);
            Db::lockProducts(array_values(array_unique($ids)));
            $now = Db::now();

            $restored = [];
            foreach ($items as $it) {
                $back = Num::milli($it['qty']) - Num::milli($it['returned_qty']);
                if ($back <= 0) {
                    continue;
                }
                Db::run('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?', [Num::str($back), $now, $it['product_id']]);
                Db::run(
                    "INSERT INTO stock_movements (product_id, qty, type, ref_type, ref_id, note, user_id, created_at) VALUES (?,?, 'sale_void', 'sale', ?, ?, ?, ?)",
                    [$it['product_id'], Num::str($back), $saleId, $sale['invoice_no'], $actor['id'], $now]
                );
                $restored[] = ['product_id' => (int) $it['product_id'], 'qty' => Num::str($back)];
            }

            // Uang tunai yang masih ada di laci karena transaksi ini dikembalikan ke pelanggan.
            if ($sale['method'] === 'cash') {
                $cashBack = (int) $sale['total'] - (int) $sale['returned_total'];
            } elseif ($sale['method'] === 'bon') {
                $cashPaid = (int) Db::one("SELECT COALESCE(SUM(amount), 0) s FROM sale_payments WHERE sale_id = ? AND method = 'cash'", [$saleId])['s'];
                $refunded = (int) Db::one('SELECT COALESCE(SUM(cash_refund), 0) s FROM sale_returns WHERE sale_id = ?', [$saleId])['s'];
                $cashBack = max(0, $cashPaid - $refunded);
            } else {
                $cashBack = 0; // QRIS/transfer: tidak lewat laci; pengembalian dilakukan di luar kasir
            }
            $cashInfo = ['cash_source' => null, 'cash_shift_id' => null];
            if ($cashBack > 0) {
                $cashInfo = self::cashOut($actor, $sale, $cashBack, 'Void Penjualan', 'sale_void', $cashSource, $approvedBy);
            }

            Db::run(
                "UPDATE sales SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?",
                [$now, $actor['id'], substr($reason, 0, 255), $saleId]
            );
            if ($approvedBy !== null) {
                Approval::record($actor, $approvedBy, 'void', 'sale', $saleId, ['invoice' => $sale['invoice_no'], 'reason' => $reason]);
            }
            Audit::log($actor, $closedShift ? 'sale_void_closed_shift' : 'sale_void', 'sale', $saleId, ['status' => 'completed', 'total' => (int) $sale['total']], [
                'invoice' => $sale['invoice_no'],
                'reason' => $reason,
                'cash_returned' => $cashBack,
                'stock_restored' => $restored,
                'shift_id' => $sale['shift_id'] === null ? null : (int) $sale['shift_id'],
                'shift_was_closed' => $closedShift,
            ] + $cashInfo);
            return ['id' => $saleId, 'invoice_no' => $sale['invoice_no'], 'status' => 'void', 'cash_returned' => $cashBack];
        });
    }
}
