<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Impor/ekspor CSV produk (Pemilik). Impor dua tahap: pratinjau (tidak menyimpan apa pun) lalu simpan
 * setelah dikonfirmasi, semuanya dalam satu transaksi: ada satu baris salah = tidak ada yang tersimpan.
 */
final class ProductCsv
{
    public const COLUMNS = ['kode', 'barcode', 'nama', 'kategori', 'satuan', 'harga_jual', 'harga_beli', 'desimal', 'stok_min', 'stok', 'harga_bertingkat', 'satuan_jual', 'aktif'];
    private const REQUIRED = ['nama', 'harga_jual'];
    private const MAX_ROWS = 5000;
    private const MAX_BYTES = 1_400_000;

    // ---------------------------------------------------------------- ekspor

    public static function export(array $actor, string $delimiter = ';'): RawResponse
    {
        Permissions::require($actor, 'product.manage');
        $delimiter = $delimiter === ',' ? ',' : ';';
        $h = fopen('php://temp', 'w+');
        fwrite($h, "\xEF\xBB\xBF"); // BOM supaya Excel membaca UTF-8
        fputcsv($h, self::COLUMNS, $delimiter, '"', '');
        $page = 1;
        do {
            $res = ProductService::list($actor, ['active' => 'all', 'page' => $page, 'per_page' => ProductService::PER_PAGE_MAX]);
            foreach ($res['items'] as $p) {
                $tiers = implode('|', array_map(fn($t) => self::num($t['min_qty']) . ':' . $t['price'], $p['tiers']));
                $units = implode('|', array_map(fn($u) => $u['name'] . ':' . self::num($u['factor']), $p['sell_units']));
                fputcsv($h, [
                    self::safe($p['code']), self::safe((string) $p['barcode']), self::safe($p['name']), self::safe((string) $p['category']), self::safe((string) $p['unit']),
                    $p['price'], self::num($p['cost'], 2), $p['allow_decimal'] ? 'ya' : 'tidak', self::num($p['min_stock']), self::num($p['stock']),
                    self::safe($tiers), self::safe($units), $p['active'] ? 'ya' : 'tidak',
                ], $delimiter, '"', '');
            }
            $page++;
        } while ($page <= $res['pages']);
        rewind($h);
        $body = (string) stream_get_contents($h);
        fclose($h);
        return new RawResponse('text/csv; charset=utf-8', 'produk-' . Clock::today() . '.csv', $body);
    }

    /** Hilangkan nol di belakang koma: 100.000 -> 100 ; 2.500 -> 2.5 */
    private static function num(string $v, int $keep = 0): string
    {
        if (!str_contains($v, '.')) {
            return $v;
        }
        $v = rtrim(rtrim($v, '0'), '.');
        return $v === '' ? '0' : $v;
    }

    /** Cegah "CSV injection": sel teks yang diawali = + - @ diberi tanda petik agar tidak dieksekusi Excel. */
    private static function safe(string $s): string
    {
        return $s !== '' && strpbrk($s[0], '=+-@') !== false ? "'" . $s : $s;
    }

    private static function unsafe(string $s): string
    {
        return strlen($s) > 1 && $s[0] === "'" && strpbrk($s[1], '=+-@') !== false ? substr($s, 1) : $s;
    }

    // ---------------------------------------------------------------- impor

    /**
     * @param bool $commit false = pratinjau (tidak menyimpan), true = simpan (butuh token pratinjau yang cocok)
     */
    public static function import(array $actor, string $csv, bool $commit, bool $updateExisting, ?string $token): array
    {
        Permissions::require($actor, 'product.manage');
        if (strlen($csv) > self::MAX_BYTES) {
            throw new DomainError('File CSV terlalu besar (maksimal sekitar 1,4 MB). Bagi menjadi beberapa file.');
        }
        $csv = preg_replace('/^\xEF\xBB\xBF/', '', $csv);
        $digest = hash('sha256', $csv . '|' . ($updateExisting ? 'u' : 'n'));
        if ($commit && !hash_equals($digest, (string) $token)) {
            throw new DomainError('Isi file berbeda dari yang dipratinjau. Lakukan pratinjau ulang sebelum menyimpan.');
        }
        [$header, $rows] = self::parse($csv);

        $result = null;
        $run = function () use ($actor, $header, $rows, $updateExisting, $commit) {
            return Db::savepoint(function () use ($actor, $header, $rows, $updateExisting, $commit) {
                $r = self::process($actor, $header, $rows, $updateExisting);
                if (!$commit || $r['errors']) {
                    throw new CsvRollback($r); // batalkan semua perubahan, bawa hasilnya
                }
                Audit::log($actor, 'product_import', 'product', '', null, [
                    'created' => $r['creates'], 'updated' => $r['updates'],
                    'new_categories' => $r['new_categories'], 'new_units' => $r['new_units'],
                ]);
                return $r;
            });
        };
        try {
            $result = Db::tx($run);
        } catch (CsvRollback $e) {
            $result = $e->result;
        }
        $result['committed'] = $commit && !$result['errors'];
        if ($commit && $result['errors']) {
            throw new DomainError('Impor dibatalkan, tidak ada data yang disimpan: ' . count($result['errors']) . ' baris bermasalah. Perbaiki file lalu pratinjau lagi.');
        }
        $result['confirm_token'] = $result['errors'] ? null : $digest;
        return $result;
    }

    /** @return array{0: list<string>, 1: list<array{line:int, cells:array<string,string>}>} */
    private static function parse(string $csv): array
    {
        if (trim($csv) === '') {
            throw new DomainError('File CSV kosong.');
        }
        $first = strtok($csv, "\n") ?: '';
        $delim = substr_count($first, ';') > substr_count($first, ',') ? ';' : ',';
        $h = fopen('php://temp', 'w+');
        fwrite($h, $csv);
        rewind($h);
        $head = fgetcsv($h, 0, $delim, '"', '');
        $header = array_map(fn($x) => mb_strtolower(trim((string) $x)), $head ?: []);
        $unknown = array_values(array_diff($header, self::COLUMNS));
        if ($unknown) {
            throw new DomainError('Kolom tidak dikenal: ' . implode(', ', $unknown) . '. Kolom yang tersedia: ' . implode(', ', self::COLUMNS) . '.');
        }
        if (count(array_unique($header)) !== count($header)) {
            throw new DomainError('Ada nama kolom yang dobel di baris judul.');
        }
        foreach (self::REQUIRED as $col) {
            if (!in_array($col, $header, true)) {
                throw new DomainError("Kolom wajib '$col' tidak ada di baris judul.");
            }
        }
        $rows = [];
        $line = 1;
        while (($cells = fgetcsv($h, 0, $delim, '"', '')) !== false) {
            $line++;
            if (count($cells) === 1 && trim((string) $cells[0]) === '') {
                continue; // baris kosong
            }
            if (count($rows) >= self::MAX_ROWS) {
                throw new DomainError('Maksimal ' . self::MAX_ROWS . ' baris per impor. Bagi file menjadi beberapa bagian.');
            }
            $assoc = [];
            foreach ($header as $i => $col) {
                $assoc[$col] = trim((string) ($cells[$i] ?? ''));
            }
            $rows[] = ['line' => $line, 'cells' => $assoc, 'extra' => count($cells) > count($header)];
        }
        fclose($h);
        if (!$rows) {
            throw new DomainError('File CSV tidak berisi baris data.');
        }
        return [$header, $rows];
    }

    private static function process(array $actor, array $header, array $rows, bool $updateExisting): array
    {
        $errors = [];
        $warnings = [];
        $sample = [];
        $creates = 0;
        $updates = 0;
        $newCats = [];
        $newUnits = [];
        $seenCodes = [];
        $seenBarcodes = [];

        foreach ($rows as $row) {
            $line = $row['line'];
            $c = $row['cells'];
            $code = self::unsafe($c['kode'] ?? '');
            try {
                if ($row['extra']) {
                    throw new DomainError('Jumlah kolom lebih banyak dari baris judul. Periksa tanda pemisah atau tanda kutip.');
                }
                if ($code !== '' && isset($seenCodes[mb_strtolower($code)])) {
                    throw new DomainError("Kode '$code' muncul lagi di baris {$seenCodes[mb_strtolower($code)]}.");
                }
                $bc = self::unsafe($c['barcode'] ?? '');
                if ($bc !== '' && isset($seenBarcodes[$bc])) {
                    throw new DomainError("Barcode '$bc' muncul lagi di baris {$seenBarcodes[$bc]}.");
                }
                $existing = $code === '' ? null : Db::one('SELECT id FROM products WHERE code = ?', [$code]);
                if ($existing && !$updateExisting) {
                    throw new DomainError("Kode '$code' sudah ada. Centang 'perbarui produk yang sudah ada' bila ingin mengubahnya.");
                }
                $in = self::toInput($c, $header, $newCats, $newUnits, (bool) $existing);
                if ($existing && ($c['stok'] ?? '') !== '' && in_array('stok', $header, true)) {
                    $warnings[] = ['row' => $line, 'reason' => "Kolom stok diabaikan untuk produk yang sudah ada ('$code'). Ubah stok lewat pembelian, penyesuaian, atau opname."];
                }
                Db::savepoint(function () use ($actor, $existing, $in, $code, $c, $header, &$creates, &$updates) {
                    if ($existing) {
                        ProductService::update($actor, (int) $existing['id'], $in);
                        if (in_array('aktif', $header, true) && ($c['aktif'] ?? '') !== '') {
                            ProductService::setActive($actor, (int) $existing['id'], self::bool($c['aktif'], 'aktif'));
                        }
                        $updates++;
                    } else {
                        $made = ProductService::create($actor, $in + ['code' => $code]);
                        if (in_array('aktif', $header, true) && ($c['aktif'] ?? '') !== '' && !self::bool($c['aktif'], 'aktif')) {
                            ProductService::setActive($actor, (int) $made['id'], false);
                        }
                        $creates++;
                    }
                });
                if ($code !== '') {
                    $seenCodes[mb_strtolower($code)] = $line;
                }
                if ($bc !== '') {
                    $seenBarcodes[$bc] = $line;
                }
                if (count($sample) < 10) {
                    $sample[] = ['row' => $line, 'action' => $existing ? 'perbarui' : 'baru', 'kode' => $code, 'nama' => $c['nama'] ?? '', 'harga_jual' => $c['harga_jual'] ?? ''];
                }
            } catch (DomainError $e) {
                $errors[] = ['row' => $line, 'code' => $code, 'reason' => $e->getMessage()];
            }
        }
        return [
            'total_rows' => count($rows), 'valid' => count($rows) - count($errors), 'creates' => $creates, 'updates' => $updates,
            'new_categories' => array_values($newCats), 'new_units' => array_values($newUnits),
            'errors' => $errors, 'warnings' => $warnings, 'sample' => $sample,
        ];
    }

    private static function bool(string $v, string $col): bool
    {
        $v = mb_strtolower(trim($v));
        if (in_array($v, ['ya', 'y', '1', 'true', 'iya'], true)) {
            return true;
        }
        if (in_array($v, ['tidak', 't', 'n', '0', 'false', ''], true)) {
            return false;
        }
        throw new DomainError("Kolom '$col' harus 'ya' atau 'tidak' (bukan '$v').");
    }

    private static function qty(string $v, string $label): string
    {
        $v = trim($v);
        if ($v === '') {
            return '0';
        }
        if (!str_contains($v, '.') && substr_count($v, ',') === 1) {
            $v = str_replace(',', '.', $v);
        }
        return $v;
    }

    /** Ubah satu baris CSV menjadi masukan ProductService (hanya kolom yang ada di judul). */
    private static function toInput(array $c, array $header, array &$newCats, array &$newUnits, bool $isUpdate): array
    {
        $has = fn(string $col) => in_array($col, $header, true);
        $in = ['name' => self::unsafe($c['nama'] ?? '')];
        if ($has('barcode')) {
            $in['barcode'] = self::unsafe($c['barcode']);
        }
        if ($has('desimal')) {
            $in['allow_decimal'] = self::bool($c['desimal'], 'desimal');
        }
        $money = function (string $v, string $label) {
            if ($v !== '' && !preg_match('/^\d+$/', $v)) {
                throw new DomainError("$label harus angka bulat tanpa titik/koma ribuan (contoh 12500), bukan '$v'.");
            }
            return $v;
        };
        $in['price'] = $money($c['harga_jual'] ?? '', 'Harga jual');
        if ($in['price'] === '') {
            throw new DomainError('Harga jual wajib diisi.');
        }
        if ($has('harga_beli')) {
            $v = $c['harga_beli'];
            if ($v !== '' && !preg_match('/^\d+(\.\d{1,2})?$/', $v)) {
                throw new DomainError("Harga beli harus angka (maksimal 2 desimal, titik sebagai desimal), bukan '$v'.");
            }
            $in['cost'] = $v === '' ? 0 : $v;
        }
        if ($has('stok_min')) {
            $in['min_stock'] = self::qty($c['stok_min'], 'Stok minimum');
        }
        if (!$isUpdate && $has('stok')) {
            $in['stock'] = self::qty($c['stok'], 'Stok');
        }
        if ($has('harga_bertingkat')) {
            $in['tiers'] = [];
            foreach (array_filter(explode('|', self::unsafe($c['harga_bertingkat'])), fn($s) => trim($s) !== '') as $pair) {
                $parts = explode(':', $pair);
                if (count($parts) !== 2 || !preg_match('/^\d+$/', trim($parts[1]))) {
                    throw new DomainError("Harga bertingkat '$pair' salah. Format: jumlah_minimal:harga, dipisah | (contoh 10:11500|100:11000).");
                }
                $in['tiers'][] = ['min_qty' => self::qty($parts[0], 'Jumlah minimal'), 'price' => trim($parts[1])];
            }
        }
        if ($has('satuan_jual')) {
            $in['sell_units'] = [];
            foreach (array_filter(explode('|', self::unsafe($c['satuan_jual'])), fn($s) => trim($s) !== '') as $pair) {
                $parts = explode(':', $pair);
                if (count($parts) !== 2) {
                    throw new DomainError("Satuan jual '$pair' salah. Format: nama:faktor, dipisah | (contoh roll:100|dus:12).");
                }
                $in['sell_units'][] = ['name' => trim($parts[0]), 'factor' => self::qty($parts[1], 'Faktor')];
            }
        }
        if ($has('kategori')) {
            $in['category_id'] = self::resolve('categories', self::unsafe($c['kategori']), $newCats, 'Kategori');
        }
        if ($has('satuan')) {
            $in['unit_id'] = self::resolve('units', self::unsafe($c['satuan']), $newUnits, 'Satuan');
        }
        return $in;
    }

    /** Cari berdasarkan nama (tidak peka huruf besar); buat bila belum ada. */
    private static function resolve(string $table, string $name, array &$created, string $label): ?int
    {
        if ($name === '') {
            return null;
        }
        if (mb_strlen($name) > 80) {
            throw new DomainError("$label terlalu panjang.");
        }
        $row = Db::one("SELECT id, active FROM `$table` WHERE name = ?", [$name]);
        if ($row) {
            if (!(int) $row['active']) {
                throw new DomainError("$label '$name' sudah dinonaktifkan. Aktifkan dulu atau pakai nama lain.");
            }
            return (int) $row['id'];
        }
        $id = Db::insert("INSERT INTO `$table` (name) VALUES (?)", [$name]);
        $created[mb_strtolower($name)] = $name;
        return $id;
    }
}

/** Internal: membatalkan transaksi impor sambil membawa hasil pratinjau. */
final class CsvRollback extends \RuntimeException
{
    public function __construct(public readonly array $result)
    {
        parent::__construct('rollback');
    }
}