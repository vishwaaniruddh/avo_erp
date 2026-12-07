<?php

namespace App\Models;

use App\Services\TelemetrySchemaService;
use PDO;

class AuditLog extends BaseModel
{
    protected static string $table = 'audit_logs';
    private const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

    public static function log(
        ?int $userId,
        string $userName,
        string $userRole,
        string $action,
        string $entityType,
        string $entityId,
        mixed $oldValues = null,
        mixed $newValues = null,
        string $ipAddress = '127.0.0.1'
    ): int {
        TelemetrySchemaService::ensureSchema();
        $pdo = self::getPdo();

        $oldJson = $oldValues !== null ? json_encode($oldValues, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
        $newJson = $newValues !== null ? json_encode($newValues, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : null;
        $createdAt = date('Y-m-d H:i:s');

        $prevStmt = $pdo->query("SELECT record_hash FROM audit_logs WHERE record_hash IS NOT NULL ORDER BY id DESC LIMIT 1");
        $prevHash = $prevStmt ? ($prevStmt->fetchColumn() ?: self::GENESIS_HASH) : self::GENESIS_HASH;
        $recordHash = self::computeHash(
            (string) $prevHash,
            $userId,
            $userName,
            $userRole,
            $action,
            $entityType,
            $entityId,
            $oldJson,
            $newJson,
            $ipAddress,
            $createdAt
        );

        return self::insert([
            'user_id' => $userId,
            'user_name' => $userName,
            'user_role' => $userRole,
            'action' => $action,
            'entity_type' => $entityType,
            'entity_id' => $entityId,
            'old_values' => $oldJson,
            'new_values' => $newJson,
            'ip_address' => $ipAddress,
            'prev_hash' => $prevHash,
            'record_hash' => $recordHash,
            'created_at' => $createdAt,
        ]);
    }

    public static function verifyChainIntegrity(): array
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = self::getPdo();
        $rows = $pdo->query("SELECT * FROM audit_logs ORDER BY id ASC")->fetchAll(PDO::FETCH_ASSOC);

        $legacyCount = 0;
        $chainedCount = 0;
        $brokenIds = [];
        $expectedPrev = self::GENESIS_HASH;

        foreach ($rows as $r) {
            if (empty($r['record_hash'])) {
                $legacyCount++;
                continue;
            }
            $chainedCount++;
            $recomputed = self::computeHash(
                $expectedPrev,
                $r['user_id'] !== null ? (int) $r['user_id'] : null,
                (string) ($r['user_name'] ?? 'System'),
                (string) ($r['user_role'] ?? 'system'),
                (string) $r['action'],
                (string) $r['entity_type'],
                (string) $r['entity_id'],
                $r['old_values'],
                $r['new_values'],
                (string) ($r['ip_address'] ?? '127.0.0.1'),
                (string) $r['created_at']
            );
            if ($r['prev_hash'] !== $expectedPrev || $r['record_hash'] !== $recomputed) {
                $brokenIds[] = (int) $r['id'];
            }
            $expectedPrev = (string) $r['record_hash'];
        }

        return [
            'total_rows' => count($rows),
            'legacy_pre_chain_rows' => $legacyCount,
            'hash_chained_rows' => $chainedCount,
            'broken_count' => count($brokenIds),
            'broken_ids' => $brokenIds,
            'chain_intact' => count($brokenIds) === 0,
            'latest_hash' => $expectedPrev,
            'verified_at' => date('Y-m-d H:i:s'),
        ];
    }

    private static function computeHash(
        string $prevHash,
        ?int $userId,
        string $userName,
        string $userRole,
        string $action,
        string $entityType,
        string $entityId,
        ?string $oldJson,
        ?string $newJson,
        string $ipAddress,
        string $createdAt
    ): string {
        return hash('sha256', implode('|', [
            $prevHash,
            (string) ($userId ?? ''),
            $userName,
            $userRole,
            $action,
            $entityType,
            $entityId,
            (string) ($oldJson ?? ''),
            (string) ($newJson ?? ''),
            $ipAddress,
            $createdAt,
        ]));
    }
}
