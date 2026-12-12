<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Models\BaseModel;
use PDO;

class DashboardService
{
    public static function getMetrics(bool $forceRefresh = false): array
    {
        $cacheKey = 'dashboard:metrics:v2';
        if (!$forceRefresh) {
            $cached = CacheManager::get($cacheKey);
            if ($cached !== null) {
                return $cached;
            }
        }

        $pdo = BaseModel::getPdo();

        // 1. Revenue, Collections & Order Book KPIs
        $invSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS invoice_count,
                COALESCE(SUM(total_amount), 0) AS total_revenue,
                COALESCE(SUM(paid_amount), 0) AS collected_amount,
                COALESCE(SUM(GREATEST(0, total_amount - COALESCE(paid_amount, 0))), 0) AS outstanding_ar
            FROM invoices
        ");
        $totalRevenue = (float) ($invSummary['total_revenue'] ?? 0);
        $collectedAmount = (float) ($invSummary['collected_amount'] ?? 0);
        $outstandingAr = (float) ($invSummary['outstanding_ar'] ?? 0);
        $collectionRatePct = $totalRevenue > 0 ? round(($collectedAmount / $totalRevenue) * 100, 1) : 0.0;

        $orderSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS total_orders,
                COALESCE(SUM(grand_total), 0) AS order_book_value,
                SUM(CASE WHEN status = 'pending_approval' THEN 1 ELSE 0 END) AS pending_approvals
            FROM orders
        ");
        $totalOrders = (int) ($orderSummary['total_orders'] ?? 0);
        $orderBookValue = (float) ($orderSummary['order_book_value'] ?? 0);
        $pendingApprovals = (int) ($orderSummary['pending_approvals'] ?? 0);

        $ss3Summary = self::safeRow($pdo, "
            SELECT
                SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS ss3_pending,
                SUM(CASE WHEN status = 'PENDING' AND (is_overdue = 1 OR is_red_breach_7d = 1) THEN 1 ELSE 0 END) AS ss3_overdue
            FROM approval_requests
        ");

        $lowStockCount = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM products WHERE stock_quantity <= reorder_level")['count'] ?? 0);
        $activeCustomers = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM customers")['count'] ?? 0);

        $sitesSummary = self::safeRow($pdo, "
            SELECT
                SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_sites,
                COUNT(*) AS total_sites
            FROM customer_sites
        ");
        $totalAssets = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM site_assets")['count'] ?? 0);

        $tempSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS open_temp_sites,
                COALESCE(SUM(estimated_cost_to_serve_inr), 0) AS temp_exposure_inr
            FROM temp_sites
            WHERE UPPER(COALESCE(status, 'OPEN')) NOT IN ('CLOSED', 'CONVERTED')
        ");

        $dispatchSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS total_dispatches,
                SUM(CASE WHEN status = 'Delayed_Alert' THEN 1 ELSE 0 END) AS delayed_dispatches
            FROM warehouse_dispatches
        ");

        $freightSummary = self::safeRow($pdo, "
            SELECT
                COALESCE(SUM(billed_amount_inr), 0) AS freight_billed_inr,
                COALESCE(SUM(variance_inr), 0) AS freight_variance_inr
            FROM freight_ledger
        ");

        $leadsSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS leads_count,
                COALESCE(SUM(estimated_value), 0) AS pipeline_value
            FROM sales_leads
        ");

        $quotesSummary = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS quotes_count,
                COALESCE(SUM(final_quote_amount), 0) AS quotes_total_val,
                SUM(CASE WHEN is_below_msp = 1 THEN 1 ELSE 0 END) AS below_msp_quotes
            FROM sales_quotations
        ");

        $invValuation = self::safeRow($pdo, "
            SELECT
                COUNT(*) AS total_skus,
                COALESCE(SUM(stock_quantity * cost_price), 0) AS inventory_total_value
            FROM products
        ");
        $binTotalUnits = (int) (self::safeRow($pdo, "SELECT COALESCE(SUM(quantity), 0) AS units FROM inventory_bin_stock")['units'] ?? 0);

        // 2. Daily & Monthly Revenue/Order Time Series
        $dailyPulse = self::safeAll($pdo, "
            SELECT
                d.dt AS date,
                DATE_FORMAT(d.dt, '%d %b') AS label,
                COALESCE(o.orders_count, 0) AS orders_count,
                COALESCE(o.order_value, 0) AS order_value,
                COALESCE(i.invoiced_value, 0) AS invoiced_value,
                COALESCE(i.collected_value, 0) AS collected_value
            FROM (
                SELECT DATE(created_at) AS dt FROM orders
                UNION
                SELECT DATE(issued_at) AS dt FROM invoices WHERE issued_at IS NOT NULL
            ) d
            LEFT JOIN (
                SELECT DATE(created_at) AS dt, COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS order_value
                FROM orders
                GROUP BY DATE(created_at)
            ) o ON o.dt = d.dt
            LEFT JOIN (
                SELECT DATE(issued_at) AS dt, COALESCE(SUM(total_amount), 0) AS invoiced_value, COALESCE(SUM(paid_amount), 0) AS collected_value
                FROM invoices
                WHERE issued_at IS NOT NULL
                GROUP BY DATE(issued_at)
            ) i ON i.dt = d.dt
            WHERE d.dt IS NOT NULL
            ORDER BY d.dt DESC
            LIMIT 14
        ");
        $dailyPulse = array_reverse($dailyPulse);

        $monthlyTrend = self::safeAll($pdo, "
            SELECT
                m.ym AS month,
                DATE_FORMAT(STR_TO_DATE(CONCAT(m.ym, '-01'), '%Y-%m-%d'), '%b %y') AS label,
                COALESCE(o.orders_count, 0) AS orders_count,
                COALESCE(o.order_value, 0) AS order_value,
                COALESCE(i.invoiced_value, 0) AS invoiced_value,
                COALESCE(i.collected_value, 0) AS collected_value
            FROM (
                SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym FROM orders
                UNION
                SELECT DATE_FORMAT(issued_at, '%Y-%m') AS ym FROM invoices WHERE issued_at IS NOT NULL
            ) m
            LEFT JOIN (
                SELECT DATE_FORMAT(created_at, '%Y-%m') AS ym, COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS order_value
                FROM orders
                GROUP BY DATE_FORMAT(created_at, '%Y-%m')
            ) o ON o.ym = m.ym
            LEFT JOIN (
                SELECT DATE_FORMAT(issued_at, '%Y-%m') AS ym, COALESCE(SUM(total_amount), 0) AS invoiced_value, COALESCE(SUM(paid_amount), 0) AS collected_value
                FROM invoices
                WHERE issued_at IS NOT NULL
                GROUP BY DATE_FORMAT(issued_at, '%Y-%m')
            ) i ON i.ym = m.ym
            WHERE m.ym IS NOT NULL
            ORDER BY m.ym ASC
            LIMIT 12
        ");

        // 3. Commercial Funnel
        $paidInvCount = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM invoices WHERE COALESCE(paid_amount, 0) > 0")['count'] ?? 0);
        $commercialFunnel = [
            ['stage' => 'Sales Leads', 'count' => (int) ($leadsSummary['leads_count'] ?? 0), 'value' => (float) ($leadsSummary['pipeline_value'] ?? 0)],
            ['stage' => 'Quotations', 'count' => (int) ($quotesSummary['quotes_count'] ?? 0), 'value' => (float) ($quotesSummary['quotes_total_val'] ?? 0)],
            ['stage' => 'Sales Orders', 'count' => $totalOrders, 'value' => $orderBookValue],
            ['stage' => 'Invoiced', 'count' => (int) ($invSummary['invoice_count'] ?? 0), 'value' => $totalRevenue],
            ['stage' => 'Collected', 'count' => $paidInvCount, 'value' => $collectedAmount],
        ];

        // 4. Order Status & Supply Type Mix
        $statusDistribution = self::safeAll($pdo, "
            SELECT
                status,
                COUNT(*) AS count,
                COALESCE(SUM(grand_total), 0) AS value
            FROM orders
            GROUP BY status
            ORDER BY count DESC
        ");

        $supplyTypeMix = self::safeAll($pdo, "
            SELECT
                COALESCE(NULLIF(supply_type, ''), 'New_Equipment') AS supply_type,
                COUNT(*) AS count,
                COALESCE(SUM(grand_total), 0) AS value
            FROM orders
            GROUP BY COALESCE(NULLIF(supply_type, ''), 'New_Equipment')
            ORDER BY value DESC, count DESC
        ");

        // 5. Category Breakdown (Top 10 balanced by valuation & SKU depth)
        $categoryBreakdown = self::safeAll($pdo, "
            SELECT
                COALESCE(NULLIF(category, ''), 'Uncategorized') AS category,
                COUNT(*) AS item_count,
                COALESCE(SUM(stock_quantity), 0) AS total_stock,
                COALESCE(SUM(stock_quantity * cost_price), 0) AS inventory_value,
                ROUND(AVG(CASE WHEN selling_price > 0 THEN ((selling_price - cost_price) / selling_price) * 100 ELSE 0 END), 1) AS avg_margin_pct
            FROM products
            GROUP BY COALESCE(NULLIF(category, ''), 'Uncategorized')
            ORDER BY inventory_value DESC, item_count DESC
            LIMIT 10
        ");

        // 6. Warehouse Bin Stock Health, Dispatch SLA & Site Coverage Split
        $inventoryBinHealth = self::safeAll($pdo, "
            SELECT
                bin_type,
                COUNT(*) AS rows_count,
                COALESCE(SUM(quantity), 0) AS units,
                COALESCE(SUM(reserved_quantity), 0) AS reserved_units
            FROM inventory_bin_stock
            GROUP BY bin_type
            ORDER BY units DESC
        ");

        $dispatchSlaBreakdown = self::safeAll($pdo, "
            SELECT
                status,
                COUNT(*) AS count
            FROM warehouse_dispatches
            GROUP BY status
            ORDER BY count DESC
        ");

        $siteCoverageSplit = self::safeAll($pdo, "
            SELECT
                coverage_status,
                COUNT(*) AS count
            FROM site_assets
            GROUP BY coverage_status
            ORDER BY count DESC
        ");

        // 7. Top Customer Accounts (Order Book vs Invoiced & Collected)
        $topCustomers = self::safeAll($pdo, "
            SELECT
                c.id AS customer_id,
                COALESCE(NULLIF(c.company, ''), c.name) AS customer_name,
                COALESCE(o.orders_count, 0) AS orders_count,
                COALESCE(o.order_value, 0) AS order_value,
                COALESCE(i.invoiced_value, 0) AS invoiced_value,
                COALESCE(i.paid_value, 0) AS paid_value,
                COALESCE(GREATEST(0, COALESCE(i.invoiced_value, 0) - COALESCE(i.paid_value, 0)), 0) AS outstanding_value
            FROM customers c
            LEFT JOIN (
                SELECT customer_id, COUNT(*) AS orders_count, COALESCE(SUM(grand_total), 0) AS order_value
                FROM orders
                GROUP BY customer_id
            ) o ON o.customer_id = c.id
            LEFT JOIN (
                SELECT customer_id, COALESCE(SUM(total_amount), 0) AS invoiced_value, COALESCE(SUM(paid_amount), 0) AS paid_value
                FROM invoices
                GROUP BY customer_id
            ) i ON i.customer_id = c.id
            WHERE COALESCE(o.orders_count, 0) > 0 OR COALESCE(i.invoiced_value, 0) > 0
            ORDER BY COALESCE(o.order_value, 0) DESC, COALESCE(i.invoiced_value, 0) DESC
            LIMIT 6
        ");

        // 8. Recent Invoices, Recent Orders & Capped Critical Low Stock (Top 8 so table stays scannable)
        $recentInvoices = self::safeAll($pdo, "
            SELECT id, invoice_number, order_id, customer_id, customer_name, total_amount, paid_amount, status, issued_at
            FROM invoices
            ORDER BY id DESC
            LIMIT 6
        ");

        $recentOrders = self::safeAll($pdo, "
            SELECT id, order_number, customer_id, customer_name, supply_type, grand_total, status, created_at
            FROM orders
            ORDER BY id DESC
            LIMIT 6
        ");

        $lowStockItems = self::safeAll($pdo, "
            SELECT id, sku, name, category, stock_quantity, reorder_level, unit, cost_price
            FROM products
            WHERE stock_quantity <= reorder_level
            ORDER BY (reorder_level - stock_quantity) DESC, stock_quantity ASC, id ASC
            LIMIT 8
        ");

        // 9. Governance & Telemetry Snapshot
        $auditEvents7d = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM audit_logs WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)")['count'] ?? 0);
        $apiCalls24h = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM api_access_logs WHERE created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)")['count'] ?? 0);
        $downloads7d = (int) (self::safeRow($pdo, "SELECT COUNT(*) AS count FROM download_audit_logs WHERE created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)")['count'] ?? 0);

        $data = [
            'kpis' => [
                'total_revenue' => $totalRevenue,
                'collected_amount' => $collectedAmount,
                'outstanding_ar' => $outstandingAr,
                'collection_rate_pct' => $collectionRatePct,
                'order_book_value' => $orderBookValue,
                'total_orders' => $totalOrders,
                'pending_approvals' => $pendingApprovals,
                'ss3_pending_approvals' => (int) ($ss3Summary['ss3_pending'] ?? 0),
                'ss3_overdue' => (int) ($ss3Summary['ss3_overdue'] ?? 0),
                'low_stock_count' => $lowStockCount,
                'total_skus' => (int) ($invValuation['total_skus'] ?? 0),
                'inventory_total_value' => (float) ($invValuation['inventory_total_value'] ?? 0),
                'inventory_bin_units' => $binTotalUnits,
                'active_customers' => $activeCustomers,
                'active_sites' => (int) ($sitesSummary['active_sites'] ?? 0),
                'total_assets' => $totalAssets,
                'open_temp_sites' => (int) ($tempSummary['open_temp_sites'] ?? 0),
                'temp_exposure_inr' => (float) ($tempSummary['temp_exposure_inr'] ?? 0),
                'total_dispatches' => (int) ($dispatchSummary['total_dispatches'] ?? 0),
                'delayed_dispatches' => (int) ($dispatchSummary['delayed_dispatches'] ?? 0),
                'freight_billed_inr' => (float) ($freightSummary['freight_billed_inr'] ?? 0),
                'freight_variance_inr' => (float) ($freightSummary['freight_variance_inr'] ?? 0),
                'pipeline_value' => (float) ($leadsSummary['pipeline_value'] ?? 0),
                'leads_count' => (int) ($leadsSummary['leads_count'] ?? 0),
                'quotes_total_val' => (float) ($quotesSummary['quotes_total_val'] ?? 0),
                'below_msp_quotes' => (int) ($quotesSummary['below_msp_quotes'] ?? 0),
            ],
            'daily_pulse' => array_map(static fn($r) => [
                'date' => $r['date'],
                'label' => $r['label'],
                'orders_count' => (int) $r['orders_count'],
                'order_value' => (float) $r['order_value'],
                'invoiced_value' => (float) $r['invoiced_value'],
                'collected_value' => (float) $r['collected_value'],
            ], $dailyPulse),
            'monthly_trend' => array_map(static fn($r) => [
                'month' => $r['month'],
                'label' => $r['label'],
                'orders_count' => (int) $r['orders_count'],
                'order_value' => (float) $r['order_value'],
                'invoiced_value' => (float) $r['invoiced_value'],
                'collected_value' => (float) $r['collected_value'],
            ], $monthlyTrend),
            'commercial_funnel' => $commercialFunnel,
            'status_distribution' => array_map(static fn($r) => [
                'status' => $r['status'],
                'count' => (int) $r['count'],
                'value' => (float) $r['value'],
            ], $statusDistribution),
            'supply_type_mix' => array_map(static fn($r) => [
                'supply_type' => $r['supply_type'],
                'count' => (int) $r['count'],
                'value' => (float) $r['value'],
            ], $supplyTypeMix),
            'category_breakdown' => array_map(static fn($r) => [
                'category' => $r['category'],
                'item_count' => (int) $r['item_count'],
                'total_stock' => (int) $r['total_stock'],
                'inventory_value' => (float) $r['inventory_value'],
                'avg_margin_pct' => (float) $r['avg_margin_pct'],
            ], $categoryBreakdown),
            'inventory_bin_health' => array_map(static fn($r) => [
                'bin_type' => $r['bin_type'],
                'rows_count' => (int) $r['rows_count'],
                'units' => (int) $r['units'],
                'reserved_units' => (int) $r['reserved_units'],
            ], $inventoryBinHealth),
            'dispatch_sla_breakdown' => array_map(static fn($r) => [
                'status' => $r['status'],
                'count' => (int) $r['count'],
            ], $dispatchSlaBreakdown),
            'site_coverage_split' => array_map(static fn($r) => [
                'coverage_status' => $r['coverage_status'],
                'count' => (int) $r['count'],
            ], $siteCoverageSplit),
            'top_customers' => array_map(static fn($r) => [
                'customer_id' => (int) $r['customer_id'],
                'customer_name' => $r['customer_name'],
                'orders_count' => (int) $r['orders_count'],
                'order_value' => (float) $r['order_value'],
                'invoiced_value' => (float) $r['invoiced_value'],
                'paid_value' => (float) $r['paid_value'],
                'outstanding_value' => (float) $r['outstanding_value'],
            ], $topCustomers),
            'telemetry_snapshot' => [
                'audit_events_7d' => $auditEvents7d,
                'api_calls_24h' => $apiCalls24h,
                'downloads_7d' => $downloads7d,
            ],
            'recent_invoices' => $recentInvoices,
            'recent_orders' => $recentOrders,
            'low_stock_items' => $lowStockItems,
            'generated_at' => date('c'),
        ];

        CacheManager::set($cacheKey, $data, 60);
        return $data;
    }

    private static function safeRow(PDO $pdo, string $sql): array
    {
        try {
            $stmt = $pdo->query($sql);
            $row = $stmt ? $stmt->fetch(PDO::FETCH_ASSOC) : false;
            return is_array($row) ? $row : [];
        } catch (\Throwable) {
            return [];
        }
    }

    private static function safeAll(PDO $pdo, string $sql): array
    {
        try {
            $stmt = $pdo->query($sql);
            $rows = $stmt ? $stmt->fetchAll(PDO::FETCH_ASSOC) : [];
            return is_array($rows) ? $rows : [];
        } catch (\Throwable) {
            return [];
        }
    }
}
