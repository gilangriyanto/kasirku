<?php
declare(strict_types=1);

namespace Kasirku;

/** Mengubah pengaturan toko & aturan izin. Hanya Pemilik; setiap perubahan dicatat (sebelum/sesudah) di audit_log. */
final class SettingsService
{
    private const TEXT = ['store_name' => 100, 'address' => 255, 'phone' => 40, 'footer' => 255, 'logo' => 300000];
    private const BOOL = ['show_logo', 'tax_enabled', 'require_shift', 'cashier_add_customer', 'require_transfer_ref', 'cashier_see_all_history'];
    private const MODE = ['cashier_return', 'cashier_void'];

    /** Logo disimpan sebagai data URL gambar raster (bukan SVG, supaya tidak bisa membawa skrip), maksimal 200 KB. */
    private static function assertLogo(string $v): void
    {
        if (!preg_match('#^data:image/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$#', $v, $m)) {
            throw new DomainError('Logo harus gambar PNG, JPEG, WebP, atau GIF (bukan SVG).');
        }
        $bin = base64_decode($m[2], true);
        if ($bin === false || strlen($bin) > 200 * 1024) {
            throw new DomainError('Logo terlalu besar (maksimal 200 KB) atau rusak.');
        }
        if (@getimagesizefromstring($bin) === false) {
            throw new DomainError('File logo bukan gambar yang valid.');
        }
    }

    public static function update(array $actor, array $in): array
    {
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat mengubah pengaturan.');
        }
        $new = [];
        foreach ($in as $k => $v) {
            $k = (string) $k;
            if (isset(self::TEXT[$k])) {
                $v = trim((string) $v);
                if (mb_strlen($v) > self::TEXT[$k]) {
                    throw new DomainError("Isi pengaturan '$k' terlalu panjang.");
                }
                if ($k === 'store_name' && $v === '') {
                    throw new DomainError('Nama toko tidak boleh kosong.');
                }
                if ($k === 'logo' && $v !== '') {
                    self::assertLogo($v);
                }
            } elseif (in_array($k, self::BOOL, true)) {
                $v = ($v === true || $v === 1 || $v === '1') ? '1' : (($v === false || $v === 0 || $v === '0') ? '0' : throw new DomainError("Pengaturan '$k' harus ya/tidak."));
            } elseif (in_array($k, self::MODE, true)) {
                if (!in_array($v, ['pin', 'off', 'free'], true)) {
                    throw new DomainError("Pengaturan '$k' harus salah satu dari: pin, off, free.");
                }
            } elseif ($k === 'paper') {
                if (!in_array($v, ['58mm', '80mm'], true)) {
                    throw new DomainError('Ukuran kertas struk harus 58mm atau 80mm.');
                }
            } elseif ($k === 'rounding') {
                if (!in_array((string) $v, ['0', '100', '500'], true)) {
                    throw new DomainError('Pembulatan harus 0, 100, atau 500.');
                }
                $v = (string) $v;
            } elseif ($k === 'tax_rate') {
                if (!is_numeric($v) || (int) $v != $v || $v < 0 || $v > 100) {
                    throw new DomainError('Tarif PPN harus bilangan bulat 0 sampai 100.');
                }
                $v = (string) (int) $v;
            } elseif ($k === 'bon_due_days') {
                if (!is_numeric($v) || (int) $v != $v || $v < 0 || $v > 365) {
                    throw new DomainError('Tempo bon harus 0 sampai 365 hari.');
                }
                $v = (string) (int) $v;
            } elseif ($k === 'held_expire_days') {
                if (!is_numeric($v) || (int) $v != $v || $v < 0 || $v > 365) {
                    throw new DomainError('Masa berlaku transaksi ditahan harus 0 sampai 365 hari (0 = tidak pernah kedaluwarsa).');
                }
                $v = (string) (int) $v;
            } elseif ($k === 'bon_overdue_policy') {
                if (!in_array($v, ['warn', 'block', 'pin'], true)) {
                    throw new DomainError('Kebijakan bon lewat jatuh tempo harus warn (peringatan), block (blokir), atau pin (butuh PIN Pemilik).');
                }
            } elseif (preg_match('/^group_discount_(umum|teknisi|kontraktor)$/', $k)) {
                if (!is_numeric($v) || $v < 0 || $v > 100) {
                    throw new DomainError('Diskon grup harus 0 sampai 100 persen.');
                }
                $v = rtrim(rtrim(number_format((float) $v, 2, '.', ''), '0'), '.');
                $v = $v === '' ? '0' : $v;
            } elseif ($k === 'cashier_max_discount_pct') {
                if (!is_numeric($v) || $v < 0 || $v > 100) {
                    throw new DomainError('Batas diskon kasir harus 0 sampai 100 persen.');
                }
                $v = rtrim(rtrim(number_format((float) $v, 2, '.', ''), '0'), '.');
                $v = $v === '' ? '0' : $v;
            } else {
                throw new DomainError("Pengaturan '$k' tidak dikenal.");
            }
            $new[$k] = (string) $v;
        }
        return Db::tx(function () use ($actor, $new) {
            $before = [];
            $after = [];
            foreach ($new as $k => $v) {
                $old = Db::one('SELECT v FROM settings WHERE k = ?', [$k]);
                if ($old !== null && $old['v'] === $v) {
                    continue;
                }
                $before[$k] = $k === 'logo' ? '(logo)' : ($old['v'] ?? null);
                $after[$k] = $k === 'logo' ? '(logo)' : $v;
                Db::run('INSERT INTO settings (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
            }
            if ($after) {
                Audit::log($actor, 'settings_update', 'settings', '', $before, $after);
            }
            Settings::flush();
            return Settings::publicAll();
        });
    }
}
