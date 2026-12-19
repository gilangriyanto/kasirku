<?php
declare(strict_types=1);

namespace Kasirku;

/** Piutang pelanggan (bon) dan hutang supplier. Saldo selalu dihitung dari faktur, tidak disimpan terpisah. */
final class DebtService
{
    /** $lock = true: pembacaan mengunci dan melihat data TERBARU (wajib untuk pemeriksaan batas bon di dalam transaksi). */
    public static function customerBalance(int $customerId, bool $lock = false): int
    {
        return (int) Db::one(
            "SELECT COALESCE(SUM(GREATEST(0, total - returned_total - paid_total)), 0) b FROM sales WHERE customer_id = ? AND method = 'bon' AND status = 'completed'" . ($lock ? ' FOR UPDATE' : ''),
            [$customerId]
        )['b'];
    }

    public static function supplierBalance(int $supplierId): int
    {
        return (int) Db::one(
            "SELECT COALESCE(SUM(GREATEST(0, total - returned_total - paid_total)), 0) b FROM purchases WHERE supplier_id = ? AND status = 'tempo'",
            [$supplierId]
        )['b'];
    }

    /** Bayar bon pelanggan: dialokasikan ke faktur tertua lebih dulu. */
    public static function payCustomer(array $actor, int $customerId, mixed $amount, string $method = 'cash'): array
    {
        Permissions::require($actor, 'customer.pay');
        return self::pay($actor, true, $customerId, $amount, $method);
    }

    /** Bayar hutang supplier: dialokasikan ke faktur dengan jatuh tempo terdekat lebih dulu. */
    public static function paySupplier(array $actor, int $supplierId, mixed $amount, string $method = 'cash'): array
    {
        Permissions::require($actor, 'supplier.pay');
        return self::pay($actor, false, $supplierId, $amount, $method);
    }

    private static function pay(array $actor, bool $customer, int $partyId, mixed $amount, string $method): array
    {
        $amount = Num::money($amount, 'Pembayaran');
        if ($amount <= 0) {
            throw new DomainError('Pembayaran harus lebih dari 0.');
        }
        if (!in_array($method, ['cash', 'qris', 'transfer'], true)) {
            throw new DomainError('Metode pembayaran tidak valid.');
        }
        return Db::tx(function () use ($actor, $customer, $partyId, $amount, $method) {
            if ($customer) {
                $party = Db::one('SELECT id, name FROM customers WHERE id = ?', [$partyId]);
                $docs = Db::all(
                    "SELECT id, total, returned_total, paid_total FROM sales
                     WHERE customer_id = ? AND method = 'bon' AND status = 'completed' AND total - returned_total - paid_total > 0
                     ORDER BY sold_at, id FOR UPDATE",
                    [$partyId]
                );
            } else {
                $party = Db::one('SELECT id, name FROM suppliers WHERE id = ?', [$partyId]);
                $docs = Db::all(
                    "SELECT id, total, returned_total, paid_total FROM purchases
                     WHERE supplier_id = ? AND status = 'tempo' AND total - returned_total - paid_total > 0
                     ORDER BY due_date, id FOR UPDATE",
                    [$partyId]
                );
            }
            if (!$party) {
                throw new DomainError('Data tidak ditemukan.');
            }
            $owed = 0;
            foreach ($docs as $d) {
                $owed += (int) $d['total'] - (int) $d['returned_total'] - (int) $d['paid_total'];
            }
            if ($amount > $owed) {
                throw new DomainError('Pembayaran tidak boleh melebihi sisa hutang/bon.');
            }

            $now = Db::now();
            $left = $amount;
            $allocations = [];
            foreach ($docs as $d) {
                if ($left <= 0) {
                    break;
                }
                $open = (int) $d['total'] - (int) $d['returned_total'] - (int) $d['paid_total'];
                $part = min($open, $left);
                $left -= $part;
                $allocations[] = ['id' => (int) $d['id'], 'amount' => $part];
                if ($customer) {
                    Db::run('UPDATE sales SET paid_total = paid_total + ? WHERE id = ?', [$part, $d['id']]);
                    Db::run('INSERT INTO sale_payments (sale_id, amount, method, paid_at, user_id) VALUES (?,?,?,?,?)', [$d['id'], $part, $method, $now, $actor['id']]);
                } else {
                    Db::run('UPDATE purchases SET paid_total = paid_total + ? WHERE id = ?', [$part, $d['id']]);
                    Db::run('INSERT INTO purchase_payments (purchase_id, amount, method, paid_at, user_id) VALUES (?,?,?,?,?)', [$d['id'], $part, $method, $now, $actor['id']]);
                }
            }
            if ($method === 'cash') {
                $shift = ShiftService::activeFor((int) $actor['id']);
                CashService::system(
                    $customer ? 'in' : 'out',
                    $customer ? 'Pembayaran Bon' : 'Bayar Hutang',
                    $party['name'],
                    $amount,
                    $shift['id'] ?? null,
                    $customer ? 'customer_payment' : 'supplier_payment',
                    $partyId,
                    (int) $actor['id']
                );
            }
            Audit::log($actor, $customer ? 'customer_pay' : 'supplier_pay', $customer ? 'customer' : 'supplier', $partyId, null, ['amount' => $amount, 'method' => $method]);
            return [
                'allocations' => $allocations,
                'balance' => $customer ? self::customerBalance($partyId) : self::supplierBalance($partyId),
            ];
        });
    }
}
