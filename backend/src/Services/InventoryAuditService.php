<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Core\Database;
use App\Models\AuditLog;
use InvalidArgumentException;
use PDO;
use RuntimeException;

/**
 * Inventory Audit Engine: Immutable double-entry movement ledger,
 * per-SKU traceability (where from, where gone, why, who), and
 * Catalog vs Warehouse GOOD_STOCK bin reconciliation.
 */
class InventoryAuditService
{
    public const VALID_DIRECTIONS = ['IN', 'OUT', 'TRANSFER'];

    public static function recordMovement(PDO $pdo, array $entry): array
    {
        $productId = (int)($entry['product_id'] ?? 0);
        if ($productId <= 0) {
            throw new InvalidArgumentException('Valid product_id is required to record stock movement.');
        }

        $backfillKey = isset($entry['backfill_key']) && $entry['backfill_key'] !== ''
            ? (string)$entry['backfill_key']
            : null;
        if ($backfillKey !== null) {
            $dupStmt = $pdo->prepare("SELECT * FROM inventory_stock_movements WHERE backfill_key = ? LIMIT 1");
            $dupStmt->execute([$backfillKey]);
            $existing = $dupStmt->fetch(PDO::FETCH_ASSOC);
            if ($existing) {
                return $existing;
            }
        }

        $pStmt = $pdo->prepare("SELECT id, sku, name, cost_price FROM products WHERE id = ? LIMIT 1");
        $pStmt->execute([$productId]);
        $product = $pStmt->fetch(PDO::FETCH_ASSOC);

        $sku = (string)($entry['product_sku'] ?? ($product['sku'] ?? "SKU-{$productId}"));
        $name = (string)($entry['product_name'] ?? ($product['name'] ?? "Product #{$productId}"));
        $unitCost = isset($entry['unit_cost_snapshot'])
            ? (float)$entry['unit_cost_snapshot']
            : (float)($product['cost_price'] ?? 0);

        $warehouseId = !empty($entry['warehouse_id']) ? (int)$entry['warehouse_id'] : null;
        $warehouseName = isset($entry['warehouse_name']) && $entry['warehouse_name'] !== ''
            ? (string)$entry['warehouse_name']
            : null;
        if ($warehouseId !== null && $warehouseName === null) {
            $wStmt = $pdo->prepare("SELECT name FROM warehouses WHERE id = ? LIMIT 1");
            $wStmt->execute([$warehouseId]);
            $warehouseName = (string)($wStmt->fetchColumn() ?: "Warehouse #{$warehouseId}");
        }

        $direction = strtoupper(trim((string)($entry['direction'] ?? 'OUT')));
        if (!in_array($direction, self::VALID_DIRECTIONS, true)) {
            $direction = 'OUT';
        }

        $delta = (int)($entry['quantity_delta'] ?? 0);
        $movedQty = isset($entry['moved_qty'])
            ? max(0, (int)$entry['moved_qty'])
            : abs($delta);

        $stockBefore = (int)($entry['stock_before'] ?? 0);
        $stockAfter = (int)($entry['stock_after'] ?? ($stockBefore + $delta));
        $binBefore = array_key_exists('bin_before', $entry) && $entry['bin_before'] !== null
            ? (int)$entry['bin_before']
            : null;
        $binAfter = array_key_exists('bin_after', $entry) && $entry['bin_after'] !== null
            ? (int)$entry['bin_after']
            : null;

        $valueBasisQty = $movedQty > 0 ? $movedQty : abs($delta);
        $totalValueImpact = round($valueBasisQty * $unitCost, 2);

        $movementNo = self::nextMovementNumber($pdo);
        $createdAt = !empty($entry['created_at']) ? (string)$entry['created_at'] : date('Y-m-d H:i:s');

        $stmt = $pdo->prepare("
            INSERT INTO inventory_stock_movements (
                movement_number, product_id, product_sku, product_name,
                warehouse_id, warehouse_name, movement_type, direction,
                moved_qty, quantity_delta, stock_before, stock_after,
                bin_before, bin_after, source_location, destination_location,
                source_bin, destination_bin, reference_type, reference_id,
                reason, unit_cost_snapshot, total_value_impact,
                performed_by_id, performed_by_name, performed_by_role,
                ip_address, backfill_key, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $movementNo,
            $productId,
            $sku,
            $name,
            $warehouseId,
            $warehouseName,
            strtoupper(trim((string)($entry['movement_type'] ?? 'MANUAL_ADJUSTMENT'))),
            $direction,
            $movedQty,
            $delta,
            $stockBefore,
            $stockAfter,
            $binBefore,
            $binAfter,
            trim((string)($entry['source_location'] ?? 'Warehouse Pool')),
            trim((string)($entry['destination_location'] ?? 'Adjustment Ledger')),
            isset($entry['source_bin']) ? (string)$entry['source_bin'] : null,
            isset($entry['destination_bin']) ? (string)$entry['destination_bin'] : null,
            isset($entry['reference_type']) ? (string)$entry['reference_type'] : null,
            isset($entry['reference_id']) ? (string)$entry['reference_id'] : null,
            trim((string)($entry['reason'] ?? 'Inventory stock update')) ?: 'Inventory stock update',
            $unitCost,
            $totalValueImpact,
            !empty($entry['performed_by_id']) ? (int)$entry['performed_by_id'] : null,
            trim((string)($entry['performed_by_name'] ?? 'System')) ?: 'System',
            trim((string)($entry['performed_by_role'] ?? 'system')) ?: 'system',
            trim((string)($entry['ip_address'] ?? '127.0.0.1')) ?: '127.0.0.1',
            $backfillKey,
            $createdAt,
        ]);

        $id = (int)$pdo->lastInsertId();
        $res = $pdo->prepare("SELECT * FROM inventory_stock_movements WHERE id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public static function getLedger(array $filters, array $user = []): array
    {
        $pdo = Database::getConnection();
        self::backfillIfEmpty($pdo);

        $page = max(1, (int)($filters['page'] ?? 1));
        $limit = max(1, min(200, (int)($filters['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $where = '1=1';
        $params = [];

        self::applyMovementScope($pdo, $where, $params, $user, 'm');

        if (!empty($filters['product_id'])) {
            $where .= ' AND m.product_id = ?';
            $params[] = (int)$filters['product_id'];
        }
        if (!empty($filters['warehouse_id']) && $filters['warehouse_id'] !== 'ALL') {
            if ($filters['warehouse_id'] === 'CATALOG_ONLY') {
                $where .= ' AND m.warehouse_id IS NULL';
            } else {
                $where .= ' AND m.warehouse_id = ?';
                $params[] = (int)$filters['warehouse_id'];
            }
        }
        if (!empty($filters['movement_type']) && $filters['movement_type'] !== 'ALL') {
            $where .= ' AND m.movement_type = ?';
            $params[] = strtoupper(trim((string)$filters['movement_type']));
        }
        if (!empty($filters['direction']) && $filters['direction'] !== 'ALL') {
            $where .= ' AND m.direction = ?';
            $params[] = strtoupper(trim((string)$filters['direction']));
        }
        if (!empty($filters['date_from'])) {
            $where .= ' AND m.created_at >= ?';
            $params[] = trim((string)$filters['date_from']) . ' 00:00:00';
        }
        if (!empty($filters['date_to'])) {
            $where .= ' AND m.created_at <= ?';
            $params[] = trim((string)$filters['date_to']) . ' 23:59:59';
        }
        if (!empty($filters['search'])) {
            $term = '%' . trim((string)$filters['search']) . '%';
            $where .= ' AND (m.movement_number LIKE ? OR m.product_sku LIKE ? OR m.product_name LIKE ? OR m.source_location LIKE ? OR m.destination_location LIKE ? OR m.reference_id LIKE ? OR m.reason LIKE ? OR m.performed_by_name LIKE ?)';
            array_push($params, $term, $term, $term, $term, $term, $term, $term, $term);
        }

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM inventory_stock_movements m WHERE {$where}");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();

        $summaryStmt = $pdo->prepare("
            SELECT
                COUNT(*) AS total_movements,
                COALESCE(SUM(CASE WHEN m.direction = 'IN' THEN m.moved_qty ELSE 0 END), 0) AS total_in_qty,
                COALESCE(SUM(CASE WHEN m.direction = 'IN' THEN m.total_value_impact ELSE 0 END), 0) AS total_in_value,
                COALESCE(SUM(CASE WHEN m.direction = 'OUT' THEN m.moved_qty ELSE 0 END), 0) AS total_out_qty,
                COALESCE(SUM(CASE WHEN m.direction = 'OUT' THEN m.total_value_impact ELSE 0 END), 0) AS total_out_value,
                COALESCE(SUM(CASE WHEN m.direction = 'TRANSFER' THEN 1 ELSE 0 END), 0) AS transfer_count
            FROM inventory_stock_movements m
            WHERE {$where}
        ");
        $summaryStmt->execute($params);
        $summary = $summaryStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $sql = "
            SELECT m.*
            FROM inventory_stock_movements m
            WHERE {$where}
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ";
        $rowsStmt = $pdo->prepare($sql);
        $rowsStmt->execute($params);
        $rows = $rowsStmt->fetchAll(PDO::FETCH_ASSOC);

        $recon = self::getReconciliationReport($user);
        $mismatchCount = count(array_filter($recon, fn($r) => !(bool)$r['is_reconciled']));

        return [
            'data' => $rows,
            'summary' => [
                'total_movements' => (int)($summary['total_movements'] ?? 0),
                'total_in_qty' => (int)($summary['total_in_qty'] ?? 0),
                'total_in_value' => round((float)($summary['total_in_value'] ?? 0), 2),
                'total_out_qty' => (int)($summary['total_out_qty'] ?? 0),
                'total_out_value' => round((float)($summary['total_out_value'] ?? 0), 2),
                'transfer_count' => (int)($summary['transfer_count'] ?? 0),
                'reconciliation_mismatches' => $mismatchCount,
            ],
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => max(1, (int)ceil($total / $limit)),
            ],
        ];
    }

    public static function getProductTimeline(int $productId, array $user = []): array
    {
        $pdo = Database::getConnection();
        self::backfillIfEmpty($pdo);

        $pStmt = $pdo->prepare("SELECT * FROM products WHERE id = ? LIMIT 1");
        $pStmt->execute([$productId]);
        $product = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$product) {
            throw new RuntimeException("Product #{$productId} not found", 404);
        }

        // Warehouse bin breakdown (respecting regional scope when applicable)
        $binWhere = 'b.product_id = ?';
        $binParams = [$productId];
        $allowedWh = self::getAllowedWarehouseIds($pdo, $user);
        if ($allowedWh !== null) {
            if (empty($allowedWh)) {
                $binWhere .= ' AND 1=0';
            } else {
                $ph = implode(',', array_fill(0, count($allowedWh), '?'));
                $binWhere .= " AND b.warehouse_id IN ({$ph})";
                $binParams = array_merge($binParams, $allowedWh);
            }
        }

        $bStmt = $pdo->prepare("
            SELECT b.*, w.code AS warehouse_code, w.name AS warehouse_name
            FROM inventory_bin_stock b
            JOIN warehouses w ON b.warehouse_id = w.id
            WHERE {$binWhere}
            ORDER BY w.name ASC, b.bin_type ASC
        ");
        $bStmt->execute($binParams);
        $bins = $bStmt->fetchAll(PDO::FETCH_ASSOC);

        // Authoritative global GOOD_STOCK sum for reconciliation against products.stock_quantity
        $gStmt = $pdo->prepare("SELECT COALESCE(SUM(quantity), 0) FROM inventory_bin_stock WHERE product_id = ? AND bin_type = 'GOOD_STOCK'");
        $gStmt->execute([$productId]);
        $globalGoodTotal = (int)$gStmt->fetchColumn();

        $mWhere = 'm.product_id = ?';
        $mParams = [$productId];
        self::applyMovementScope($pdo, $mWhere, $mParams, $user, 'm');

        $mStmt = $pdo->prepare("
            SELECT m.*
            FROM inventory_stock_movements m
            WHERE {$mWhere}
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT 100
        ");
        $mStmt->execute($mParams);
        $movements = $mStmt->fetchAll(PDO::FETCH_ASSOC);

        $catalogStock = (int)$product['stock_quantity'];
        $variance = $catalogStock - $globalGoodTotal;

        return [
            'product' => $product,
            'reconciliation' => [
                'catalog_stock' => $catalogStock,
                'bin_good_stock_total' => $globalGoodTotal,
                'variance' => $variance,
                'is_reconciled' => $variance === 0,
            ],
            'bins' => $bins,
            'movements' => $movements,
        ];
    }

    public static function getReconciliationReport(array $user = []): array
    {
        $pdo = Database::getConnection();

        $sql = "
            SELECT
                p.id AS product_id,
                p.sku,
                p.name AS product_name,
                p.category,
                p.unit,
                p.cost_price,
                p.stock_quantity AS catalog_stock,
                COALESCE(SUM(CASE WHEN b.bin_type = 'GOOD_STOCK' THEN b.quantity ELSE 0 END), 0) AS bin_good_stock,
                COALESCE(SUM(CASE WHEN b.bin_type = 'NEED_TO_REPAIR' THEN b.quantity ELSE 0 END), 0) AS bin_repair_stock,
                COALESCE(SUM(CASE WHEN b.bin_type = 'STANDBY_BUFFER' THEN b.quantity ELSE 0 END), 0) AS bin_buffer_stock,
                COALESCE(SUM(CASE WHEN b.bin_type = 'SCRAP_STOCK' THEN b.quantity ELSE 0 END), 0) AS bin_scrap_stock,
                (SELECT COUNT(*) FROM inventory_stock_movements m WHERE m.product_id = p.id) AS movement_count,
                (SELECT MAX(m.created_at) FROM inventory_stock_movements m WHERE m.product_id = p.id) AS last_movement_at
            FROM products p
            LEFT JOIN inventory_bin_stock b ON b.product_id = p.id
            GROUP BY p.id, p.sku, p.name, p.category, p.unit, p.cost_price, p.stock_quantity
            ORDER BY ABS(p.stock_quantity - COALESCE(SUM(CASE WHEN b.bin_type = 'GOOD_STOCK' THEN b.quantity ELSE 0 END), 0)) DESC, p.id ASC
        ";
        $rows = $pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);

        return array_map(function ($r) {
            $cat = (int)$r['catalog_stock'];
            $good = (int)$r['bin_good_stock'];
            $var = $cat - $good;
            return [
                'product_id' => (int)$r['product_id'],
                'sku' => $r['sku'],
                'product_name' => $r['product_name'],
                'category' => $r['category'],
                'unit' => $r['unit'],
                'cost_price' => (float)$r['cost_price'],
                'catalog_stock' => $cat,
                'bin_good_stock' => $good,
                'bin_repair_stock' => (int)$r['bin_repair_stock'],
                'bin_buffer_stock' => (int)$r['bin_buffer_stock'],
                'bin_scrap_stock' => (int)$r['bin_scrap_stock'],
                'variance' => $var,
                'is_reconciled' => $var === 0,
                'movement_count' => (int)$r['movement_count'],
                'last_movement_at' => $r['last_movement_at'],
            ];
        }, $rows);
    }

    public static function reconcileProduct(int $productId, ?int $warehouseId, string $mode, string $reason, array $user): array
    {
        $pdo = Database::getConnection();
        $reason = trim($reason);
        if ($reason === '') {
            throw new InvalidArgumentException('Reconciliation justification reason is required.');
        }

        $pStmt = $pdo->prepare("SELECT * FROM products WHERE id = ? LIMIT 1");
        $pStmt->execute([$productId]);
        $product = $pStmt->fetch(PDO::FETCH_ASSOC);
        if (!$product) {
            throw new InvalidArgumentException("Product #{$productId} not found.");
        }

        $mode = strtoupper(trim($mode));
        if (!in_array($mode, ['SYNC_CATALOG_FROM_BINS', 'ADJUST_BIN_TO_CATALOG'], true)) {
            throw new InvalidArgumentException('Invalid reconciliation mode.');
        }

        $gStmt = $pdo->prepare("SELECT COALESCE(SUM(quantity), 0) FROM inventory_bin_stock WHERE product_id = ? AND bin_type = 'GOOD_STOCK'");
        $gStmt->execute([$productId]);
        $binGoodTotal = (int)$gStmt->fetchColumn();
        $catalogBefore = (int)$product['stock_quantity'];
        $variance = $catalogBefore - $binGoodTotal;

        if ($variance === 0) {
            throw new InvalidArgumentException("Product {$product['sku']} already has zero variance ({$catalogBefore} units).");
        }

        $actorId = (int)($user['id'] ?? 1);
        $actorName = (string)($user['name'] ?? 'Auditor');
        $actorRole = (string)($user['role'] ?? 'admin');

        $pdo->beginTransaction();
        try {
            if ($mode === 'SYNC_CATALOG_FROM_BINS') {
                // Set products.stock_quantity = binGoodTotal (delta = $binGoodTotal - $catalogBefore)
                $delta = $binGoodTotal - $catalogBefore;
                $pdo->prepare("UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?")
                    ->execute([$binGoodTotal, date('Y-m-d H:i:s'), $productId]);

                $movement = self::recordMovement($pdo, [
                    'product_id' => $productId,
                    'warehouse_id' => null,
                    'movement_type' => 'STOCK_RECONCILIATION',
                    'direction' => $delta >= 0 ? 'IN' : 'OUT',
                    'moved_qty' => abs($delta),
                    'quantity_delta' => $delta,
                    'stock_before' => $catalogBefore,
                    'stock_after' => $binGoodTotal,
                    'source_location' => $delta >= 0 ? 'Warehouse GOOD_STOCK Sum' : 'Product Catalog Pool',
                    'destination_location' => $delta >= 0 ? 'Product Catalog Pool' : 'Warehouse GOOD_STOCK Reconciliation',
                    'reference_type' => 'Reconciliation',
                    'reference_id' => 'REC-' . date('Ymd-His'),
                    'reason' => "Catalog synced to authoritative warehouse GOOD_STOCK total ({$binGoodTotal}): {$reason}",
                    'performed_by_id' => $actorId,
                    'performed_by_name' => $actorName,
                    'performed_by_role' => $actorRole,
                ]);
            } else {
                // Adjust specified warehouse GOOD_STOCK bin by $variance so SUM(GOOD_STOCK) == $catalogBefore
                if (!$warehouseId || $warehouseId <= 0) {
                    throw new InvalidArgumentException('Select a target warehouse hub to absorb the bin variance.');
                }
                $wStmt = $pdo->prepare("SELECT * FROM warehouses WHERE id = ? LIMIT 1");
                $wStmt->execute([$warehouseId]);
                $wh = $wStmt->fetch(PDO::FETCH_ASSOC);
                if (!$wh) {
                    throw new InvalidArgumentException("Warehouse #{$warehouseId} not found.");
                }

                $bStmt = $pdo->prepare("SELECT * FROM inventory_bin_stock WHERE warehouse_id = ? AND product_id = ? AND bin_type = 'GOOD_STOCK' LIMIT 1");
                $bStmt->execute([$warehouseId, $productId]);
                $binRow = $bStmt->fetch(PDO::FETCH_ASSOC);
                $binBefore = $binRow ? (int)$binRow['quantity'] : 0;
                $binAfter = $binBefore + $variance;
                if ($binAfter < 0) {
                    throw new InvalidArgumentException("Cannot absorb variance of {$variance} at {$wh['name']} (only {$binBefore} units in GOOD_STOCK).");
                }

                if ($binRow) {
                    $pdo->prepare("UPDATE inventory_bin_stock SET quantity = ?, remarks = ?, updated_by_id = ? WHERE id = ?")
                        ->execute([$binAfter, "Reconciled to catalog ({$reason})", $actorId, (int)$binRow['id']]);
                } else {
                    $pdo->prepare("INSERT INTO inventory_bin_stock (warehouse_id, product_id, bin_type, quantity, weight_kg, remarks, updated_by_id) VALUES (?, ?, 'GOOD_STOCK', ?, 0, ?, ?)")
                        ->execute([$warehouseId, $productId, $binAfter, "Reconciled to catalog ({$reason})", $actorId]);
                }

                $movement = self::recordMovement($pdo, [
                    'product_id' => $productId,
                    'warehouse_id' => $warehouseId,
                    'warehouse_name' => $wh['name'],
                    'movement_type' => 'STOCK_RECONCILIATION',
                    'direction' => $variance >= 0 ? 'IN' : 'OUT',
                    'moved_qty' => abs($variance),
                    'quantity_delta' => $variance,
                    'stock_before' => $binGoodTotal,
                    'stock_after' => $catalogBefore,
                    'bin_before' => $binBefore,
                    'bin_after' => $binAfter,
                    'source_location' => $variance >= 0 ? 'Catalog Alignment Pool' : "{$wh['name']} · GOOD_STOCK",
                    'destination_location' => $variance >= 0 ? "{$wh['name']} · GOOD_STOCK" : 'Catalog Variance Absorption',
                    'source_bin' => $variance < 0 ? 'GOOD_STOCK' : null,
                    'destination_bin' => $variance >= 0 ? 'GOOD_STOCK' : null,
                    'reference_type' => 'Reconciliation',
                    'reference_id' => 'REC-' . date('Ymd-His'),
                    'reason' => "Warehouse bin aligned with catalog count ({$catalogBefore}): {$reason}",
                    'performed_by_id' => $actorId,
                    'performed_by_name' => $actorName,
                    'performed_by_role' => $actorRole,
                ]);
            }

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        CacheManager::delete('products:all');

        AuditLog::log(
            $actorId,
            $actorName,
            $actorRole,
            'INVENTORY_RECONCILE',
            'Product',
            (string)$productId,
            ['catalog_stock' => $catalogBefore, 'bin_good_stock' => $binGoodTotal],
            ['mode' => $mode, 'variance_resolved' => $variance, 'reason' => $reason]
        );

        return $movement;
    }

    /**
     * Idempotently backfills historical audit logs, orders, stock requests,
     * engineer spares custody, and FAT failures into inventory_stock_movements
     * so pre-existing stock changes (such as manual deductions) appear immediately.
     */
    public static function backfillFromLegacyRecords(PDO $pdo): int
    {
        $beforeCount = (int)$pdo->query("SELECT COUNT(*) FROM inventory_stock_movements")->fetchColumn();

        // Cache warehouse names by ID & product info by ID
        $whNames = [];
        try {
            foreach ($pdo->query("SELECT id, name FROM warehouses")->fetchAll(PDO::FETCH_ASSOC) as $w) {
                $whNames[(int)$w['id']] = (string)$w['name'];
            }
        } catch (\Throwable $t) {
            // Optional table on partial schema
        }

        // 1. Legacy Product STOCK_ADJUSTMENT & CREATE rows in audit_logs
        try {
            $logs = $pdo->query("
                SELECT id, user_id, user_name, user_role, action, entity_type, entity_id, old_values, new_values, ip_address, created_at
                FROM audit_logs
                WHERE (entity_type = 'Product' AND action IN ('STOCK_ADJUSTMENT', 'CREATE'))
                   OR (entity_type = 'InventoryBin' AND action = 'BIN_STOCK_ADJUST')
                ORDER BY id ASC
            ")->fetchAll(PDO::FETCH_ASSOC);

            foreach ($logs as $log) {
                $old = $log['old_values'] ? (json_decode((string)$log['old_values'], true) ?: []) : [];
                $new = $log['new_values'] ? (json_decode((string)$log['new_values'], true) ?: []) : [];

                if ($log['entity_type'] === 'Product' && $log['action'] === 'STOCK_ADJUSTMENT') {
                    $prodId = (int)$log['entity_id'];
                    if ($prodId <= 0) {
                        continue;
                    }
                    $delta = (int)($new['delta'] ?? 0);
                    if ($delta === 0) {
                        continue;
                    }
                    $before = (int)($old['old_stock'] ?? 0);
                    $after = (int)($new['new_stock'] ?? ($before + $delta));
                    $reason = trim((string)($new['reason'] ?? 'Manual catalog stock adjustment'));
                    $dir = $delta >= 0 ? 'IN' : 'OUT';
                    $src = $delta >= 0
                        ? (stripos($reason, 'restock') !== false || stripos($reason, 'grn') !== false ? 'GRN / Restock Entry' : 'Manual Addition Entry')
                        : 'Product Catalog Stock Pool';
                    $dst = $delta >= 0
                        ? 'Product Catalog Stock Pool'
                        : 'Manual Stock Deduction / Write-off';

                    self::recordMovement($pdo, [
                        'product_id' => $prodId,
                        'warehouse_id' => null,
                        'movement_type' => $delta >= 0 ? 'MANUAL_ADJUSTMENT' : 'MANUAL_ADJUSTMENT',
                        'direction' => $dir,
                        'moved_qty' => abs($delta),
                        'quantity_delta' => $delta,
                        'stock_before' => $before,
                        'stock_after' => $after,
                        'source_location' => $src,
                        'destination_location' => $dst,
                        'reference_type' => 'ProductCatalog',
                        'reference_id' => 'AUDIT-' . $log['id'],
                        'reason' => $reason ?: 'Manual catalog stock adjustment',
                        'performed_by_id' => $log['user_id'] ? (int)$log['user_id'] : null,
                        'performed_by_name' => (string)($log['user_name'] ?: 'System'),
                        'performed_by_role' => (string)($log['user_role'] ?: 'admin'),
                        'ip_address' => (string)($log['ip_address'] ?: '127.0.0.1'),
                        'backfill_key' => 'audit_log:' . $log['id'],
                        'created_at' => (string)$log['created_at'],
                    ]);
                } elseif ($log['entity_type'] === 'Product' && $log['action'] === 'CREATE') {
                    $prodId = (int)$log['entity_id'];
                    $qty = (int)($new['stock_quantity'] ?? 0);
                    if ($prodId <= 0 || $qty <= 0) {
                        continue;
                    }
                    self::recordMovement($pdo, [
                        'product_id' => $prodId,
                        'product_sku' => $new['sku'] ?? null,
                        'product_name' => $new['name'] ?? null,
                        'warehouse_id' => null,
                        'movement_type' => 'OPENING_STOCK',
                        'direction' => 'IN',
                        'moved_qty' => $qty,
                        'quantity_delta' => $qty,
                        'stock_before' => 0,
                        'stock_after' => $qty,
                        'source_location' => 'Initial Product Registration',
                        'destination_location' => 'Product Catalog Stock Pool',
                        'reference_type' => 'ProductCatalog',
                        'reference_id' => 'SKU-' . ($new['sku'] ?? $prodId),
                        'reason' => 'Initial opening catalog stock balance',
                        'performed_by_id' => $log['user_id'] ? (int)$log['user_id'] : null,
                        'performed_by_name' => (string)($log['user_name'] ?: 'System'),
                        'performed_by_role' => (string)($log['user_role'] ?: 'admin'),
                        'backfill_key' => 'audit_log:' . $log['id'],
                        'created_at' => (string)$log['created_at'],
                    ]);
                } elseif ($log['entity_type'] === 'InventoryBin' && $log['action'] === 'BIN_STOCK_ADJUST') {
                    $parts = explode(':', (string)$log['entity_id']);
                    $whId = (int)($parts[0] ?? 0);
                    $prodId = (int)($parts[1] ?? 0);
                    $binType = (string)($parts[2] ?? 'GOOD_STOCK');
                    $delta = (int)($new['delta'] ?? 0);
                    if ($whId <= 0 || $prodId <= 0 || $delta === 0) {
                        continue;
                    }
                    $whName = $whNames[$whId] ?? "Warehouse #{$whId}";
                    $remarks = trim((string)($new['remarks'] ?? 'Manual bin adjustment'));
                    self::recordMovement($pdo, [
                        'product_id' => $prodId,
                        'warehouse_id' => $whId,
                        'warehouse_name' => $whName,
                        'movement_type' => $delta >= 0 ? 'BIN_GRN_INWARD' : 'BIN_MANUAL_DEDUCTION',
                        'direction' => $delta >= 0 ? 'IN' : 'OUT',
                        'moved_qty' => abs($delta),
                        'quantity_delta' => $delta,
                        'stock_before' => 0,
                        'stock_after' => 0,
                        'source_location' => $delta >= 0 ? 'GRN / Warehouse Inward' : "{$whName} · {$binType}",
                        'destination_location' => $delta >= 0 ? "{$whName} · {$binType}" : 'Direct Bin Deduction',
                        'source_bin' => $delta < 0 ? $binType : null,
                        'destination_bin' => $delta >= 0 ? $binType : null,
                        'reference_type' => 'BinAdjust',
                        'reference_id' => "BIN-{$whId}-{$binType}",
                        'reason' => $remarks,
                        'performed_by_id' => $log['user_id'] ? (int)$log['user_id'] : null,
                        'performed_by_name' => (string)($log['user_name'] ?: 'System'),
                        'performed_by_role' => (string)($log['user_role'] ?: 'admin'),
                        'backfill_key' => 'audit_log:' . $log['id'],
                        'created_at' => (string)$log['created_at'],
                    ]);
                }
            }
        } catch (\Throwable $t) {
            // Skip gracefully on partial schema
        }

        // 2. Approved Sales Orders (stock decremented on order approval)
        try {
            $ordStmt = $pdo->query("
                SELECT o.id AS order_id, o.order_number, o.customer_name, o.approved_by_id, o.approved_by_name,
                       o.created_by_id, o.created_by_name, o.created_at, o.updated_at,
                       oi.id AS item_id, oi.product_id, oi.product_name, oi.sku, oi.quantity
                FROM orders o
                JOIN order_items oi ON oi.order_id = o.id
                WHERE o.status = 'approved'
                ORDER BY o.id ASC, oi.id ASC
            ")->fetchAll(PDO::FETCH_ASSOC);

            foreach ($ordStmt as $row) {
                self::recordMovement($pdo, [
                    'product_id' => (int)$row['product_id'],
                    'product_sku' => (string)$row['sku'],
                    'product_name' => (string)$row['product_name'],
                    'warehouse_id' => null,
                    'movement_type' => 'SALES_ORDER_ALLOCATION',
                    'direction' => 'OUT',
                    'moved_qty' => (int)$row['quantity'],
                    'quantity_delta' => -(int)$row['quantity'],
                    'stock_before' => 0,
                    'stock_after' => 0,
                    'source_location' => 'Product Catalog Fulfillment Pool',
                    'destination_location' => "Sales Order {$row['order_number']} ({$row['customer_name']})",
                    'reference_type' => 'SalesOrder',
                    'reference_id' => (string)$row['order_number'],
                    'reason' => "Stock allocated & deducted for approved order {$row['order_number']}",
                    'performed_by_id' => !empty($row['approved_by_id']) ? (int)$row['approved_by_id'] : (int)$row['created_by_id'],
                    'performed_by_name' => (string)($row['approved_by_name'] ?: $row['created_by_name'] ?: 'System'),
                    'performed_by_role' => 'manager',
                    'backfill_key' => 'order_item:' . $row['item_id'],
                    'created_at' => (string)($row['updated_at'] ?: $row['created_at']),
                ]);
            }
        } catch (\Throwable $t) {
            // Skip gracefully
        }

        // 3. Approved Stock Requests
        try {
            $reqStmt = $pdo->query("
                SELECT r.*, w.name AS warehouse_name
                FROM inventory_stock_requests r
                JOIN warehouses w ON r.warehouse_id = w.id
                WHERE r.status = 'Approved'
                ORDER BY r.id ASC
            ")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($reqStmt as $r) {
                $isTransfer = $r['request_type'] === 'BIN_TRANSFER' && !empty($r['to_bin']);
                $delta = (int)$r['quantity_delta'];
                $moved = abs($delta);
                $netGoodDelta = 0;
                if ($isTransfer) {
                    if ($r['from_bin'] === 'GOOD_STOCK' && $r['to_bin'] !== 'GOOD_STOCK') {
                        $netGoodDelta = -$moved;
                    } elseif ($r['to_bin'] === 'GOOD_STOCK' && $r['from_bin'] !== 'GOOD_STOCK') {
                        $netGoodDelta = $moved;
                    }
                } else {
                    $netGoodDelta = $r['from_bin'] === 'GOOD_STOCK' ? $delta : 0;
                }

                self::recordMovement($pdo, [
                    'product_id' => (int)$r['product_id'],
                    'warehouse_id' => (int)$r['warehouse_id'],
                    'warehouse_name' => (string)$r['warehouse_name'],
                    'movement_type' => $isTransfer ? 'BIN_TRANSFER' : 'STOCK_DISCREPANCY_APPROVED',
                    'direction' => $isTransfer ? 'TRANSFER' : ($delta >= 0 ? 'IN' : 'OUT'),
                    'moved_qty' => $moved,
                    'quantity_delta' => $isTransfer ? $netGoodDelta : $delta,
                    'source_location' => "{$r['warehouse_name']} · {$r['from_bin']}",
                    'destination_location' => $isTransfer
                        ? "{$r['warehouse_name']} · {$r['to_bin']}"
                        : ($delta >= 0 ? "{$r['warehouse_name']} · {$r['from_bin']}" : "Discrepancy Write-off"),
                    'source_bin' => $r['from_bin'],
                    'destination_bin' => $r['to_bin'] ?: $r['from_bin'],
                    'reference_type' => 'StockRequest',
                    'reference_id' => (string)$r['request_number'],
                    'reason' => (string)$r['reason'],
                    'performed_by_id' => $r['approved_by_id'] ? (int)$r['approved_by_id'] : (int)$r['requested_by_id'],
                    'performed_by_name' => (string)($r['approved_by_name'] ?: $r['requested_by_name']),
                    'performed_by_role' => 'manager',
                    'backfill_key' => 'stock_request:' . $r['id'],
                    'created_at' => (string)($r['updated_at'] ?: $r['created_at']),
                ]);
            }
        } catch (\Throwable $t) {
            // Skip gracefully
        }

        // 4. Engineer Spares Custody (WH-02)
        try {
            $custStmt = $pdo->query("
                SELECT e.*, w.name AS warehouse_name
                FROM engineer_spares_custody e
                JOIN warehouses w ON e.warehouse_id = w.id
                ORDER BY e.id ASC
            ")->fetchAll(PDO::FETCH_ASSOC);
            foreach ($custStmt as $c) {
                self::recordMovement($pdo, [
                    'product_id' => (int)$c['product_id'],
                    'warehouse_id' => (int)$c['warehouse_id'],
                    'warehouse_name' => (string)$c['warehouse_name'],
                    'movement_type' => 'ENGINEER_SPARES_ISSUE',
                    'direction' => 'OUT',
                    'moved_qty' => (int)$c['issued_qty'],
                    'quantity_delta' => -(int)$c['issued_qty'],
                    'source_location' => "{$c['warehouse_name']} · GOOD_STOCK",
                    'destination_location' => "Field Engineer: {$c['engineer_name']}" . (!empty($c['ticket_ref']) ? " ({$c['ticket_ref']})" : ''),
                    'source_bin' => 'GOOD_STOCK',
                    'reference_type' => 'EngineerCustody',
                    'reference_id' => (string)$c['custody_number'],
                    'reason' => (string)($c['notes'] ?: "Spares issued to {$c['engineer_name']}"),
                    'performed_by_id' => $c['issued_by_id'] ? (int)$c['issued_by_id'] : null,
                    'performed_by_name' => 'Warehouse Ops',
                    'performed_by_role' => 'operator',
                    'backfill_key' => 'custody_issue:' . $c['id'],
                    'created_at' => (string)$c['issued_at'],
                ]);

                if ((int)$c['returned_good_qty'] > 0) {
                    self::recordMovement($pdo, [
                        'product_id' => (int)$c['product_id'],
                        'warehouse_id' => (int)$c['warehouse_id'],
                        'warehouse_name' => (string)$c['warehouse_name'],
                        'movement_type' => 'ENGINEER_SPARES_RETURN_GOOD',
                        'direction' => 'IN',
                        'moved_qty' => (int)$c['returned_good_qty'],
                        'quantity_delta' => (int)$c['returned_good_qty'],
                        'source_location' => "Field Engineer: {$c['engineer_name']} ({$c['custody_number']})",
                        'destination_location' => "{$c['warehouse_name']} · GOOD_STOCK",
                        'destination_bin' => 'GOOD_STOCK',
                        'reference_type' => 'EngineerCustody',
                        'reference_id' => (string)$c['custody_number'],
                        'reason' => "Unused good spares returned to shelf from {$c['custody_number']}",
                        'performed_by_name' => (string)$c['engineer_name'],
                        'performed_by_role' => 'service_field',
                        'backfill_key' => 'custody_return_good:' . $c['id'],
                        'created_at' => (string)($c['updated_at'] ?: $c['issued_at']),
                    ]);
                }

                if ((int)$c['returned_repair_qty'] > 0) {
                    self::recordMovement($pdo, [
                        'product_id' => (int)$c['product_id'],
                        'warehouse_id' => (int)$c['warehouse_id'],
                        'warehouse_name' => (string)$c['warehouse_name'],
                        'movement_type' => 'ENGINEER_SPARES_RETURN_REPAIR',
                        'direction' => 'TRANSFER',
                        'moved_qty' => (int)$c['returned_repair_qty'],
                        'quantity_delta' => 0,
                        'source_location' => "Field Engineer: {$c['engineer_name']} ({$c['custody_number']})",
                        'destination_location' => "{$c['warehouse_name']} · NEED_TO_REPAIR",
                        'destination_bin' => 'NEED_TO_REPAIR',
                        'reference_type' => 'EngineerCustody',
                        'reference_id' => (string)$c['custody_number'],
                        'reason' => "Faulty field spares quarantined to repair bin ({$c['custody_number']})",
                        'performed_by_name' => (string)$c['engineer_name'],
                        'performed_by_role' => 'service_field',
                        'backfill_key' => 'custody_return_repair:' . $c['id'],
                        'created_at' => (string)($c['updated_at'] ?: $c['issued_at']),
                    ]);
                }
            }
        } catch (\Throwable $t) {
            // Skip gracefully
        }

        // 5. Initial Bin Balances snapshot (so seeded bin quantities have provenance if no movement recorded yet)
        try {
            $binRows = $pdo->query("
                SELECT b.id, b.warehouse_id, b.product_id, b.bin_type, b.quantity, b.remarks, b.updated_by_id, b.created_at,
                       w.name AS warehouse_name
                FROM inventory_bin_stock b
                JOIN warehouses w ON b.warehouse_id = w.id
                WHERE b.quantity > 0
                ORDER BY b.id ASC
            ")->fetchAll(PDO::FETCH_ASSOC);

            foreach ($binRows as $b) {
                $qty = (int)$b['quantity'];
                $whName = (string)$b['warehouse_name'];
                $binType = (string)$b['bin_type'];
                self::recordMovement($pdo, [
                    'product_id' => (int)$b['product_id'],
                    'warehouse_id' => (int)$b['warehouse_id'],
                    'warehouse_name' => $whName,
                    'movement_type' => 'OPENING_STOCK',
                    'direction' => 'IN',
                    'moved_qty' => $qty,
                    'quantity_delta' => $binType === 'GOOD_STOCK' ? $qty : 0,
                    'stock_before' => 0,
                    'stock_after' => $qty,
                    'bin_before' => 0,
                    'bin_after' => $qty,
                    'source_location' => 'Opening / Cycle Verified Balance',
                    'destination_location' => "{$whName} · {$binType}",
                    'destination_bin' => $binType,
                    'reference_type' => 'OpeningBalance',
                    'reference_id' => "BIN-{$b['warehouse_id']}-{$b['id']}",
                    'reason' => (string)($b['remarks'] ?: "Verified cycle balance at {$whName}"),
                    'performed_by_id' => $b['updated_by_id'] ? (int)$b['updated_by_id'] : null,
                    'performed_by_name' => 'Warehouse Cycle Count',
                    'performed_by_role' => 'operator',
                    'backfill_key' => 'seed_bin:' . $b['id'],
                    'created_at' => (string)$b['created_at'],
                ]);
            }
        } catch (\Throwable $t) {
            // Skip gracefully
        }

        return max(0, (int)$pdo->query("SELECT COUNT(*) FROM inventory_stock_movements")->fetchColumn() - $beforeCount);
    }

    private static function backfillIfEmpty(PDO $pdo): void
    {
        try {
            $cnt = (int)$pdo->query("SELECT COUNT(*) FROM inventory_stock_movements")->fetchColumn();
            if ($cnt === 0) {
                self::backfillFromLegacyRecords($pdo);
            }
        } catch (\Throwable $t) {
            // Safe fallback
        }
    }

    private static function nextMovementNumber(PDO $pdo): string
    {
        $year = date('Y');
        $cnt = (int)$pdo->query("SELECT COALESCE(MAX(id), 0) FROM inventory_stock_movements")->fetchColumn() + 1;
        return sprintf('MV-%s-%05d', $year, $cnt);
    }

    private static function getAllowedWarehouseIds(PDO $pdo, array $user): ?array
    {
        if (empty($user['id'])) {
            return null;
        }
        $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
        if ($scope['is_global'] || $scope['scope_mode'] === 'own_only') {
            return null;
        }

        $sql = "SELECT w.id FROM warehouses w WHERE 1=1";
        $params = [];
        DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
            'zone_id' => 'w.zone_id',
            'state_id' => 'w.state_id',
            'city_id' => 'w.city_id',
        ]);
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return array_map('intval', $stmt->fetchAll(PDO::FETCH_COLUMN));
    }

    private static function applyMovementScope(PDO $pdo, string &$where, array &$params, array $user, string $alias): void
    {
        $allowedIds = self::getAllowedWarehouseIds($pdo, $user);
        if ($allowedIds === null) {
            return;
        }
        if (empty($allowedIds)) {
            $where .= " AND {$alias}.warehouse_id IS NULL";
            return;
        }
        $ph = implode(',', array_fill(0, count($allowedIds), '?'));
        $where .= " AND ({$alias}.warehouse_id IN ({$ph}) OR {$alias}.warehouse_id IS NULL)";
        $params = array_merge($params, $allowedIds);
    }
}
