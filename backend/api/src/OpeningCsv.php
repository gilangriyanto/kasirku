<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Impor CSV pelanggan (dengan bon awal) dan supplier (dengan hutang awal), khusus Pemilik. Dua tahap seperti produk:
 * pratinjau (tidak menyimpan apa pun) lalu simpan dengan token pratinjau; satu baris salah = tidak ada yang tersimpan.
 *
 * Saldo awal dicatat sebagai FAKTUR TERBUKA biasa (sales method=bon / purchases status=tempo) bertanda is_opening=1,
 * tanpa item, tanpa stok, tanpa kas. Dibayar lewat alokasi normal (faktur tertua / jatuh tempo terdekat lebih dulu).
 * Laporan penjualan/laba tidak menghitungnya; laporan hutang-piutang menghitungnya.
 */
final class OpeningCsv
{
    private const COLS = [
        'customers' => ['nama', 'telepon', 'alamat', 'grup_harga', 'batas_bon', 'bon_awal', 'tanggal_bon', 'jatuh_tempo'],
        'suppliers' => ['nama', 'telepon', 'alamat', 'hutang_awal', 'tanggal_hutang', 'jatuh_tempo'],
    ];
    private const MAX_ROWS = 5000;
    private const MAX_BYTES = 1_400_000;

    public static function columns(string $kind): array
    {
        return self::COLS[$kind];
    }

    public static function import(array $actor, string $kind, string $csv, bool $commit, ?string $token): array
    {
        if (!isset(self::COLS[$kind])) {
            throw new DomainError('Jenis impor tidak dikenal.');
        }
        Permissions::require($actor, $kind === 'customers' ? 'customer.manage' : 'supplier.manage');
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat mengimpor saldo awal.');
        }
        if (strlen($csv) > self::MAX_BYTES) {
            throw new DomainError('File CSV terlalu besar (maksimal sekitar 1,4 MB). Bagi menjadi beberapa file.');
        }
        $csv = preg_replace('/^\xEF\xBB\xBF/', '', $csv);
        $digest = hash('sha256', $kind . '|' . $csv);
        if ($commit && !hash_equals($digest, (string) $token)) {
            throw new DomainError('Isi file berbeda dari yang dipratinjau. Lakukan pratinjau ulang sebelum menyimpan.');
        }
        $rows = self::parse($kind, $csv);
        try {
            $result = Db::tx(function () use ($actor, $kind, $rows, $commit) {
                return Db::savepoint(function () use ($actor, $kind, $rows, $commit) {
                    $r = self::process($actor, $kind, $rows);
                    if (!$commit || $r['errors']) {
                        throw new OpeningRollback($r);
                    }
                    Audit::log($actor, rtrim($kind, 's') . '_opening_import', rtrim($kind, 's'), '', null, [
                        'created' => $r['creates'], 'existing' => $r['existing'], 'opening_invoices' => $r['opening_count'], 'opening_total' => $r['opening_total'],
                    ]);
                    return $r;
                });
            });
        } catch (OpeningRollback $e) {
            $result = $e->result;
        }
        $result['committed'] = $commit && !$result['errors'];
        if ($commit && $result['errors']) {
            throw new DomainError('Impor dibatalkan, tidak ada data yang disimpan: ' . count($result['errors']) . ' baris bermasalah. Perbaiki file lalu pratinjau lagi.');
        }
        $result['confirm_token'] = $result['errors'] ? null : $digest;
        return $result;
    }

    /** @return list<array{line:int, cells:array<string,string>, extra:bool}> */
    private static function parse(string $kind, string $csv): array
    {
        if (trim($csv) === '') {
            throw new DomainError('File CSV kosong.');
        }
        $cols = self::COLS[$kind];
        $first = strtok($csv, "\n") ?: '';
        $delim = substr_count($first, ';') > substr_count($first, ',') ? ';' : ',';
        $h = fopen('php://temp', 'w+');
        fwrite($h, $csv);
        rewind($h);
        $head = fgetcsv($h, 0, $delim, '"', '');
        $header = array_map(fn($x) => mb_strtolower(trim((string) $x)), $head ?: []);
        $unknown = array_values(array_diff($header, $cols));
        if ($unknown) {
            throw new DomainError('Kolom tidak dikenal: ' . implode(', ', $unknown) . '. Kolom yang tersedia: ' . implode(', ', $cols) . '.');
        }
        if (count(array_unique($header)) !== count($header)) {
            throw new DomainError('Ada nama kolom yang dobel di baris judul.');
        }
        if (!in_array('nama', $header, true)) {
            throw new DomainError("Kolom wajib 'nama' tidak ada di baris judul.");
        }
        $rows = [];
        $line = 1;
        while (($cells = fgetcsv($h, 0, $delim, '"', '')) !== false) {
            $line++;
            if (count($cells) === 1 && trim((string) $cells[0]) === '') {
                continue;
            }
            if (count($rows) >= self::MAX_ROWS) {
                throw new DomainError('Maksimal ' . self::MAX_ROWS . ' baris per impor. Bagi file menjadi beberapa bagian.');
            }
            $assoc = array_fill_keys($cols, '');
            foreach ($header as $i => $col) {
                $assoc[$col] = trim((string) ($cells[$i] ?? ''));
            }
            $rows[] = ['line' => $line, 'cells' => $assoc, 'extra' => count($cells) > count($header)];
        }
        fclose($h);
        if (!$rows) {
            throw new DomainError('File CSV tidak berisi baris data.');
        }
        return $rows;
    }

    private static function process(array $actor, string $kind, array $rows): array
    {
        $cust = $kind === 'customers';
        $table = $kind;
        $errors = [];
        $sample = [];
        $creates = 0;
        $existing = 0;
        $openCount = 0;
        $openTotal = 0;
        $seen = [];
        $today = Clock::today();
        $dueDays = (int) Settings::str('bon_due_days', '30');
        $amountCol = $cust ? 'bon_awal' : 'hutang_awal';
        $dateCol = $cust ? 'tanggal_bon' : 'tanggal_hutang';

        foreach ($rows as $row) {
            $line = $row['line'];
            $c = $row['cells'];
            $name = $c['nama'];
            try {
                if ($row['extra']) {
                    throw new DomainError('Jumlah kolom lebih banyak dari baris judul. Periksa tanda pemisah atau tanda kutip.');
                }
                $key = mb_strtolower($name);
                if ($name !== '' && isset($seen[$key])) {
                    throw new DomainError("Nama '$name' muncul lagi di baris {$seen[$key]}.");
                }
                $amount = 0;
                if ($c[$amountCol] !== '') {
                    if (!preg_match('/^\d+$/', $c[$amountCol])) {
                        throw new DomainError(ucfirst(str_replace('_', ' ', $amountCol)) . " harus angka bulat tanpa titik/koma ribuan (contoh 1500000), bukan '{$c[$amountCol]}'.");
                    }
                    $amount = Num::money($c[$amountCol], 'Saldo awal');
                }
                $date = $c[$dateCol] === '' ? $today : self::date($c[$dateCol], $dateCol);
                if ($date > $today) {
                    throw new DomainError('Tanggal saldo awal tidak boleh di masa depan.');
                }
                $due = $c['jatuh_tempo'] === '' ? null : self::date($c['jatuh_tempo'], 'jatuh_tempo');
                if ($amount > 0 && $due === null) {
                    $due = (new \DateTimeImmutable($date))->modify('+' . max(0, $dueDays) . ' days')->format('Y-m-d');
                }
                if ($due !== null && $due < $date) {
                    throw new DomainError('Jatuh tempo tidak boleh sebelum tanggal saldo awal.');
                }
                $in = ['name' => $name, 'phone' => $c['telepon'], 'address' => $c['alamat']];
                if ($cust) {
                    $in['price_group'] = $c['grup_harga'] === '' ? 'umum' : mb_strtolower($c['grup_harga']);
                    if ($c['batas_bon'] !== '') {
                        if (!preg_match('/^\d+$/', $c['batas_bon'])) {
                            throw new DomainError("Batas bon harus angka bulat tanpa titik/koma ribuan, bukan '{$c['batas_bon']}'.");
                        }
                        $in['credit_limit'] = $c['batas_bon'];
                    }
                }
                $found = $name === '' ? null : Db::one("SELECT id FROM `$table` WHERE name = ? LIMIT 1", [$name]);
                if ($found) {
                    $id = (int) $found['id'];
                    $has = $cust
                        ? Db::one("SELECT id FROM sales WHERE customer_id = ? AND is_opening = 1 AND status = 'completed' LIMIT 1", [$id])
                        : Db::one('SELECT id FROM purchases WHERE supplier_id = ? AND is_opening = 1 AND returned_total < total LIMIT 1', [$id]);
                    if ($has) {
                        throw new DomainError("'$name' sudah punya saldo awal. Impor dua kali akan menggandakan saldo; ubah lewat pembayaran biasa.");
                    }
                    if ($amount === 0) {
                        throw new DomainError("'$name' sudah ada dan baris ini tidak punya saldo awal, jadi tidak ada yang dilakukan. Hapus barisnya.");
                    }
                }
                Db::savepoint(function () use ($actor, $kind, $cust, $in, $found, $amount, $date, $due, &$id, &$creates, &$existing, &$openCount, &$openTotal) {
                    if ($found) {
                        $id = (int) $found['id'];
                        $existing++;
                    } else {
                        $made = MasterService::createParty($actor, $kind, $in);
                        $id = (int) $made['id'];
                        $creates++;
                    }
                    if ($amount > 0) {
                        $now = Db::now();
                        if ($cust) {
                            Db::insert(
                                "INSERT INTO sales (invoice_no, sold_at, cashier_id, cashier_name, customer_id, shift_id, method, subtotal, discount, tax, rounding, total, received, change_amount, paid_total, returned_total, due_date, status, note, is_opening)
                                 VALUES (?,?,?,?,?,NULL,'bon',?,0,0,0,?,0,0,0,0,?,'completed','Saldo awal bon',1)",
                                [Counter::number('SAB'), $date . ' 00:00:00', $actor['id'], $actor['name'] ?? 'Pemilik', $id, $amount, $amount, $due]
                            );
                        } else {
                            Db::insert(
                                "INSERT INTO purchases (po_no, supplier_id, purchased_at, status, pay_method, due_date, total, paid_total, returned_total, user_id, note, is_opening)
                                 VALUES (?,?,?,'tempo',NULL,?,?,0,0,?,'Saldo awal hutang',1)",
                                [Counter::number('SAH'), $id, $date . ' 00:00:00', $due, $amount, $actor['id']]
                            );
                        }
                        $openCount++;
                        $openTotal += $amount;
                        Audit::log($actor, $cust ? 'customer_opening' : 'supplier_opening', $cust ? 'customer' : 'supplier', $id, null, ['amount' => $amount, 'date' => $date, 'due' => $due, 'at' => $now]);
                    }
                });
                $seen[$key] = $line;
                if (count($sample) < 10) {
                    $sample[] = ['row' => $line, 'action' => $found ? 'sudah ada' : 'baru', 'nama' => $name, 'saldo_awal' => $amount, 'jatuh_tempo' => $due ?? ''];
                }
            } catch (DomainError $e) {
                $errors[] = ['row' => $line, 'code' => $name, 'reason' => $e->getMessage()];
            }
        }
        return [
            'total_rows' => count($rows), 'valid' => count($rows) - count($errors), 'creates' => $creates, 'existing' => $existing,
            'opening_count' => $openCount, 'opening_total' => $openTotal, 'errors' => $errors, 'warnings' => [], 'sample' => $sample,
        ];
    }

    /** Terima 2026-12-31, 31/12/2026, atau 31-12-2026 (Excel Indonesia); hasilnya YYYY-MM-DD yang valid. */
    public static function date(string $v, string $label): string
    {
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) {
            [$y, $mo, $d] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } elseif (preg_match('/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/', $v, $m)) {
            [$d, $mo, $y] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } else {
            throw new DomainError("Tanggal di kolom $label harus berbentuk 31/12/2026 atau 2026-12-31, bukan '$v'.");
        }
        if (!checkdate($mo, $d, $y)) {
            throw new DomainError("Tanggal '$v' di kolom $label tidak ada di kalender.");
        }
        return sprintf('%04d-%02d-%02d', $y, $mo, $d);
    }
}

/** Internal: membatalkan transaksi impor sambil membawa hasil pratinjau. */
final class OpeningRollback extends \RuntimeException
{
    public function __construct(public readonly array $result)
    {
        parent::__construct('rollback');
    }
}
