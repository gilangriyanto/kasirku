<?php
declare(strict_types=1);

namespace Kasirku;

/** Buku kas fisik (laci). Append-only: tidak ada edit/hapus, hanya entri pembalik. */
final class CashService
{
    public static function system(string $direction, string $category, string $note, int $amount, ?int $shiftId, string $sourceType, int $sourceId, ?int $userId): int
    {
        if ($amount <= 0) {
            return 0;
        }
        return Db::insert(
            'INSERT INTO cash_entries (entry_at, direction, category, note, amount, shift_id, source_type, source_id, is_system, user_id) VALUES (?,?,?,?,?,?,?,?,1,?)',
            [Db::now(), $direction, $category, $note, $amount, $shiftId, $sourceType, $sourceId, $userId]
        );
    }

    public static function manual(array $actor, string $direction, string $category, string $note, mixed $amount): int
    {
        Permissions::require($actor, 'cash.manage');
        if (!in_array($direction, ['in', 'out'], true)) {
            throw new DomainError('Jenis kas tidak valid.');
        }
        $amount = Num::money($amount, 'Jumlah kas');
        $category = trim($category);
        $note = trim($note);
        if ($amount <= 0 || $category === '' || $note === '') {
            throw new DomainError('Isi kategori dan keterangan, serta jumlah lebih dari 0.');
        }
        return Db::tx(function () use ($actor, $direction, $category, $note, $amount) {
            $shift = ShiftService::activeFor((int) $actor['id']);
            $id = Db::insert(
                'INSERT INTO cash_entries (entry_at, direction, category, note, amount, shift_id, is_system, user_id) VALUES (?,?,?,?,?,?,0,?)',
                [Db::now(), $direction, $category, $note, $amount, $shift['id'] ?? null, $actor['id']]
            );
            Audit::log($actor, 'cash_manual', 'cash_entry', $id, null, compact('direction', 'category', 'note', 'amount'));
            return $id;
        });
    }

    /** Koreksi catatan kas manual dengan entri pembalik. Entri otomatis tidak bisa dikoreksi di sini. */
    public static function reverse(array $actor, int $entryId, string $reason): int
    {
        Permissions::require($actor, 'cash.manage');
        $reason = trim($reason);
        if ($reason === '') {
            throw new DomainError('Alasan koreksi wajib diisi.');
        }
        return Db::tx(function () use ($actor, $entryId, $reason) {
            $e = Db::one('SELECT * FROM cash_entries WHERE id = ? FOR UPDATE', [$entryId]);
            if (!$e) {
                throw new DomainError('Catatan kas tidak ditemukan.');
            }
            if ((int) $e['is_system'] === 1 || $e['reversal_of'] !== null) {
                throw new DomainError('Catatan otomatis atau koreksi tidak dapat dikoreksi dari sini.');
            }
            if (Db::one('SELECT id FROM cash_entries WHERE reversal_of = ?', [$entryId])) {
                throw new DomainError('Catatan kas ini sudah dikoreksi.');
            }
            $shift = ShiftService::activeFor((int) $actor['id']);
            $id = Db::insert(
                'INSERT INTO cash_entries (entry_at, direction, category, note, amount, shift_id, is_system, reversal_of, user_id) VALUES (?,?,?,?,?,?,0,?,?)',
                [
                    Db::now(), $e['direction'] === 'in' ? 'out' : 'in', 'Koreksi',
                    'Koreksi #' . $entryId . ': ' . $reason, $e['amount'], $shift['id'] ?? null, $entryId, $actor['id'],
                ]
            );
            Audit::log($actor, 'cash_reverse', 'cash_entry', $entryId, $e, ['reversal_id' => $id, 'reason' => $reason]);
            return $id;
        });
    }
}
