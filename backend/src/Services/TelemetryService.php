<?php

namespace App\Services;

use App\Core\Database;
use PDO;

/**
 * Full-Stack Activity Observability Service:
 * - Global API request/response logs
 * - Frontend screen views & click streams
 * - File/CSV/Attachment/Print download logs
 */
class TelemetryService
{
    private const MAX_LIMIT = 20;

    public static function recordApiCall(array $entry): void
    {
        try {
            TelemetrySchemaService::ensureSchema();
            $pdo = Database::getConnection();
            $stmt = $pdo->prepare("
                INSERT INTO api_access_logs (
                    trace_id, user_id, user_name, user_role, method, path, route_pattern,
                    query_params_json, request_summary, http_status, duration_ms, ip_address, user_agent
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([
                substr((string) ($entry['trace_id'] ?? bin2hex(random_bytes(8))), 0, 32),
                $entry['user_id'] ?? null,
                isset($entry['user_name']) ? substr((string) $entry['user_name'], 0, 100) : null,
                isset($entry['user_role']) ? substr((string) $entry['user_role'], 0, 64) : null,
                substr((string) ($entry['method'] ?? 'GET'), 0, 12),
                substr((string) ($entry['path'] ?? '/'), 0, 255),
                isset($entry['route_pattern']) ? substr((string) $entry['route_pattern'], 0, 255) : null,
                $entry['query_params_json'] ?? null,
                $entry['request_summary'] ?? null,
                (int) ($entry['http_status'] ?? 200),
                round((float) ($entry['duration_ms'] ?? 0), 2),
                substr((string) ($entry['ip_address'] ?? '127.0.0.1'), 0, 64),
                substr((string) ($entry['user_agent'] ?? ''), 0, 255),
            ]);
        } catch (\Throwable $e) {
            // Observability failure must never interrupt ERP responses
        }
    }

    public static function ingestUiEvents(array $events, array $actor, string $ipAddress): int
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare("
            INSERT INTO ui_telemetry_events (
                session_id, user_id, user_name, user_role, event_type, route_path,
                element_label, element_tag, track_key, meta_json, viewport, dwell_ms, ip_address
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");

        $userId = isset($actor['id']) ? (int) $actor['id'] : null;
        $userName = (string) ($actor['name'] ?? $actor['username'] ?? 'User');
        $userRole = (string) ($actor['role_type'] ?? $actor['role'] ?? 'user');

        $count = 0;
        foreach (array_slice($events, 0, 50) as $ev) {
            if (!is_array($ev)) {
                continue;
            }
            $routePath = substr(trim((string) ($ev['route_path'] ?? '/')), 0, 255);
            $eventType = strtoupper(substr(trim((string) ($ev['event_type'] ?? 'UI_CLICK')), 0, 32));
            if ($routePath === '') {
                continue;
            }
            $metaJson = isset($ev['meta']) && is_array($ev['meta'])
                ? json_encode($ev['meta'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                : null;
            $stmt->execute([
                isset($ev['session_id']) ? substr((string) $ev['session_id'], 0, 64) : null,
                $userId,
                substr($userName, 0, 100),
                substr($userRole, 0, 64),
                $eventType,
                $routePath,
                isset($ev['element_label']) ? substr((string) $ev['element_label'], 0, 200) : null,
                isset($ev['element_tag']) ? substr((string) $ev['element_tag'], 0, 40) : null,
                isset($ev['track_key']) ? substr((string) $ev['track_key'], 0, 120) : null,
                $metaJson,
                isset($ev['viewport']) ? substr((string) $ev['viewport'], 0, 32) : null,
                isset($ev['dwell_ms']) ? (int) $ev['dwell_ms'] : null,
                substr($ipAddress, 0, 64),
            ]);
            $count++;
        }

        return $count;
    }

    public static function recordDownload(array $data, array $actor, string $ipAddress): int
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare("
            INSERT INTO download_audit_logs (
                user_id, user_name, user_role, source_screen, download_type,
                reference_code, filename, file_format, row_or_byte_count,
                filter_snapshot_json, ip_address
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");

        $filterJson = isset($data['filters']) && is_array($data['filters'])
            ? json_encode($data['filters'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
            : (isset($data['filter_snapshot_json']) ? (string) $data['filter_snapshot_json'] : null);

        $stmt->execute([
            isset($actor['id']) ? (int) $actor['id'] : null,
            substr((string) ($actor['name'] ?? $actor['username'] ?? 'User'), 0, 100),
            substr((string) ($actor['role_type'] ?? $actor['role'] ?? 'user'), 0, 64),
            substr(trim((string) ($data['source_screen'] ?? '/reports')), 0, 160),
            strtoupper(substr(trim((string) ($data['download_type'] ?? 'CSV_EXPORT')), 0, 48)),
            isset($data['reference_code']) ? substr((string) $data['reference_code'], 0, 120) : null,
            substr(trim((string) ($data['filename'] ?? 'export.csv')), 0, 255),
            strtoupper(substr(trim((string) ($data['file_format'] ?? 'CSV')), 0, 24)),
            (int) ($data['row_or_byte_count'] ?? 0),
            $filterJson,
            substr($ipAddress, 0, 64),
        ]);

        return (int) $pdo->lastInsertId();
    }

    public static function getOverviewStats(): array
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $apiTotal = (int) $pdo->query("SELECT COUNT(*) FROM api_access_logs")->fetchColumn();
        $apiErrors = (int) $pdo->query("SELECT COUNT(*) FROM api_access_logs WHERE http_status >= 400")->fetchColumn();
        $avgMs = round((float) ($pdo->query("SELECT COALESCE(AVG(duration_ms), 0) FROM api_access_logs")->fetchColumn() ?: 0), 1);
        $uiTotal = (int) $pdo->query("SELECT COUNT(*) FROM ui_telemetry_events")->fetchColumn();
        $screenViews = (int) $pdo->query("SELECT COUNT(*) FROM ui_telemetry_events WHERE event_type = 'SCREEN_VIEW'")->fetchColumn();
        $downloadsTotal = (int) $pdo->query("SELECT COUNT(*) FROM download_audit_logs")->fetchColumn();
        $auditTotal = (int) $pdo->query("SELECT COUNT(*) FROM audit_logs")->fetchColumn();

        return [
            'api_calls_total' => $apiTotal,
            'api_errors_4xx_5xx' => $apiErrors,
            'avg_api_latency_ms' => $avgMs,
            'ui_events_total' => $uiTotal,
            'screen_views_total' => $screenViews,
            'downloads_total' => $downloadsTotal,
            'business_audit_total' => $auditTotal,
        ];
    }

    public static function listApiLogs(array $query): array
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $method = strtoupper(trim((string) ($query['method'] ?? '')));
        $statusBand = trim((string) ($query['status_band'] ?? ''));
        $search = trim((string) ($query['search'] ?? ''));

        if ($method !== '' && $method !== 'ALL') {
            $where[] = 'method = ?';
            $p[] = $method;
        }
        if ($statusBand === 'errors') {
            $where[] = 'http_status >= 400';
        } elseif ($statusBand === 'denied') {
            $where[] = 'http_status IN (401, 403)';
        } elseif ($statusBand === 'ok') {
            $where[] = 'http_status < 400';
        }
        if ($search !== '') {
            $where[] = '(path LIKE ? OR COALESCE(user_name, \'\') LIKE ? OR COALESCE(trace_id, \'\') LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
        }

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM api_access_logs WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("SELECT * FROM api_access_logs WHERE {$wSql} ORDER BY id DESC LIMIT {$limit} OFFSET {$offset}");
        $st->execute($p);
        return [
            'data' => $st->fetchAll(PDO::FETCH_ASSOC),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    public static function listUiEvents(array $query): array
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $eventType = strtoupper(trim((string) ($query['event_type'] ?? '')));
        $search = trim((string) ($query['search'] ?? ''));

        if ($eventType !== '' && $eventType !== 'ALL') {
            $where[] = 'event_type = ?';
            $p[] = $eventType;
        }
        if ($search !== '') {
            $where[] = '(route_path LIKE ? OR COALESCE(user_name, \'\') LIKE ? OR COALESCE(element_label, \'\') LIKE ? OR COALESCE(track_key, \'\') LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
        }

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM ui_telemetry_events WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("SELECT * FROM ui_telemetry_events WHERE {$wSql} ORDER BY id DESC LIMIT {$limit} OFFSET {$offset}");
        $st->execute($p);
        return [
            'data' => $st->fetchAll(PDO::FETCH_ASSOC),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    public static function listDownloadLogs(array $query): array
    {
        TelemetrySchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $dlType = strtoupper(trim((string) ($query['download_type'] ?? '')));
        $search = trim((string) ($query['search'] ?? ''));

        if ($dlType !== '' && $dlType !== 'ALL') {
            $where[] = 'download_type = ?';
            $p[] = $dlType;
        }
        if ($search !== '') {
            $where[] = '(filename LIKE ? OR COALESCE(user_name, \'\') LIKE ? OR COALESCE(reference_code, \'\') LIKE ? OR source_screen LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
        }

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM download_audit_logs WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("SELECT * FROM download_audit_logs WHERE {$wSql} ORDER BY id DESC LIMIT {$limit} OFFSET {$offset}");
        $st->execute($p);
        return [
            'data' => $st->fetchAll(PDO::FETCH_ASSOC),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }
}
