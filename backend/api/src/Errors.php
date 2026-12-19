<?php
declare(strict_types=1);

namespace Kasirku;

/** Pelanggaran aturan bisnis / input tidak valid (HTTP 422). */
class DomainError extends \RuntimeException {}

/** Pengguna login tetapi tidak berhak (HTTP 403). */
class ForbiddenError extends \RuntimeException {}

/** Belum login / sesi tidak valid / kredensial salah (HTTP 401). */
class AuthError extends \RuntimeException {}

/** Terlalu banyak percobaan login (HTTP 429). */
class TooManyAttempts extends \RuntimeException {}

/** Permintaan bentrok / masih diproses (HTTP 409). */
class ConflictError extends \RuntimeException {}

/** Internal: kunci idempotensi sudah ada. Tidak pernah sampai ke pengguna. */
final class IdempotencyDuplicate extends \RuntimeException {}
