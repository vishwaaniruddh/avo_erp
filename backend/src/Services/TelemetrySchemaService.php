<?php

namespace App\Services;

use App\Core\Database;
use PDO;

/**
 * Ensures Enterprise Observability & Security Audit Schema (Module 26):
 * - audit_logs SHA-256 Merkle chain columns (prev_hash, record_hash)
 * - api_access_logs (every HTTP request + status + latency + sanitized body)
 * - ui_telemetry_events (screen views, route dwell time, click stream)
 * - download_audit_logs (every CSV export, PO/POD attachment, invoice print)
 */
class TelemetrySchemaService
{
    private static bool $ensured = false;

    public static function ensureSchema(): void
    {
        if (self::$ensured) {
            return;
        }

        $pdo = Database::getConnection();
        $driver = (string) $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $pk = ($driver === 'mysql') ? 'INT NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

        // 1. Add prev_hash & record_hash to audit_logs cleanly
        self::ensureAuditColumn($pdo, $driver, 'prev_hash', 'VARCHAR(64) NULL');
        self::ensureAuditColumn($pdo, $driver, 'record_hash', 'VARCHAR(64) NULL');

        // 2. Global API Request / Response Log
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS api_access_logs (
                id {$pk},
                trace_id VARCHAR(32) NOT NULL,
                user_id INT NULL,
                user_name VARCHAR(100) NULL,
                user_role VARCHAR(64) NULL,
                method VARCHAR(12) NOT NULL,
                path VARCHAR(255) NOT NULL,
                route_pattern VARCHAR(255) NULL,
                query_params_json TEXT NULL,
                request_summary TEXT NULL,
                http_status INT NOT NULL DEFAULT 200,
                duration_ms DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
                ip_address VARCHAR(64) NULL,
                user_agent VARCHAR(255) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        // 3. Frontend Screen Views & Click Stream Telemetry
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS ui_telemetry_events (
                id {$pk},
                session_id VARCHAR(64) NULL,
                user_id INT NULL,
                user_name VARCHAR(100) NULL,
                user_role VARCHAR(64) NULL,
                event_type VARCHAR(32) NOT NULL,
                route_path VARCHAR(255) NOT NULL,
                element_label VARCHAR(200) NULL,
                element_tag VARCHAR(40) NULL,
                track_key VARCHAR(120) NULL,
                meta_json TEXT NULL,
                viewport VARCHAR(32) NULL,
                dwell_ms INT NULL,
                ip_address VARCHAR(64) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        // 4. Universal File Download & Export Watchlist
        $pdo->exec("
            CREATE TABLE IF NOT EXISTS download_audit_logs (
                id {$pk},
                user_id INT NULL,
                user_name VARCHAR(100) NULL,
                user_role VARCHAR(64) NULL,
                source_screen VARCHAR(160) NOT NULL,
                download_type VARCHAR(48) NOT NULL,
                reference_code VARCHAR(120) NULL,
                filename VARCHAR(255) NOT NULL,
                file_format VARCHAR(24) NOT NULL,
                row_or_byte_count INT NOT NULL DEFAULT 0,
                filter_snapshot_json TEXT NULL,
                ip_address VARCHAR(64) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        if ($driver === 'mysql') {
            self::ensureMysqlIndex($pdo, 'api_access_logs', 'idx_aal_user_created', 'user_id, created_at');
            self::ensureMysqlIndex($pdo, 'api_access_logs', 'idx_aal_status_created', 'http_status, created_at');
            self::ensureMysqlIndex($pdo, 'ui_telemetry_events', 'idx_ute_user_created', 'user_id, created_at');
            self::ensureMysqlIndex($pdo, 'ui_telemetry_events', 'idx_ute_type_route', 'event_type, route_path');
            self::ensureMysqlIndex($pdo, 'download_audit_logs', 'idx_dal_user_created', 'user_id, created_at');
        }

        self::$ensured = true;
    }

    private static function ensureAuditColumn(PDO $pdo, string $driver, string $col, string $def): void
    {
        try {
            if ($driver === 'sqlite') {
                $cols = array_column($pdo->query("PRAGMA table_info(audit_logs)")->fetchAll(PDO::FETCH_ASSOC), 'name');
            } else {
                $cols = array_column($pdo->query("SHOW COLUMNS FROM `audit_logs`")->fetchAll(PDO::FETCH_ASSOC), 'Field');
            }
            if (!in_array($col, $cols, true)) {
                $pdo->exec("ALTER TABLE `audit_logs` ADD COLUMN `{$col}` {$def}");
            }
        } catch (\Throwable $e) {
            // Defer gracefully if audit_logs hasn't been created yet
        }
    }

    private static function ensureMysqlIndex(PDO $pdo, string $table, string $idxName, string $cols): void
    {
        try {
            $stmt = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = ?");
            $stmt->execute([$idxName]);
            if (!$stmt->fetch()) {
                $pdo->exec("CREATE INDEX `{$idxName}` ON `{$table}` ({$cols})");
            }
        } catch (\Throwable $e) {
            // Non-fatal
        }
    }
}
