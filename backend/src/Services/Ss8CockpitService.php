<?php

namespace App\Services;

use App\Core\Database;
use InvalidArgumentException;
use PDO;

/**
 * Shared Service 8 — Pillars III & IV (FRS SS-29, SS-31, SS-32):
 * Metadata-Driven Owner (OW-01..11) and COO (CO-01..06) Cockpit Engine.
 */
class Ss8CockpitService
{
    public static function getCockpit(string $roleKey, array $filters, array $actor): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $normalizedRole = match (strtolower(trim($roleKey))) {
            'owner', 'executive', 'ceo', 'cfo' => 'Executive',
            'coo', 'operations', 'service' => 'COO',
            default => trim($roleKey) !== '' ? trim($roleKey) : 'Executive',
        };

        $branch = trim((string) ($filters['branch'] ?? ''));
        $metrics = Ss8MetricService::evaluateAll($branch !== '' ? $branch : null);

        $stmt = $pdo->prepare("
            SELECT * FROM role_dashboard_layouts
            WHERE role_type = ?
            ORDER BY layout_id ASC
        ");
        $stmt->execute([$normalizedRole]);
        $layoutRows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $hasLegacy = Ss8MetricService::hasLegacySchema($pdo);
        $panelDataMap = self::buildPanelPayloads($pdo, $metrics, $hasLegacy, $branch);

        $panels = [];
        foreach ($layoutRows as $l) {
            $pos = json_decode((string) ($l['grid_position_json'] ?? '{}'), true) ?: ['col' => 1, 'row' => 1, 'span' => 4];
            $cfg = json_decode((string) ($l['config_json'] ?? '{}'), true) ?: [];
            $code = (string) $l['panel_code'];
            $boundMetric = $metrics[$l['bound_metric_code']] ?? null;
            $payload = $panelDataMap[$code] ?? self::genericMetricPayload($boundMetric, $cfg['drill'] ?? '/reports');

            $panels[] = [
                'layout_id' => $l['layout_id'],
                'role_type' => $l['role_type'],
                'panel_code' => $code,
                'panel_title' => $l['panel_title'],
                'widget_type' => $l['widget_type'],
                'bound_metric_code' => $l['bound_metric_code'],
                'grid_position' => $pos,
                'config' => $cfg,
                'refresh_interval_sec' => (int) ($l['refresh_interval_sec'] ?? 300),
                'is_active' => (int) ($l['is_active'] ?? 1) === 1,
                'metric' => $boundMetric,
                'payload' => $payload,
            ];
        }

        return [
            'role_type' => $normalizedRole,
            'branch_filter' => $branch,
            'panels' => $panels,
            'metrics' => $metrics,
            'generated_at' => date('Y-m-d H:i:s'),
        ];
    }

    public static function saveLayoutPanel(array $data, array $actor): array
    {
        Ss8SchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $layoutId = trim((string) ($data['layout_id'] ?? ''));
        $panelTitle = trim((string) ($data['panel_title'] ?? ''));
        $widgetType = trim((string) ($data['widget_type'] ?? 'kpi_summary'));
        $boundMetric = strtoupper(trim((string) ($data['bound_metric_code'] ?? 'MONEY_AT_RISK')));
        $roleType = trim((string) ($data['role_type'] ?? 'Executive'));
        $panelCode = strtoupper(trim((string) ($data['panel_code'] ?? 'CUSTOM-01')));
        $isActive = isset($data['is_active']) ? ((bool) $data['is_active'] ? 1 : 0) : 1;
        $refreshSec = max(30, (int) ($data['refresh_interval_sec'] ?? 300));

        if ($panelTitle === '') {
            throw new InvalidArgumentException('Panel title is required.');
        }

        $gridJson = json_encode(is_array($data['grid_position'] ?? null) ? $data['grid_position'] : ['col' => 1, 'row' => 5, 'span' => 4]);
        $cfgJson = json_encode(is_array($data['config'] ?? null) ? $data['config'] : ['drill' => '/reports']);

        $exists = false;
        if ($layoutId !== '') {
            $chk = $pdo->prepare("SELECT COUNT(*) FROM role_dashboard_layouts WHERE layout_id = ?");
            $chk->execute([$layoutId]);
            $exists = (int) $chk->fetchColumn() > 0;
        } else {
            $layoutId = strtolower($roleType) . '-' . bin2hex(random_bytes(3));
        }

        if ($exists) {
            $stmt = $pdo->prepare("
                UPDATE role_dashboard_layouts
                SET panel_title = ?, widget_type = ?, bound_metric_code = ?,
                    grid_position_json = ?, config_json = ?, refresh_interval_sec = ?, is_active = ?
                WHERE layout_id = ?
            ");
            $stmt->execute([$panelTitle, $widgetType, $boundMetric, $gridJson, $cfgJson, $refreshSec, $isActive, $layoutId]);
        } else {
            $stmt = $pdo->prepare("
                INSERT INTO role_dashboard_layouts (
                    layout_id, role_type, panel_code, panel_title, widget_type,
                    bound_metric_code, grid_position_json, config_json, refresh_interval_sec, is_active
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([$layoutId, $roleType, $panelCode, $panelTitle, $widgetType, $boundMetric, $gridJson, $cfgJson, $refreshSec, $isActive]);
        }

        $fetch = $pdo->prepare("SELECT * FROM role_dashboard_layouts WHERE layout_id = ?");
        $fetch->execute([$layoutId]);
        return $fetch->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    private static function genericMetricPayload(?array $metric, string $drill): array
    {
        return [
            'headline_value' => $metric['value'] ?? 0,
            'unit_type' => $metric['unit_type'] ?? 'number',
            'status' => $metric['status'] ?? 'on_track',
            'subtitle' => $metric['peer_comparator'] ?? '',
            'drill_url' => $drill,
            'items' => [],
        ];
    }

    private static function buildPanelPayloads(PDO $pdo, array $metrics, bool $hasLegacy, string $branch): array
    {
        $payloads = [];

        ApprovalSchemaService::ensureSchema();
        SiteAssetSchemaService::ensureSchema();

        // OW-01: Non-Compliance Panel (>= 7d)
        $agedHolds = $pdo->query("
            SELECT o.order_number AS ref, o.customer_name AS label,
                   GREATEST(COALESCE(o.total_hold_days, 0), COALESCE(DATEDIFF(NOW(), o.hold_started_at), 0)) AS days,
                   COALESCE(o.projected_exposure, o.grand_total, 0) AS amount,
                   COALESCE(o.hold_reason, 'Credit Hold >=7d') AS note
            FROM orders o
            WHERE (o.is_on_hold = 1 OR o.status = 'on_hold')
            ORDER BY days DESC, amount DESC LIMIT 5
        ")->fetchAll(PDO::FETCH_ASSOC);
        $agedDispatchesCount = (int) $pdo->query("
            SELECT COUNT(*) FROM warehouse_dispatches WHERE status <> 'Delivered' AND COALESCE(net_so_aging_days, 0) >= 7
        ")->fetchColumn();
        $ss3RedBreach = (int) $pdo->query("SELECT COUNT(*) FROM approval_requests WHERE status IN ('PENDING','ESCALATED') AND is_red_breach_7d = 1")->fetchColumn();
        $tempCritical16d = (int) $pdo->query("SELECT COUNT(*) FROM temp_sites WHERE status = 'OPEN' AND DATEDIFF(NOW(), opened_at) >= 16")->fetchColumn();
        $totalNonCompliance = count($agedHolds) + $agedDispatchesCount + $ss3RedBreach + $tempCritical16d;
        $payloads['OW-01'] = [
            'headline_value' => $totalNonCompliance,
            'unit_type' => 'number',
            'status' => $totalNonCompliance > 0 ? 'breach' : 'on_track',
            'subtitle' => "{$agedDispatchesCount} dispatches >=7d · {$ss3RedBreach} SS3 7d breach · {$tempCritical16d} TempSites >=16d",
            'drill_url' => $ss3RedBreach > 0 ? '/approvals' : '/reports?code=RPT_COMM_HOLD_ORDERS',
            'items' => array_map(fn($r) => [
                'title' => $r['ref'] . ' · ' . $r['label'],
                'badge' => ((int) $r['days']) . 'd',
                'value' => (float) $r['amount'],
                'value_format' => 'currency',
                'subtext' => $r['note'],
                'drill_url' => '/orders?status=on_hold',
            ], $agedHolds),
        ];

        // OW-02: Work-Done Summary
        $tat = $metrics['TAT_SLA_PCT'] ?? ['value' => 0, 'meta' => []];
        $invDoneToday = (int) $pdo->query("SELECT COUNT(*) FROM warehouse_dispatches WHERE status IN ('Dispatched','Delivered')")->fetchColumn();
        $ordersApproved = (int) $pdo->query("SELECT COUNT(*) FROM orders WHERE status IN ('approved','invoiced')")->fetchColumn();
        $payloads['OW-02'] = [
            'headline_value' => $tat['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $tat['status'] ?? 'on_track',
            'subtitle' => 'Field Calls Closed: ' . ($tat['meta']['closed_calls'] ?? 0) . ' / ' . ($tat['meta']['total_calls'] ?? 0),
            'drill_url' => '/reports?code=RPT_OPS_CALL_PRODUCTIVITY',
            'kpis' => [
                ['label' => 'TAT SLA %', 'value' => ($tat['value'] ?? 0) . '%'],
                ['label' => 'Dispatches Fulfilled', 'value' => (string) $invDoneToday],
                ['label' => 'Released Orders', 'value' => (string) $ordersApproved],
            ],
        ];

        // OW-03: Payment Outstanding Aging (30 / 60 / 90 / 120+)
        $bucketRows = $pdo->query("
            SELECT
              SUM(CASE WHEN DATEDIFF(NOW(), COALESCE(due_date, issued_at)) <= 30 THEN GREATEST(total_amount - COALESCE(paid_amount,0), 0) ELSE 0 END) AS b0_30,
              SUM(CASE WHEN DATEDIFF(NOW(), COALESCE(due_date, issued_at)) BETWEEN 31 AND 60 THEN GREATEST(total_amount - COALESCE(paid_amount,0), 0) ELSE 0 END) AS b31_60,
              SUM(CASE WHEN DATEDIFF(NOW(), COALESCE(due_date, issued_at)) BETWEEN 61 AND 90 THEN GREATEST(total_amount - COALESCE(paid_amount,0), 0) ELSE 0 END) AS b61_90,
              SUM(CASE WHEN DATEDIFF(NOW(), COALESCE(due_date, issued_at)) > 90 THEN GREATEST(total_amount - COALESCE(paid_amount,0), 0) ELSE 0 END) AS b90_plus
            FROM invoices WHERE status <> 'paid'
        ")->fetch(PDO::FETCH_ASSOC) ?: [];
        $b30 = (float) ($bucketRows['b0_30'] ?? 0);
        $b60 = (float) ($bucketRows['b31_60'] ?? 0);
        $b90 = (float) ($bucketRows['b61_90'] ?? 0);
        $b90p = (float) ($bucketRows['b90_plus'] ?? 0);
        $payloads['OW-03'] = [
            'headline_value' => round($b30 + $b60 + $b90 + $b90p, 2),
            'unit_type' => 'currency',
            'status' => ($b90 + $b90p) > 0 ? 'breach' : 'on_track',
            'subtitle' => 'Receivable aging buckets across open invoices',
            'drill_url' => '/reports?code=RPT_COMM_PAY_AGING',
            'buckets' => [
                ['label' => '0-30d', 'amount' => round($b30, 2), 'tone' => 'emerald', 'drill_url' => '/reports?code=RPT_COMM_PAY_AGING'],
                ['label' => '31-60d', 'amount' => round($b60, 2), 'tone' => 'amber', 'drill_url' => '/reports?code=RPT_COMM_PAY_AGING'],
                ['label' => '61-90d', 'amount' => round($b90, 2), 'tone' => 'orange', 'drill_url' => '/reports?code=RPT_COMM_PAY_AGING'],
                ['label' => '90d+', 'amount' => round($b90p, 2), 'tone' => 'rose', 'drill_url' => '/reports?code=RPT_COMM_PAY_AGING'],
            ],
        ];

        // OW-04: Money at Risk Exposure
        $mar = $metrics['MONEY_AT_RISK'] ?? ['value' => 0, 'status' => 'on_track', 'meta' => []];
        $payloads['OW-04'] = [
            'headline_value' => $mar['value'] ?? 0,
            'unit_type' => 'currency',
            'status' => $mar['status'] ?? 'on_track',
            'subtitle' => 'Unbilled dispatches + Overdue >60d + Disputed claims & buybacks',
            'drill_url' => '/reports?code=RPT_COMM_MONEY_AT_RISK',
            'items' => [
                ['title' => 'Unbilled Dispatches', 'value' => (float) ($mar['meta']['unbilled_dispatches'] ?? 0), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_COMM_MONEY_AT_RISK'],
                ['title' => 'Overdue >60d AR', 'value' => (float) ($mar['meta']['overdue_gt_60d'] ?? 0), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_COMM_PAY_AGING'],
                ['title' => 'Transit Claims Open', 'value' => (float) ($mar['meta']['disputed_claims'] ?? 0), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_INV_TRANSIT_CLAIMS'],
                ['title' => 'Pending Buybacks', 'value' => (float) ($mar['meta']['pending_buyback'] ?? 0), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_INV_BUYBACK_PICKUP'],
            ],
        ];

        // OW-05: Approvals Queue (C-Suite)
        $belowMspCnt = (int) $pdo->query("SELECT COUNT(*) FROM sales_quotations WHERE approval_status = 'Pending_VP_Approval'")->fetchColumn();
        $holdOverrideCnt = (int) $pdo->query("SELECT COUNT(*) FROM orders WHERE is_on_hold = 1 OR credit_check_status LIKE 'On_Hold%'")->fetchColumn();
        $pendingExpCnt = (int) $pdo->query("SELECT COUNT(*) FROM warehouse_expenses WHERE status = 'Pending'")->fetchColumn();
        $ss3OpenCnt = (int) $pdo->query("SELECT COUNT(*) FROM approval_requests WHERE status IN ('PENDING','ESCALATED')")->fetchColumn();
        $payloads['OW-05'] = [
            'headline_value' => $belowMspCnt + $holdOverrideCnt + $pendingExpCnt + $ss3OpenCnt,
            'unit_type' => 'number',
            'status' => ($belowMspCnt + $holdOverrideCnt + $ss3OpenCnt) > 0 ? 'breach' : 'on_track',
            'subtitle' => 'Cross-module exceptions awaiting Executive / SS3 sign-off',
            'drill_url' => '/approvals',
            'items' => [
                ['title' => 'SS3 Unified Approval Queue', 'badge' => (string) $ss3OpenCnt, 'value' => $ss3OpenCnt, 'value_format' => 'number', 'drill_url' => '/approvals'],
                ['title' => 'Below-MSP Floor Quotations', 'badge' => (string) $belowMspCnt, 'value' => $belowMspCnt, 'value_format' => 'number', 'drill_url' => '/reports?code=RPT_COMM_BELOW_MSP_QUEUE'],
                ['title' => 'Gate 1.4 Credit / EPC Holds', 'badge' => (string) $holdOverrideCnt, 'value' => $holdOverrideCnt, 'value_format' => 'number', 'drill_url' => '/reports?code=RPT_COMM_HOLD_ORDERS'],
                ['title' => 'Pending Warehouse Expenses', 'badge' => (string) $pendingExpCnt, 'value' => $pendingExpCnt, 'value_format' => 'number', 'drill_url' => '/inventory'],
            ],
        ];

        // OW-06: Integrity & Anomaly Checks
        $rep = $metrics['REPEAT_CALL_30D'] ?? ['value' => 0, 'status' => 'on_track'];
        $freightDispute = (int) $pdo->query("SELECT COUNT(*) FROM freight_ledger WHERE ABS(variance_inr) > 500")->fetchColumn();
        $manualScans = (int) $pdo->query("SELECT COUNT(*) FROM warehouse_dispatches WHERE COALESCE(manual_entry_flag, 0) = 1")->fetchColumn();
        $gpsRelocs = $hasLegacy ? (int) $pdo->query("SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg_location_log")->fetchColumn() : 0;
        $payloads['OW-06'] = [
            'headline_value' => $rep['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $rep['status'] ?? 'on_track',
            'subtitle' => '30d Repeat Call Rate paired with operational exception flags',
            'drill_url' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT',
            'items' => [
                ['title' => 'Freight Variance > ₹500', 'value' => $freightDispute, 'value_format' => 'number', 'drill_url' => '/reports?code=RPT_INV_FREIGHT_AUDIT'],
                ['title' => 'Manual Serial Scan Overrides', 'value' => $manualScans, 'value_format' => 'number', 'drill_url' => '/reports?code=RPT_INV_DISPATCH_POD'],
                ['title' => 'Engineer Base Relocations Logged', 'value' => $gpsRelocs, 'value_format' => 'number', 'drill_url' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT'],
            ],
        ];

        // OW-07: Scrap Recovery Summary
        $scrapAgg = $pdo->query("SELECT COUNT(*) AS cnt, COALESCE(SUM(weight_kg),0) AS kg, COALESCE(SUM(est_recovery_value),0) AS val FROM scrap_ledger")->fetch(PDO::FETCH_ASSOC) ?: [];
        $payloads['OW-07'] = [
            'headline_value' => round((float) ($scrapAgg['val'] ?? 0), 2),
            'unit_type' => 'currency',
            'status' => 'on_track',
            'subtitle' => round((float) ($scrapAgg['kg'] ?? 0), 1) . ' kg weighed across ' . ((int) ($scrapAgg['cnt'] ?? 0)) . ' blind entries',
            'drill_url' => '/reports?code=RPT_INV_SCRAP_RECOVERY',
            'kpis' => [
                ['label' => 'Lead/Scrap Weight', 'value' => round((float) ($scrapAgg['kg'] ?? 0), 1) . ' kg'],
                ['label' => 'Blind Batches', 'value' => (string) ((int) ($scrapAgg['cnt'] ?? 0))],
            ],
        ];

        // OW-08: Prospective Orders & Tenders
        $tenderAgg = $pdo->query("SELECT COUNT(*) AS cnt, COALESCE(SUM(estimated_value),0) AS est FROM tender_register WHERE status NOT IN ('Lost','Cancelled')")->fetch(PDO::FETCH_ASSOC) ?: [];
        $siAgg = $pdo->query("SELECT COUNT(*) AS cnt, COALESCE(SUM(est_total_deal_value),0) AS val FROM si_rfp_clusters WHERE cluster_status <> 'Lost'")->fetch(PDO::FETCH_ASSOC) ?: [];
        $payloads['OW-08'] = [
            'headline_value' => round(((float) ($tenderAgg['est'] ?? 0)) + ((float) ($siAgg['val'] ?? 0)), 2),
            'unit_type' => 'currency',
            'status' => 'on_track',
            'subtitle' => ((int) ($tenderAgg['cnt'] ?? 0)) . ' active tenders · ' . ((int) ($siAgg['cnt'] ?? 0)) . ' SI clusters',
            'drill_url' => '/reports?code=RPT_COMM_TENDERS_BG',
            'items' => [
                ['title' => 'Active Govt/Enterprise Tenders', 'value' => (float) ($tenderAgg['est'] ?? 0), 'value_format' => 'currency', 'badge' => ((int) ($tenderAgg['cnt'] ?? 0)) . ' live', 'drill_url' => '/reports?code=RPT_COMM_TENDERS_BG'],
                ['title' => 'SI Multi-Bid RFP Pipeline', 'value' => (float) ($siAgg['val'] ?? 0), 'value_format' => 'currency', 'badge' => ((int) ($siAgg['cnt'] ?? 0)) . ' clusters', 'drill_url' => '/reports?code=RPT_COMM_SI_CLUSTERS'],
            ],
        ];

        // OW-09: Contract & AMC Margin
        $cm = $metrics['CONTRACT_MARGIN'] ?? ['value' => 0, 'status' => 'on_track', 'meta' => []];
        $payloads['OW-09'] = [
            'headline_value' => $cm['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $cm['status'] ?? 'on_track',
            'subtitle' => 'Target Floor: >= 38.0% | Recurring AMC Revenue: ₹' . number_format((float) ($cm['meta']['amc_revenue'] ?? 0)),
            'drill_url' => '/reports?code=RPT_COMM_CONTRACT_MARGINS',
        ];

        // OW-10: Circular Warehouse Valuation
        $binBreakdown = $pdo->query("
            SELECT b.bin_type, COALESCE(SUM(b.quantity),0) AS qty,
                   ROUND(COALESCE(SUM(b.quantity * COALESCE(pr.cost_price, pr.selling_price, 0)), 0), 2) AS val
            FROM inventory_bin_stock b
            JOIN products pr ON pr.id = b.product_id
            GROUP BY b.bin_type
            ORDER BY val DESC
        ")->fetchAll(PDO::FETCH_ASSOC);
        $totalWhVal = array_sum(array_map(fn($r) => (float) $r['val'], $binBreakdown));
        $payloads['OW-10'] = [
            'headline_value' => round($totalWhVal, 2),
            'unit_type' => 'currency',
            'status' => ($metrics['STOCK_AGEING_DAYS']['status'] ?? 'on_track'),
            'subtitle' => 'Avg Stock Age: ' . ($metrics['STOCK_AGEING_DAYS']['value'] ?? 0) . ' days across circular bins',
            'drill_url' => '/reports?code=RPT_INV_BIN_BALANCES',
            'buckets' => array_map(fn($r) => [
                'label' => $r['bin_type'],
                'amount' => (float) $r['val'],
                'qty' => (int) $r['qty'],
                'tone' => match ($r['bin_type']) {
                    'GOOD_STOCK' => 'emerald',
                    'STANDBY_BUFFER' => 'sky',
                    'NEED_TO_REPAIR' => 'amber',
                    default => 'rose',
                },
                'drill_url' => '/reports?code=RPT_INV_BIN_BALANCES',
            ], $binBreakdown),
        ];

        // OW-11: Solar EPC Budget vs Actual
        $sol = $metrics['SOLAR_BUDGET_VAR'] ?? ['value' => 0, 'status' => 'on_track', 'meta' => []];
        $solarOrders = $pdo->query("
            SELECT order_number, customer_name, grand_total, status,
                   CASE WHEN cfo_epc_approved_at IS NOT NULL THEN 'Signed' ELSE 'Pending CFO' END AS signoff
            FROM orders WHERE is_solar_epc = 1 OR supply_type = 'Solar_EPC' ORDER BY id DESC LIMIT 4
        ")->fetchAll(PDO::FETCH_ASSOC);
        $payloads['OW-11'] = [
            'headline_value' => $sol['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $sol['status'] ?? 'on_track',
            'subtitle' => ((int) ($sol['meta']['solar_orders_count'] ?? 0)) . ' turnkey project(s) · Total Value ₹' . number_format((float) ($sol['meta']['solar_committed_total'] ?? 0)),
            'drill_url' => '/reports?code=RPT_SOLAR_BUDGET_ACTUAL',
            'items' => array_map(fn($r) => [
                'title' => $r['order_number'] . ' · ' . $r['customer_name'],
                'badge' => $r['signoff'],
                'value' => (float) $r['grand_total'],
                'value_format' => 'currency',
                'drill_url' => '/reports?code=RPT_SOLAR_RA_MILESTONES',
            ], $solarOrders),
        ];

        // CO-01: Live Field Work Summary
        $ftf = $metrics['FIRST_TIME_FIX'] ?? ['value' => 0];
        $cpc = $metrics['COST_PER_CALL'] ?? ['value' => 0];
        $payloads['CO-01'] = [
            'headline_value' => $tat['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $tat['status'] ?? 'on_track',
            'subtitle' => 'Daily Field Execution Pulse across Indian branches',
            'drill_url' => '/reports?code=RPT_OPS_CALL_PRODUCTIVITY',
            'kpis' => [
                ['label' => 'Calls Closed / Logged', 'value' => ($tat['meta']['closed_calls'] ?? 0) . ' / ' . ($tat['meta']['total_calls'] ?? 0)],
                ['label' => 'First-Time-Fix', 'value' => ($ftf['value'] ?? 0) . '%'],
                ['label' => 'Cost / Call', 'value' => '₹' . number_format((float) ($cpc['value'] ?? 0))],
            ],
        ];

        // CO-02: Engineer Problem Breakdown (Repeat Call Hotspots)
        $repeatHotspots = $hasLegacy ? $pdo->query("
            SELECT cust_name, COUNT(*) AS calls, MAX(location) AS loc
            FROM avoservice_avoserviservice.eng_mis
            WHERE COALESCE(cust_name, '') <> ''
            GROUP BY cust_name HAVING COUNT(*) > 1
            ORDER BY calls DESC LIMIT 5
        ")->fetchAll(PDO::FETCH_ASSOC) : [];
        $payloads['CO-02'] = [
            'headline_value' => $rep['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $rep['status'] ?? 'on_track',
            'subtitle' => 'Top repeat-visit sites driving return engineer dispatches',
            'drill_url' => '/reports?code=RPT_OPS_REPEAT_30D',
            'items' => array_map(fn($r) => [
                'title' => $r['cust_name'],
                'subtext' => $r['loc'] ?: 'Field Site',
                'badge' => $r['calls'] . ' visits',
                'value' => (int) $r['calls'],
                'value_format' => 'number',
                'drill_url' => '/reports?code=RPT_OPS_REPEAT_30D',
            ], $repeatHotspots),
        ];

        // CO-03: Field GPS Integrity Audit
        $relocSample = $hasLegacy ? $pdo->query("
            SELECT COALESCE(ae.engg_name, CONCAT('Eng #', l.eng_id)) AS eng_name,
                   COALESCE(l.default_loc, '-') AS from_loc,
                   COALESCE(l.new_location, '-') AS to_loc,
                   l.fromdt
            FROM avoservice_avoserviservice.area_engg_location_log l
            LEFT JOIN avoservice_avoserviservice.area_engg ae ON ae.engg_id = l.eng_id
            ORDER BY l.entrydt DESC LIMIT 5
        ")->fetchAll(PDO::FETCH_ASSOC) : [];
        $payloads['CO-03'] = [
            'headline_value' => $gpsRelocs,
            'unit_type' => 'number',
            'status' => 'on_track',
            'subtitle' => 'Field engineer base zone relocations & GPS trace entries',
            'drill_url' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT',
            'items' => array_map(fn($r) => [
                'title' => $r['eng_name'],
                'subtext' => $r['from_loc'] . ' -> ' . $r['to_loc'],
                'badge' => substr((string) ($r['fromdt'] ?? ''), 0, 10),
                'value' => 1,
                'value_format' => 'number',
                'drill_url' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT',
            ], $relocSample),
        ];

        // CO-04: Assets-Outside Van & Rental
        $bootOutsideVal = (float) $pdo->query("
            SELECT COALESCE(SUM(GREATEST(esc.issued_qty - esc.consumed_qty - esc.returned_good_qty - esc.returned_repair_qty, 0) * COALESCE(p.cost_price, 0)), 0)
            FROM engineer_spares_custody esc
            LEFT JOIN products p ON p.id = esc.product_id
            WHERE esc.status IN ('open','partial_return')
        ")->fetchColumn();
        $opexOutsideVal = (float) $pdo->query("
            SELECT COALESCE(SUM(quantity * unit_cost_value), 0) FROM so_asset_allocations
        ")->fetchColumn();
        $payloads['CO-04'] = [
            'headline_value' => round($bootOutsideVal + $opexOutsideVal, 2),
            'unit_type' => 'currency',
            'status' => 'on_track',
            'subtitle' => 'Total spares custody + Rental/Standby hardware outside hubs',
            'drill_url' => '/reports?code=RPT_OPS_ASSETS_OUTSIDE',
            'items' => [
                ['title' => 'Engineer Boot-Stock Spares', 'value' => round($bootOutsideVal, 2), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_OPS_ASSETS_OUTSIDE'],
                ['title' => 'Customer Rental / Standby Opex', 'value' => round($opexOutsideVal, 2), 'value_format' => 'currency', 'drill_url' => '/reports?code=RPT_COMM_OPEX_ALLOCATIONS'],
            ],
        ];

        // CO-05: Call Volume & Capacity Map
        $branchCapacity = $hasLegacy ? $pdo->query("
            SELECT b.name AS branch_name,
                   (SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg ae WHERE ae.branch_id = b.id AND ae.deleted = 0) AS eng_count,
                   (SELECT COUNT(*) FROM avoservice_avoserviservice.eng_mis m WHERE m.branch_id = b.id) AS calls
            FROM avoservice_avoserviservice.avo_branch b
            ORDER BY calls DESC LIMIT 5
        ")->fetchAll(PDO::FETCH_ASSOC) : [];
        $activeEngTotal = $hasLegacy ? (int) $pdo->query("SELECT COUNT(*) FROM avoservice_avoserviservice.area_engg WHERE deleted = 0")->fetchColumn() : 0;
        $payloads['CO-05'] = [
            'headline_value' => $activeEngTotal,
            'unit_type' => 'number',
            'status' => 'on_track',
            'subtitle' => 'Active field service engineers mapped across regional branches',
            'drill_url' => '/reports?code=RPT_OPS_CAPACITY_HEATMAP',
            'items' => array_map(fn($r) => [
                'title' => $r['branch_name'],
                'badge' => $r['eng_count'] . ' engs',
                'value' => (int) $r['calls'],
                'value_format' => 'number',
                'drill_url' => '/reports?code=RPT_OPS_CAPACITY_HEATMAP',
            ], $branchCapacity),
        ];

        // CO-06: Daily Top-15 / Bottom-25 Engineer Rankings
        $topEngs = $hasLegacy ? $pdo->query("
            SELECT ae.engg_name, COUNT(m.id) AS visits
            FROM avoservice_avoserviservice.area_engg ae
            LEFT JOIN avoservice_avoserviservice.eng_mis m ON m.eng_id = ae.engg_id
            WHERE ae.deleted = 0
            GROUP BY ae.engg_id, ae.engg_name
            ORDER BY visits DESC LIMIT 5
        ")->fetchAll(PDO::FETCH_ASSOC) : [];
        $payloads['CO-06'] = [
            'headline_value' => $ftf['value'] ?? 0,
            'unit_type' => 'percent',
            'status' => $ftf['status'] ?? 'on_track',
            'subtitle' => 'Top active engineers by verified field completion volume',
            'drill_url' => '/reports?code=RPT_OPS_ENGG_RANKINGS',
            'items' => array_map(fn($r) => [
                'title' => $r['engg_name'],
                'badge' => $r['visits'] . ' visits',
                'value' => (int) $r['visits'],
                'value_format' => 'number',
                'drill_url' => '/reports?code=RPT_OPS_ENGG_RANKINGS',
            ], $topEngs),
        ];

        return $payloads;
    }
}
