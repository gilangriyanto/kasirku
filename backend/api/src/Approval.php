<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Persetujuan Pemilik lewat PIN untuk tindakan kasir yang sensitif (diskon di atas batas, retur, void).
 *
 * Aturan per tindakan diambil dari pengaturan (bisa diubah Pemilik):
 *   cashier_max_discount_pct  batas diskon kasir (persen dari harga sebelum diskon), awal 0
 *   cashier_return            pin | off | free   (awal: pin)
 *   cashier_void              pin | off | free   (awal: pin)
 * Pemilik sendiri tidak perlu PIN. PIN salah dibatasi seperti login (5 kali / 15 menit per kasir) dan semua
 * pemakaian PIN (berhasil maupun gagal) tercatat di audit_log: siapa kasirnya, siapa yang menyetujui.
 */
final class Approval
{
    public const MAX_FAILS = 5;
    public const WINDOW_SECONDS = 900;

    private const LABEL = ['discount' => 'diskon', 'return' => 'retur', 'void' => 'pembatalan (void) transaksi', 'credit' => 'penjualan bon yang melewati batas bon atau pelanggan lewat jatuh tempo'];

    public static function mode(string $action): string
    {
        return match ($action) {
            'return' => Settings::str('cashier_return', 'pin'),
            'void' => Settings::str('cashier_void', 'pin'),
            default => 'pin',
        };
    }

    /** Batas diskon kasir dalam basis point (1% = 100). */
    public static function discountLimitBp(): int
    {
        $v = Settings::str('cashier_max_discount_pct', '0');
        return is_numeric($v) ? max(0, min(10000, (int) round((float) $v * 100))) : 0;
    }

    /** Murni aritmetika bilangan bulat: diskon * 10000 <= batas_bp * harga_kotor. */
    public static function discountWithinLimit(int $discount, int $gross): bool
    {
        return $discount * 10000 <= self::discountLimitBp() * $gross;
    }

    /**
     * Pastikan tindakan boleh dilakukan. Mengembalikan data Pemilik penyetuju (id, name) bila PIN dipakai,
     * atau null bila tidak perlu persetujuan (Pemilik sendiri / pengaturan "free").
     * Lempar PinRequiredError bila PIN kosong/salah, ForbiddenError bila tindakan dimatikan untuk kasir.
     */
    public static function authorize(array $actor, string $action, ?string $pin, string $entity, int|string $entityId, array $detail = [], ?string $why = null): ?array
    {
        if (($actor['role'] ?? '') === 'owner') {
            return null;
        }
        $label = self::LABEL[$action] ?? $action;
        $mode = self::mode($action);
        if ($mode === 'free') {
            return null;
        }
        if ($mode === 'off') {
            throw new ForbiddenError('Tindakan ' . $label . ' hanya dapat dilakukan oleh Pemilik. Minta Pemilik untuk melakukannya.');
        }
        $pin = $pin === null ? '' : trim($pin);
        if ($pin === '') {
            throw new PinRequiredError('Tindakan ' . $label . ' memerlukan PIN Pemilik. ' . ($why ? $why . ' ' : '') . 'Minta Pemilik memasukkan PIN-nya.', 'pin_required');
        }

        return self::verifyPin($actor, $pin, $action, $entity, $entityId, $detail, null);
    }

    /** Tindakan sensitif yang WAJIB PIN meskipun pelakunya Pemilik (mis. koreksi saldo awal). Hanya PIN milik Pemilik itu sendiri. */
    public static function confirmOwner(array $actor, ?string $pin, string $action, string $entity, int|string $entityId, array $detail = []): void
    {
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat melakukan tindakan ini.');
        }
        $pin = $pin === null ? '' : trim($pin);
        if ($pin === '') {
            throw new PinRequiredError('Tindakan ini memerlukan PIN Pemilik. Masukkan PIN Anda.', 'pin_required');
        }
        self::verifyPin($actor, $pin, $action, $entity, $entityId, $detail, (int) $actor['id']);
    }

    private static function verifyPin(array $actor, string $pin, string $action, string $entity, int|string $entityId, array $detail, ?int $onlyOwnerId): array
    {
        $user = 'pin:' . (int) $actor['id'];
        $side = Db::side();
        $since = Clock::now()->modify('-' . self::WINDOW_SECONDS . ' seconds')->format('Y-m-d H:i:s');
        $st = $side->prepare('SELECT COUNT(*) FROM login_attempts WHERE username = ? AND created_at >= ?');
        $st->execute([$user, $since]);
        if ((int) $st->fetchColumn() >= self::MAX_FAILS) {
            throw new TooManyAttempts('Terlalu banyak PIN salah. Tunggu 15 menit, atau minta Pemilik melakukan tindakan ini sendiri.');
        }

        $approver = null;
        foreach (Db::all("SELECT id, name, pin_hash FROM users WHERE role = 'owner' AND active = 1 AND pin_hash IS NOT NULL" . ($onlyOwnerId !== null ? ' AND id = ' . $onlyOwnerId : '') . ' ORDER BY id') as $o) {
            if (password_verify($pin, (string) $o['pin_hash'])) {
                $approver = ['id' => (int) $o['id'], 'name' => (string) $o['name']];
                break;
            }
        }
        if ($approver === null) {
            $side->prepare('INSERT INTO login_attempts (username, ip, created_at) VALUES (?,?,?)')->execute([$user, Auth::ip(), Clock::stamp()]);
            self::sideAudit($actor, 'pin_failed', $entity, $entityId, ['action' => $action] + $detail);
            throw new PinRequiredError('PIN Pemilik salah. Periksa PIN lalu coba lagi.', 'pin_invalid');
        }
        $side->prepare('DELETE FROM login_attempts WHERE username = ?')->execute([$user]);
        return $approver;
    }

    /** Catat pemakaian PIN yang berhasil (di dalam transaksi bisnis, jadi ikut batal bila transaksinya batal). */
    public static function record(array $actor, array $approver, string $action, string $entity, int|string $entityId, array $detail = []): void
    {
        Audit::log($actor, 'pin_approval', $entity, $entityId, null, [
            'action' => $action,
            'cashier_id' => (int) $actor['id'],
            'cashier_name' => (string) ($actor['name'] ?? ''),
            'approved_by' => $approver['id'],
            'approved_by_name' => $approver['name'],
        ] + $detail);
    }

    private static function sideAudit(array $actor, string $action, string $entity, int|string $entityId, array $after): void
    {
        Db::side()->prepare(
            'INSERT INTO audit_log (user_id, action, entity, entity_id, before_json, after_json, ip, created_at) VALUES (?,?,?,?,?,?,?,?)'
        )->execute([
            $actor['id'], $action, $entity, (string) $entityId, null,
            json_encode($after + ['cashier_id' => (int) $actor['id'], 'cashier_name' => (string) ($actor['name'] ?? '')], JSON_UNESCAPED_UNICODE),
            Auth::ip(), Clock::stamp(),
        ]);
    }
}
