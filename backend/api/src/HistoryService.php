<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Pembacaan riwayat untuk halaman operasional: daftar transaksi, pembelian, kas, mutasi stok, opname,
 * dan faktur bon/hutang per pelanggan/supplier. Semua angka dihitung di server (frontend hanya menampilkan).
 */
final class HistoryService
{
    private const PER_MAX = 200;

    // ------------------------------------------------------------------ utilitas

    private static function date(mixed $v, string $label): ?string
    {
        if ($v === null || $v === '') {
            return null;
        }
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', (string) $v);
        if (!$d || $d->format('Y-m-d') !== (string) $v) {
            throw new DomainError("$label tidak valid (format TTTT-BB-HH).");
        }
        return $d->format('Y-m-d');
    }

    /** @return array{0:?string,1:?string} [awal (>=), akhir eksklusif (<)] sebagai datetime WIB */
    private static function range(array $q): array
    {
        $from = self::date($q['from'] ?? null, 'Tanggal awal');
        $to = self::date($q['to'] ?? null, 'Tanggal akhir');
        if ($from !== null && $to !== null && $from > $to) {
            throw new DomainError('Tanggal awal tidak boleh setelah tanggal akhir.');
        }
        return [
            $from === null ? null : $from . ' 00:00:00',
            $to === null ? null : (new \DateTimeImmutable($to))->modify('+1 day')->format('Y-m-d') . ' 00:00:00',
        ];
    }

    private static function paging(array $q, int $default = 25): array
    {
        $per = max(1, min(self::PER_MAX, (int) ($q['per_page'] ?? $default)));
        $page = max(1, (int) ($q['page'] ?? 1));
        return [$page, $per, ($page - 1) * $per];
    }

    private static function like(string $term): string
    {
        return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $term) . '%';
    }

    /** Status pembayaran faktur: lunas | sebagian | belum | lewat_tempo (dihitung server, tanggal WIB). */
    public static function payStatus(int $total, int $returned, int $paid, ?string $due, bool $credit): string
    {
        if (!$credit) {
            return 'lunas';
        }
        $open = $total - $returned - $paid;
        if ($open <= 0) {
            return 'lunas';
        }
        if ($due !== null && $due < Clock::today()) {
            return 'lewat_tempo';
        }
        return $paid > 0 ? 'sebagian' : 'belum';
    }

    // ------------------------------------------------------------------ penjualan (Riwayat)

    private static function salesWhere(array $actor, array $q): array
    {
        Permissions::require($actor, 'sale.read');
        $where = ['s.is_opening = 0']; // saldo awal bon bukan penjualan; tampil di halaman pelanggan
        $args = [];
        if (($actor['role'] ?? '') !== 'owner' && Settings::str('cashier_see_all_history', '0') !== '1') {
            $where[] = 's.cashier_id = ?';
            $args[] = (int) $actor['id'];
        }
        [$start, $end] = self::range($q);
        if ($start !== null) {
            $where[] = 's.sold_at >= ?';
            $args[] = $start;
        }
        if ($end !== null) {
            $where[] = 's.sold_at < ?';
            $args[] = $end;
        }
        if (!empty($q['method'])) {
            if (!in_array((string) $q['method'], SaleService::METHODS, true)) {
                throw new DomainError('Metode pembayaran tidak valid.');
            }
            $where[] = 's.method = ?';
            $args[] = (string) $q['method'];
        }
        if (!empty($q['cashier_id'])) {
            $where[] = 's.cashier_id = ?';
            $args[] = (int) $q['cashier_id'];
        }
        if (!empty($q['status'])) {
            if (!in_array((string) $q['status'], ['completed', 'void'], true)) {
                throw new DomainError('Status transaksi tidak valid.');
            }
            $where[] = 's.status = ?';
            $args[] = (string) $q['status'];
        }
        $term = trim((string) ($q['q'] ?? ''));
        if ($term !== '') {
            $where[] = '(s.invoice_no LIKE ? OR c.name LIKE ? OR s.payment_ref = ?)';
            array_push($args, self::like($term), self::like($term), $term);
        }
        return [implode(' AND ', $where), $args];
    }

    private static function saleRow(array $r): array
    {
        $total = (int) $r['total'];
        $returned = (int) $r['returned_total'];
        return [
            'id' => (int) $r['id'], 'invoice_no' => $r['invoice_no'], 'sold_at' => $r['sold_at'],
            'cashier_id' => (int) $r['cashier_id'], 'cashier_name' => $r['cashier_name'],
            'customer_id' => $r['customer_id'] === null ? null : (int) $r['customer_id'], 'customer_name' => $r['customer_name'],
            'method' => $r['method'], 'subtotal' => (int) $r['subtotal'], 'discount' => (int) $r['discount'],
            'tax' => (int) $r['tax'], 'rounding' => (int) $r['rounding'], 'total' => $total,
            'paid_total' => (int) $r['paid_total'], 'returned_total' => $returned,
            'net_total' => $r['status'] === 'void' ? 0 : $total - $returned,
            'status' => $r['status'], 'void_reason' => $r['void_reason'], 'payment_ref' => $r['payment_ref'],
            'due_date' => $r['due_date'], 'item_count' => (int) ($r['item_count'] ?? 0),
            'pay_status' => $r['status'] === 'void' ? 'void' : self::payStatus($total, $returned, (int) $r['paid_total'], $r['due_date'], $r['method'] === 'bon'),
        ];
    }

    /** Filter: from, to, method, cashier_id, status, q (nomor faktur / nama pelanggan / referensi), page, per_page. */
    public static function sales(array $actor, array $q): array
    {
        [$w, $args] = self::salesWhere($actor, $q);
        [$page, $per, $off] = self::paging($q);
        $from = 'FROM sales s LEFT JOIN customers c ON c.id = s.customer_id';
        $total = (int) Db::one("SELECT COUNT(*) c $from WHERE $w", $args)['c'];
        $sum = Db::one(
            "SELECT COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total END), 0) gross,
                    COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.returned_total END), 0) returned,
                    COALESCE(SUM(CASE WHEN s.status = 'void' THEN 1 END), 0) voids,
                    COALESCE(SUM(CASE WHEN s.status = 'completed' THEN 1 END), 0) completed
             $from WHERE $w",
            $args
        );
        $rows = Db::all(
            "SELECT s.*, c.name AS customer_name, (SELECT COUNT(*) FROM sale_items i WHERE i.sale_id = s.id) AS item_count
             $from WHERE $w ORDER BY s.sold_at DESC, s.id DESC LIMIT $per OFFSET $off",
            $args
        );
        return [
            'items' => array_map([self::class, 'saleRow'], $rows),
            'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per)),
            'summary' => [
                'completed' => (int) $sum['completed'], 'voided' => (int) $sum['voids'],
                'gross' => (int) $sum['gross'], 'returned' => (int) $sum['returned'], 'net' => (int) $sum['gross'] - (int) $sum['returned'],
            ],
        ];
    }

    /** Ekspor CSV (Excel Indonesia) seluruh hasil filter, tanpa paginasi (maks 20.000 baris). Hanya Pemilik. */
    public static function salesCsv(array $actor, array $q): RawResponse
    {
        Permissions::require($actor, 'report.read');
        [$w, $args] = self::salesWhere($actor, $q);
        $rows = Db::all(
            "SELECT s.*, c.name AS customer_name FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
             WHERE $w ORDER BY s.sold_at, s.id LIMIT 20001",
            $args
        );
        if (count($rows) > 20000) {
            throw new DomainError('Hasil terlalu banyak (lebih dari 20.000 transaksi). Persempit rentang tanggalnya.');
        }
        $out = [];
        foreach ($rows as $r) {
            $x = self::saleRow($r + ['item_count' => 0]);
            $x['status_label'] = $r['status'] === 'void' ? 'Dibatalkan' : 'Selesai';
            $out[] = $x;
        }
        $cols = [
            ['key' => 'invoice_no', 'label' => 'No. Faktur'], ['key' => 'sold_at', 'label' => 'Waktu'],
            ['key' => 'cashier_name', 'label' => 'Kasir'], ['key' => 'customer_name', 'label' => 'Pelanggan'],
            ['key' => 'method', 'label' => 'Metode'], ['key' => 'subtotal', 'label' => 'Subtotal', 'type' => 'money'],
            ['key' => 'discount', 'label' => 'Diskon', 'type' => 'money'], ['key' => 'tax', 'label' => 'PPN', 'type' => 'money'],
            ['key' => 'rounding', 'label' => 'Pembulatan', 'type' => 'money'], ['key' => 'total', 'label' => 'Total', 'type' => 'money'],
            ['key' => 'returned_total', 'label' => 'Retur', 'type' => 'money'], ['key' => 'net_total', 'label' => 'Total Bersih', 'type' => 'money'],
            ['key' => 'status_label', 'label' => 'Status'], ['key' => 'void_reason', 'label' => 'Alasan Batal'],
            ['key' => 'payment_ref', 'label' => 'No. Referensi'],
        ];
        $totals = ['invoice_no' => 'TOTAL', 'total' => 0, 'returned_total' => 0, 'net_total' => 0];
        foreach ($out as $x) {
            if ($x['status'] === 'completed') {
                $totals['total'] += $x['total'];
                $totals['returned_total'] += $x['returned_total'];
                $totals['net_total'] += $x['net_total'];
            }
        }
        $from = self::date($q['from'] ?? null, 'Tanggal awal') ?? 'awal';
        $to = self::date($q['to'] ?? null, 'Tanggal akhir') ?? Clock::today();
        return new RawResponse('text/csv; charset=utf-8', "riwayat-transaksi-$from-$to.csv", Csv::build($cols, $out, $totals));
    }

    /** Detail satu transaksi untuk Riwayat/struk: item, pembayaran, retur, dan petunjuk apakah kasir boleh membatalkan. */
    public static function sale(array $actor, int $id): array
    {
        Permissions::require($actor, 'sale.read');
        $s = SaleService::get($id);
        if (!$s) {
            throw new DomainError('Transaksi tidak ditemukan.');
        }
        $owner = ($actor['role'] ?? '') === 'owner';
        if (!$owner && (int) $s['cashier_id'] !== (int) $actor['id'] && Settings::str('cashier_see_all_history', '0') !== '1') {
            throw new ForbiddenError('Anda hanya dapat melihat transaksi Anda sendiri.');
        }
        $s['payments'] = Db::all(
            'SELECT p.id, p.amount, p.method, p.paid_at, u.name AS user_name FROM sale_payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.sale_id = ? ORDER BY p.id',
            [$id]
        );
        $s['returns'] = Db::all(
            'SELECT r.id, r.sale_item_id, i.product_name, r.qty, r.refund_amount, r.debt_reduction, r.cash_refund, r.note, r.created_at, u.name AS user_name
             FROM sale_returns r JOIN sale_items i ON i.id = r.sale_item_id LEFT JOIN users u ON u.id = r.user_id WHERE r.sale_id = ? ORDER BY r.id',
            [$id]
        );
        $shiftClosed = false;
        if ($s['shift_id'] !== null) {
            $sh = Db::one('SELECT status FROM shifts WHERE id = ?', [$s['shift_id']]);
            $shiftClosed = $sh !== null && $sh['status'] === 'closed';
        }
        $s['shift_closed'] = $shiftClosed;
        $s['voided_by_name'] = $s['voided_by'] === null ? null : (Db::one('SELECT name FROM users WHERE id = ?', [$s['voided_by']])['name'] ?? null);
        $s['pay_status'] = $s['status'] === 'void' ? 'void' : self::payStatus((int) $s['total'], (int) $s['returned_total'], (int) $s['paid_total'], $s['due_date'], $s['method'] === 'bon');
        return $s;
    }

    // ------------------------------------------------------------------ pembelian

    private static function purchaseRow(array $r): array
    {
        $total = (int) $r['total'];
        $credit = $r['status'] === 'tempo';
        return [
            'id' => (int) $r['id'], 'po_no' => $r['po_no'], 'supplier_id' => (int) $r['supplier_id'], 'supplier_name' => $r['supplier_name'],
            'purchased_at' => $r['purchased_at'], 'status' => $r['status'], 'pay_method' => $r['pay_method'], 'due_date' => $r['due_date'],
            'total' => $total, 'paid_total' => (int) $r['paid_total'], 'returned_total' => (int) $r['returned_total'],
            'open' => $credit ? max(0, $total - (int) $r['returned_total'] - (int) $r['paid_total']) : 0,
            'pay_status' => self::payStatus($total, (int) $r['returned_total'], (int) $r['paid_total'], $r['due_date'], $credit),
            'note' => $r['note'], 'user_name' => $r['user_name'] ?? null, 'item_count' => (int) ($r['item_count'] ?? 0),
            'is_opening' => (int) ($r['is_opening'] ?? 0) === 1,
        ];
    }

    /** Filter: from, to, supplier_id, status (paid|tempo), q (nomor PO / supplier), page, per_page. Hanya Pemilik. */
    public static function purchases(array $actor, array $q): array
    {
        Permissions::require($actor, 'purchase.read');
        $where = ['1 = 1'];
        $args = [];
        [$start, $end] = self::range($q);
        if ($start !== null) {
            $where[] = 'p.purchased_at >= ?';
            $args[] = $start;
        }
        if ($end !== null) {
            $where[] = 'p.purchased_at < ?';
            $args[] = $end;
        }
        if (!empty($q['supplier_id'])) {
            $where[] = 'p.supplier_id = ?';
            $args[] = (int) $q['supplier_id'];
        }
        if (!empty($q['status'])) {
            if (!in_array((string) $q['status'], ['paid', 'tempo'], true)) {
                throw new DomainError('Status pembelian tidak valid.');
            }
            $where[] = 'p.status = ?';
            $args[] = (string) $q['status'];
        }
        $term = trim((string) ($q['q'] ?? ''));
        if ($term !== '') {
            $where[] = '(p.po_no LIKE ? OR s.name LIKE ?)';
            array_push($args, self::like($term), self::like($term));
        }
        $w = implode(' AND ', $where);
        [$page, $per, $off] = self::paging($q);
        $total = (int) Db::one("SELECT COUNT(*) c FROM purchases p JOIN suppliers s ON s.id = p.supplier_id WHERE $w", $args)['c'];
        $rows = Db::all(
            "SELECT p.*, s.name AS supplier_name, u.name AS user_name, (SELECT COUNT(*) FROM purchase_items i WHERE i.purchase_id = p.id) AS item_count
             FROM purchases p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id
             WHERE $w ORDER BY p.purchased_at DESC, p.id DESC LIMIT $per OFFSET $off",
            $args
        );
        return ['items' => array_map([self::class, 'purchaseRow'], $rows), 'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per))];
    }

    public static function purchase(array $actor, int $id): array
    {
        Permissions::require($actor, 'purchase.read');
        $r = Db::one(
            'SELECT p.*, s.name AS supplier_name, u.name AS user_name FROM purchases p JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.user_id WHERE p.id = ?',
            [$id]
        );
        if (!$r) {
            throw new DomainError('Pembelian tidak ditemukan.');
        }
        $row = self::purchaseRow($r);
        $row['items'] = Db::all('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id', [$id]);
        $row['payments'] = Db::all(
            'SELECT p.id, p.amount, p.method, p.paid_at, u.name AS user_name FROM purchase_payments p LEFT JOIN users u ON u.id = p.user_id WHERE p.purchase_id = ? ORDER BY p.id',
            [$id]
        );
        return $row;
    }

    // ------------------------------------------------------------------ buku kas

    /** Filter: from, to, direction (in|out), kind (manual|system), q (kategori/keterangan), page, per_page. Hanya Pemilik. */
    public static function cash(array $actor, array $q): array
    {
        Permissions::require($actor, 'cash.manage');
        $where = ['1 = 1'];
        $args = [];
        [$start, $end] = self::range($q);
        if ($start !== null) {
            $where[] = 'e.entry_at >= ?';
            $args[] = $start;
        }
        if ($end !== null) {
            $where[] = 'e.entry_at < ?';
            $args[] = $end;
        }
        if (!empty($q['direction'])) {
            if (!in_array((string) $q['direction'], ['in', 'out'], true)) {
                throw new DomainError('Jenis kas tidak valid.');
            }
            $where[] = 'e.direction = ?';
            $args[] = (string) $q['direction'];
        }
        if (!empty($q['kind'])) {
            $where[] = 'e.is_system = ?';
            $args[] = (string) $q['kind'] === 'system' ? 1 : 0;
        }
        $term = trim((string) ($q['q'] ?? ''));
        if ($term !== '') {
            $where[] = '(e.category LIKE ? OR e.note LIKE ?)';
            array_push($args, self::like($term), self::like($term));
        }
        $w = implode(' AND ', $where);
        [$page, $per, $off] = self::paging($q, 50);
        $total = (int) Db::one("SELECT COUNT(*) c FROM cash_entries e WHERE $w", $args)['c'];
        $sum = Db::one("SELECT COALESCE(SUM(CASE WHEN e.direction = 'in' THEN e.amount END), 0) cin, COALESCE(SUM(CASE WHEN e.direction = 'out' THEN e.amount END), 0) cout FROM cash_entries e WHERE $w", $args);
        $rows = Db::all(
            "SELECT e.*, u.name AS user_name, (SELECT r.id FROM cash_entries r WHERE r.reversal_of = e.id LIMIT 1) AS reversed_by
             FROM cash_entries e LEFT JOIN users u ON u.id = e.user_id WHERE $w ORDER BY e.entry_at DESC, e.id DESC LIMIT $per OFFSET $off",
            $args
        );
        return [
            'items' => array_map(fn($r) => [
                'id' => (int) $r['id'], 'entry_at' => $r['entry_at'], 'direction' => $r['direction'], 'category' => $r['category'],
                'note' => $r['note'], 'amount' => (int) $r['amount'], 'is_system' => (bool) (int) $r['is_system'],
                'reversal_of' => $r['reversal_of'] === null ? null : (int) $r['reversal_of'],
                'reversed_by' => $r['reversed_by'] === null ? null : (int) $r['reversed_by'],
                'source_type' => $r['source_type'], 'source_id' => $r['source_id'] === null ? null : (int) $r['source_id'],
                'shift_id' => $r['shift_id'] === null ? null : (int) $r['shift_id'], 'user_name' => $r['user_name'] ?? '(sistem)',
            ], $rows),
            'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per)),
            'summary' => ['cash_in' => (int) $sum['cin'], 'cash_out' => (int) $sum['cout'], 'net' => (int) $sum['cin'] - (int) $sum['cout']],
            'balance' => ReportService::cashBalance(),
        ];
    }

    // ------------------------------------------------------------------ shift (tampilan Pemilik)

    private static function shiftRow(array $r): array
    {
        $closed = $r['status'] === 'closed';
        $expected = $closed ? (int) $r['expected_cash'] : ShiftService::expected($r);
        return [
            'id' => (int) $r['id'], 'user_id' => (int) $r['user_id'], 'user_name' => $r['user_name'], 'status' => $r['status'],
            'opened_at' => $r['opened_at'], 'closed_at' => $r['closed_at'], 'opening_cash' => (int) $r['opening_cash'],
            'expected_cash' => $expected, 'counted_cash' => $closed ? (int) $r['counted_cash'] : null,
            'difference' => $closed ? (int) $r['counted_cash'] - $expected : null,
            'sales_count' => (int) ($r['sales_count'] ?? 0), 'sales_total' => (int) ($r['sales_total'] ?? 0), 'void_count' => (int) ($r['void_count'] ?? 0),
        ];
    }

    /** Semua shift (Pemilik): hasil hitung fisik (blind count), selisih, jumlah dan nilai transaksi. Filter: from, to, user_id, status (active|closed). */
    public static function shifts(array $actor, array $q): array
    {
        Permissions::require($actor, 'report.read');
        $where = ['1 = 1'];
        $args = [];
        [$start, $end] = self::range($q);
        if ($start !== null) {
            $where[] = 'h.opened_at >= ?';
            $args[] = $start;
        }
        if ($end !== null) {
            $where[] = 'h.opened_at < ?';
            $args[] = $end;
        }
        if (!empty($q['user_id'])) {
            $where[] = 'h.user_id = ?';
            $args[] = (int) $q['user_id'];
        }
        if (!empty($q['status'])) {
            if (!in_array((string) $q['status'], ['active', 'closed'], true)) {
                throw new DomainError('Status shift tidak valid.');
            }
            $where[] = 'h.status = ?';
            $args[] = (string) $q['status'];
        }
        $w = implode(' AND ', $where);
        [$page, $per, $off] = self::paging($q);
        $total = (int) Db::one("SELECT COUNT(*) c FROM shifts h WHERE $w", $args)['c'];
        $rows = Db::all(
            "SELECT h.*, u.name AS user_name,
                    (SELECT COUNT(*) FROM sales s WHERE s.shift_id = h.id AND s.status = 'completed') AS sales_count,
                    (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.shift_id = h.id AND s.status = 'completed') AS sales_total,
                    (SELECT COUNT(*) FROM sales s WHERE s.shift_id = h.id AND s.status = 'void') AS void_count
             FROM shifts h JOIN users u ON u.id = h.user_id WHERE $w ORDER BY h.opened_at DESC, h.id DESC LIMIT $per OFFSET $off",
            $args
        );
        return ['items' => array_map([self::class, 'shiftRow'], $rows), 'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per))];
    }

    /** Detail shift: ringkasan seperti di daftar + total per metode, kas masuk/keluar, dan semua transaksinya. */
    public static function shift(array $actor, int $id): array
    {
        Permissions::require($actor, 'report.read');
        $r = Db::one(
            "SELECT h.*, u.name AS user_name,
                    (SELECT COUNT(*) FROM sales s WHERE s.shift_id = h.id AND s.status = 'completed') AS sales_count,
                    (SELECT COALESCE(SUM(s.total), 0) FROM sales s WHERE s.shift_id = h.id AND s.status = 'completed') AS sales_total,
                    (SELECT COUNT(*) FROM sales s WHERE s.shift_id = h.id AND s.status = 'void') AS void_count
             FROM shifts h JOIN users u ON u.id = h.user_id WHERE h.id = ?",
            [$id]
        );
        if (!$r) {
            throw new DomainError('Shift tidak ditemukan.');
        }
        $row = self::shiftRow($r);
        $row['by_method'] = array_map(fn($m) => ['method' => $m['method'], 'count' => (int) $m['n'], 'total' => (int) $m['t']], Db::all(
            "SELECT method, COUNT(*) n, COALESCE(SUM(total), 0) t FROM sales WHERE shift_id = ? AND status = 'completed' GROUP BY method ORDER BY method",
            [$id]
        ));
        $cash = Db::one(
            "SELECT COALESCE(SUM(CASE WHEN direction = 'in' THEN amount END), 0) cin, COALESCE(SUM(CASE WHEN direction = 'out' THEN amount END), 0) cout FROM cash_entries WHERE shift_id = ?",
            [$id]
        );
        $row['cash_in'] = (int) $cash['cin'];
        $row['cash_out'] = (int) $cash['cout'];
        $row['sales'] = array_map(fn($s) => [
            'id' => (int) $s['id'], 'invoice_no' => $s['invoice_no'], 'sold_at' => $s['sold_at'], 'method' => $s['method'], 'total' => (int) $s['total'],
            'status' => $s['status'], 'customer_name' => $s['customer_name'], 'cashier_name' => $s['cashier_name'],
        ], Db::all(
            'SELECT s.id, s.invoice_no, s.sold_at, s.method, s.total, s.status, s.cashier_name, c.name AS customer_name
             FROM sales s LEFT JOIN customers c ON c.id = s.customer_id WHERE s.shift_id = ? ORDER BY s.sold_at DESC, s.id DESC LIMIT 500',
            [$id]
        ));
        return $row;
    }
    // ------------------------------------------------------------------ stok

    /** Mutasi stok. Filter: product_id, type, from, to, page, per_page. Hanya Pemilik. */
    public static function stockMovements(array $actor, array $q): array
    {
        Permissions::require($actor, 'stock.read');
        $where = ['1 = 1'];
        $args = [];
        if (!empty($q['product_id'])) {
            $where[] = 'm.product_id = ?';
            $args[] = (int) $q['product_id'];
        }
        if (!empty($q['type'])) {
            $where[] = 'm.type = ?';
            $args[] = (string) $q['type'];
        }
        [$start, $end] = self::range($q);
        if ($start !== null) {
            $where[] = 'm.created_at >= ?';
            $args[] = $start;
        }
        if ($end !== null) {
            $where[] = 'm.created_at < ?';
            $args[] = $end;
        }
        $w = implode(' AND ', $where);
        [$page, $per, $off] = self::paging($q, 50);
        $total = (int) Db::one("SELECT COUNT(*) c FROM stock_movements m WHERE $w", $args)['c'];
        $rows = Db::all(
            "SELECT m.id, m.product_id, p.code AS product_code, p.name AS product_name, m.qty, m.type, m.ref_type, m.ref_id, m.note, m.created_at, u.name AS user_name
             FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.user_id
             WHERE $w ORDER BY m.id DESC LIMIT $per OFFSET $off",
            $args
        );
        return [
            'items' => array_map(fn($r) => ['id' => (int) $r['id'], 'product_id' => (int) $r['product_id'], 'product_code' => $r['product_code'], 'product_name' => $r['product_name'],
                'qty' => $r['qty'], 'type' => $r['type'], 'ref_type' => $r['ref_type'], 'ref_id' => $r['ref_id'] === null ? null : (int) $r['ref_id'],
                'note' => $r['note'], 'created_at' => $r['created_at'], 'user_name' => $r['user_name'] ?? '(sistem)'], $rows),
            'total' => $total, 'page' => $page, 'per_page' => $per, 'pages' => max(1, (int) ceil($total / $per)),
            'types' => array_column(Db::all('SELECT DISTINCT type FROM stock_movements ORDER BY type'), 'type'),
        ];
    }

    public static function stockCounts(array $actor): array
    {
        Permissions::require($actor, 'stock.count');
        $rows = Db::all(
            "SELECT c.*, u.name AS user_name,
                    (SELECT COUNT(*) FROM stock_count_rows r WHERE r.count_id = c.id) AS row_count,
                    (SELECT COUNT(*) FROM stock_count_rows r WHERE r.count_id = c.id AND r.physical_qty <> r.snapshot_qty) AS diff_count
             FROM stock_counts c LEFT JOIN users u ON u.id = c.user_id ORDER BY c.id DESC LIMIT 50"
        );
        return array_map(fn($r) => [
            'id' => (int) $r['id'], 'count_no' => $r['count_no'], 'status' => $r['status'], 'created_at' => $r['created_at'],
            'finalized_at' => $r['finalized_at'], 'user_name' => $r['user_name'], 'row_count' => (int) $r['row_count'], 'diff_count' => (int) $r['diff_count'],
        ], $rows);
    }

    /** Sesi opname: baris dengan stok snapshot, hitungan fisik, dan stok sekarang (untuk tahu penjualan selama menghitung). */
    public static function stockCount(array $actor, int $id): array
    {
        Permissions::require($actor, 'stock.count');
        $c = Db::one('SELECT c.*, u.name AS user_name FROM stock_counts c LEFT JOIN users u ON u.id = c.user_id WHERE c.id = ?', [$id]);
        if (!$c) {
            throw new DomainError('Sesi opname tidak ditemukan.');
        }
        $rows = Db::all(
            'SELECT r.product_id, p.code AS product_code, p.name AS product_name, un.name AS unit, p.allow_decimal, r.snapshot_qty, r.physical_qty, p.stock AS current_qty, r.note
             FROM stock_count_rows r JOIN products p ON p.id = r.product_id LEFT JOIN units un ON un.id = p.unit_id
             WHERE r.count_id = ? ORDER BY p.name, p.id',
            [$id]
        );
        return [
            'id' => (int) $c['id'], 'count_no' => $c['count_no'], 'status' => $c['status'], 'created_at' => $c['created_at'],
            'finalized_at' => $c['finalized_at'], 'user_name' => $c['user_name'],
            'rows' => array_map(fn($r) => [
                'product_id' => (int) $r['product_id'], 'product_code' => $r['product_code'], 'product_name' => $r['product_name'],
                'unit' => $r['unit'], 'allow_decimal' => (bool) (int) $r['allow_decimal'], 'snapshot_qty' => $r['snapshot_qty'],
                'physical_qty' => $r['physical_qty'], 'current_qty' => $r['current_qty'], 'note' => $r['note'],
            ], $rows),
        ];
    }

    // ------------------------------------------------------------------ bon pelanggan / hutang supplier

    /** Faktur bon pelanggan + riwayat pembayaran + riwayat transaksi. Kasir boleh (izin customer.read). */
    public static function customerInvoices(array $actor, int $id): array
    {
        Permissions::require($actor, 'customer.read');
        $c = MasterService::getParty($actor, 'customers', $id);
        $today = Clock::today();
        $rows = Db::all(
            "SELECT id, invoice_no, sold_at, due_date, total, returned_total, paid_total, status, is_opening FROM sales
             WHERE customer_id = ? AND method = 'bon' AND status = 'completed' ORDER BY sold_at DESC, id DESC LIMIT 200",
            [$id]
        );
        $invoices = array_map(function ($r) {
            $open = max(0, (int) $r['total'] - (int) $r['returned_total'] - (int) $r['paid_total']);
            return [
                'id' => (int) $r['id'], 'invoice_no' => $r['invoice_no'], 'sold_at' => $r['sold_at'], 'due_date' => $r['due_date'],
                'total' => (int) $r['total'], 'returned_total' => (int) $r['returned_total'], 'paid_total' => (int) $r['paid_total'], 'open' => $open, 'is_opening' => (int) $r['is_opening'] === 1,
                'pay_status' => self::payStatus((int) $r['total'], (int) $r['returned_total'], (int) $r['paid_total'], $r['due_date'], true),
            ];
        }, $rows);
        $payments = Db::all(
            "SELECT p.id, p.amount, p.method, p.paid_at, s.invoice_no, u.name AS user_name
             FROM sale_payments p JOIN sales s ON s.id = p.sale_id LEFT JOIN users u ON u.id = p.user_id
             WHERE s.customer_id = ? AND s.method = 'bon' ORDER BY p.id DESC LIMIT 200",
            [$id]
        );
        $history = Db::all(
            'SELECT id, invoice_no, sold_at, method, total, returned_total, status FROM sales WHERE customer_id = ? ORDER BY sold_at DESC, id DESC LIMIT 100',
            [$id]
        );
        $overdue = array_values(array_filter($invoices, fn($i) => $i['pay_status'] === 'lewat_tempo'));
        return [
            'customer' => $c, 'invoices' => $invoices, 'payments' => $payments, 'history' => $history,
            'overdue_count' => count($overdue), 'overdue_amount' => array_sum(array_column($overdue, 'open')), 'today' => $today,
        ];
    }

    /** Pembelian (hutang) supplier + riwayat pembayaran. Hanya Pemilik. */
    public static function supplierInvoices(array $actor, int $id): array
    {
        Permissions::require($actor, 'supplier.manage');
        $s = MasterService::getParty($actor, 'suppliers', $id);
        $rows = Db::all(
            'SELECT p.*, ? AS supplier_name, NULL AS user_name FROM purchases p WHERE p.supplier_id = ? ORDER BY p.purchased_at DESC, p.id DESC LIMIT 200',
            [$s['name'], $id]
        );
        $purchases = array_map([self::class, 'purchaseRow'], $rows);
        $payments = Db::all(
            'SELECT p.id, p.amount, p.method, p.paid_at, o.po_no, u.name AS user_name
             FROM purchase_payments p JOIN purchases o ON o.id = p.purchase_id LEFT JOIN users u ON u.id = p.user_id
             WHERE o.supplier_id = ? ORDER BY p.id DESC LIMIT 200',
            [$id]
        );
        $overdue = array_values(array_filter($purchases, fn($i) => $i['pay_status'] === 'lewat_tempo'));
        return [
            'supplier' => $s, 'invoices' => array_values(array_filter($purchases, fn($i) => $i['status'] === 'tempo')), 'history' => $purchases,
            'payments' => $payments, 'overdue_count' => count($overdue), 'overdue_amount' => array_sum(array_column($overdue, 'open')),
        ];
    }
}
