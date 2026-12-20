<?php
declare(strict_types=1);

namespace Kasirku;

/**
 * Menjalankan berkas SQL cadangan KasirKu lewat PHP (tanpa mysql CLI): untuk pemulihan di hosting tanpa SSH.
 * Memecah pernyataan dengan benar walau ada ';' di dalam teks, dan mengabaikan baris komentar.
 */
final class SqlImport
{
    /** @return int jumlah pernyataan yang dijalankan */
    public static function run(\PDO $pdo, string $path): int
    {
        $fh = fopen($path, 'rb');
        if ($fh === false) {
            throw new \RuntimeException('Berkas tidak bisa dibuka: ' . $path);
        }
        @set_time_limit(0);
        $buf = '';
        $quote = '';
        $count = 0;
        try {
            while (($line = fgets($fh)) !== false) {
                if ($quote === '' && trim($buf) === '' && (trim($line) === '' || str_starts_with(ltrim($line), '--'))) {
                    continue;
                }
                $len = strlen($line);
                $i = 0;
                while ($i < $len) {
                    if ($quote !== '') {
                        // di dalam teks/nama berkutip: cari penutup (atau backslash pelolos)
                        $n = strcspn($line, $quote === '`' ? '`' : $quote . '\\', $i);
                        $buf .= substr($line, $i, $n);
                        $i += $n;
                        if ($i >= $len) {
                            break;
                        }
                        $c = $line[$i];
                        if ($c === '\\') {
                            $buf .= substr($line, $i, 2);
                            $i += 2;
                            continue;
                        }
                        $buf .= $c;
                        $quote = '';
                        $i++;
                        continue;
                    }
                    $n = strcspn($line, "'\"`;", $i);
                    $buf .= substr($line, $i, $n);
                    $i += $n;
                    if ($i >= $len) {
                        break;
                    }
                    $c = $line[$i];
                    $i++;
                    if ($c === ';') {
                        $stmt = trim($buf);
                        $buf = '';
                        if ($stmt !== '') {
                            $pdo->exec($stmt);
                            $count++;
                        }
                        continue;
                    }
                    $buf .= $c;
                    $quote = $c;
                }
            }
            if ($quote !== '' || trim($buf) !== '') {
                throw new \RuntimeException('Berkas SQL berakhir di tengah pernyataan (terpotong?).');
            }
        } finally {
            fclose($fh);
        }
        return $count;
    }

    /** @return array{tables:int,rows:int} jumlah tabel dan baris di database sekarang (untuk dibandingkan dengan cadangan) */
    public static function counts(\PDO $pdo): array
    {
        $tables = 0;
        $rows = 0;
        foreach ($pdo->query("SHOW FULL TABLES WHERE Table_type = 'BASE TABLE'")->fetchAll(\PDO::FETCH_NUM) as [$t]) {
            $tables++;
            $rows += (int) $pdo->query('SELECT COUNT(*) FROM `' . str_replace('`', '``', (string) $t) . '`')->fetchColumn();
        }
        return ['tables' => $tables, 'rows' => $rows];
    }
}
