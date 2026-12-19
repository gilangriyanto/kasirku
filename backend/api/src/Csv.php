<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * CSV untuk Excel Indonesia: UTF-8 dengan BOM, pemisah ";", akhir baris CRLF, angka tanpa pemisah ribuan
 * (desimal memakai koma, sesuai pengaturan regional Indonesia), teks yang mengandung ; " atau baris baru diberi kutip.
 * Teks yang diawali = + - @ (atau tab/CR) diberi awalan ' supaya tidak dijalankan Excel sebagai rumus.
 */
final class Csv
{
    public const BOM = "\xEF\xBB\xBF";

    /** Nilai angka: int apa adanya, float/desimal-string memakai koma, tanpa ribuan. Teks: dilindungi. */
    public static function cell(mixed $v, string $type = 'text'): string
    {
        if ($v === null) {
            return '';
        }
        if ($type === 'money' || $type === 'int') {
            return (string) (int) $v;
        }
        if ($type === 'qty') {
            $s = is_string($v) ? $v : number_format((float) $v, 3, '.', '');
            if (str_contains($s, '.')) {
                $s = rtrim(rtrim($s, '0'), '.');
            }
            return $s === '' || $s === '-' ? '0' : str_replace('.', ',', $s);
        }
        if ($type === 'decimal') {
            return str_replace('.', ',', rtrim(rtrim(number_format((float) $v, 2, '.', ''), '0'), '.'));
        }
        $s = (string) $v;
        if ($s !== '' && strpbrk($s[0], "=+-@\t\r") !== false) {
            $s = "'" . $s;
        }
        return self::quote($s);
    }

    public static function quote(string $s): string
    {
        if ($s !== '' && strpbrk($s, ";\"\r\n") !== false) {
            return '"' . str_replace('"', '""', $s) . '"';
        }
        return $s;
    }

    /**
     * @param array<int,array{key:string,label:string,type?:string}> $columns
     * @param array<int,array<string,mixed>> $rows
     * @param array<string,mixed>|null $totals baris total (kunci sama dengan kolom)
     */
    public static function build(array $columns, array $rows, ?array $totals = null): string
    {
        $out = self::BOM . implode(';', array_map(fn($c) => self::quote($c['label']), $columns)) . "\r\n";
        foreach ($rows as $r) {
            $out .= self::line($columns, $r) . "\r\n";
        }
        if ($totals !== null) {
            $out .= self::line($columns, $totals) . "\r\n";
        }
        return $out;
    }

    private static function line(array $columns, array $row): string
    {
        $cells = [];
        foreach ($columns as $c) {
            $cells[] = self::cell($row[$c['key']] ?? null, $c['type'] ?? 'text');
        }
        return implode(';', $cells);
    }
}
