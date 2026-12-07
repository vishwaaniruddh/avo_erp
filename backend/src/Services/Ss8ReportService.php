<?php

namespace App\Services;

use App\Core\Database;
use InvalidArgumentException;
use PDO;

/**
 * Shared Service 8 — Pillar II (FRS SS-30, SS-31, SS-32, RP-01):
 * 4 Polymorphic Base Query Engines driving 35 pre-seeded ERP reports + custom saved views.
 */
class Ss8ReportService
{
    private const MAX_PAGE_LIMIT = 20;
    private const MAX_CSV_LIMIT = 2000;

    public static function listViews(?array $user = null, ?string $baseQueryId = null): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $userId = (string) ($user['id'] ?? '1');

        $where = ['(is_system_default = 1 OR user_id = ?)'];
        $params = [$userId];

        if ($baseQueryId !== null && $baseQueryId !== '' && $baseQueryId !== 'ALL') {
            $where[] = 'base_query_id = ?';
            $params[] = $baseQueryId;
        }

        $sql = 'SELECT * FROM report_saved_views WHERE ' . implode(' AND ', $where) . ' ORDER BY is_system_default DESC, view_id ASC';
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $views = $stmt->fetchAll(PDO::FETCH_ASSOC);

        foreach ($views as &$v) {
            $v['filter_criteria'] = json_decode((string) ($v['filter_criteria_json'] ?? '{}'), true) ?: [];
            $v['grouping_columns'] = json_decode((string) ($v['grouping_columns_json'] ?? '[]'), true) ?: [];
            $v['recipients'] = json_decode((string) ($v['recipients_json'] ?? '[]'), true) ?: [];
            $v['is_system_default'] = (int) $v['is_system_default'] === 1;
        }

        $states = $pdo->query("SELECT DISTINCT state_name FROM states ORDER BY state_name ASC")->fetchAll(PDO::FETCH_COLUMN) ?: [];
        $warehouses = $pdo->query("SELECT id, code, name FROM warehouses ORDER BY name ASC")->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $baseQueries = [
            [
                'id' => 'BQ_COMMERCIAL_ORDERS',
                'label' => 'Commercial & Credit Orders',
                'subtitle' => '10 Reports — AR Aging, Risk Exposure, Gate 1.4 Holds, Quotes & Tenders',
                'count' => count(array_filter($views, fn($r) => $r['base_query_id'] === 'BQ_COMMERCIAL_ORDERS')),
            ],
            [
                'id' => 'BQ_CIRCULAR_STOCK',
                'label' => 'Circular Inventory & Logistics',
                'subtitle' => '11 Reports — Ageing Bins, Movements, Scrap, Buyback, FAT, Freight & Claims',
                'count' => count(array_filter($views, fn($r) => $r['base_query_id'] === 'BQ_CIRCULAR_STOCK')),
            ],
            [
                'id' => 'BQ_FIELD_OPS',
                'label' => 'Field Service & Telemetry',
                'subtitle' => '9 Reports — Call Productivity, Repeat 30d, GPS Audit, Capacity & Rankings',
                'count' => count(array_filter($views, fn($r) => $r['base_query_id'] === 'BQ_FIELD_OPS')),
            ],
            [
                'id' => 'BQ_SOLAR_EPC',
                'label' => 'Solar EPC & Milestones',
                'subtitle' => '5 Reports — Budget Variance, RA Billing Schedule, CFO Sign-off & Sites',
                'count' => count(array_filter($views, fn($r) => $r['base_query_id'] === 'BQ_SOLAR_EPC')),
            ],
        ];

        return [
            'views' => $views,
            'base_queries' => $baseQueries,
            'filter_options' => [
                'states' => $states,
                'warehouses' => $warehouses,
            ],
        ];
    }

    public static function saveView(array $data, array $actor): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $userId = (string) ($actor['id'] ?? '1');

        $viewName = trim((string) ($data['view_name'] ?? ''));
        $baseQueryId = trim((string) ($data['base_query_id'] ?? 'BQ_COMMERCIAL_ORDERS'));
        $reportCode = strtoupper(trim((string) ($data['report_code'] ?? 'CUSTOM_VIEW')));
        if ($viewName === '') {
            throw new InvalidArgumentException('View name is required.');
        }

        $filterCriteria = is_array($data['filter_criteria'] ?? null) ? $data['filter_criteria'] : [];
        $groupingCols = is_array($data['grouping_columns'] ?? null) ? $data['grouping_columns'] : [];
        $cron = trim((string) ($data['export_schedule_cron'] ?? '')) ?: null;
        $notifChannel = (string) ($data['notification_channel'] ?? 'none');
        $channel = in_array($notifChannel, ['none', 'email', 'whatsapp', 'both'], true)
            ? $notifChannel
            : 'none';
        $recipients = is_array($data['recipients'] ?? null) ? $data['recipients'] : [];
        $description = trim((string) ($data['description'] ?? 'Custom saved report view'));

        $viewId = trim((string) ($data['view_id'] ?? ''));
        $updatingExisting = false;
        if ($viewId !== '') {
            $check = $pdo->prepare("SELECT user_id, is_system_default FROM report_saved_views WHERE view_id = ?");
            $check->execute([$viewId]);
            $existing = $check->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                if ((int) $existing['is_system_default'] === 1) {
                    // Fork system default into a new user-owned view instead of overwriting system template
                    $viewId = 'view-custom-' . bin2hex(random_bytes(4));
                } else {
                    $updatingExisting = true;
                }
            }
        } else {
            $viewId = 'view-custom-' . bin2hex(random_bytes(4));
        }

        if ($updatingExisting) {
            $stmt = $pdo->prepare("
                UPDATE report_saved_views
                SET view_name = ?, description = ?, report_code = ?, base_query_id = ?,
                    filter_criteria_json = ?, grouping_columns_json = ?, export_schedule_cron = ?,
                    notification_channel = ?, recipients_json = ?
                WHERE view_id = ? AND user_id = ?
            ");
            $stmt->execute([
                $viewName,
                $description,
                $reportCode,
                $baseQueryId,
                json_encode($filterCriteria),
                json_encode($groupingCols),
                $cron,
                $channel,
                json_encode($recipients),
                $viewId,
                $userId,
            ]);
        } else {
            $stmt = $pdo->prepare("
                INSERT INTO report_saved_views (
                    view_id, report_code, base_query_id, user_id, view_name, description,
                    filter_criteria_json, grouping_columns_json, export_schedule_cron,
                    notification_channel, recipients_json, is_system_default
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
            ");
            $stmt->execute([
                $viewId,
                $reportCode,
                $baseQueryId,
                $userId,
                $viewName,
                $description,
                json_encode($filterCriteria),
                json_encode($groupingCols),
                $cron,
                $channel,
                json_encode($recipients),
            ]);
        }

        $res = $pdo->prepare("SELECT * FROM report_saved_views WHERE view_id = ?");
        $res->execute([$viewId]);
        $row = $res->fetch(PDO::FETCH_ASSOC) ?: [];
        if ($row) {
            $row['filter_criteria'] = json_decode((string) ($row['filter_criteria_json'] ?? '{}'), true) ?: [];
            $row['grouping_columns'] = json_decode((string) ($row['grouping_columns_json'] ?? '[]'), true) ?: [];
            $row['recipients'] = json_decode((string) ($row['recipients_json'] ?? '[]'), true) ?: [];
            $row['is_system_default'] = false;
        }
        return $row;
    }

    public static function deleteView(string $viewId, array $actor): void
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare("SELECT user_id, is_system_default FROM report_saved_views WHERE view_id = ?");
        $stmt->execute([$viewId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException('Saved view not found.');
        }
        if ((int) $row['is_system_default'] === 1) {
            throw new InvalidArgumentException('System default 35-report views cannot be deleted.');
        }
        $isAdmin = (($actor['role'] ?? '') === 'admin' || ($actor['role_type'] ?? '') === 'Admin');
        if (!$isAdmin && (string) $row['user_id'] !== (string) ($actor['id'] ?? '')) {
            throw new InvalidArgumentException('You can only delete your own saved views.');
        }
        $del = $pdo->prepare("DELETE FROM report_saved_views WHERE view_id = ?");
        $del->execute([$viewId]);
    }

    /**
     * Execute any of the 35 pre-seeded reports or custom saved views with pagination (max 20) or CSV export.
     */
    public static function runReport(array $params, array $actor): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $viewId = trim((string) ($params['view_id'] ?? ''));
        $reportCode = strtoupper(trim((string) ($params['code'] ?? $params['report_code'] ?? '')));

        $view = null;
        if ($viewId !== '') {
            $st = $pdo->prepare("SELECT * FROM report_saved_views WHERE view_id = ? LIMIT 1");
            $st->execute([$viewId]);
            $view = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        }
        if (!$view && $reportCode !== '') {
            $st = $pdo->prepare("SELECT * FROM report_saved_views WHERE report_code = ? ORDER BY is_system_default DESC LIMIT 1");
            $st->execute([$reportCode]);
            $view = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        }
        if (!$view) {
            $st = $pdo->query("SELECT * FROM report_saved_views ORDER BY view_id ASC LIMIT 1");
            $view = $st->fetch(PDO::FETCH_ASSOC) ?: null;
        }
        if (!$view) {
            throw new InvalidArgumentException('No report definitions available.');
        }

        $savedCriteria = json_decode((string) ($view['filter_criteria_json'] ?? '{}'), true) ?: [];
        $mode = trim((string) ($params['mode'] ?? $savedCriteria['mode'] ?? 'payment_aging'));
        $baseQueryId = trim((string) ($params['base_query_id'] ?? $view['base_query_id']));

        $filters = [
            'mode' => $mode,
            'search' => trim((string) ($params['search'] ?? $savedCriteria['search'] ?? '')),
            'branch' => trim((string) ($params['branch'] ?? $savedCriteria['branch'] ?? '')),
            'status' => trim((string) ($params['status'] ?? $savedCriteria['status'] ?? '')),
            'date_from' => trim((string) ($params['date_from'] ?? $savedCriteria['date_from'] ?? '')),
            'date_to' => trim((string) ($params['date_to'] ?? $savedCriteria['date_to'] ?? '')),
            'group_by' => trim((string) ($params['group_by'] ?? '')),
        ];

        $isCsv = strtolower(trim((string) ($params['export'] ?? ''))) === 'csv';
        $page = max(1, (int) ($params['page'] ?? 1));
        $requestedLimit = (int) ($params['limit'] ?? self::MAX_PAGE_LIMIT);
        $limit = $isCsv ? self::MAX_CSV_LIMIT : max(1, min(self::MAX_PAGE_LIMIT, $requestedLimit));

        $result = match ($baseQueryId) {
            'BQ_CIRCULAR_STOCK' => self::runCircularStockQuery($pdo, $mode, $filters, $page, $limit, $isCsv),
            'BQ_FIELD_OPS' => self::runFieldOpsQuery($pdo, $mode, $filters, $page, $limit, $isCsv),
            'BQ_SOLAR_EPC' => self::runSolarEpcQuery($pdo, $mode, $filters, $page, $limit, $isCsv),
            default => self::runCommercialOrdersQuery($pdo, $mode, $filters, $page, $limit, $isCsv),
        };

        $payload = [
            'view_id' => $view['view_id'],
            'report_code' => $view['report_code'],
            'base_query_id' => $baseQueryId,
            'title' => $view['view_name'],
            'description' => $view['description'],
            'mode' => $mode,
            'columns' => $result['columns'],
            'rows' => $result['rows'],
            'summary' => $result['summary'] ?? [],
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $result['total'],
                'total_pages' => max(1, (int) ceil($result['total'] / max(1, $limit))),
            ],
            'filters_applied' => $filters,
        ];

        if ($isCsv) {
            $csv = self::toCsv($result['columns'], $result['rows']);
            $filename = strtolower($view['report_code']) . '_' . date('Ymd_His') . '.csv';
            $payload['csv_content'] = $csv;
            $payload['filename'] = $filename;

            TelemetryService::recordDownload([
                'source_screen' => '/reports',
                'download_type' => 'CSV_EXPORT',
                'reference_code' => $view['report_code'],
                'filename' => $filename,
                'file_format' => 'CSV',
                'row_or_byte_count' => count($result['rows']),
                'filters' => $filters,
            ], $actor, (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'));
        }

        return $payload;
    }

    public static function dispatchReport(array $data, array $actor): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $channel = trim((string) ($data['channel'] ?? 'email'));
        $recipientsRaw = trim((string) ($data['recipients'] ?? ''));
        $runResult = self::runReport([
            'view_id' => $data['view_id'] ?? '',
            'code' => $data['report_code'] ?? '',
            'export' => 'csv',
        ], $actor);

        $rowCount = count($runResult['rows']);
        $previewLines = explode("\n", trim((string) ($runResult['csv_content'] ?? '')));
        $preview = implode("\n", array_slice($previewLines, 0, 8));

        $activeSmtp = $pdo->query("SELECT smtp_host, smtp_port, from_email, is_active FROM email_settings WHERE is_active = 1 LIMIT 1")->fetch(PDO::FETCH_ASSOC);
        $status = $activeSmtp ? 'queued_smtp' : 'dry_run_logged';
        $recipientSummary = $recipientsRaw !== '' ? $recipientsRaw : ($activeSmtp['from_email'] ?? 'configured-executives@local');

        $ins = $pdo->prepare("
            INSERT INTO report_dispatch_logs (
                view_id, report_code, channel, recipient_summary, row_count, status, payload_preview, triggered_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $ins->execute([
            $runResult['view_id'],
            $runResult['report_code'],
            $channel,
            $recipientSummary,
            $rowCount,
            $status,
            $preview,
            (int) ($actor['id'] ?? 1),
        ]);

        return [
            'id' => (int) $pdo->lastInsertId(),
            'report_code' => $runResult['report_code'],
            'channel' => $channel,
            'recipient_summary' => $recipientSummary,
            'row_count' => $rowCount,
            'status' => $status,
            'smtp_configured' => (bool) $activeSmtp,
            'filename' => $runResult['filename'] ?? ($runResult['report_code'] . '.csv'),
        ];
    }

    public static function listDispatchLogs(int $limit = 20): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $limit = max(1, min(50, $limit));
        $stmt = $pdo->query("SELECT * FROM report_dispatch_logs ORDER BY id DESC LIMIT {$limit}");
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    // -------------------------------------------------------------------------
    // BASE QUERY 1: BQ_COMMERCIAL_ORDERS (10 Reports)
    // -------------------------------------------------------------------------
    private static function runCommercialOrdersQuery(PDO $pdo, string $mode, array $filters, int $page, int $limit, bool $isCsv): array
    {
        $offset = ($page - 1) * $limit;
        $search = $filters['search'];
        $branch = $filters['branch'];
        $dateFrom = $filters['date_from'];
        $dateTo = $filters['date_to'];

        switch ($mode) {
            case 'payment_aging': {
                $cols = [
                    ['key' => 'invoice_number', 'label' => 'Invoice #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer Account', 'format' => 'text'],
                    ['key' => 'po_reference', 'label' => 'PO / Order Ref', 'format' => 'text'],
                    ['key' => 'issued_at', 'label' => 'Issued Date', 'format' => 'date'],
                    ['key' => 'due_date', 'label' => 'Due Date', 'format' => 'date'],
                    ['key' => 'days_overdue', 'label' => 'Ageing (Days)', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'aging_bucket', 'label' => 'Bucket', 'format' => 'badge'],
                    ['key' => 'balance_due', 'label' => 'Outstanding Amount', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Status', 'format' => 'badge'],
                ];
                $where = ["i.status <> 'paid'"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(i.invoice_number LIKE ? OR i.customer_name LIKE ? OR COALESCE(i.po_reference,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                if ($dateFrom !== '') {
                    $where[] = "DATE(i.issued_at) >= ?";
                    $p[] = $dateFrom;
                }
                if ($dateTo !== '') {
                    $where[] = "DATE(i.issued_at) <= ?";
                    $p[] = $dateTo;
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM invoices i WHERE {$wSql}", $p);
                $sumOutstanding = (float) self::scalar($pdo, "SELECT COALESCE(SUM(GREATEST(i.total_amount - COALESCE(i.paid_amount,0), 0)),0) FROM invoices i WHERE {$wSql}", $p);

                $sql = "
                    SELECT i.invoice_number, i.customer_name, COALESCE(i.po_reference, CONCAT('ORD-', i.order_id)) AS po_reference,
                           DATE(i.issued_at) AS issued_at, DATE(i.due_date) AS due_date,
                           GREATEST(DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)), 0) AS days_overdue,
                           CASE
                             WHEN DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)) > 120 THEN '120+ Days'
                             WHEN DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)) > 90 THEN '91-120 Days'
                             WHEN DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)) > 60 THEN '61-90 Days'
                             WHEN DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)) > 30 THEN '31-60 Days'
                             ELSE '0-30 Days'
                           END AS aging_bucket,
                           GREATEST(i.total_amount - COALESCE(i.paid_amount,0), 0) AS balance_due,
                           i.status
                    FROM invoices i
                    WHERE {$wSql}
                    ORDER BY days_overdue DESC, balance_due DESC
                    LIMIT {$limit} OFFSET {$offset}
                ";
                $rows = self::fetchAll($pdo, $sql, $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Total Open Invoices' => $total, 'Total Outstanding' => $sumOutstanding]];
            }

            case 'money_at_risk': {
                $cols = [
                    ['key' => 'risk_category', 'label' => 'Risk Pillar', 'format' => 'badge'],
                    ['key' => 'reference_no', 'label' => 'Reference #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Counterparty / Transporter', 'format' => 'text'],
                    ['key' => 'age_days', 'label' => 'Ageing Days', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'exposure_amount', 'label' => 'Exposure (INR)', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Current Status', 'format' => 'badge'],
                ];
                $union = "
                    SELECT 'Overdue >60d Receivable' AS risk_category, i.invoice_number AS reference_no, i.customer_name,
                           GREATEST(DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)), 0) AS age_days,
                           GREATEST(i.total_amount - COALESCE(i.paid_amount, 0), 0) AS exposure_amount, i.status
                    FROM invoices i
                    WHERE i.status <> 'paid' AND DATEDIFF(NOW(), COALESCE(i.due_date, i.issued_at)) > 60
                    UNION ALL
                    SELECT 'Unbilled / Open Dispatch' AS risk_category, wd.dispatch_number AS reference_no, wd.customer_name,
                           COALESCE(wd.net_so_aging_days, 0) AS age_days,
                           COALESCE(o.grand_total, 0) AS exposure_amount, wd.status
                    FROM warehouse_dispatches wd
                    LEFT JOIN orders o ON o.id = wd.order_id
                    WHERE COALESCE(wd.invoice_number, '') = '' AND wd.status <> 'cancelled'
                    UNION ALL
                    SELECT 'Transit Claim Exposure' AS risk_category, tc.claim_number AS reference_no, tc.transporter_name AS customer_name,
                           COALESCE(tc.recovery_days, 0) AS age_days,
                           COALESCE(tc.shortfall_inr, tc.claim_value_inr, 0) AS exposure_amount, tc.status
                    FROM transit_loss_claims tc
                    WHERE tc.status NOT IN ('settled','recovered')
                ";
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(t.reference_no LIKE ? OR t.customer_name LIKE ? OR t.risk_category LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM ({$union}) t WHERE {$wSql}", $p);
                $sumExp = (float) self::scalar($pdo, "SELECT COALESCE(SUM(t.exposure_amount),0) FROM ({$union}) t WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "SELECT * FROM ({$union}) t WHERE {$wSql} ORDER BY t.exposure_amount DESC LIMIT {$limit} OFFSET {$offset}", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Risk Items' => $total, 'Aggregate Risk' => $sumExp]];
            }

            case 'hold_orders': {
                $cols = [
                    ['key' => 'order_number', 'label' => 'Order #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'supply_type', 'label' => 'Supply Type', 'format' => 'badge'],
                    ['key' => 'credit_check_status', 'label' => 'Gate 1.4 Status', 'format' => 'badge'],
                    ['key' => 'hold_reason', 'label' => 'Hold Reason', 'format' => 'text'],
                    ['key' => 'total_hold_days', 'label' => 'Hold Days', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'projected_exposure', 'label' => 'Projected Exposure', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'grand_total', 'label' => 'Order Total', 'format' => 'currency', 'align' => 'right'],
                ];
                $where = ["(o.is_on_hold = 1 OR o.status = 'on_hold' OR o.credit_check_status LIKE 'On_Hold%')"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ? OR COALESCE(o.hold_reason,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                if ($branch !== '') {
                    $where[] = "o.place_of_supply_state = ?";
                    $p[] = $branch;
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM orders o WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT o.order_number, o.customer_name, o.supply_type, o.credit_check_status,
                           COALESCE(o.hold_reason, o.credit_check_status) AS hold_reason,
                           GREATEST(COALESCE(o.total_hold_days,0), COALESCE(DATEDIFF(NOW(), o.hold_started_at), 0)) AS total_hold_days,
                           COALESCE(o.projected_exposure, 0) AS projected_exposure,
                           o.grand_total
                    FROM orders o WHERE {$wSql} ORDER BY total_hold_days DESC, o.grand_total DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Orders On Hold' => $total]];
            }

            case 'cfo_overrides': {
                $cols = [
                    ['key' => 'order_number', 'label' => 'Order #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'cfo_override_by_name', 'label' => 'Approved By (CFO)', 'format' => 'text'],
                    ['key' => 'cfo_override_reason', 'label' => 'Override Justification', 'format' => 'text'],
                    ['key' => 'projected_exposure', 'label' => 'Exposure Approved', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'cfo_override_hash', 'label' => 'SHA-256 Hash', 'format' => 'text'],
                    ['key' => 'cfo_override_at', 'label' => 'Timestamp', 'format' => 'datetime'],
                ];
                $where = ["COALESCE(o.cfo_override_hash, '') <> ''"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ? OR o.cfo_override_by_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM orders o WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT o.order_number, o.customer_name, COALESCE(o.cfo_override_by_name, 'Executive') AS cfo_override_by_name,
                           COALESCE(o.cfo_override_reason, '-') AS cfo_override_reason,
                           COALESCE(o.projected_exposure, 0) AS projected_exposure,
                           LEFT(o.cfo_override_hash, 16) AS cfo_override_hash,
                           o.cfo_override_at
                    FROM orders o WHERE {$wSql} ORDER BY o.cfo_override_at DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Signed Overrides' => $total]];
            }

            case 'opex_allocations': {
                $cols = [
                    ['key' => 'order_number', 'label' => 'SO #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer / Hub', 'format' => 'text'],
                    ['key' => 'supply_type', 'label' => 'Supply Classification', 'format' => 'badge'],
                    ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Equipment', 'format' => 'text'],
                    ['key' => 'quantity', 'label' => 'Qty', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'asset_value', 'label' => 'Asset Cost Value', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'allocation_status', 'label' => 'Custody Status', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(sa.order_number LIKE ? OR sa.customer_name LIKE ? OR sa.sku LIKE ? OR sa.product_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM so_asset_allocations sa WHERE {$wSql}", $p);
                $sumVal = (float) self::scalar($pdo, "SELECT COALESCE(SUM(sa.quantity * sa.unit_cost_value),0) FROM so_asset_allocations sa WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT sa.order_number, sa.customer_name, sa.supply_type, sa.sku, sa.product_name,
                           sa.quantity, (sa.quantity * sa.unit_cost_value) AS asset_value, sa.allocation_status
                    FROM so_asset_allocations sa WHERE {$wSql} ORDER BY sa.allocated_at DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Allocations' => $total, 'Asset Cost Deployed' => $sumVal]];
            }

            case 'contract_margins': {
                $cols = [
                    ['key' => 'reference_no', 'label' => 'Quote / Contract #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Account', 'format' => 'text'],
                    ['key' => 'sale_type', 'label' => 'Contract Type', 'format' => 'badge'],
                    ['key' => 'contract_value', 'label' => 'Contract Revenue', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'amc_charges', 'label' => 'AMC Fee Component', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'total_cost_price', 'label' => 'Direct Cost Basis', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'gross_margin_percent', 'label' => 'Margin %', 'format' => 'percent', 'align' => 'right'],
                    ['key' => 'approval_status', 'label' => 'Status', 'format' => 'badge'],
                ];
                $where = ["(sq.sale_type IN ('amc','rental') OR sq.amc_charges > 0)"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(sq.quote_number LIKE ? OR sq.customer_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM sales_quotations sq WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT sq.quote_number AS reference_no, sq.customer_name, sq.sale_type,
                           sq.final_quote_amount AS contract_value, sq.amc_charges,
                           sq.total_cost_price, sq.gross_margin_percent, sq.approval_status
                    FROM sales_quotations sq WHERE {$wSql} ORDER BY sq.gross_margin_percent ASC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['AMC/Rental Contracts' => $total]];
            }

            case 'below_msp_quotes':
            case 'pipeline_quotes': {
                $cols = [
                    ['key' => 'quote_number', 'label' => 'Quote #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'sale_type', 'label' => 'Sale Type', 'format' => 'badge'],
                    ['key' => 'quote_date', 'label' => 'Quote Date', 'format' => 'date'],
                    ['key' => 'total_msp_floor', 'label' => 'MSP Floor', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'final_quote_amount', 'label' => 'Quoted Value', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'gross_margin_percent', 'label' => 'Margin %', 'format' => 'percent', 'align' => 'right'],
                    ['key' => 'approval_status', 'label' => 'Gate Status', 'format' => 'badge'],
                    ['key' => 'converted_order_number', 'label' => 'Converted SO #', 'format' => 'text'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($mode === 'below_msp_quotes') {
                    $where[] = 'sq.is_below_msp = 1';
                }
                if ($search !== '') {
                    $where[] = "(sq.quote_number LIKE ? OR sq.customer_name LIKE ? OR COALESCE(sq.converted_order_number,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM sales_quotations sq WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT sq.quote_number, sq.customer_name, sq.sale_type, sq.quote_date,
                           sq.total_msp_floor, sq.final_quote_amount, sq.gross_margin_percent,
                           sq.approval_status, COALESCE(sq.converted_order_number, '-') AS converted_order_number
                    FROM sales_quotations sq WHERE {$wSql} ORDER BY sq.created_at DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Quotations Listed' => $total]];
            }

            case 'tenders_bg': {
                $cols = [
                    ['key' => 'tender_ref_no', 'label' => 'Tender Ref #', 'format' => 'text'],
                    ['key' => 'issuing_authority', 'label' => 'Authority', 'format' => 'text'],
                    ['key' => 'authority_type', 'label' => 'Sector', 'format' => 'badge'],
                    ['key' => 'bid_submission_deadline', 'label' => 'Bid Deadline', 'format' => 'date'],
                    ['key' => 'estimated_value', 'label' => 'Est. Value', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'avo_quoted_price', 'label' => 'AVO Bid', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'bg_exposure', 'label' => 'Active BG/EMD', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Tender Status', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(tr.tender_ref_no LIKE ? OR tr.issuing_authority LIKE ? OR tr.tender_title LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM tender_register tr WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT tr.tender_ref_no, tr.issuing_authority, tr.authority_type,
                           tr.bid_submission_deadline, tr.estimated_value,
                           COALESCE(tr.avo_quoted_price, 0) AS avo_quoted_price,
                           COALESCE((SELECT SUM(tg.amount) FROM tender_guarantees tg WHERE tg.tender_id = tr.id AND tg.status = 'active'), 0) AS bg_exposure,
                           tr.status
                    FROM tender_register tr WHERE {$wSql} ORDER BY tr.bid_submission_deadline DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Tenders Tracked' => $total]];
            }

            case 'si_clusters': {
                $cols = [
                    ['key' => 'cluster_code', 'label' => 'Cluster Code', 'format' => 'text'],
                    ['key' => 'end_client_name', 'label' => 'End Client', 'format' => 'text'],
                    ['key' => 'project_scope', 'label' => 'RFP Scope', 'format' => 'text'],
                    ['key' => 'est_total_deal_value', 'label' => 'Deal Size', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'winning_si_name', 'label' => 'Winning SI', 'format' => 'text'],
                    ['key' => 'cluster_status', 'label' => 'Outcome', 'format' => 'badge'],
                    ['key' => 'created_at', 'label' => 'Logged On', 'format' => 'date'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(c.cluster_code LIKE ? OR c.end_client_name LIKE ? OR COALESCE(c.winning_si_name,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM si_rfp_clusters c WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT c.cluster_code, c.end_client_name, c.project_scope,
                           c.est_total_deal_value, COALESCE(c.winning_si_name, '-') AS winning_si_name,
                           c.cluster_status, DATE(c.created_at) AS created_at
                    FROM si_rfp_clusters c WHERE {$wSql} ORDER BY c.created_at DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['SI RFP Clusters' => $total]];
            }
        }

        return ['columns' => [], 'rows' => [], 'total' => 0, 'summary' => []];
    }

    // -------------------------------------------------------------------------
    // BASE QUERY 2: BQ_CIRCULAR_STOCK (11 Reports)
    // -------------------------------------------------------------------------
    private static function runCircularStockQuery(PDO $pdo, string $mode, array $filters, int $page, int $limit, bool $isCsv): array
    {
        $offset = ($page - 1) * $limit;
        $search = $filters['search'];
        $branch = $filters['branch'];

        switch ($mode) {
            case 'stock_ageing': {
                $cols = [
                    ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Product', 'format' => 'text'],
                    ['key' => 'category', 'label' => 'Category', 'format' => 'text'],
                    ['key' => 'warehouse_name', 'label' => 'Hub / Warehouse', 'format' => 'text'],
                    ['key' => 'bin_type', 'label' => 'Bin', 'format' => 'badge'],
                    ['key' => 'quantity', 'label' => 'Qty', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'age_days', 'label' => 'Age (Days)', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'age_bucket', 'label' => 'Ageing Bucket', 'format' => 'badge'],
                    ['key' => 'stock_value', 'label' => 'Cost Valuation', 'format' => 'currency', 'align' => 'right'],
                ];
                $where = ['b.quantity > 0'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(pr.sku LIKE ? OR pr.name LIKE ? OR w.name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                if ($branch !== '') {
                    $where[] = "w.name = ?";
                    $p[] = $branch;
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM inventory_bin_stock b JOIN products pr ON pr.id = b.product_id JOIN warehouses w ON w.id = b.warehouse_id WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT pr.sku, pr.name AS product_name, pr.category, w.name AS warehouse_name,
                           b.bin_type, b.quantity,
                           GREATEST(DATEDIFF(NOW(), COALESCE(b.updated_at, b.created_at)), 0) AS age_days,
                           CASE
                             WHEN DATEDIFF(NOW(), COALESCE(b.updated_at, b.created_at)) > 90 THEN '>90 Days'
                             WHEN DATEDIFF(NOW(), COALESCE(b.updated_at, b.created_at)) > 60 THEN '61-90 Days'
                             WHEN DATEDIFF(NOW(), COALESCE(b.updated_at, b.created_at)) > 30 THEN '31-60 Days'
                             ELSE '<=30 Days'
                           END AS age_bucket,
                           ROUND(b.quantity * COALESCE(pr.cost_price, pr.selling_price, 0), 2) AS stock_value
                    FROM inventory_bin_stock b
                    JOIN products pr ON pr.id = b.product_id
                    JOIN warehouses w ON w.id = b.warehouse_id
                    WHERE {$wSql}
                    ORDER BY age_days DESC, stock_value DESC
                    LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Aged Bin Entries' => $total]];
            }

            case 'low_stock': {
                $cols = [
                    ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'name', 'label' => 'Product Name', 'format' => 'text'],
                    ['key' => 'category', 'label' => 'Category', 'format' => 'text'],
                    ['key' => 'stock_quantity', 'label' => 'Available Stock', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'reorder_level', 'label' => 'Reorder Level', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'deficit', 'label' => 'Deficit', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'cost_price', 'label' => 'Unit Cost', 'format' => 'currency', 'align' => 'right'],
                ];
                $where = ['pr.stock_quantity <= pr.reorder_level'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(pr.sku LIKE ? OR pr.name LIKE ? OR pr.category LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM products pr WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT pr.sku, pr.name, pr.category, pr.stock_quantity, pr.reorder_level,
                           GREATEST(pr.reorder_level - pr.stock_quantity, 0) AS deficit, pr.cost_price
                    FROM products pr WHERE {$wSql} ORDER BY pr.stock_quantity ASC, deficit DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Critical Reorder SKUs' => $total]];
            }

            case 'bin_balances': {
                $cols = [
                    ['key' => 'warehouse_name', 'label' => 'Warehouse Hub', 'format' => 'text'],
                    ['key' => 'hub_type', 'label' => 'Hub Type', 'format' => 'badge'],
                    ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Product', 'format' => 'text'],
                    ['key' => 'bin_type', 'label' => 'Bin Custody', 'format' => 'badge'],
                    ['key' => 'quantity', 'label' => 'On Hand', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'reserved_quantity', 'label' => 'Reserved', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'valuation', 'label' => 'Cost Value', 'format' => 'currency', 'align' => 'right'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(w.name LIKE ? OR pr.sku LIKE ? OR pr.name LIKE ? OR b.bin_type LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM inventory_bin_stock b JOIN products pr ON pr.id = b.product_id JOIN warehouses w ON w.id = b.warehouse_id WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT w.name AS warehouse_name, w.hub_type, pr.sku, pr.name AS product_name,
                           b.bin_type, b.quantity, b.reserved_quantity,
                           ROUND(b.quantity * COALESCE(pr.cost_price, pr.selling_price, 0), 2) AS valuation
                    FROM inventory_bin_stock b
                    JOIN products pr ON pr.id = b.product_id
                    JOIN warehouses w ON w.id = b.warehouse_id
                    WHERE {$wSql} ORDER BY valuation DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Bin Lines' => $total]];
            }

            case 'movement_ledger': {
                $cols = [
                    ['key' => 'movement_number', 'label' => 'Movement #', 'format' => 'text'],
                    ['key' => 'product_sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Product', 'format' => 'text'],
                    ['key' => 'movement_type', 'label' => 'Type', 'format' => 'badge'],
                    ['key' => 'direction', 'label' => 'Dir', 'format' => 'badge'],
                    ['key' => 'moved_qty', 'label' => 'Qty', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'from_to', 'label' => 'From -> To Route', 'format' => 'text'],
                    ['key' => 'total_value_impact', 'label' => 'Value Impact', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'created_at', 'label' => 'Logged At', 'format' => 'datetime'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(m.movement_number LIKE ? OR m.product_sku LIKE ? OR m.product_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM inventory_stock_movements m WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT m.movement_number, m.product_sku, m.product_name, m.movement_type, m.direction,
                           m.moved_qty, CONCAT(COALESCE(m.source_location,'Hub'), ' -> ', COALESCE(m.destination_location,'Dest')) AS from_to,
                           m.total_value_impact, m.created_at
                    FROM inventory_stock_movements m WHERE {$wSql} ORDER BY m.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Movements Logged' => $total]];
            }

            case 'price_batches': {
                $cols = [
                    ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Product', 'format' => 'text'],
                    ['key' => 'change_source', 'label' => 'Source', 'format' => 'badge'],
                    ['key' => 'pricing_strategy', 'label' => 'Strategy', 'format' => 'badge'],
                    ['key' => 'qty_delta', 'label' => 'Batch Qty', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'old_cost_price', 'label' => 'Old Cost', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'applied_cost_price', 'label' => 'Applied Cost', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'applied_selling_price', 'label' => 'Applied Selling', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'created_at', 'label' => 'Updated', 'format' => 'datetime'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(pr.sku LIKE ? OR pr.name LIKE ? OR ph.pricing_strategy LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM product_price_history ph JOIN products pr ON pr.id = ph.product_id WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT pr.sku, pr.name AS product_name, ph.change_source, ph.pricing_strategy,
                           ph.qty_delta, ph.old_cost_price, ph.applied_cost_price,
                           ph.applied_selling_price, ph.created_at
                    FROM product_price_history ph JOIN products pr ON pr.id = ph.product_id
                    WHERE {$wSql} ORDER BY ph.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Price Batch Revisions' => $total]];
            }

            case 'scrap_recovery': {
                $cols = [
                    ['key' => 'serial_number', 'label' => 'Serial #', 'format' => 'text'],
                    ['key' => 'material_type', 'label' => 'Material / Type', 'format' => 'badge'],
                    ['key' => 'warehouse_branch', 'label' => 'Hub Branch', 'format' => 'text'],
                    ['key' => 'weight_kg', 'label' => 'Weight (kg)', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'defect_reason', 'label' => 'Defect Reason', 'format' => 'text'],
                    ['key' => 'est_recovery_value', 'label' => 'Est. Recovery', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'operator_name', 'label' => 'Operator', 'format' => 'text'],
                    ['key' => 'created_at', 'label' => 'Recorded', 'format' => 'date'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(s.serial_number LIKE ? OR s.material_type LIKE ? OR s.warehouse_branch LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM scrap_ledger s WHERE {$wSql}", $p);
                $sumKg = (float) self::scalar($pdo, "SELECT COALESCE(SUM(s.weight_kg),0) FROM scrap_ledger s WHERE {$wSql}", $p);
                $sumVal = (float) self::scalar($pdo, "SELECT COALESCE(SUM(s.est_recovery_value),0) FROM scrap_ledger s WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT s.serial_number, s.material_type, COALESCE(s.warehouse_branch,'Central Hub') AS warehouse_branch,
                           s.weight_kg, COALESCE(s.defect_reason,'-') AS defect_reason,
                           s.est_recovery_value, s.operator_name, DATE(s.created_at) AS created_at
                    FROM scrap_ledger s WHERE {$wSql} ORDER BY s.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Scrap Entries' => $total, 'Total Lead (kg)' => $sumKg, 'Salvage Value' => $sumVal]];
            }

            case 'buyback_pickup': {
                $cols = [
                    ['key' => 'order_number', 'label' => 'SO #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'old_equipment_model', 'label' => 'Old Asset Model', 'format' => 'text'],
                    ['key' => 'buyback_qty', 'label' => 'Qty', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'scrap_credit_amount', 'label' => 'Scrap Credit', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'custody_status', 'label' => 'Pickup Custody', 'format' => 'badge'],
                    ['key' => 'created_at', 'label' => 'Logged', 'format' => 'date'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ? OR bc.old_equipment_model LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM so_buyback_commitments bc JOIN orders o ON o.id = bc.order_id WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT o.order_number, o.customer_name, bc.old_equipment_model, bc.buyback_qty,
                           bc.scrap_credit_amount, bc.custody_status, DATE(bc.created_at) AS created_at
                    FROM so_buyback_commitments bc JOIN orders o ON o.id = bc.order_id
                    WHERE {$wSql} ORDER BY bc.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Buyback Commitments' => $total]];
            }

            case 'dispatch_pod': {
                $cols = [
                    ['key' => 'dispatch_number', 'label' => 'Dispatch #', 'format' => 'text'],
                    ['key' => 'order_number', 'label' => 'SO #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'destination_city', 'label' => 'City', 'format' => 'text'],
                    ['key' => 'courier_name', 'label' => 'Courier', 'format' => 'text'],
                    ['key' => 'docket_lr_number', 'label' => 'LR / Docket', 'format' => 'text'],
                    ['key' => 'net_so_aging_days', 'label' => 'Net SO Aging', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'pod_status', 'label' => 'POD Signed', 'format' => 'badge'],
                    ['key' => 'status', 'label' => 'Stage', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(wd.dispatch_number LIKE ? OR wd.order_number LIKE ? OR wd.customer_name LIKE ? OR COALESCE(wd.docket_lr_number,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM warehouse_dispatches wd WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT wd.dispatch_number, wd.order_number, wd.customer_name,
                           COALESCE(wd.destination_city,'-') AS destination_city,
                           COALESCE(wd.courier_name,'Unassigned') AS courier_name,
                           COALESCE(wd.docket_lr_number,'-') AS docket_lr_number,
                           COALESCE(wd.net_so_aging_days,0) AS net_so_aging_days,
                           CASE WHEN COALESCE(wd.pod_file_ref,'') <> '' THEN 'Signed POD' ELSE 'Pending POD' END AS pod_status,
                           wd.status
                    FROM warehouse_dispatches wd WHERE {$wSql} ORDER BY wd.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Dispatches' => $total]];
            }

            case 'fat_inspections': {
                $cols = [
                    ['key' => 'fat_number', 'label' => 'FAT #', 'format' => 'text'],
                    ['key' => 'equipment_category', 'label' => 'Category', 'format' => 'text'],
                    ['key' => 'serial_number', 'label' => 'Serial #', 'format' => 'text'],
                    ['key' => 'thd_pct', 'label' => 'THD %', 'format' => 'percent', 'align' => 'right'],
                    ['key' => 'load_voltage', 'label' => 'Load Voltage', 'format' => 'text'],
                    ['key' => 'inspected_by_name', 'label' => 'Inspector', 'format' => 'text'],
                    ['key' => 'status', 'label' => 'Result', 'format' => 'badge'],
                    ['key' => 'inspected_at', 'label' => 'Inspected At', 'format' => 'datetime'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(f.fat_number LIKE ? OR COALESCE(f.serial_number,'') LIKE ? OR COALESCE(f.equipment_category,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM warehouse_fat_inspections f WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT f.fat_number, COALESCE(f.equipment_category,'UPS') AS equipment_category,
                           COALESCE(f.serial_number,'-') AS serial_number,
                           COALESCE(f.thd_pct,0) AS thd_pct, COALESCE(f.load_voltage,'-') AS load_voltage,
                           COALESCE(f.inspected_by_name,'QC Bench') AS inspected_by_name,
                           f.status, COALESCE(f.inspected_at, f.created_at) AS inspected_at
                    FROM warehouse_fat_inspections f WHERE {$wSql} ORDER BY f.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['FAT Inspections' => $total]];
            }

            case 'freight_audit': {
                $cols = [
                    ['key' => 'lr_number', 'label' => 'LR #', 'format' => 'text'],
                    ['key' => 'courier_name', 'label' => 'Courier', 'format' => 'text'],
                    ['key' => 'transport_mode', 'label' => 'Mode', 'format' => 'badge'],
                    ['key' => 'chargeable_weight_kg', 'label' => 'Weight (kg)', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'expected_cost_inr', 'label' => 'Rate Card Expected', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'billed_amount_inr', 'label' => 'Billed Amount', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'variance_inr', 'label' => 'Variance', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'recon_status', 'label' => 'Audit Status', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(fl.lr_number LIKE ? OR COALESCE(fl.courier_name,'') LIKE ? OR fl.recon_status LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM freight_ledger fl WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT fl.lr_number, COALESCE(fl.courier_name,'-') AS courier_name,
                           fl.transport_mode, fl.chargeable_weight_kg,
                           fl.expected_cost_inr, fl.billed_amount_inr, fl.variance_inr, fl.recon_status
                    FROM freight_ledger fl WHERE {$wSql} ORDER BY ABS(fl.variance_inr) DESC, fl.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Freight LRs Audited' => $total]];
            }

            case 'transit_claims': {
                $cols = [
                    ['key' => 'claim_number', 'label' => 'Claim #', 'format' => 'text'],
                    ['key' => 'lr_number', 'label' => 'LR #', 'format' => 'text'],
                    ['key' => 'transporter_name', 'label' => 'Transporter', 'format' => 'text'],
                    ['key' => 'damaged_equipment', 'label' => 'Damaged Asset', 'format' => 'text'],
                    ['key' => 'claim_value_inr', 'label' => 'Claimed', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'recovered_amount_inr', 'label' => 'Recovered', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'shortfall_inr', 'label' => 'Shortfall / Write-Off', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Status', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(tc.claim_number LIKE ? OR tc.transporter_name LIKE ? OR tc.damaged_equipment LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM transit_loss_claims tc WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT tc.claim_number, COALESCE(tc.lr_number,'-') AS lr_number, tc.transporter_name,
                           tc.damaged_equipment, tc.claim_value_inr, tc.recovered_amount_inr,
                           tc.shortfall_inr, tc.status
                    FROM transit_loss_claims tc WHERE {$wSql} ORDER BY tc.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Transit Claims' => $total]];
            }
        }

        return ['columns' => [], 'rows' => [], 'total' => 0, 'summary' => []];
    }

    // -------------------------------------------------------------------------
    // BASE QUERY 3: BQ_FIELD_OPS (9 Reports)
    // -------------------------------------------------------------------------
    private static function runFieldOpsQuery(PDO $pdo, string $mode, array $filters, int $page, int $limit, bool $isCsv): array
    {
        $offset = ($page - 1) * $limit;
        $search = $filters['search'];
        $hasLegacy = Ss8MetricService::hasLegacySchema($pdo);

        switch ($mode) {
            case 'assets_outside': {
                $cols = [
                    ['key' => 'source_type', 'label' => 'Custody Type', 'format' => 'badge'],
                    ['key' => 'reference_no', 'label' => 'Ref #', 'format' => 'text'],
                    ['key' => 'holder_name', 'label' => 'Engineer / Customer Holder', 'format' => 'text'],
                    ['key' => 'product_name', 'label' => 'Equipment / Spare', 'format' => 'text'],
                    ['key' => 'qty_outside', 'label' => 'Qty Outside', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'asset_value', 'label' => 'Est. Asset Value', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Custody Status', 'format' => 'badge'],
                ];
                $union = "
                    SELECT 'Engineer Boot Stock' AS source_type, esc.custody_number AS reference_no,
                           esc.engineer_name AS holder_name, COALESCE(pr.name, CONCAT('Product #', esc.product_id)) AS product_name,
                           GREATEST(esc.issued_qty - esc.consumed_qty - esc.returned_good_qty - esc.returned_repair_qty, 0) AS qty_outside,
                           ROUND(GREATEST(esc.issued_qty - esc.consumed_qty - esc.returned_good_qty - esc.returned_repair_qty, 0) * COALESCE(pr.cost_price, 0), 2) AS asset_value,
                           esc.status
                    FROM engineer_spares_custody esc
                    LEFT JOIN products pr ON pr.id = esc.product_id
                    WHERE esc.status IN ('open','partial_return')
                    UNION ALL
                    SELECT 'Customer Opex / Standby' AS source_type, sa.order_number AS reference_no,
                           sa.customer_name AS holder_name, sa.product_name,
                           sa.quantity AS qty_outside,
                           ROUND(sa.quantity * sa.unit_cost_value, 2) AS asset_value,
                           sa.allocation_status AS status
                    FROM so_asset_allocations sa
                ";
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(t.reference_no LIKE ? OR t.holder_name LIKE ? OR t.product_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM ({$union}) t WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "SELECT * FROM ({$union}) t WHERE {$wSql} ORDER BY t.asset_value DESC LIMIT {$limit} OFFSET {$offset}", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Custody Lines Outside' => $total]];
            }

            case 'hold_sites': {
                $cols = [
                    ['key' => 'order_number', 'label' => 'SO #', 'format' => 'text'],
                    ['key' => 'customer_name', 'label' => 'Blocked Site / Account', 'format' => 'text'],
                    ['key' => 'hold_reason', 'label' => 'Credit Hold Reason', 'format' => 'text'],
                    ['key' => 'overdue_amount_snapshot', 'label' => 'Overdue Exposure', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'total_hold_days', 'label' => 'Days Blocked', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Status', 'format' => 'badge'],
                ];
                $where = ["(o.is_on_hold = 1 OR o.status = 'on_hold')"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM orders o WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT o.order_number, o.customer_name, COALESCE(o.hold_reason,'Credit Threshold Exceeded') AS hold_reason,
                           COALESCE(o.overdue_amount_snapshot, o.projected_exposure, 0) AS overdue_amount_snapshot,
                           GREATEST(COALESCE(o.total_hold_days,0), COALESCE(DATEDIFF(NOW(), o.hold_started_at),0)) AS total_hold_days,
                           o.status
                    FROM orders o WHERE {$wSql} ORDER BY overdue_amount_snapshot DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Sites On Hold' => $total]];
            }
        }

        if (!$hasLegacy) {
            return [
                'columns' => [
                    ['key' => 'notice', 'label' => 'Telemetry Source Notice', 'format' => 'text'],
                ],
                'rows' => [
                    ['notice' => 'Legacy avoservice_avoserviservice telemetry database not connected in current environment; field MIS reports require synced legacy tables.'],
                ],
                'total' => 1,
                'summary' => [],
            ];
        }

        switch ($mode) {
            case 'call_productivity': {
                $cols = [
                    ['key' => 'mis_date', 'label' => 'Date', 'format' => 'date'],
                    ['key' => 'eng_name', 'label' => 'Field Engineer', 'format' => 'text'],
                    ['key' => 'branch_name', 'label' => 'State / Branch', 'format' => 'text'],
                    ['key' => 'type', 'label' => 'Work Type', 'format' => 'badge'],
                    ['key' => 'cust_name', 'label' => 'Customer Site', 'format' => 'text'],
                    ['key' => 'location', 'label' => 'City / Location', 'format' => 'text'],
                    ['key' => 'remarks', 'label' => 'Work Done Summary', 'format' => 'text'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(m.name LIKE ? OR COALESCE(m.cust_name,'') LIKE ? OR COALESCE(m.location,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT m.mis_date, m.name AS eng_name, COALESCE(b.name, CONCAT('Branch #', m.branch_id)) AS branch_name,
                           m.type, COALESCE(m.cust_name,'-') AS cust_name, COALESCE(m.location,'-') AS location,
                           LEFT(COALESCE(m.remarks,'Completed'), 120) AS remarks
                    FROM avoservice_avoserviservice.eng_mis m
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = m.branch_id
                    WHERE {$wSql} ORDER BY m.mis_date DESC, m.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Field Activity Entries' => $total]];
            }

            case 'failed_visits': {
                $cols = [
                    ['key' => 'mis_date', 'label' => 'Date', 'format' => 'date'],
                    ['key' => 'eng_name', 'label' => 'Engineer', 'format' => 'text'],
                    ['key' => 'branch_name', 'label' => 'Branch', 'format' => 'text'],
                    ['key' => 'cust_name', 'label' => 'Customer', 'format' => 'text'],
                    ['key' => 'type', 'label' => 'Category', 'format' => 'badge'],
                    ['key' => 'remarks', 'label' => 'Pending / Abort Remarks', 'format' => 'text'],
                ];
                $where = ["(LOWER(m.remarks) LIKE '%pending%' OR LOWER(m.remarks) LIKE '%not %' OR LOWER(m.remarks) LIKE '%fail%' OR LOWER(m.remarks) LIKE '%hold%' OR LOWER(m.type) LIKE '%leave%' OR LOWER(m.type) LIKE '%office%')"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(m.name LIKE ? OR COALESCE(m.cust_name,'') LIKE ? OR m.remarks LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT m.mis_date, m.name AS eng_name, COALESCE(b.name,'Branch') AS branch_name,
                           COALESCE(m.cust_name,'-') AS cust_name, m.type, LEFT(COALESCE(m.remarks,'-'), 140) AS remarks
                    FROM avoservice_avoserviservice.eng_mis m
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = m.branch_id
                    WHERE {$wSql} ORDER BY m.mis_date DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Non-Standard / Aborted Visits' => $total]];
            }

            case 'repeat_30d': {
                $cols = [
                    ['key' => 'cust_name', 'label' => 'Customer Site', 'format' => 'text'],
                    ['key' => 'location', 'label' => 'Location', 'format' => 'text'],
                    ['key' => 'branch_name', 'label' => 'Branch', 'format' => 'text'],
                    ['key' => 'visit_count', 'label' => 'Visits in Window', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'latest_visit', 'label' => 'Latest Visit', 'format' => 'date'],
                    ['key' => 'eng_name', 'label' => 'Lead Engineer', 'format' => 'text'],
                ];
                $where = ["COALESCE(m.cust_name,'') <> '' AND COALESCE(m.location,'') <> ''"];
                $p = [];
                if ($search !== '') {
                    $where[] = "(m.cust_name LIKE ? OR m.location LIKE ? OR m.name LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $inner = "
                    SELECT m.cust_name, m.location, COALESCE(b.name, CONCAT('Branch #', m.branch_id)) AS branch_name,
                           COUNT(*) AS visit_count, MAX(m.mis_date) AS latest_visit, MAX(m.name) AS eng_name
                    FROM avoservice_avoserviservice.eng_mis m
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = m.branch_id
                    WHERE {$wSql}
                    GROUP BY m.cust_name, m.location, b.name, m.branch_id
                    HAVING COUNT(*) > 1
                ";
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM ({$inner}) r", $p);
                $rows = self::fetchAll($pdo, "SELECT * FROM ({$inner}) r ORDER BY r.visit_count DESC, r.latest_visit DESC LIMIT {$limit} OFFSET {$offset}", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Repeat Visit Clusters' => $total]];
            }

            case 'gps_audit': {
                $cols = [
                    ['key' => 'eng_name', 'label' => 'Engineer', 'format' => 'text'],
                    ['key' => 'branch_name', 'label' => 'Branch', 'format' => 'text'],
                    ['key' => 'default_loc', 'label' => 'Default Base Zone', 'format' => 'text'],
                    ['key' => 'new_location', 'label' => 'Relocated / Logged Hub', 'format' => 'text'],
                    ['key' => 'fromdt', 'label' => 'From Date', 'format' => 'date'],
                    ['key' => 'todt', 'label' => 'To Date', 'format' => 'date'],
                    ['key' => 'entryby', 'label' => 'Authorized By', 'format' => 'text'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(ae.engg_name LIKE ? OR COALESCE(l.default_loc,'') LIKE ? OR COALESCE(l.new_location,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg_location_log l LEFT JOIN avoservice_avoserviservice.area_engg ae ON ae.engg_id = l.eng_id WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT COALESCE(ae.engg_name, CONCAT('Eng #', l.eng_id)) AS eng_name,
                           COALESCE(b.name,'-') AS branch_name,
                           COALESCE(l.default_loc,'-') AS default_loc,
                           COALESCE(l.new_location,'-') AS new_location,
                           l.fromdt, l.todt, COALESCE(l.entryby,'System') AS entryby
                    FROM avoservice_avoserviservice.area_engg_location_log l
                    LEFT JOIN avoservice_avoserviservice.area_engg ae ON ae.engg_id = l.eng_id
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = ae.branch_id
                    WHERE {$wSql} ORDER BY l.entrydt DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['GPS Location Relocations' => $total]];
            }

            case 'capacity_heatmap': {
                $cols = [
                    ['key' => 'state_branch', 'label' => 'Branch / Territory', 'format' => 'text'],
                    ['key' => 'active_engineers', 'label' => 'Active Engineers', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'total_mis_calls', 'label' => 'Recorded MIS Visits', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'calls_per_engineer', 'label' => 'Load / Engineer', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'utilization_band', 'label' => 'Capacity Band', 'format' => 'badge'],
                ];
                $where = ['b.id IS NOT NULL'];
                $p = [];
                if ($search !== '') {
                    $where[] = "b.name LIKE ?";
                    $p[] = "%{$search}%";
                }
                $wSql = implode(' AND ', $where);
                $inner = "
                    SELECT b.name AS state_branch,
                           (SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg ae WHERE ae.branch_id = b.id AND ae.deleted = 0) AS active_engineers,
                           (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.branch_id = b.id) AS total_mis_calls,
                           ROUND(
                             (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.branch_id = b.id) /
                             GREATEST((SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg ae WHERE ae.branch_id = b.id AND ae.deleted = 0), 1)
                           , 1) AS calls_per_engineer
                    FROM avoservice_avoserviservice.avo_branch b
                    WHERE {$wSql}
                ";
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM ({$inner}) c", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT c.*,
                           CASE
                             WHEN c.active_engineers = 0 THEN 'Understaffed'
                             WHEN c.calls_per_engineer >= 25 THEN 'High Load'
                             ELSE 'Balanced'
                           END AS utilization_band
                    FROM ({$inner}) c ORDER BY c.total_mis_calls DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Branches Mapped' => $total]];
            }

            case 'engg_rankings': {
                $cols = [
                    ['key' => 'eng_name', 'label' => 'Engineer Name', 'format' => 'text'],
                    ['key' => 'emp_code', 'label' => 'Emp Code', 'format' => 'text'],
                    ['key' => 'branch_name', 'label' => 'Branch', 'format' => 'text'],
                    ['key' => 'total_visits', 'label' => 'Field Visits', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'present_days', 'label' => 'Present Days', 'format' => 'number', 'align' => 'right'],
                    ['key' => 'tier', 'label' => 'Performance Band', 'format' => 'badge'],
                ];
                $where = ['ae.deleted = 0'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(ae.engg_name LIKE ? OR COALESCE(ae.emp_code,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg ae WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT ae.engg_name AS eng_name, COALESCE(ae.emp_code,'-') AS emp_code,
                           COALESCE(b.name,'-') AS branch_name,
                           (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.eng_id = ae.engg_id) AS total_visits,
                           (SELECT COUNT(*) FROM avoservice_avoserviservice.avo_attendence att WHERE att.eng = ae.engg_id AND LOWER(att.present) IN ('1','p','present','yes')) AS present_days,
                           CASE
                             WHEN (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.eng_id = ae.engg_id) >= 15 THEN 'Top Performer'
                             WHEN (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.eng_id = ae.engg_id) >= 5 THEN 'Standard'
                             ELSE 'Watchlist (Bottom)'
                           END AS tier
                    FROM avoservice_avoserviservice.area_engg ae
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = ae.branch_id
                    WHERE {$wSql} ORDER BY total_visits DESC, present_days DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Active Field Engineers' => $total]];
            }

            case 'attendance_expense': {
                $cols = [
                    ['key' => 'claim_date', 'label' => 'Claim Date', 'format' => 'date'],
                    ['key' => 'branch_name', 'label' => 'Branch', 'format' => 'text'],
                    ['key' => 'exp_type', 'label' => 'Expense Head', 'format' => 'badge'],
                    ['key' => 'description', 'label' => 'Description', 'format' => 'text'],
                    ['key' => 'claim_amt', 'label' => 'Claim Amount', 'format' => 'currency', 'align' => 'right'],
                    ['key' => 'status', 'label' => 'Approval Status', 'format' => 'badge'],
                ];
                $where = ['1=1'];
                $p = [];
                if ($search !== '') {
                    $where[] = "(COALESCE(be.description,'') LIKE ? OR COALESCE(be.exp_type,'') LIKE ?)";
                    array_push($p, "%{$search}%", "%{$search}%");
                }
                $wSql = implode(' AND ', $where);
                $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM avoservice_avoserviservice.branch_expense be WHERE {$wSql}", $p);
                $rows = self::fetchAll($pdo, "
                    SELECT be.claim_date, COALESCE(b.name, CONCAT('Branch #', be.branch_id)) AS branch_name,
                           COALESCE(be.exp_type,'Travel/Misc') AS exp_type, LEFT(COALESCE(be.description,'-'), 100) AS description,
                           COALESCE(be.claim_amt, 0) AS claim_amt, COALESCE(be.status,'logged') AS status
                    FROM avoservice_avoserviservice.branch_expense be
                    LEFT JOIN avoservice_avoserviservice.avo_branch b ON b.id = be.branch_id
                    WHERE {$wSql} ORDER BY be.claim_date DESC, be.id DESC LIMIT {$limit} OFFSET {$offset}
                ", $p);
                return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Branch Expense Claims' => $total]];
            }
        }

        return ['columns' => [], 'rows' => [], 'total' => 0, 'summary' => []];
    }

    // -------------------------------------------------------------------------
    // BASE QUERY 4: BQ_SOLAR_EPC (5 Reports)
    // -------------------------------------------------------------------------
    private static function runSolarEpcQuery(PDO $pdo, string $mode, array $filters, int $page, int $limit, bool $isCsv): array
    {
        $offset = ($page - 1) * $limit;
        $search = $filters['search'];

        if ($mode === 'ra_milestones') {
            $cols = [
                ['key' => 'order_number', 'label' => 'Solar SO #', 'format' => 'text'],
                ['key' => 'customer_name', 'label' => 'Client', 'format' => 'text'],
                ['key' => 'stage_name', 'label' => 'RA Stage', 'format' => 'badge'],
                ['key' => 'percent', 'label' => 'Weight %', 'format' => 'percent', 'align' => 'right'],
                ['key' => 'amount', 'label' => 'Stage Billing Value', 'format' => 'currency', 'align' => 'right'],
                ['key' => 'order_status', 'label' => 'Order Status', 'format' => 'badge'],
            ];
            $where = ["o.is_solar_epc = 1"];
            $p = [];
            if ($search !== '') {
                $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ?)";
                array_push($p, "%{$search}%", "%{$search}%");
            }
            $orders = self::fetchAll($pdo, "SELECT order_number, customer_name, grand_total, status, epc_milestones_json FROM orders o WHERE " . implode(' AND ', $where) . " ORDER BY o.id DESC", $p);
            $flat = [];
            foreach ($orders as $ord) {
                $decoded = json_decode((string) ($ord['epc_milestones_json'] ?? '[]'), true);
                if (!is_array($decoded) || empty($decoded)) {
                    $decoded = [
                        ['stage' => 'Design & Engineering', 'percent' => 20],
                        ['stage' => 'Module & Inverter Supply', 'percent' => 50],
                        ['stage' => 'I&C Commissioning', 'percent' => 20],
                        ['stage' => 'Final Handover', 'percent' => 10],
                    ];
                }
                foreach ($decoded as $ms) {
                    $pct = (float) ($ms['percent'] ?? 0);
                    $flat[] = [
                        'order_number' => $ord['order_number'],
                        'customer_name' => $ord['customer_name'],
                        'stage_name' => (string) ($ms['stage'] ?? $ms['label'] ?? 'RA Stage'),
                        'percent' => $pct,
                        'amount' => round(((float) $ord['grand_total']) * ($pct / 100.0), 2),
                        'order_status' => $ord['status'],
                    ];
                }
            }
            $total = count($flat);
            $slice = array_slice($flat, $offset, $limit);
            return ['columns' => $cols, 'rows' => $slice, 'total' => $total, 'summary' => ['RA Billing Milestones' => $total]];
        }

        if ($mode === 'commissioning') {
            $cols = [
                ['key' => 'order_number', 'label' => 'Solar SO #', 'format' => 'text'],
                ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
                ['key' => 'sku', 'label' => 'SKU', 'format' => 'text'],
                ['key' => 'product_name', 'label' => 'Solar Equipment', 'format' => 'text'],
                ['key' => 'quantity', 'label' => 'Qty', 'format' => 'number', 'align' => 'right'],
                ['key' => 'target_site_code', 'label' => 'Site Code', 'format' => 'text'],
                ['key' => 'dispatch_status', 'label' => 'Dispatch Stage', 'format' => 'badge'],
            ];
            $where = ["o.is_solar_epc = 1"];
            $p = [];
            if ($search !== '') {
                $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ? OR oi.sku LIKE ? OR COALESCE(oi.target_site_code,'') LIKE ?)";
                array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
            }
            $wSql = implode(' AND ', $where);
            $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE {$wSql}", $p);
            $rows = self::fetchAll($pdo, "
                SELECT o.order_number, o.customer_name, oi.sku, oi.product_name, oi.quantity,
                       COALESCE(oi.target_site_code,'SITE-TBD') AS target_site_code,
                       COALESCE((SELECT wd.status FROM warehouse_dispatches wd WHERE wd.order_id = o.id ORDER BY wd.id DESC LIMIT 1), o.status) AS dispatch_status
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                WHERE {$wSql} ORDER BY o.id DESC LIMIT {$limit} OFFSET {$offset}
            ", $p);
            return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Solar Site Line Items' => $total]];
        }

        // budget_actual | cfo_signoff | project_margin
        $cols = [
            ['key' => 'order_number', 'label' => 'Solar SO #', 'format' => 'text'],
            ['key' => 'customer_name', 'label' => 'Customer', 'format' => 'text'],
            ['key' => 'sanctioned_budget', 'label' => 'Sanctioned Contract', 'format' => 'currency', 'align' => 'right'],
            ['key' => 'committed_cost', 'label' => 'Committed BOM Cost', 'format' => 'currency', 'align' => 'right'],
            ['key' => 'collected_amount', 'label' => 'Collected Invoiced', 'format' => 'currency', 'align' => 'right'],
            ['key' => 'variance_pct', 'label' => 'Cost / Budget Ratio %', 'format' => 'percent', 'align' => 'right'],
            ['key' => 'cfo_epc_signoff', 'label' => 'CFO EPC Sign-Off', 'format' => 'badge'],
            ['key' => 'status', 'label' => 'Order Status', 'format' => 'badge'],
        ];
        $where = ["(o.is_solar_epc = 1 OR o.supply_type = 'solar_epc')"];
        $p = [];
        if ($mode === 'cfo_signoff') {
            $where[] = "(o.cfo_epc_approved_at IS NULL OR o.status IN ('pending_approval','on_hold'))";
        }
        if ($search !== '') {
            $where[] = "(o.order_number LIKE ? OR o.customer_name LIKE ?)";
            array_push($p, "%{$search}%", "%{$search}%");
        }
        $wSql = implode(' AND ', $where);
        $total = (int) self::scalar($pdo, "SELECT COUNT(*) FROM orders o WHERE {$wSql}", $p);
        $rows = self::fetchAll($pdo, "
            SELECT o.order_number, o.customer_name,
                   o.grand_total AS sanctioned_budget,
                   ROUND(COALESCE((SELECT SUM(oi.quantity * COALESCE(pr.cost_price, oi.unit_price * 0.78)) FROM order_items oi LEFT JOIN products pr ON pr.id = oi.product_id WHERE oi.order_id = o.id), 0), 2) AS committed_cost,
                   ROUND(COALESCE((SELECT SUM(inv.paid_amount) FROM invoices inv WHERE inv.order_id = o.id), 0), 2) AS collected_amount,
                   ROUND(
                     COALESCE((SELECT SUM(oi.quantity * COALESCE(pr.cost_price, oi.unit_price * 0.78)) FROM order_items oi LEFT JOIN products pr ON pr.id = oi.product_id WHERE oi.order_id = o.id), 0)
                     / NULLIF(o.grand_total, 0) * 100
                   , 2) AS variance_pct,
                   CASE WHEN o.cfo_epc_approved_at IS NOT NULL THEN 'Signed' ELSE 'Pending CFO' END AS cfo_epc_signoff,
                   o.status
            FROM orders o WHERE {$wSql} ORDER BY o.id DESC LIMIT {$limit} OFFSET {$offset}
        ", $p);
        return ['columns' => $cols, 'rows' => $rows, 'total' => $total, 'summary' => ['Solar EPC Orders' => $total]];
    }

    private static function fetchAll(PDO $pdo, string $sql, array $params = []): array
    {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    private static function scalar(PDO $pdo, string $sql, array $params = []): mixed
    {
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchColumn();
    }

    private static function toCsv(array $columns, array $rows): string
    {
        $fh = fopen('php://temp', 'r+');
        fputcsv($fh, array_map(fn($c) => $c['label'] ?? $c['key'], $columns));
        foreach ($rows as $row) {
            $line = [];
            foreach ($columns as $c) {
                $val = $row[$c['key']] ?? '';
                if (is_array($val)) {
                    $val = json_encode($val);
                }
                $line[] = (string) $val;
            }
            fputcsv($fh, $line);
        }
        rewind($fh);
        $csv = stream_get_contents($fh) ?: '';
        fclose($fh);
        return $csv;
    }
}
