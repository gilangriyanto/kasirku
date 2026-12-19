<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Idempotency key untuk semua operasi yang mengubah data.
 *
 * Kunci diklaim lewat INSERT ke idempotency_keys DI DALAM transaksi bisnis yang sama:
 *  - Permintaan sama dikirim dua kali  -> satu catatan, respons sama (replay).
 *  - Permintaan kedua datang saat yang pertama masih berjalan -> INSERT-nya menunggu (kunci unik InnoDB)
 *    sampai yang pertama commit, lalu menerima respons yang sama. Tidak ada status "sedang diproses" yang bisa nyangkut.
 *  - Permintaan pertama gagal (error / koneksi putus) -> transaksi di-rollback, kunci ikut lepas, percobaan ulang jalan normal.
 *  - Kunci sama dengan isi permintaan berbeda -> ditolak.
 */
final class Idempotency
{
    private const KEEP_DAYS = 7;

    public static function validKey(string $key): bool
    {
        return (bool) preg_match('/^[A-Za-z0-9_-]{8,64}$/', $key);
    }

    /** Sidik jari permintaan: metode + path + isi mentah. Percobaan ulang klien harus identik. */
    public static function fingerprint(string $method, string $path, string $rawBody): string
    {
        return hash('sha256', $method . '|' . $path . '|' . $rawBody);
    }

    /**
     * @param callable():mixed $fn Operasi bisnis; hasilnya dibungkus {"data": ...}.
     * @return array{0:int,1:string,2:bool} [kode HTTP, isi JSON, apakah ini replay]
     */
    public static function execute(array $actor, string $key, string $fingerprint, callable $fn): array
    {
        if (!self::validKey($key)) {
            throw new DomainError('Idempotency-Key tidak valid. Gunakan 8–64 karakter huruf, angka, minus, atau garis bawah.');
        }
        $userId = (int) $actor['id'];

        for ($attempt = 1; $attempt <= 3; $attempt++) {
            try {
                $out = Db::tx(function () use ($userId, $key, $fingerprint, $fn) {
                    try {
                        Db::run(
                            'INSERT INTO idempotency_keys (user_id, idem_key, fingerprint, created_at) VALUES (?,?,?,?)',
                            [$userId, $key, $fingerprint, Clock::stamp()]
                        );
                    } catch (\PDOException $e) {
                        if (($e->errorInfo[1] ?? 0) === 1062) {
                            throw new IdempotencyDuplicate();
                        }
                        throw $e;
                    }
                    $body = json_encode(['data' => $fn()], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
                    Db::run(
                        'UPDATE idempotency_keys SET response_code = 200, response_body = ? WHERE user_id = ? AND idem_key = ?',
                        [$body, $userId, $key]
                    );
                    return [200, $body, false];
                });
                if (random_int(1, 100) === 1) {
                    self::cleanup();
                }
                return $out;
            } catch (IdempotencyDuplicate $e) {
                // Sudah ada (committed): ambil hasilnya. Kalau barisnya hilang (yang pertama gagal), coba klaim lagi.
                $row = Db::one('SELECT fingerprint, response_code, response_body FROM idempotency_keys WHERE user_id = ? AND idem_key = ?', [$userId, $key]);
                if ($row === null) {
                    continue;
                }
                if (!hash_equals((string) $row['fingerprint'], $fingerprint)) {
                    throw new DomainError('Kunci Idempotency-Key ini sudah dipakai untuk permintaan lain. Buat kunci baru untuk transaksi baru.');
                }
                if ($row['response_body'] !== null) {
                    return [(int) $row['response_code'], (string) $row['response_body'], true];
                }
            } catch (\PDOException $e) {
                if (($e->errorInfo[1] ?? 0) === 1205) { // lock wait timeout: permintaan pertama terlalu lama
                    throw new ConflictError('Permintaan yang sama masih diproses. Tunggu beberapa detik, lalu kirim ulang dengan kunci yang sama.');
                }
                throw $e;
            }
        }
        throw new ConflictError('Permintaan yang sama sedang diproses. Tunggu beberapa detik, lalu kirim ulang dengan kunci yang sama.');
    }

    private static function cleanup(): void
    {
        Db::run('DELETE FROM idempotency_keys WHERE created_at < ?', [Clock::now()->modify('-' . self::KEEP_DAYS . ' days')->format('Y-m-d H:i:s')]);
    }
}
