<?php
declare(strict_types=1);

namespace Kasirku;

/** Pelanggaran aturan bisnis / input tidak valid (HTTP 422). */
class DomainError extends \RuntimeException {}

/** Uang keluar dari laci butuh pilihan sumber uang (HTTP 422, code cash_source_required). */
final class CashSourceRequired extends DomainError {}

/** Pengguna login tetapi tidak berhak (HTTP 403). */
class ForbiddenError extends \RuntimeException {}

/** Tindakan butuh PIN Pemilik (HTTP 403, code pin_required) atau PIN yang dimasukkan salah (code pin_invalid). */
class PinRequiredError extends ForbiddenError
{
    public function __construct(string $message, public readonly string $reason = 'pin_required')
    {
        parent::__construct($message);
    }
}

/** Belum login / sesi tidak valid / kredensial salah (HTTP 401). */
class AuthError extends \RuntimeException {}

/** Terlalu banyak percobaan login (HTTP 429). */
class TooManyAttempts extends \RuntimeException {}

/** Permintaan bentrok / masih diproses (HTTP 409). */
class ConflictError extends \RuntimeException {}

/** Internal: hasil hitung ulang (quote) penjualan; dilempar supaya transaksi DB di-rollback. Tidak pernah sampai ke pengguna. */
final class QuoteDone extends \RuntimeException
{
    public function __construct(public readonly array $result)
    {
        parent::__construct('quote');
    }
}

/** Internal: kunci idempotensi sudah ada. Tidak pernah sampai ke pengguna. */
final class IdempotencyDuplicate extends \RuntimeException {}
