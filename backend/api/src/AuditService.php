<?php
declare(strict_types=1);

namespace Kasirku;

/** Tampilan audit log (hanya Pemilik, izin audit.read). */
final class AuditService
{
    /** Filter: user_id, action, entity, entity_id, from, to (tanggal WIB), page, per_page (maks 200). */
    public static function list(array $actor, array $q): array
    {
        Permissions::require($actor, 'audit.read');
        $where = ['1 = 1'];
        $args = [];
        if (isset($q['user_id']) && $q['user_id'] !== '') {
            $where[] = 'a.user_id = ?';
            $args[] = (int) $q['user_id'];
        }
        foreach (['action', 'entity', 'entity_id'] as $k) {
            if (isset($q[$k]) && $q[$k] !== '') {
                $where[] = "a.$k = ?";
                $args[] = (string) $q[$k];
            }
        }
        foreach (['from' => ['>=', ' 00:00:00', 0], 'to' => ['<', ' 00:00:00', 1]] as $k => [$op, $suffix, $plus]) {
            if (isset($q[$k]) && $q[$k] !== '') {
                $d = \DateTimeImmutable::createFromFormat('!Y-m-d', (string) $q[$k]);
                if (!$d || $d->format('Y-m-d') !== (string) $q[$k]) {
                    throw new DomainError('Tanggal ' . ($k === 'from' ? 'awal' : 'akhir') . ' tidak valid (format TTTT-BB-HH).');
                }
                $where[] = "a.created_at $op ?";
                $args[] = $d->modify("+$plus day")->format('Y-m-d') . $suffix;
            }
        }
        $w = implode(' AND ', $where);
        $per = max(1, min(200, (int) ($q['per_page'] ?? 50)));
        $page = max(1, (int) ($q['page'] ?? 1));
        $total = (int) Db::one("SELECT COUNT(*) c FROM audit_log a WHERE $w", $args)['c'];
        $rows = Db::all(
            "SELECT a.id, a.user_id, u.name user_name, a.action, a.entity, a.entity_id, a.before_json, a.after_json, a.ip, a.created_at
             FROM audit_log a LEFT JOIN users u ON u.id = a.user_id WHERE $w
             ORDER BY a.id DESC LIMIT $per OFFSET " . (($page - 1) * $per),
            $args
        );
        return [
            'total' => $total, 'page' => $page, 'per_page' => $per,
            'rows' => array_map(fn($r) => [
                'id' => (int) $r['id'], 'user_id' => $r['user_id'] === null ? null : (int) $r['user_id'], 'user_name' => $r['user_name'] ?? '(sistem)',
                'action' => $r['action'], 'entity' => $r['entity'], 'entity_id' => $r['entity_id'],
                'before' => $r['before_json'] === null ? null : json_decode($r['before_json'], true),
                'after' => $r['after_json'] === null ? null : json_decode($r['after_json'], true),
                'ip' => $r['ip'], 'created_at' => $r['created_at'],
            ], $rows),
        ];
    }

    /** Daftar jenis aksi yang pernah tercatat (untuk pilihan filter). */
    public static function actions(array $actor): array
    {
        Permissions::require($actor, 'audit.read');
        return array_column(Db::all('SELECT DISTINCT action FROM audit_log ORDER BY action'), 'action');
    }
}
