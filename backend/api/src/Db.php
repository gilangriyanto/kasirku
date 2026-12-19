<?php
declare(strict_types=1);

namespace Kasirku;

use PDO;
use PDOException;

final class Db
{
    private static ?PDO $pdo = null;
    private static int $depth = 0;
    private static array $cfg = [];
    private static ?PDO $side = null;

    public static function connect(array $cfg): void
    {
        self::$cfg = $cfg;
        self::$side = null;
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $cfg['host'],
            (int) ($cfg['port'] ?? 3306),
            $cfg['name']
        );
        self::$pdo = self::open($dsn, $cfg);
        self::$depth = 0;
    }

    private static function open(string $dsn, array $cfg): PDO
    {
        $pdo = new PDO($dsn, $cfg['user'], $cfg['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET time_zone = '+07:00', SESSION innodb_lock_wait_timeout = 20");
        return $pdo;
    }

    /**
     * Koneksi terpisah (autocommit) untuk catatan yang HARUS tetap tersimpan walaupun transaksi utama dibatalkan,
     * misalnya percobaan PIN yang salah. Jangan dipakai untuk data bisnis.
     */
    public static function side(): PDO
    {
        if (self::$side === null) {
            self::$side = self::open(sprintf('mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4', self::$cfg['host'], (int) (self::$cfg['port'] ?? 3306), self::$cfg['name']), self::$cfg);
        }
        return self::$side;
    }

    public static function pdo(): PDO
    {
        if (self::$pdo === null) {
            throw new \LogicException('Database belum terhubung.');
        }
        return self::$pdo;
    }

    public static function one(string $sql, array $params = []): ?array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        $row = $st->fetch();
        return $row === false ? null : $row;
    }

    public static function all(string $sql, array $params = []): array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    public static function run(string $sql, array $params = []): int
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st->rowCount();
    }

    public static function insert(string $sql, array $params = []): int
    {
        self::run($sql, $params);
        return (int) self::pdo()->lastInsertId();
    }

    /** Jalankan dalam satu transaksi; bila ada error semuanya dibatalkan. Bisa bersarang. */
    public static function tx(callable $fn): mixed
    {
        if (self::$depth > 0) {
            return $fn();
        }
        for ($attempt = 1; ; $attempt++) {
            self::pdo()->beginTransaction();
            self::$depth = 1;
            try {
                $result = $fn();
                self::pdo()->commit();
                self::$depth = 0;
                return $result;
            } catch (\Throwable $e) {
                if (self::pdo()->inTransaction()) {
                    self::pdo()->rollBack();
                }
                self::$depth = 0;
                $deadlock = $e instanceof PDOException && (($e->errorInfo[1] ?? 0) === 1213 || $e->getCode() === '40001');
                if ($deadlock && $attempt < 3) {
                    continue;
                }
                throw $e;
            }
        }
    }

    private static int $spCounter = 0;

    /**
     * Seperti tx(), tetapi di dalam transaksi yang sudah berjalan memakai SAVEPOINT: bila gagal, hanya bagian ini
     * yang dibatalkan (error tetap dilempar ulang). Dipakai impor CSV (pratinjau dan per baris).
     */
    public static function savepoint(callable $fn): mixed
    {
        if (self::$depth === 0) {
            return self::tx($fn);
        }
        $name = 'sp' . (++self::$spCounter);
        self::pdo()->exec("SAVEPOINT $name");
        try {
            $r = $fn();
            self::pdo()->exec("RELEASE SAVEPOINT $name");
            return $r;
        } catch (\Throwable $e) {
            self::pdo()->exec("ROLLBACK TO SAVEPOINT $name");
            throw $e;
        }
    }
    /** Kunci baris produk (urut id supaya tidak deadlock). Hasil: [id => baris]. */
    public static function lockProducts(array $ids): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));
        sort($ids);
        if (!$ids) {
            return [];
        }
        $marks = implode(',', array_fill(0, count($ids), '?'));
        $out = [];
        foreach (self::all("SELECT * FROM products WHERE id IN ($marks) ORDER BY id FOR UPDATE", $ids) as $r) {
            $out[(int) $r['id']] = $r;
        }
        return $out;
    }

    public static function now(): string
    {
        return Clock::stamp();
    }
}
