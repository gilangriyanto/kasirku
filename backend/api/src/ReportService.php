<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Laporan dan dashboard (hanya Pemilik, izin report.read). Semua angka dihitung di server dengan SQL teragregasi
 * (tanpa query per baris) dan memakai waktu WIB.
 *
 * Definisi (dicatat juga di docs/DECISIONS.md):
 *  - Penjualan = jumlah total faktur berstatus completed pada tanggal faktur. Faktur void tidak dihitung.
 *  - Retur = jumlah refund retur penjualan pada TANGGAL RETUR (faktur completed). Mengurangi penjualan dan laba pada tanggal itu.
 *  - Penjualan bersih = penjualan - retur.
 *  - Laba kotor = penjualan bersih - PPN (bagian pajak dari faktur dan retur) - HPP (qty x HPP snapshot, dikurangi HPP barang retur).
 *  - Barang dengan HPP 0 ditandai "HPP belum diketahui": pendapatan (di luar PPN) mereka dipisah (unknown_cost_revenue)
 *    dan laba dari barang yang HPP-nya diketahui ada di gross_profit_known.
 */
final class ReportService
{
    private const FMT = ['day' => '%Y-%m-%d', 'month' => '%Y-%m'];
    public const NAMES = ['sales', 'profit', 'products', 'cashiers', 'stock', 'debts', 'cashflow'];

    /** @return array{title:string,period:array,columns:array,rows:array,totals:?array}+extras */
    public static function run(array $actor, string $name, array $q): array
    {
        Permissions::require($actor, 'report.read');
        return match ($name) {
            'sales' => self::sales($actor, $q),
            'profit' => self::profit($actor, $q),
            'products' => self::products($actor, $q),
            'cashiers' => self::cashiers($actor, $q),
            'stock' => self::stock($actor, $q),
            'debts' => self::debts($actor, $q),
            'cashflow' => self::cashflow($actor, $q),
            default => throw new DomainError('Laporan tidak dikenal.'),
        };
    }

    public static function csv(array $actor, string $name, array $q): RawResponse
    {
        $r = self::run($actor, $name, $q);
        $suffix = isset($r['period']['from']) ? '-' . $r['period']['from'] . '_' . $r['period']['to'] : '-' . Clock::today();
        return new RawResponse('text/csv; charset=utf-8', 'laporan-' . $name . $suffix . '.csv', Csv::build($r['columns'], $r['rows'], $r['totals']));
    }

    // ------------------------------------------------------------------ parameter

    /** @return array{from:string,to:string,start:string,end:string,group:string,cashier_id:?int,method:?string,include_void:bool} */
    public static function params(array $q): array
    {
        $today = Clock::today();
        $to = self::date($q['to'] ?? null, $today, 'Tanggal akhir');
        $from = self::date($q['from'] ?? null, substr($today, 0, 8) . '01', 'Tanggal awal');
        if ($from > $to) {
            throw new DomainError('Tanggal awal tidak boleh setelah tanggal akhir.');
        }
        $days = (int) ((strtotime($to) - strtotime($from)) / 86400) + 1;
        if ($days > 1100) {
            throw new DomainError('Rentang laporan maksimal sekitar 3 tahun. Persempit tanggalnya.');
        }
        $group = (string) ($q['group'] ?? 'day');
        if (!isset(self::FMT[$group])) {
            throw new DomainError('Pengelompokan harus harian (day) atau bulanan (month).');
        }
        $cashier = isset($q['cashier_id']) && $q['cashier_id'] !== '' ? (int) $q['cashier_id'] : null;
        $method = isset($q['method']) && $q['method'] !== '' ? (string) $q['method'] : null;
        if ($method !== null && !in_array($method, SaleService::METHODS, true)) {
            throw new DomainError('Metode pembayaran tidak valid.');
        }
        return [
            'from' => $from, 'to' => $to,
            'start' => $from . ' 00:00:00',
            'end' => date('Y-m-d', strtotime($to . ' +1 day')) . ' 00:00:00',
            'group' => $group, 'cashier_id' => $cashier, 'method' => $method,
            'include_void' => filter_var($q['include_void'] ?? false, FILTER_VALIDATE_BOOLEAN),
        ];
    }

    private static function date(mixed $v, string $default, string $label): string
    {
        if ($v === null || $v === '') {
            return $default;
        }
        $s = (string) $v;
        $d = \DateTimeImmutable::createFromFormat('!Y-m-d', $s);
        if (!$d || $d->format('Y-m-d') !== $s) {
            throw new DomainError($label . ' tidak valid (format TTTT-BB-HH).');
        }
        return $s;
    }

    /** @return array{0:string,1:array} potongan SQL filter kasir/metode untuk alias sales "s" */
    private static function filt(array $p): array
    {
        $sql = '';
        $args = [];
        if ($p['cashier_id'] !== null) {
            $sql .= ' AND s.cashier_id = ?';
            $args[] = $p['cashier_id'];
        }
        if ($p['method'] !== null) {
            $sql .= ' AND s.method = ?';
            $args[] = $p['method'];
        }
        return [$sql, $args];
    }

    private static function pexpr(string $col, ?string $fmt): string
    {
        return $fmt === null ? "'all'" : "DATE_FORMAT($col, '$fmt')";
    }

    // ------------------------------------------------------------------ agregat bersama

    /**
     * Angka per periode ($fmt null = satu angka total). Kunci periode -> metrik.
     * @return array<string,array{n:int,sales:int,tax:int,returns:int,ret_tax:int,cogs:int,ret_cogs:int,unk:int,ret_unk:int,void_n:int,void_total:int}>
     */
    public static function aggregate(array $p, ?string $fmt, bool $withCost = true): array
    {
        [$f, $fa] = self::filt($p);
        $out = [];
        $blank = ['n' => 0, 'sales' => 0, 'tax' => 0, 'returns' => 0, 'ret_tax' => 0, 'cogs' => 0, 'ret_cogs' => 0, 'unk' => 0, 'ret_unk' => 0, 'void_n' => 0, 'void_total' => 0];
        $put = function (string $period, array $vals) use (&$out, $blank) {
            $out[$period] ??= $blank;
            foreach ($vals as $k => $v) {
                $out[$period][$k] += (int) $v;
            }
        };
        $range = [$p['start'], $p['end']];

        $pe = self::pexpr('s.sold_at', $fmt);
        foreach (Db::all(
            "SELECT $pe p, COUNT(*) n, COALESCE(SUM(s.total),0) sales, COALESCE(SUM(s.tax),0) tax FROM sales s
             WHERE s.is_opening = 0 AND s.status = 'completed' AND s.sold_at >= ? AND s.sold_at < ? $f GROUP BY p",
            array_merge($range, $fa)
        ) as $r) {
            $put($r['p'], ['n' => $r['n'], 'sales' => $r['sales'], 'tax' => $r['tax']]);
        }

        $pe = self::pexpr('r.created_at', $fmt);
        $taxRet = 'IF(s.total > 0, ROUND(r.refund_amount * s.tax / s.total), 0)';
        foreach (Db::all(
            "SELECT $pe p, COALESCE(SUM(r.refund_amount),0) amt, COALESCE(SUM($taxRet),0) tax,
                    COALESCE(SUM(ROUND(r.qty * si.unit_cost)),0) cogs,
                    COALESCE(SUM(IF(si.unit_cost = 0, r.refund_amount - $taxRet, 0)),0) unk
             FROM sale_returns r JOIN sales s ON s.id = r.sale_id JOIN sale_items si ON si.id = r.sale_item_id
             WHERE s.is_opening = 0 AND s.status = 'completed' AND r.created_at >= ? AND r.created_at < ? $f GROUP BY p",
            array_merge($range, $fa)
        ) as $r) {
            $put($r['p'], ['returns' => $r['amt'], 'ret_tax' => $r['tax'], 'ret_cogs' => $r['cogs'], 'ret_unk' => $r['unk']]);
        }

        if ($withCost) {
            $pe = self::pexpr('s.sold_at', $fmt);
            foreach (Db::all(
                "SELECT $pe p, COALESCE(SUM(ROUND(si.qty * si.unit_cost)),0) cogs,
                        COALESCE(SUM(IF(si.unit_cost = 0, si.paid_line - IF(s.total > 0, ROUND(si.paid_line * s.tax / s.total), 0), 0)),0) unk
                 FROM sales s JOIN sale_items si ON si.sale_id = s.id
                 WHERE s.is_opening = 0 AND s.status = 'completed' AND s.sold_at >= ? AND s.sold_at < ? $f GROUP BY p",
                array_merge($range, $fa)
            ) as $r) {
                $put($r['p'], ['cogs' => $r['cogs'], 'unk' => $r['unk']]);
            }
        }

        if ($p['include_void']) {
            $pe = self::pexpr('s.sold_at', $fmt);
            foreach (Db::all(
                "SELECT $pe p, COUNT(*) n, COALESCE(SUM(s.total),0) total FROM sales s
                 WHERE s.is_opening = 0 AND s.status = 'void' AND s.sold_at >= ? AND s.sold_at < ? $f GROUP BY p",
                array_merge($range, $fa)
            ) as $r) {
                $put($r['p'], ['void_n' => $r['n'], 'void_total' => $r['total']]);
            }
        }
        ksort($out);
        return $out;
    }

    private static function money(string $key, string $label): array
    {
        return ['key' => $key, 'label' => $label, 'type' => 'money'];
    }

    private static function periodInfo(array $p): array
    {
        return ['from' => $p['from'], 'to' => $p['to'], 'group' => $p['group'], 'cashier_id' => $p['cashier_id'], 'method' => $p['method']];
    }

    // ------------------------------------------------------------------ laporan

    public static function sales(array $actor, array $q): array
    {
        $p = self::params($q);
        $rows = [];
        $tot = ['period' => 'Total', 'transactions' => 0, 'sales' => 0, 'returns' => 0, 'net' => 0, 'void_count' => 0, 'void_total' => 0];
        foreach (self::aggregate($p, self::FMT[$p['group']], false) as $period => $a) {
            $row = ['period' => $period, 'transactions' => $a['n'], 'sales' => $a['sales'], 'returns' => $a['returns'], 'net' => $a['sales'] - $a['returns'], 'void_count' => $a['void_n'], 'void_total' => $a['void_total']];
            $rows[] = $row;
            foreach (['transactions', 'sales', 'returns', 'net', 'void_count', 'void_total'] as $k) {
                $tot[$k] += $row[$k];
            }
        }
        $cols = [
            ['key' => 'period', 'label' => 'Periode'], ['key' => 'transactions', 'label' => 'Transaksi', 'type' => 'int'],
            self::money('sales', 'Penjualan'), self::money('returns', 'Retur'), self::money('net', 'Penjualan Bersih'),
        ];
        if ($p['include_void']) {
            $cols[] = ['key' => 'void_count', 'label' => 'Transaksi Void', 'type' => 'int'];
            $cols[] = self::money('void_total', 'Nilai Void (tidak dihitung)');
        }
        return ['title' => 'Laporan Penjualan', 'period' => self::periodInfo($p), 'columns' => $cols, 'rows' => $rows, 'totals' => $tot];
    }

    public static function profit(array $actor, array $q): array
    {
        $p = self::params($q);
        $rows = [];
        $per = self::aggregate($p, self::FMT[$p['group']]);
        foreach ($per as $period => $a) {
            $rows[] = self::profitRow($period, $a);
        }
        $tot = self::profitRow('Total', self::sum($per));
        [$f, $fa] = self::filt($p);
        $unknown = Db::all(
            "SELECT si.product_id, MAX(si.product_code) code, MAX(si.product_name) name, SUM(si.qty - si.returned_qty) qty,
                    SUM(si.paid_line - si.refunded_amount) revenue
             FROM sale_items si STRAIGHT_JOIN sales s ON s.id = si.sale_id
             WHERE si.unit_cost = 0 AND s.is_opening = 0 AND s.status = 'completed' AND s.sold_at >= ? AND s.sold_at < ? $f
             GROUP BY si.product_id ORDER BY revenue DESC LIMIT 100",
            array_merge([$p['start'], $p['end']], $fa)
        );
        $unknown = array_map(fn($u) => ['product_id' => (int) $u['product_id'], 'code' => $u['code'], 'name' => $u['name'], 'qty' => $u['qty'], 'revenue' => (int) $u['revenue']], $unknown);
        return [
            'title' => 'Laporan Laba Kotor', 'period' => self::periodInfo($p),
            'columns' => [
                ['key' => 'period', 'label' => 'Periode'], self::money('net_sales', 'Penjualan Bersih'), self::money('tax', 'PPN'),
                self::money('cogs', 'HPP'), self::money('gross_profit', 'Laba Kotor'),
                self::money('unknown_cost_revenue', 'Penjualan Barang HPP Belum Diketahui'), self::money('gross_profit_known', 'Laba Kotor (HPP Diketahui)'),
            ],
            'rows' => $rows, 'totals' => $tot,
            'unknown_cost' => ['product_count' => count($unknown), 'revenue' => $tot['unknown_cost_revenue'], 'products' => $unknown,
                'note' => 'Produk dengan harga beli 0 dijual tanpa HPP, sehingga laba kotor tampak lebih besar dari sebenarnya. Isi harga beli lewat pembelian atau data produk.'],
        ];
    }

    private static function sum(array $aggs): array
    {
        $t = ['n' => 0, 'sales' => 0, 'tax' => 0, 'returns' => 0, 'ret_tax' => 0, 'cogs' => 0, 'ret_cogs' => 0, 'unk' => 0, 'ret_unk' => 0, 'void_n' => 0, 'void_total' => 0];
        foreach ($aggs as $a) {
            foreach ($t as $k => $_) {
                $t[$k] += $a[$k];
            }
        }
        return $t;
    }

    private static function profitRow(string $period, array $a): array
    {
        $net = $a['sales'] - $a['returns'];
        $tax = $a['tax'] - $a['ret_tax'];
        $cogs = $a['cogs'] - $a['ret_cogs'];
        $unk = $a['unk'] - $a['ret_unk'];
        $gp = $net - $tax - $cogs;
        return ['period' => $period, 'net_sales' => $net, 'tax' => $tax, 'cogs' => $cogs, 'gross_profit' => $gp, 'unknown_cost_revenue' => $unk, 'gross_profit_known' => $gp - $unk];
    }

    public static function products(array $actor, array $q): array
    {
        $p = self::params($q);
        $limit = max(1, min(500, (int) ($q['limit'] ?? 10)));
        $by = ($q['by'] ?? 'qty') === 'revenue' ? 'revenue' : 'qty';
        [$f, $fa] = self::filt($p);
        $rows = Db::all(
            "SELECT si.product_id, MAX(si.product_code) code, MAX(si.product_name) name, SUM(si.qty) sold_qty, SUM(si.returned_qty) returned_qty,
                    SUM(si.qty - si.returned_qty) qty, SUM(si.paid_line - si.refunded_amount) revenue
             FROM sales s JOIN sale_items si ON si.sale_id = s.id
             WHERE s.is_opening = 0 AND s.status = 'completed' AND s.sold_at >= ? AND s.sold_at < ? $f
             GROUP BY si.product_id ORDER BY " . ($by === 'revenue' ? 'revenue' : 'qty') . " DESC, name LIMIT $limit",
            array_merge([$p['start'], $p['end']], $fa)
        );
        $rows = array_map(fn($r, $i) => [
            'rank' => $i + 1, 'product_id' => (int) $r['product_id'], 'code' => $r['code'], 'name' => $r['name'],
            'sold_qty' => $r['sold_qty'], 'returned_qty' => $r['returned_qty'], 'qty' => $r['qty'], 'revenue' => (int) $r['revenue'],
        ], $rows, array_keys($rows));
        return [
            'title' => 'Produk Terlaris', 'period' => self::periodInfo($p) + ['by' => $by, 'limit' => $limit],
            'columns' => [
                ['key' => 'rank', 'label' => 'Peringkat', 'type' => 'int'], ['key' => 'code', 'label' => 'Kode'], ['key' => 'name', 'label' => 'Produk'],
                ['key' => 'sold_qty', 'label' => 'Terjual', 'type' => 'qty'], ['key' => 'returned_qty', 'label' => 'Diretur', 'type' => 'qty'],
                ['key' => 'qty', 'label' => 'Terjual Bersih', 'type' => 'qty'], self::money('revenue', 'Penjualan Bersih'),
            ],
            'rows' => $rows, 'totals' => null,
        ];
    }

    public static function cashiers(array $actor, array $q): array
    {
        $p = self::params($q);
        [$f, $fa] = self::filt($p);
        $map = [];
        foreach (Db::all(
            "SELECT s.cashier_id id, MAX(s.cashier_name) name, COUNT(*) n, COALESCE(SUM(s.total),0) sales FROM sales s
             WHERE s.is_opening = 0 AND s.status = 'completed' AND s.sold_at >= ? AND s.sold_at < ? $f GROUP BY s.cashier_id",
            array_merge([$p['start'], $p['end']], $fa)
        ) as $r) {
            $map[(int) $r['id']] = ['cashier_id' => (int) $r['id'], 'cashier' => $r['name'], 'transactions' => (int) $r['n'], 'sales' => (int) $r['sales'], 'returns' => 0];
        }
        foreach (Db::all(
            "SELECT s.cashier_id id, MAX(s.cashier_name) name, COALESCE(SUM(r.refund_amount),0) amt
             FROM sale_returns r JOIN sales s ON s.id = r.sale_id
             WHERE s.is_opening = 0 AND s.status = 'completed' AND r.created_at >= ? AND r.created_at < ? $f GROUP BY s.cashier_id",
            array_merge([$p['start'], $p['end']], $fa)
        ) as $r) {
            $map[(int) $r['id']] ??= ['cashier_id' => (int) $r['id'], 'cashier' => $r['name'], 'transactions' => 0, 'sales' => 0, 'returns' => 0];
            $map[(int) $r['id']]['returns'] = (int) $r['amt'];
        }
        $rows = array_values($map);
        usort($rows, fn($a, $b) => [$b['sales'], $a['cashier']] <=> [$a['sales'], $b['cashier']]);
        $tot = ['cashier' => 'Total', 'transactions' => 0, 'sales' => 0, 'returns' => 0, 'net' => 0];
        foreach ($rows as &$r) {
            $r['net'] = $r['sales'] - $r['returns'];
            foreach (['transactions', 'sales', 'returns', 'net'] as $k) {
                $tot[$k] += $r[$k];
            }
        }
        unset($r);
        return [
            'title' => 'Penjualan per Kasir', 'period' => self::periodInfo($p),
            'columns' => [
                ['key' => 'cashier', 'label' => 'Kasir'], ['key' => 'transactions', 'label' => 'Jumlah Transaksi', 'type' => 'int'],
                self::money('sales', 'Penjualan'), self::money('returns', 'Retur'), self::money('net', 'Penjualan Bersih'),
            ],
            'rows' => $rows, 'totals' => $tot,
        ];
    }

    /** Stok & nilai persediaan SAAT INI (bukan per tanggal). */
    public static function stock(array $actor, array $q): array
    {
        $inactive = filter_var($q['include_inactive'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $cat = isset($q['category_id']) && $q['category_id'] !== '' ? (int) $q['category_id'] : null;
        $rows = Db::all(
            'SELECT p.id, p.code, p.name, c.name category, u.name unit, p.stock, p.min_stock, p.cost, p.active, ROUND(p.stock * p.cost) value
             FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN units u ON u.id = p.unit_id
             WHERE 1 = 1' . ($inactive ? '' : ' AND p.active = 1') . ($cat !== null ? ' AND p.category_id = ?' : '') . ' ORDER BY p.name',
            $cat !== null ? [$cat] : []
        );
        $total = 0;
        $unknown = 0;
        $rows = array_map(function ($r) use (&$total, &$unknown) {
            $costUnknown = (float) $r['cost'] == 0.0 && (float) $r['stock'] > 0;
            $total += (int) $r['value'];
            $unknown += $costUnknown ? 1 : 0;
            return [
                'product_id' => (int) $r['id'], 'code' => $r['code'], 'name' => $r['name'], 'category' => $r['category'] ?? '', 'unit' => $r['unit'] ?? '',
                'stock' => $r['stock'], 'min_stock' => $r['min_stock'], 'cost' => $r['cost'], 'value' => (int) $r['value'],
                'active' => (int) $r['active'], 'cost_unknown' => $costUnknown ? 'HPP belum diketahui' : '',
            ];
        }, $rows);
        return [
            'title' => 'Stok & Nilai Persediaan', 'period' => ['as_of' => Clock::stamp()],
            'columns' => [
                ['key' => 'code', 'label' => 'Kode'], ['key' => 'name', 'label' => 'Produk'], ['key' => 'category', 'label' => 'Kategori'],
                ['key' => 'unit', 'label' => 'Satuan'], ['key' => 'stock', 'label' => 'Stok', 'type' => 'qty'], ['key' => 'cost', 'label' => 'Harga Beli', 'type' => 'decimal'],
                self::money('value', 'Nilai'), ['key' => 'cost_unknown', 'label' => 'Catatan'],
            ],
            'rows' => $rows, 'totals' => ['name' => 'Total', 'value' => $total],
            'cost_unknown_count' => $unknown,
        ];
    }

    /** Piutang pelanggan dan hutang supplier yang masih terbuka (keadaan SAAT INI). */
    public static function debts(array $actor, array $q): array
    {
        $today = Clock::today();
        $rows = [];
        $recv = ['total' => 0, 'overdue' => 0];
        foreach (Db::all(
            "SELECT s.customer_id id, c.name, COUNT(*) invoices, SUM(s.total - s.returned_total - s.paid_total) balance, MIN(s.due_date) oldest_due,
                    COALESCE(SUM(IF(s.due_date < ?, s.total - s.returned_total - s.paid_total, 0)),0) overdue
             FROM sales s JOIN customers c ON c.id = s.customer_id
             WHERE s.method = 'bon' AND s.status = 'completed' AND s.total - s.returned_total - s.paid_total > 0
             GROUP BY s.customer_id, c.name ORDER BY balance DESC",
            [$today]
        ) as $r) {
            $rows[] = ['kind' => 'Piutang', 'party_id' => (int) $r['id'], 'name' => $r['name'], 'invoices' => (int) $r['invoices'], 'balance' => (int) $r['balance'], 'oldest_due' => $r['oldest_due'] ?? '', 'overdue' => (int) $r['overdue']];
            $recv['total'] += (int) $r['balance'];
            $recv['overdue'] += (int) $r['overdue'];
        }
        $pay = ['total' => 0, 'overdue' => 0];
        foreach (Db::all(
            "SELECT p.supplier_id id, sp.name, COUNT(*) invoices, SUM(p.total - p.returned_total - p.paid_total) balance, MIN(p.due_date) oldest_due,
                    COALESCE(SUM(IF(p.due_date < ?, p.total - p.returned_total - p.paid_total, 0)),0) overdue
             FROM purchases p JOIN suppliers sp ON sp.id = p.supplier_id
             WHERE p.status = 'tempo' AND p.total - p.returned_total - p.paid_total > 0
             GROUP BY p.supplier_id, sp.name ORDER BY balance DESC",
            [$today]
        ) as $r) {
            $rows[] = ['kind' => 'Hutang', 'party_id' => (int) $r['id'], 'name' => $r['name'], 'invoices' => (int) $r['invoices'], 'balance' => (int) $r['balance'], 'oldest_due' => $r['oldest_due'] ?? '', 'overdue' => (int) $r['overdue']];
            $pay['total'] += (int) $r['balance'];
            $pay['overdue'] += (int) $r['overdue'];
        }
        return [
            'title' => 'Hutang-Piutang', 'period' => ['as_of' => $today],
            'columns' => [
                ['key' => 'kind', 'label' => 'Jenis'], ['key' => 'name', 'label' => 'Nama'], ['key' => 'invoices', 'label' => 'Faktur Terbuka', 'type' => 'int'],
                self::money('balance', 'Saldo'), ['key' => 'oldest_due', 'label' => 'Jatuh Tempo Tertua'], self::money('overdue', 'Sudah Lewat Tempo'),
            ],
            'rows' => $rows, 'totals' => null,
            'receivable_total' => $recv['total'], 'receivable_overdue' => $recv['overdue'],
            'payable_total' => $pay['total'], 'payable_overdue' => $pay['overdue'],
        ];
    }

    public static function cashflow(array $actor, array $q): array
    {
        $p = self::params($q);
        $fmt = self::FMT[$p['group']];
        $f = '';
        $fa = [];
        if ($p['cashier_id'] !== null) {
            $f = ' AND user_id = ?';
            $fa = [$p['cashier_id']];
        }
        $opening = self::cashBalance("entry_at < ?$f", array_merge([$p['start']], $fa));
        $map = [];
        foreach (Db::all(
            "SELECT DATE_FORMAT(entry_at, '$fmt') p, COALESCE(SUM(IF(direction = 'in', amount, 0)),0) cin, COALESCE(SUM(IF(direction = 'out', amount, 0)),0) cout
             FROM cash_entries WHERE entry_at >= ? AND entry_at < ?$f GROUP BY p ORDER BY p",
            array_merge([$p['start'], $p['end']], $fa)
        ) as $r) {
            $map[$r['p']] = ['period' => $r['p'], 'cash_in' => (int) $r['cin'], 'cash_out' => (int) $r['cout']];
        }
        $rows = [];
        $run = $opening;
        $tot = ['period' => 'Total', 'cash_in' => 0, 'cash_out' => 0, 'net' => 0, 'balance' => null];
        foreach ($map as $r) {
            $r['net'] = $r['cash_in'] - $r['cash_out'];
            $run += $r['net'];
            $r['balance'] = $run;
            $rows[] = $r;
            $tot['cash_in'] += $r['cash_in'];
            $tot['cash_out'] += $r['cash_out'];
            $tot['net'] += $r['net'];
        }
        $tot['balance'] = $run;
        $cats = Db::all(
            "SELECT category, direction, COALESCE(SUM(amount),0) amount FROM cash_entries WHERE entry_at >= ? AND entry_at < ?$f
             GROUP BY category, direction ORDER BY category, direction",
            array_merge([$p['start'], $p['end']], $fa)
        );
        return [
            'title' => 'Arus Kas', 'period' => self::periodInfo($p),
            'columns' => [
                ['key' => 'period', 'label' => 'Periode'], self::money('cash_in', 'Kas Masuk'), self::money('cash_out', 'Kas Keluar'),
                self::money('net', 'Selisih'), self::money('balance', 'Saldo Kas'),
            ],
            'rows' => $rows, 'totals' => $tot,
            'opening_balance' => $opening, 'closing_balance' => $run,
            'by_category' => array_map(fn($c) => ['category' => $c['category'], 'direction' => $c['direction'], 'amount' => (int) $c['amount']], $cats),
        ];
    }

    /** Saldo buku kas = masuk - keluar (entri pembalik sudah berupa entri berlawanan arah). */
    public static function cashBalance(string $where = '1 = 1', array $args = []): int
    {
        return (int) Db::one("SELECT COALESCE(SUM(IF(direction = 'in', amount, -amount)),0) b FROM cash_entries WHERE $where", $args)['b'];
    }

    // ------------------------------------------------------------------ dashboard

    public static function dashboard(array $actor, array $q): array
    {
        Permissions::require($actor, 'report.read');
        $days = (int) ($q['days'] ?? 7);
        if (!in_array($days, [7, 14, 30], true)) {
            throw new DomainError('Grafik hanya tersedia untuk 7, 14, atau 30 hari.');
        }
        $today = Clock::today();
        $base = ['cashier_id' => null, 'method' => null, 'include_void' => true, 'group' => 'day'];
        $tp = $base + ['from' => $today, 'to' => $today, 'start' => $today . ' 00:00:00', 'end' => date('Y-m-d', strtotime($today . ' +1 day')) . ' 00:00:00'];
        $t = self::aggregate($tp, null)['all'] ?? self::sum([]);
        $prof = self::profitRow('hari ini', $t);

        $from = date('Y-m-d', strtotime($today . " -" . ($days - 1) . ' days'));
        $cp = $base + ['from' => $from, 'to' => $today, 'start' => $from . ' 00:00:00', 'end' => $tp['end'], 'include_void' => false];
        $per = self::aggregate($cp, self::FMT['day'], false);
        $chart = [];
        for ($i = 0; $i < $days; $i++) {
            $d = date('Y-m-d', strtotime($from . " +$i days"));
            $a = $per[$d] ?? ['n' => 0, 'sales' => 0, 'returns' => 0];
            $chart[] = ['date' => $d, 'transactions' => $a['n'], 'sales' => $a['sales'], 'returns' => $a['returns'], 'net' => $a['sales'] - $a['returns']];
        }
        $top = self::products($actor, ['from' => $from, 'to' => $today, 'limit' => 5]);

        $debts = self::debts($actor, []);
        $low = Db::all(
            'SELECT id, code, name, stock, min_stock FROM products WHERE active = 1 AND min_stock > 0 AND stock <= min_stock ORDER BY (stock / min_stock) ASC, name LIMIT 10'
        );
        $lowCount = (int) Db::one('SELECT COUNT(*) c FROM products WHERE active = 1 AND min_stock > 0 AND stock <= min_stock')['c'];
        $overdueInv = (int) Db::one(
            "SELECT COUNT(*) c FROM sales WHERE method = 'bon' AND status = 'completed' AND due_date < ? AND total - returned_total - paid_total > 0",
            [$today]
        )['c'];
        $unknownCost = (int) Db::one('SELECT COUNT(*) c FROM products WHERE active = 1 AND cost = 0 AND stock > 0')['c'];

        $fmtDate = fn(string $d) => (int) substr($d, 8, 2) . ' ' . self::BULAN[(int) substr($d, 5, 2) - 1] . ' ' . substr($d, 0, 4);
        return [
            'date' => $today,
            'today' => [
                'sales' => $t['sales'], 'returns' => $t['returns'], 'net_sales' => $t['sales'] - $t['returns'], 'transactions' => $t['n'],
                'gross_profit' => $prof['gross_profit'], 'gross_profit_known' => $prof['gross_profit_known'], 'unknown_cost_revenue' => $prof['unknown_cost_revenue'],
                'void_count' => $t['void_n'],
            ],
            'low_stock' => ['count' => $lowCount, 'items' => array_map(fn($r) => ['product_id' => (int) $r['id'], 'code' => $r['code'], 'name' => $r['name'], 'stock' => $r['stock'], 'min_stock' => $r['min_stock']], $low)],
            'receivable' => ['total' => $debts['receivable_total'], 'overdue_total' => $debts['receivable_overdue'], 'overdue_invoices' => $overdueInv],
            'payable' => ['total' => $debts['payable_total'], 'overdue_total' => $debts['payable_overdue']],
            'unknown_cost_products' => $unknownCost,
            'chart' => ['days' => $days, 'from' => $from, 'to' => $today, 'points' => $chart],
            'top_products' => [
                'period' => ['from' => $from, 'to' => $today, 'days' => $days, 'label' => $days . ' hari terakhir (' . $fmtDate($from) . ' - ' . $fmtDate($today) . ')'],
                'items' => $top['rows'],
            ],
        ];
    }

    private const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
}
