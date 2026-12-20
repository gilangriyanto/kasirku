<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Koreksi saldo awal (bon pelanggan / hutang supplier) oleh Pemilik: ubah nominal/jatuh tempo, atau batalkan.
 * HANYA selama belum ada pembayaran pada faktur saldo awal itu. Wajib alasan dan PIN Pemilik; tercatat di audit log
 * dengan nilai sebelum/sesudah. Tidak menyentuh kas atau stok (saldo awal memang tidak pernah menyentuhnya).
 */
final class OpeningService
{
    public static function correct(array $actor, string $kind, int $id, array $in): array
    {
        if (!in_array($kind, ['customers', 'suppliers'], true)) {
            throw new DomainError('Jenis saldo awal tidak dikenal.');
        }
        $cust = $kind === 'customers';
        Permissions::require($actor, $cust ? 'customer.manage' : 'supplier.manage');
        if (($actor['role'] ?? '') !== 'owner') {
            throw new ForbiddenError('Hanya Pemilik yang dapat mengoreksi saldo awal.');
        }
        $action = (string) ($in['action'] ?? '');
        if (!in_array($action, ['update', 'cancel'], true)) {
            throw new DomainError('Pilih tindakan: ubah saldo awal atau batalkan saldo awal.');
        }
        $reason = trim((string) ($in['reason'] ?? ''));
        if ($reason === '') {
            throw new DomainError('Alasan koreksi wajib diisi.');
        }
        if (mb_strlen($reason) > 200) {
            throw new DomainError('Alasan maksimal 200 karakter.');
        }
        $table = $cust ? 'sales' : 'purchases';
        $entity = $cust ? 'sale' : 'purchase';
        $detail = ['action' => $action, 'reason' => $reason];
        Approval::confirmOwner($actor, isset($in['pin']) ? (string) $in['pin'] : null, 'opening_correct', $entity, $id, $detail);

        return Db::tx(function () use ($actor, $cust, $id, $in, $action, $reason, $table, $entity) {
            $row = Db::one("SELECT * FROM `$table` WHERE id = ? FOR UPDATE", [$id]);
            if (!$row || (int) $row['is_opening'] !== 1) {
                throw new DomainError('Faktur ini bukan saldo awal, atau tidak ditemukan.');
            }
            $party = (int) ($cust ? $row['customer_id'] : $row['supplier_id']);
            $no = (string) ($cust ? $row['invoice_no'] : $row['po_no']);
            $cancelled = $cust ? $row['status'] === 'void' : (int) $row['returned_total'] >= (int) $row['total'];
            if ($cancelled) {
                throw new DomainError('Saldo awal ini sudah dibatalkan sebelumnya.');
            }
            $payments = (int) Db::one(
                $cust ? 'SELECT COUNT(*) c FROM sale_payments WHERE sale_id = ?' : 'SELECT COUNT(*) c FROM purchase_payments WHERE purchase_id = ?',
                [$id]
            )['c'];
            if ($payments > 0 || (int) $row['paid_total'] > 0 || (int) $row['returned_total'] > 0) {
                throw new DomainError('Saldo awal ini sudah ada pembayaran (Rp ' . number_format((int) $row['paid_total'], 0, ',', '.') . '), jadi tidak bisa diubah atau dibatalkan. Catat selisihnya sebagai transaksi biasa.');
            }
            $before = ['total' => (int) $row['total'], 'due_date' => $row['due_date']];
            $date = substr((string) ($cust ? $row['sold_at'] : $row['purchased_at']), 0, 10);

            if ($action === 'cancel') {
                if ($cust) {
                    Db::run("UPDATE sales SET status = 'void', voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?", [Db::now(), $actor['id'], mb_substr('Saldo awal dibatalkan: ' . $reason, 0, 255), $id]);
                } else {
                    Db::run('UPDATE purchases SET returned_total = total, note = ? WHERE id = ?', [mb_substr('Saldo awal DIBATALKAN: ' . $reason, 0, 255), $id]);
                }
                $after = ['total' => 0, 'due_date' => $row['due_date'], 'cancelled' => true];
                $audit = 'opening_cancel';
            } else {
                $amount = (int) $row['total'];
                $due = $row['due_date'];
                if (isset($in['amount']) && $in['amount'] !== '') {
                    $amount = Num::money($in['amount'], 'Nominal saldo awal');
                    if ($amount <= 0) {
                        throw new DomainError('Nominal saldo awal harus lebih dari 0. Untuk menghapusnya pilih "Batalkan saldo awal".');
                    }
                }
                if (isset($in['due_date']) && $in['due_date'] !== '') {
                    $due = OpeningCsv::date((string) $in['due_date'], 'jatuh tempo');
                }
                if ($due !== null && $due < $date) {
                    throw new DomainError('Jatuh tempo tidak boleh sebelum tanggal saldo awal (' . $date . ').');
                }
                if ($amount === (int) $row['total'] && $due === $row['due_date']) {
                    throw new DomainError('Tidak ada yang berubah. Ubah nominal atau jatuh tempo lebih dulu.');
                }
                if ($cust) {
                    Db::run('UPDATE sales SET subtotal = ?, total = ?, received = 0, due_date = ? WHERE id = ?', [$amount, $amount, $due, $id]);
                } else {
                    Db::run('UPDATE purchases SET total = ?, due_date = ? WHERE id = ?', [$amount, $due, $id]);
                }
                $after = ['total' => $amount, 'due_date' => $due];
                $audit = 'opening_update';
            }
            Audit::log($actor, $audit, $entity, $id, $before, $after + ['reason' => $reason, 'document' => $no, ($cust ? 'customer_id' : 'supplier_id') => $party]);
            return [
                'id' => $id, 'document' => $no, 'action' => $action, 'total' => $after['total'], 'due_date' => $after['due_date'],
                'balance' => $cust ? DebtService::customerBalance($party) : DebtService::supplierBalance($party),
            ];
        });
    }
}
