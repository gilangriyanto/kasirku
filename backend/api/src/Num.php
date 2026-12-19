<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Angka aman untuk uang dan kuantitas.
 * - Uang: bilangan bulat rupiah.
 * - Kuantitas: dihitung sebagai integer "milli" (1.500 => 1500) agar tidak ada galat float.
 */
final class Num
{
    public static function milli(mixed $v): int
    {
        if (is_int($v)) {
            $s = (string) $v;
        } elseif (is_float($v)) {
            $r = round($v, 3);
            if (abs($r - $v) > 1e-9) {
                throw new DomainError('Jumlah maksimal 3 angka desimal.');
            }
            $s = number_format($r, 3, '.', '');
        } elseif (is_string($v)) {
            $s = trim($v);
        } else {
            throw new DomainError('Jumlah tidak valid.');
        }
        if (!preg_match('/^(-?)(\d{1,9})(?:\.(\d{1,3}))?$/', $s, $m)) {
            throw new DomainError('Jumlah tidak valid.');
        }
        $n = (int) $m[2] * 1000 + (int) str_pad($m[3] ?? '', 3, '0');
        return $m[1] === '-' ? -$n : $n;
    }

    public static function str(int $milli): string
    {
        $sign = $milli < 0 ? '-' : '';
        $a = abs($milli);
        return $sign . intdiv($a, 1000) . '.' . str_pad((string) ($a % 1000), 3, '0', STR_PAD_LEFT);
    }

    public static function money(mixed $v, string $label = 'Nominal'): int
    {
        if (is_string($v) && preg_match('/^-?\d{1,15}$/', trim($v))) {
            $v = (int) trim($v);
        }
        if (is_float($v) && floor($v) === $v && abs($v) < 1e15) {
            $v = (int) $v;
        }
        if (!is_int($v)) {
            throw new DomainError($label . ' harus berupa bilangan bulat rupiah.');
        }
        return $v;
    }

    /** Harga beli per satuan: maksimal 2 desimal, tidak minus. */
    public static function cost(mixed $v, string $label = 'Harga beli'): float
    {
        if (!is_int($v) && !is_float($v) && !(is_string($v) && is_numeric($v))) {
            throw new DomainError($label . ' tidak valid.');
        }
        $f = round((float) $v, 2);
        if ($f < 0 || $f > 1e12) {
            throw new DomainError($label . ' tidak boleh minus.');
        }
        return $f;
    }

    public static function dec2(float $v): string
    {
        return number_format($v, 2, '.', '');
    }

    /** Total baris: harga satuan x kuantitas, dibulatkan ke rupiah. */
    public static function line(int|float $unitPrice, int $milli): int
    {
        return (int) round($unitPrice * $milli / 1000);
    }
}
