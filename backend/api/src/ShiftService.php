<?php
declare(strict_types=1);

namespace Kasirku;

final class ShiftService
{
    public static function activeFor(int $userId): ?array
    {
        return Db::one('SELECT * FROM shifts WHERE active_user_id = ?', [$userId]);
    }

    /** Uang tunai yang seharusnya ada di laci: modal + semua kas masuk - kas keluar pada shift ini. */
    public static function expected(array $shift): int
    {
        $net = (int) Db::one(
            "SELECT COALESCE(SUM(CASE direction WHEN 'in' THEN amount ELSE -amount END), 0) n FROM cash_entries WHERE shift_id = ?",
            [$shift['id']]
        )['n'];
        return (int) $shift['opening_cash'] + $net;
    }

    public static function open(array $actor, mixed $opening): array
    {
        Permissions::require($actor, 'shift.open');
        $opening = Num::money($opening, 'Modal awal');
        if ($opening < 0) {
            throw new DomainError('Nominal tidak boleh minus.');
        }
        return Db::tx(function () use ($actor, $opening) {
            if (self::activeFor((int) $actor['id'])) {
                throw new DomainError('Shift Anda masih aktif. Tutup dulu sebelum membuka yang baru.');
            }
            try {
                $id = Db::insert(
                    "INSERT INTO shifts (user_id, opened_at, opening_cash, status, active_user_id) VALUES (?,?,?, 'active', ?)",
                    [$actor['id'], Db::now(), $opening, $actor['id']]
                );
            } catch (\PDOException $e) {
                if ($e->getCode() === '23000') {
                    throw new DomainError('Shift Anda masih aktif.');
                }
                throw $e;
            }
            Audit::log($actor, 'shift_open', 'shift', $id, null, ['opening' => $opening]);
            return Db::one('SELECT * FROM shifts WHERE id = ?', [$id]);
        });
    }

    public static function close(array $actor, mixed $counted): array
    {
        Permissions::require($actor, 'shift.close');
        $counted = Num::money($counted, 'Uang fisik');
        if ($counted < 0) {
            throw new DomainError('Nominal tidak boleh minus.');
        }
        return Db::tx(function () use ($actor, $counted) {
            $shift = Db::one('SELECT * FROM shifts WHERE active_user_id = ? FOR UPDATE', [$actor['id']]);
            if (!$shift) {
                throw new DomainError('Tidak ada shift aktif.');
            }
            $expected = self::expected($shift);
            Db::run(
                "UPDATE shifts SET status = 'closed', closed_at = ?, expected_cash = ?, counted_cash = ?, active_user_id = NULL WHERE id = ?",
                [Db::now(), $expected, $counted, $shift['id']]
            );
            Audit::log($actor, 'shift_close', 'shift', (int) $shift['id'], null, ['expected' => $expected, 'counted' => $counted]);
            return ['id' => (int) $shift['id'], 'expected' => $expected, 'counted' => $counted, 'difference' => $counted - $expected];
        });
    }
}
