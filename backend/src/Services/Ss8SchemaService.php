<?php

namespace App\Services;

use App\Core\Database;
use PDO;

/**
 * Shared Service 8 (SS8): Idempotent Schema & Seed Manager
 * Ensures metric_catalogue (SS-28), role_dashboard_layouts (SS-29 / OW-01..11 / CO-01..06),
 * report_saved_views (35 parameterized reports over 4 Base Queries, SS-30), and report_dispatch_logs.
 */
class Ss8SchemaService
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

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS metric_catalogue (
                metric_code VARCHAR(64) PRIMARY KEY,
                display_name VARCHAR(128) NOT NULL,
                source_entity VARCHAR(64) NOT NULL,
                formula_sql TEXT NOT NULL,
                temporal_grain VARCHAR(32) NOT NULL,
                unit_type VARCHAR(16) NOT NULL,
                peer_comparator VARCHAR(64) NULL,
                target_threshold DECIMAL(14, 2) NULL,
                alert_breach_direction VARCHAR(8) NULL,
                drill_route VARCHAR(160) NULL,
                description TEXT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS role_dashboard_layouts (
                layout_id VARCHAR(36) PRIMARY KEY,
                role_type VARCHAR(32) NOT NULL,
                panel_code VARCHAR(32) NOT NULL,
                panel_title VARCHAR(128) NOT NULL,
                widget_type VARCHAR(32) NOT NULL,
                bound_metric_code VARCHAR(64) NOT NULL,
                grid_position_json TEXT NOT NULL,
                config_json TEXT NULL,
                refresh_interval_sec INT DEFAULT 300,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS report_saved_views (
                view_id VARCHAR(36) PRIMARY KEY,
                report_code VARCHAR(64) NOT NULL,
                base_query_id VARCHAR(32) NOT NULL,
                user_id VARCHAR(36) NOT NULL,
                view_name VARCHAR(128) NOT NULL,
                description TEXT NULL,
                filter_criteria_json TEXT NOT NULL,
                grouping_columns_json TEXT NOT NULL,
                export_schedule_cron VARCHAR(64) NULL,
                notification_channel VARCHAR(16) DEFAULT 'none',
                recipients_json TEXT NULL,
                is_system_default TINYINT(1) NOT NULL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS report_dispatch_logs (
                id {$pk},
                view_id VARCHAR(36) NULL,
                report_code VARCHAR(64) NOT NULL,
                channel VARCHAR(24) NOT NULL,
                recipient_summary VARCHAR(255) NULL,
                row_count INT NOT NULL DEFAULT 0,
                status VARCHAR(24) NOT NULL DEFAULT 'sent',
                payload_preview TEXT NULL,
                error_message TEXT NULL,
                triggered_by_id INT NULL,
                dispatched_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        self::seedDefaultMetrics($pdo);
        self::seedDefaultCockpitLayouts($pdo);
        self::seedDefault35Reports($pdo);

        self::$ensured = true;
    }

    private static function seedDefaultMetrics(PDO $pdo): void
    {
        $metrics = [
            [
                'COST_PER_CALL',
                'Comprehensive Cost per Call',
                'TICKET, EXPENSE',
                '(SUM(travel_ta) + SUM(spare_cost) + SUM(labor)) / NULLIF(COUNT(closed_calls), 0)',
                'Monthly / Branch',
                'currency',
                'State / Regional Avg',
                650.00,
                'gt',
                '/reports?code=RPT_OPS_ATTENDANCE_EXP',
                'Measures field service unit economics including branch expense claims, spare custody consumption, and service call volume.',
            ],
            [
                'REPEAT_CALL_30D',
                '30-Day Repeat Call Ratio',
                'TICKET',
                '(COUNT(repeat_calls_30d) / NULLIF(COUNT(total_calls), 0)) * 100',
                'Monthly / Tech',
                'percent',
                'Branch & National Avg',
                4.50,
                'gt',
                '/reports?code=RPT_OPS_REPEAT_30D',
                'Percentage of service dispatches reopened on the same serial/asset within 30 days.',
            ],
            [
                'TAT_SLA_PCT',
                'SLA Turnaround Adherence',
                'TICKET',
                '(COUNT(closed_within_sla) / NULLIF(COUNT(total_calls), 0)) * 100',
                'Daily / Branch',
                'percent',
                'State Benchmark',
                92.00,
                'lt',
                '/reports?code=RPT_OPS_CALL_PRODUCTIVITY',
                'Percentage of operational service visits / dispatches completed within target SLA turnaround window.',
            ],
            [
                'FIRST_TIME_FIX',
                'First-Time-Fix (FTF) Rate',
                'TICKET',
                '(COUNT(first_visit_closures) / NULLIF(COUNT(total_calls), 0)) * 100',
                'Monthly / Tech',
                'percent',
                'Skill Peer Group',
                88.00,
                'lt',
                '/reports?code=RPT_OPS_ENGG_RANKINGS',
                'Share of customer calls resolved on the very first field visit without return trips.',
            ],
            [
                'STOCK_AGEING_DAYS',
                'Weighted Circular Inventory Age',
                'STOCK_LEDGER',
                'SUM(qty * DATEDIFF(NOW(), received_at)) / NULLIF(SUM(qty), 0)',
                'Daily / Location',
                'days',
                'Warehouse Network',
                45.00,
                'gt',
                '/reports?code=RPT_INV_STOCK_AGEING',
                'Weighted average days circular & warehouse inventory sits in storage across GOOD/REPAIR/STANDBY bins.',
            ],
            [
                'CONTRACT_MARGIN',
                'AMC & Warranty Margin',
                'CONTRACT, EXPENSE',
                '((SUM(contract_revenue) - SUM(service_cost)) / NULLIF(SUM(contract_revenue), 0)) * 100',
                'Annual / Account',
                'percent',
                'Account Tier Avg',
                38.00,
                'lt',
                '/reports?code=RPT_COMM_CONTRACT_MARGINS',
                'Net gross margin across recurring AMC contracts and extended warranty quotes after service & spares cost.',
            ],
            [
                'MONEY_AT_RISK',
                'Total Commercial Exposure',
                'ORDER, INVOICE',
                'COALESCE(unbilled_dispatches, 0) + COALESCE(overdue_gt_60d, 0) + COALESCE(disputed_scrap, 0)',
                'Real-Time',
                'currency',
                'Historical Trend',
                500000.00,
                'gt',
                '/reports?code=RPT_COMM_MONEY_AT_RISK',
                'Real-time exposure aggregating unbilled dispatches, receivables >60 days overdue, and pending transit/buyback claims.',
            ],
            [
                'SOLAR_BUDGET_VAR',
                'Solar EPC Cost Variance',
                'PROJECT, PO',
                '((SUM(committed_cost) - SUM(sanctioned_budget)) / NULLIF(SUM(sanctioned_budget), 0)) * 100',
                'Real-Time / Site',
                'percent',
                'Milestone Threshold',
                2.00,
                'gt',
                '/reports?code=RPT_SOLAR_BUDGET_ACTUAL',
                'Live variance between sanctioned Solar EPC project budget and committed execution/milestone spend.',
            ],
        ];

        $check = $pdo->prepare("SELECT COUNT(*) FROM metric_catalogue WHERE metric_code = ?");
        $ins = $pdo->prepare("
            INSERT INTO metric_catalogue (
                metric_code, display_name, source_entity, formula_sql, temporal_grain,
                unit_type, peer_comparator, target_threshold, alert_breach_direction,
                drill_route, description
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");

        foreach ($metrics as $m) {
            $check->execute([$m[0]]);
            if ((int) $check->fetchColumn() === 0) {
                $ins->execute($m);
            }
        }
    }

    private static function seedDefaultCockpitLayouts(PDO $pdo): void
    {
        $layouts = [
            // Owner Command Cockpit (11 Panels: OW-01..11)
            ['ow-01', 'Executive', 'OW-01', 'Non-Compliance Panel (>= 7d)', 'alert_feed', 'MONEY_AT_RISK', ['col' => 1, 'row' => 1, 'span' => 4], ['drill' => '/orders?status=on_hold']],
            ['ow-02', 'Executive', 'OW-02', 'Work-Done Summary', 'kpi_summary', 'TAT_SLA_PCT', ['col' => 5, 'row' => 1, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_CALL_PRODUCTIVITY']],
            ['ow-03', 'Executive', 'OW-03', 'Payment Outstanding Aging', 'aging_buckets', 'MONEY_AT_RISK', ['col' => 9, 'row' => 1, 'span' => 4], ['drill' => '/reports?code=RPT_COMM_PAY_AGING']],
            ['ow-04', 'Executive', 'OW-04', 'Money at Risk Exposure', 'risk_breakdown', 'MONEY_AT_RISK', ['col' => 1, 'row' => 2, 'span' => 4], ['drill' => '/reports?code=RPT_COMM_MONEY_AT_RISK']],
            ['ow-05', 'Executive', 'OW-05', 'Approvals Queue (C-Suite)', 'approval_inbox', 'MONEY_AT_RISK', ['col' => 5, 'row' => 2, 'span' => 4], ['drill' => '/sales/quotes']],
            ['ow-06', 'Executive', 'OW-06', 'Integrity & Anomaly Checks', 'integrity_feed', 'REPEAT_CALL_30D', ['col' => 9, 'row' => 2, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT']],
            ['ow-07', 'Executive', 'OW-07', 'Scrap Recovery Summary', 'scrap_panel', 'STOCK_AGEING_DAYS', ['col' => 1, 'row' => 3, 'span' => 4], ['drill' => '/reports?code=RPT_INV_SCRAP_RECOVERY']],
            ['ow-08', 'Executive', 'OW-08', 'Prospective Orders & Tenders', 'pipeline_funnel', 'MONEY_AT_RISK', ['col' => 5, 'row' => 3, 'span' => 4], ['drill' => '/sales/tenders']],
            ['ow-09', 'Executive', 'OW-09', 'Contract & AMC Margin', 'margin_card', 'CONTRACT_MARGIN', ['col' => 9, 'row' => 3, 'span' => 4], ['drill' => '/reports?code=RPT_COMM_CONTRACT_MARGINS']],
            ['ow-10', 'Executive', 'OW-10', 'Circular Warehouse Valuation', 'valuation_card', 'STOCK_AGEING_DAYS', ['col' => 1, 'row' => 4, 'span' => 6], ['drill' => '/reports?code=RPT_INV_BIN_BALANCES']],
            ['ow-11', 'Executive', 'OW-11', 'Solar EPC Budget vs Actual', 'budget_variance', 'SOLAR_BUDGET_VAR', ['col' => 7, 'row' => 4, 'span' => 6], ['drill' => '/reports?code=RPT_SOLAR_BUDGET_ACTUAL']],

            // COO Field Operations Cockpit (6 Panels: CO-01..06)
            ['co-01', 'COO', 'CO-01', 'Live Field Work Summary', 'field_summary', 'TAT_SLA_PCT', ['col' => 1, 'row' => 1, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_CALL_PRODUCTIVITY']],
            ['co-02', 'COO', 'CO-02', 'Engineer Problem Breakdown', 'pareto_list', 'REPEAT_CALL_30D', ['col' => 5, 'row' => 1, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_REPEAT_30D']],
            ['co-03', 'COO', 'CO-03', 'Field GPS Integrity Audit', 'integrity_feed', 'COST_PER_CALL', ['col' => 9, 'row' => 1, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_GPS_DISTANCE_AUDIT']],
            ['co-04', 'COO', 'CO-04', 'Assets-Outside Van & Rental', 'assets_outside', 'STOCK_AGEING_DAYS', ['col' => 1, 'row' => 2, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_ASSETS_OUTSIDE']],
            ['co-05', 'COO', 'CO-05', 'Call Volume & Capacity Map', 'capacity_heatmap', 'COST_PER_CALL', ['col' => 5, 'row' => 2, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_CAPACITY_HEATMAP']],
            ['co-06', 'COO', 'CO-06', 'Daily Top-15 / Bottom-25', 'ranking_list', 'FIRST_TIME_FIX', ['col' => 9, 'row' => 2, 'span' => 4], ['drill' => '/reports?code=RPT_OPS_ENGG_RANKINGS']],
        ];

        $check = $pdo->prepare("SELECT COUNT(*) FROM role_dashboard_layouts WHERE layout_id = ?");
        $ins = $pdo->prepare("
            INSERT INTO role_dashboard_layouts (
                layout_id, role_type, panel_code, panel_title, widget_type,
                bound_metric_code, grid_position_json, config_json, refresh_interval_sec
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 300)
        ");

        foreach ($layouts as $l) {
            $check->execute([$l[0]]);
            if ((int) $check->fetchColumn() === 0) {
                $ins->execute([
                    $l[0],
                    $l[1],
                    $l[2],
                    $l[3],
                    $l[4],
                    $l[5],
                    json_encode($l[6]),
                    json_encode($l[7]),
                ]);
            }
        }
    }

    private static function seedDefault35Reports(PDO $pdo): void
    {
        $reports = [
            // BQ_COMMERCIAL_ORDERS (10)
            ['view-r01', 'RPT_COMM_PAY_AGING', 'BQ_COMMERCIAL_ORDERS', 'Payment Outstanding & Credit Aging', '30, 60, 90, 120+ day receivable aging across customer accounts (OW-03)', ['mode' => 'payment_aging'], ['customer_name', 'status']],
            ['view-r02', 'RPT_COMM_MONEY_AT_RISK', 'BQ_COMMERCIAL_ORDERS', 'Money at Risk Executive Exposure', 'Unbilled dispatches, overdue invoices >60d & disputed claims (OW-04)', ['mode' => 'money_at_risk'], ['risk_category', 'customer_name']],
            ['view-r03', 'RPT_COMM_HOLD_ORDERS', 'BQ_COMMERCIAL_ORDERS', 'Gate 1.4 Credit & EPC Hold Watchlist', 'Blocked Sales Orders awaiting CFO SHA-256 override or EPC release', ['mode' => 'hold_orders'], ['hold_reason', 'credit_check_status']],
            ['view-r04', 'RPT_COMM_CFO_OVERRIDES', 'BQ_COMMERCIAL_ORDERS', 'CFO Credit Override Audit Register', 'Cryptographically signed CFO overrides with reason & exposure snapshot', ['mode' => 'cfo_overrides'], ['cfo_override_by_name']],
            ['view-r05', 'RPT_COMM_OPEX_ALLOCATIONS', 'BQ_COMMERCIAL_ORDERS', 'Zero-Value Opex & Standby Ledger', 'Rental Opex, Standby Buffer & Branch Transfer asset allocations (SO-13)', ['mode' => 'opex_allocations'], ['supply_type', 'customer_name']],
            ['view-r06', 'RPT_COMM_CONTRACT_MARGINS', 'BQ_COMMERCIAL_ORDERS', 'AMC & Contract Margin Analysis', 'Recurring AMC orders and extended warranty quotation margins', ['mode' => 'contract_margins'], ['customer_name']],
            ['view-r07', 'RPT_COMM_PIPELINE_QUOTES', 'BQ_COMMERCIAL_ORDERS', 'Quotation Portfolio & Floor MSP Gate', 'CPQ gross margin performance, auto-approvals & converted Sales Orders', ['mode' => 'pipeline_quotes'], ['sale_type', 'approval_status']],
            ['view-r08', 'RPT_COMM_BELOW_MSP_QUEUE', 'BQ_COMMERCIAL_ORDERS', 'Below-MSP Exception Register', 'Below-MSP floor quotations escalated for L3 VP commercial sign-off', ['mode' => 'below_msp_quotes'], ['salesperson_name']],
            ['view-r09', 'RPT_COMM_TENDERS_BG', 'BQ_COMMERCIAL_ORDERS', 'Government Tenders & Bank Guarantees', 'PSU tenders, L1 bid deltas, EMD & BG expiry calendar (OW-08)', ['mode' => 'tenders_bg'], ['authority_type', 'status']],
            ['view-r10', 'RPT_COMM_SI_CLUSTERS', 'BQ_COMMERCIAL_ORDERS', 'SI Multi-Bid RFP Cluster Hit Rate', 'Multi-integrator RFP clusters tracking AVO quoted price vs winning SI', ['mode' => 'si_clusters'], ['status']],

            // BQ_CIRCULAR_STOCK (11)
            ['view-r11', 'RPT_INV_STOCK_AGEING', 'BQ_CIRCULAR_STOCK', 'Circular Stock Ageing Analysis', 'Age buckets (<30d, 31-60d, 61-90d, >90d) across warehouses', ['mode' => 'stock_ageing'], ['warehouse_name', 'category']],
            ['view-r12', 'RPT_INV_LOW_STOCK', 'BQ_CIRCULAR_STOCK', 'Critical Reorder & Out-of-Stock SKUs', 'SKUs below reorder threshold or out of stock requiring procurement', ['mode' => 'low_stock'], ['category']],
            ['view-r13', 'RPT_INV_BIN_BALANCES', 'BQ_CIRCULAR_STOCK', 'Multi-Warehouse Bin Custody Report', 'GOOD_STOCK, NEED_TO_REPAIR, SCRAP_STOCK & STANDBY_BUFFER balances', ['mode' => 'bin_balances'], ['warehouse_name', 'bin_type']],
            ['view-r14', 'RPT_INV_MOVEMENT_LEDGER', 'BQ_CIRCULAR_STOCK', 'Immutable Stock Movement Audit', 'From-where to-where SKU movement ledger with unit cost valuation impact', ['mode' => 'movement_ledger'], ['movement_type', 'direction']],
            ['view-r15', 'RPT_INV_PRICE_BATCHES', 'BQ_CIRCULAR_STOCK', 'Smart Batch Price Revision Log', 'Historical inward lot cost/selling revisions & weighted average blends', ['mode' => 'price_batches'], ['change_source', 'pricing_strategy']],
            ['view-r16', 'RPT_INV_SCRAP_RECOVERY', 'BQ_CIRCULAR_STOCK', 'Scrap Battery Weight & Salvage Recovery', 'Recovered lead kg, defect reasons & salvage recovery estimates (OW-07)', ['mode' => 'scrap_recovery'], ['material_type', 'warehouse_branch']],
            ['view-r17', 'RPT_INV_BUYBACK_PICKUP', 'BQ_CIRCULAR_STOCK', 'Reverse Logistics Buyback Pickup Queue', 'Pending & completed old UPS/battery buyback scrap credits (SO-08)', ['mode' => 'buyback_pickup'], ['custody_status']],
            ['view-r18', 'RPT_INV_DISPATCH_POD', 'BQ_CIRCULAR_STOCK', 'Warehouse Dispatches & Signed POD Log', 'Net SO aging, carrier LR tracking, dock stage & POD closure compliance', ['mode' => 'dispatch_pod'], ['status', 'courier_name']],
            ['view-r19', 'RPT_INV_FAT_INSPECTIONS', 'BQ_CIRCULAR_STOCK', 'FAT Quality Gate Inspection Register', 'Pre-dispatch Factory Acceptance Test pass/fail history by category', ['mode' => 'fat_inspections'], ['equipment_category', 'result']],
            ['view-r20', 'RPT_INV_FREIGHT_AUDIT', 'BQ_CIRCULAR_STOCK', 'Freight & Rate Card Variance Audit', 'LR courier freight billed vs rate card expected cost & debit notes', ['mode' => 'freight_audit'], ['recon_status', 'courier_name']],
            ['view-r21', 'RPT_INV_TRANSIT_CLAIMS', 'BQ_CIRCULAR_STOCK', 'Transit Damage Claims & CFO Write-Off', 'Damaged-in-transit recovery tracking & CFO write-off audit log', ['mode' => 'transit_claims'], ['status', 'transporter_name']],

            // BQ_FIELD_OPS (9)
            ['view-r22', 'RPT_OPS_CALL_PRODUCTIVITY', 'BQ_FIELD_OPS', 'Call Closure & Daily Engineer Productivity', 'Daily closed vs scheduled field/in-house calls by branch & engineer (RP-02)', ['mode' => 'call_productivity'], ['branch_name', 'type']],
            ['view-r23', 'RPT_OPS_HOLD_SITES', 'BQ_FIELD_OPS', 'Hold Calls & Throttled Customer Sites', 'Sites blocked on credit hold / overdue balance alongside open tickets', ['mode' => 'hold_sites'], ['hold_reason']],
            ['view-r24', 'RPT_OPS_FAILED_VISITS', 'BQ_FIELD_OPS', 'Failed Visits & Aborted Activity Log', 'Site gate refusals, incomplete visits & customer pending remarks', ['mode' => 'failed_visits'], ['branch_name']],
            ['view-r25', 'RPT_OPS_REPEAT_30D', 'BQ_FIELD_OPS', '30-Day Repeat Call Quality Analysis', 'Repeat service calls by customer/location/engineer highlighting defect hotspots', ['mode' => 'repeat_30d'], ['branch_name', 'eng_name']],
            ['view-r26', 'RPT_OPS_GPS_DISTANCE_AUDIT', 'BQ_FIELD_OPS', 'Engineer GPS Location & Travel Audit', 'Field engineer GPS check-ins, location relocations & odometer variance (CO-03)', ['mode' => 'gps_audit'], ['branch_name']],
            ['view-r27', 'RPT_OPS_ASSETS_OUTSIDE', 'BQ_FIELD_OPS', 'Assets-Outside Van & Custody Tracker', 'Engineer boot-stock spares & customer rental/standby units outside hubs (CO-04)', ['mode' => 'assets_outside'], ['source_type', 'holder_name']],
            ['view-r28', 'RPT_OPS_CAPACITY_HEATMAP', 'BQ_FIELD_OPS', 'Territory Capacity vs Call Load Heatmap', 'Active Service Field headcount vs call/visit volume per state & branch (CO-05)', ['mode' => 'capacity_heatmap'], ['state_branch']],
            ['view-r29', 'RPT_OPS_ENGG_RANKINGS', 'BQ_FIELD_OPS', 'Daily Top-15 & Bottom-25 Engineer Rankings', 'Productivity, attendance & response performance rankings across engineers (CO-06)', ['mode' => 'engg_rankings'], ['tier']],
            ['view-r30', 'RPT_OPS_ATTENDANCE_EXP', 'BQ_FIELD_OPS', 'Field Attendance & Branch Expense Audit', 'Engineer attendance status paired with branch & warehouse cost per call', ['mode' => 'attendance_expense'], ['branch_name']],

            // BQ_SOLAR_EPC (5)
            ['view-r31', 'RPT_SOLAR_BUDGET_ACTUAL', 'BQ_SOLAR_EPC', 'Solar EPC Budget vs Actual Variance', 'Turnkey Solar EPC order budgets vs estimated/committed execution costs (OW-11)', ['mode' => 'budget_actual'], ['customer_name']],
            ['view-r32', 'RPT_SOLAR_RA_MILESTONES', 'BQ_SOLAR_EPC', 'Solar Running Account (RA) Milestones', 'Stage-wise percentage billing schedule across Design, Supply, I&C & Handover', ['mode' => 'ra_milestones'], ['order_number']],
            ['view-r33', 'RPT_SOLAR_CFO_SIGNOFF', 'BQ_SOLAR_EPC', 'Solar EPC Pending CFO Sign-Off Queue', 'Solar EPC orders held at Gate 1.4 awaiting CFO milestone & margin clearance', ['mode' => 'cfo_signoff'], ['status']],
            ['view-r34', 'RPT_SOLAR_SITE_COMMISSIONING', 'BQ_SOLAR_EPC', 'Solar Site Delivery & Commissioning Tracker', 'Site-mapped Solar EPC items, dispatches, FAT checks & handover readiness', ['mode' => 'commissioning'], ['target_site_code']],
            ['view-r35', 'RPT_SOLAR_PROJECT_MARGIN', 'BQ_SOLAR_EPC', 'Solar Turnkey Margin & Invoice Realization', 'Billed vs collected amounts across all Solar EPC contracts', ['mode' => 'project_margin'], ['customer_name']],
        ];

        $check = $pdo->prepare("SELECT COUNT(*) FROM report_saved_views WHERE view_id = ?");
        $ins = $pdo->prepare("
            INSERT INTO report_saved_views (
                view_id, report_code, base_query_id, user_id, view_name, description,
                filter_criteria_json, grouping_columns_json, export_schedule_cron,
                notification_channel, is_system_default
            ) VALUES (?, ?, ?, '1', ?, ?, ?, ?, NULL, 'none', 1)
        ");

        foreach ($reports as $r) {
            $check->execute([$r[0]]);
            if ((int) $check->fetchColumn() === 0) {
                $ins->execute([
                    $r[0],
                    $r[1],
                    $r[2],
                    $r[3],
                    $r[4],
                    json_encode($r[5]),
                    json_encode($r[6]),
                ]);
            }
        }
    }
}
