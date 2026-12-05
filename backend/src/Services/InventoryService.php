<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use InvalidArgumentException;
use PDO;
use RuntimeException;

/**
 * Module 11: Inventory, Warehouse, Dispatch, Logistics & Freight (M5 + FR)
 * Covers WH-01..WH-13 and FR-01..FR-12.
 */
class InventoryService
{
    public const VALID_BINS = ['GOOD_STOCK', 'NEED_TO_REPAIR', 'SCRAP_STOCK', 'STANDBY_BUFFER'];
    public const VALID_CATEGORIES = ['IN_HOUSE', 'BATTERY', 'THIRD_PARTY', 'SPARES'];

    private PDO $pdo;

    public function __construct()
    {
        $this->pdo = Database::getConnection();
    }

    // =========================================================================
    // 1. OVERVIEW & WAREHOUSES
    // =========================================================================

    public function getOverview(array $user = []): array
    {
        $warehouses = $this->getWarehouses($user);
        $whIds = array_column($warehouses, 'id');

        $binTotals = [
            'GOOD_STOCK' => 0,
            'NEED_TO_REPAIR' => 0,
            'SCRAP_STOCK' => 0,
            'STANDBY_BUFFER' => 0,
        ];
        if (!empty($whIds)) {
            $ph = $this->placeholders($whIds);
            $stmt = $this->pdo->prepare("
                SELECT bin_type, COALESCE(SUM(quantity), 0) AS qty, COALESCE(SUM(weight_kg), 0) AS wt
                FROM inventory_bin_stock
                WHERE warehouse_id IN ({$ph})
                GROUP BY bin_type
            ");
            $stmt->execute($whIds);
            foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $r) {
                $binTotals[$r['bin_type']] = (int)$r['qty'];
            }
        }

        $pendingRequests = 0;
        $openSpares = 0;
        $fatPending = 0;
        $fatCleared = 0;
        $manualScans = 0;
        $inTransit = 0;
        $overdueCount = 0;
        $freightExceptions = 0;
        $totalVariance = 0.0;
        $pendingExpenses = 0;

        if (!empty($whIds)) {
            $ph = $this->placeholders($whIds);

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM inventory_stock_requests WHERE warehouse_id IN ({$ph}) AND status = 'Pending'");
            $stmt->execute($whIds);
            $pendingRequests = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COALESCE(SUM(issued_qty - consumed_qty - returned_good_qty - returned_repair_qty), 0) FROM engineer_spares_custody WHERE warehouse_id IN ({$ph}) AND status != 'Closed'");
            $stmt->execute($whIds);
            $openSpares = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_dispatches WHERE warehouse_id IN ({$ph}) AND fat_status = 'Pending'");
            $stmt->execute($whIds);
            $fatPending = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_dispatches WHERE warehouse_id IN ({$ph}) AND fat_status IN ('Cleared', 'Sample_Exempt')");
            $stmt->execute($whIds);
            $fatCleared = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_dispatches WHERE warehouse_id IN ({$ph}) AND manual_entry_flag = 1");
            $stmt->execute($whIds);
            $manualScans = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_dispatches WHERE warehouse_id IN ({$ph}) AND status IN ('In_Transit', 'Delayed_Alert')");
            $stmt->execute($whIds);
            $inTransit = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_dispatches WHERE warehouse_id IN ({$ph}) AND status = 'Delayed_Alert'");
            $stmt->execute($whIds);
            $overdueCount = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM freight_ledger WHERE (origin_warehouse_id IN ({$ph}) OR origin_warehouse_id IS NULL) AND recon_status IN ('Over_Billed_Debit_Note', 'Ghost_Bill', 'Unbilled_Accrual_60d', 'No_Rate_Card')");
            $stmt->execute($whIds);
            $freightExceptions = (int)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COALESCE(SUM(CASE WHEN variance_inr > 0 THEN variance_inr ELSE 0 END), 0) FROM freight_ledger WHERE (origin_warehouse_id IN ({$ph}) OR origin_warehouse_id IS NULL)");
            $stmt->execute($whIds);
            $totalVariance = (float)$stmt->fetchColumn();

            $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM warehouse_expenses WHERE warehouse_id IN ({$ph}) AND status = 'Submitted'");
            $stmt->execute($whIds);
            $pendingExpenses = (int)$stmt->fetchColumn();
        }

        $openClaimsShortfall = (float)$this->pdo->query("SELECT COALESCE(SUM(shortfall_inr), 0) FROM transit_loss_claims WHERE status != 'Written_Off'")->fetchColumn();

        return [
            'warehouses_count' => count($warehouses),
            'bin_totals' => $binTotals,
            'pending_stock_requests' => $pendingRequests,
            'open_engineer_spares' => $openSpares,
            'fat_pending_blocks' => $fatPending,
            'fat_cleared_count' => $fatCleared,
            'manual_scan_alerts' => $manualScans,
            'in_transit_dispatches' => $inTransit,
            'delayed_sla_alerts' => $overdueCount,
            'freight_exception_count' => $freightExceptions,
            'freight_overbilled_inr' => round($totalVariance, 2),
            'claims_shortfall_inr' => round($openClaimsShortfall, 2),
            'pending_expenses_count' => $pendingExpenses,
        ];
    }

    public function getWarehouses(array $user = []): array
    {
        $sql = "SELECT w.*, z.zone_name, s.state_name, c.city_name, u.name AS manager_name
                FROM warehouses w
                LEFT JOIN zones z ON w.zone_id = z.id
                LEFT JOIN states s ON w.state_id = s.id
                LEFT JOIN cities c ON w.city_id = c.id
                LEFT JOIN users u ON w.manager_user_id = u.id
                WHERE 1=1";
        $params = [];

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
                    'zone_id' => 'w.zone_id',
                    'state_id' => 'w.state_id',
                    'city_id' => 'w.city_id',
                ]);
            }
        }

        $sql .= " ORDER BY w.id ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function createWarehouse(array $data, array $user): array
    {
        $code = strtoupper(trim((string)($data['code'] ?? '')));
        $name = trim((string)($data['name'] ?? ''));
        if ($code === '' || $name === '') {
            throw new InvalidArgumentException('Warehouse code and name are required.');
        }

        $dup = $this->pdo->prepare("SELECT COUNT(*) FROM warehouses WHERE code = ?");
        $dup->execute([$code]);
        if ((int)$dup->fetchColumn() > 0) {
            throw new InvalidArgumentException("Warehouse code '{$code}' already exists.");
        }

        $stmt = $this->pdo->prepare("
            INSERT INTO warehouses (code, name, hub_type, zone_id, state_id, city_id, pincode, address, manager_user_id, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
        ");
        $stmt->execute([
            $code,
            $name,
            $data['hub_type'] ?? 'Regional_Hub',
            !empty($data['zone_id']) ? (int)$data['zone_id'] : null,
            !empty($data['state_id']) ? (int)$data['state_id'] : null,
            !empty($data['city_id']) ? (int)$data['city_id'] : null,
            trim((string)($data['pincode'] ?? '')) ?: null,
            trim((string)($data['address'] ?? '')) ?: null,
            !empty($data['manager_user_id']) ? (int)$data['manager_user_id'] : ($user['id'] ?? null),
        ]);
        $id = (int)$this->pdo->lastInsertId();

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'User'), (string)($user['role'] ?? 'admin'), 'CREATE_WAREHOUSE', 'Warehouse', (string)$id, null, ['code' => $code, 'name' => $name]);
        $row = $this->pdo->prepare("SELECT * FROM warehouses WHERE id = ?");
        $row->execute([$id]);
        return $row->fetch(PDO::FETCH_ASSOC);
    }

    // =========================================================================
    // 2. STOCK BINS, DISCREPANCY & BIN TRANSFERS (WH-01, WH-03, WH-04)
    // =========================================================================

    public function getBinStock(array $filters, array $user): array
    {
        $sql = "SELECT b.*, w.code AS warehouse_code, w.name AS warehouse_name, w.zone_id,
                       p.sku, p.name AS product_name, p.category, p.unit, p.selling_price
                FROM inventory_bin_stock b
                JOIN warehouses w ON b.warehouse_id = w.id
                JOIN products p ON b.product_id = p.id
                WHERE 1=1";
        $params = [];

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
                    'zone_id' => 'w.zone_id',
                    'state_id' => 'w.state_id',
                    'city_id' => 'w.city_id',
                ]);
            }
        }

        if (!empty($filters['warehouse_id']) && $filters['warehouse_id'] !== 'ALL') {
            $sql .= " AND b.warehouse_id = ?";
            $params[] = (int)$filters['warehouse_id'];
        }
        if (!empty($filters['bin_type']) && $filters['bin_type'] !== 'ALL') {
            $sql .= " AND b.bin_type = ?";
            $params[] = $filters['bin_type'];
        }
        if (!empty($filters['search'])) {
            $term = '%' . trim((string)$filters['search']) . '%';
            $sql .= " AND (p.sku LIKE ? OR p.name LIKE ? OR w.name LIKE ? OR p.category LIKE ?)";
            array_push($params, $term, $term, $term, $term);
        }

        $sql .= " ORDER BY w.id ASC, p.name ASC, b.bin_type ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function adjustBinStock(array $data, array $user): array
    {
        $warehouseId = (int)($data['warehouse_id'] ?? 0);
        $productId = (int)($data['product_id'] ?? 0);
        $binType = trim((string)($data['bin_type'] ?? 'GOOD_STOCK'));
        $delta = (int)($data['quantity_delta'] ?? 0);
        $weightDelta = (float)($data['weight_kg'] ?? 0.0);
        $remarks = trim((string)($data['remarks'] ?? 'Manual bin adjustment'));

        if ($warehouseId <= 0 || $productId <= 0 || !in_array($binType, self::VALID_BINS, true)) {
            throw new InvalidArgumentException('Valid warehouse_id, product_id, and bin_type are required.');
        }

        $this->assertWarehouseAccess($warehouseId, $user);

        $whName = $this->getWarehouseName($warehouseId);
        $binBefore = $this->getBinQuantity($warehouseId, $productId, $binType);
        $stockBefore = $this->getProductCatalogStock($productId);

        $this->pdo->beginTransaction();
        try {
            $row = $this->applyBinDelta($warehouseId, $productId, $binType, $delta, $weightDelta, (int)($user['id'] ?? 1), $remarks);
            $this->syncProductStockFromBins($productId);
            $binAfter = (int)($row['quantity'] ?? ($binBefore + $delta));
            $stockAfter = $this->getProductCatalogStock($productId);

            InventoryAuditService::recordMovement($this->pdo, [
                'product_id' => $productId,
                'warehouse_id' => $warehouseId,
                'warehouse_name' => $whName,
                'movement_type' => $delta >= 0 ? 'BIN_GRN_INWARD' : 'BIN_MANUAL_DEDUCTION',
                'direction' => $delta >= 0 ? 'IN' : 'OUT',
                'moved_qty' => abs($delta),
                'quantity_delta' => $binType === 'GOOD_STOCK' ? $delta : 0,
                'stock_before' => $stockBefore,
                'stock_after' => $stockAfter,
                'bin_before' => $binBefore,
                'bin_after' => $binAfter,
                'source_location' => $delta >= 0 ? 'GRN / Warehouse Inward' : "{$whName} · {$binType}",
                'destination_location' => $delta >= 0 ? "{$whName} · {$binType}" : 'Direct Bin Deduction',
                'source_bin' => $delta < 0 ? $binType : null,
                'destination_bin' => $delta >= 0 ? $binType : null,
                'reference_type' => 'BinAdjust',
                'reference_id' => "BIN-{$warehouseId}-{$binType}",
                'reason' => $remarks,
                'performed_by_id' => (int)($user['id'] ?? 1),
                'performed_by_name' => (string)($user['name'] ?? 'User'),
                'performed_by_role' => (string)($user['role'] ?? 'admin'),
            ]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'User'), (string)($user['role'] ?? 'admin'), 'BIN_STOCK_ADJUST', 'InventoryBin', "{$warehouseId}:{$productId}:{$binType}", null, ['delta' => $delta, 'remarks' => $remarks]);
        return $row;
    }

    public function getStockRequests(array $filters, array $user): array
    {
        $sql = "SELECT r.*, w.name AS warehouse_name, w.code AS warehouse_code, p.sku, p.name AS product_name
                FROM inventory_stock_requests r
                JOIN warehouses w ON r.warehouse_id = w.id
                JOIN products p ON r.product_id = p.id
                WHERE 1=1";
        $params = [];

        $this->applyWarehouseScope($sql, $params, $user, 'w');

        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND r.status = ?";
            $params[] = $filters['status'];
        }
        $sql .= " ORDER BY r.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function createStockRequest(array $data, array $user): array
    {
        $warehouseId = (int)($data['warehouse_id'] ?? 0);
        $productId = (int)($data['product_id'] ?? 0);
        $fromBin = trim((string)($data['from_bin'] ?? 'GOOD_STOCK'));
        $toBin = !empty($data['to_bin']) ? trim((string)$data['to_bin']) : null;
        $reqType = trim((string)($data['request_type'] ?? 'DISCREPANCY'));
        $delta = (int)($data['quantity_delta'] ?? 0);
        $reason = trim((string)($data['reason'] ?? ''));

        if ($warehouseId <= 0 || $productId <= 0 || $delta === 0 || $reason === '') {
            throw new InvalidArgumentException('Warehouse, Product, non-zero quantity delta, and reason are required.');
        }
        if (!in_array($fromBin, self::VALID_BINS, true) || ($toBin !== null && !in_array($toBin, self::VALID_BINS, true))) {
            throw new InvalidArgumentException('Invalid bin classification.');
        }
        $this->assertWarehouseAccess($warehouseId, $user);

        $reqNo = $this->nextSequence('inventory_stock_requests', 'SR');
        $stmt = $this->pdo->prepare("
            INSERT INTO inventory_stock_requests (
                request_number, warehouse_id, product_id, from_bin, to_bin, request_type,
                quantity_delta, reason, status, requested_by_id, requested_by_name
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?)
        ");
        $stmt->execute([
            $reqNo, $warehouseId, $productId, $fromBin, $toBin, $reqType,
            $delta, $reason, (int)($user['id'] ?? 1), (string)($user['name'] ?? 'Staff')
        ]);
        $id = (int)$this->pdo->lastInsertId();

        $fetch = $this->pdo->prepare("SELECT r.*, w.name AS warehouse_name, p.sku, p.name AS product_name FROM inventory_stock_requests r JOIN warehouses w ON r.warehouse_id = w.id JOIN products p ON r.product_id = p.id WHERE r.id = ?");
        $fetch->execute([$id]);
        return $fetch->fetch(PDO::FETCH_ASSOC);
    }

    public function decideStockRequest(int $id, string $decision, array $user): array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM inventory_stock_requests WHERE id = ?");
        $stmt->execute([$id]);
        $req = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$req) {
            throw new InvalidArgumentException("Stock request #{$id} not found.");
        }
        if ($req['status'] !== 'Pending') {
            throw new InvalidArgumentException("Stock request {$req['request_number']} is already {$req['status']}.");
        }

        $status = strtoupper($decision) === 'APPROVE' || $decision === 'Approved' ? 'Approved' : 'Rejected';

        $this->pdo->beginTransaction();
        try {
            if ($status === 'Approved') {
                $whId = (int)$req['warehouse_id'];
                $prodId = (int)$req['product_id'];
                $whName = $this->getWarehouseName($whId);
                $fromBinBefore = $this->getBinQuantity($whId, $prodId, (string)$req['from_bin']);
                $stockBefore = $this->getProductCatalogStock($prodId);
                $delta = (int)$req['quantity_delta'];

                if ($req['request_type'] === 'BIN_TRANSFER' && !empty($req['to_bin'])) {
                    $moveQty = abs($delta);
                    $this->applyBinDelta($whId, $prodId, $req['from_bin'], -$moveQty, 0, (int)($user['id'] ?? 1), "Transfer {$req['request_number']}");
                    $this->applyBinDelta($whId, $prodId, $req['to_bin'], $moveQty, 0, (int)($user['id'] ?? 1), "Transfer {$req['request_number']}");
                    $this->syncProductStockFromBins($prodId);
                    $stockAfter = $this->getProductCatalogStock($prodId);

                    InventoryAuditService::recordMovement($this->pdo, [
                        'product_id' => $prodId,
                        'warehouse_id' => $whId,
                        'warehouse_name' => $whName,
                        'movement_type' => 'BIN_TRANSFER',
                        'direction' => 'TRANSFER',
                        'moved_qty' => $moveQty,
                        'quantity_delta' => $stockAfter - $stockBefore,
                        'stock_before' => $stockBefore,
                        'stock_after' => $stockAfter,
                        'bin_before' => $fromBinBefore,
                        'bin_after' => $this->getBinQuantity($whId, $prodId, (string)$req['from_bin']),
                        'source_location' => "{$whName} · {$req['from_bin']}",
                        'destination_location' => "{$whName} · {$req['to_bin']}",
                        'source_bin' => (string)$req['from_bin'],
                        'destination_bin' => (string)$req['to_bin'],
                        'reference_type' => 'StockRequest',
                        'reference_id' => (string)$req['request_number'],
                        'reason' => (string)$req['reason'],
                        'performed_by_id' => (int)($user['id'] ?? 1),
                        'performed_by_name' => (string)($user['name'] ?? 'Approver'),
                        'performed_by_role' => (string)($user['role'] ?? 'admin'),
                    ]);
                } else {
                    $this->applyBinDelta($whId, $prodId, $req['from_bin'], $delta, 0, (int)($user['id'] ?? 1), $req['reason']);
                    if (!empty($req['to_bin']) && $delta < 0) {
                        $this->applyBinDelta($whId, $prodId, $req['to_bin'], abs($delta), 0, (int)($user['id'] ?? 1), $req['reason']);
                    }
                    $this->syncProductStockFromBins($prodId);
                    $stockAfter = $this->getProductCatalogStock($prodId);

                    InventoryAuditService::recordMovement($this->pdo, [
                        'product_id' => $prodId,
                        'warehouse_id' => $whId,
                        'warehouse_name' => $whName,
                        'movement_type' => 'STOCK_DISCREPANCY_APPROVED',
                        'direction' => (!empty($req['to_bin']) && $delta < 0) ? 'TRANSFER' : ($delta >= 0 ? 'IN' : 'OUT'),
                        'moved_qty' => abs($delta),
                        'quantity_delta' => $stockAfter - $stockBefore,
                        'stock_before' => $stockBefore,
                        'stock_after' => $stockAfter,
                        'bin_before' => $fromBinBefore,
                        'bin_after' => $this->getBinQuantity($whId, $prodId, (string)$req['from_bin']),
                        'source_location' => $delta >= 0 ? 'Approved Discrepancy Addition' : "{$whName} · {$req['from_bin']}",
                        'destination_location' => !empty($req['to_bin']) && $delta < 0
                            ? "{$whName} · {$req['to_bin']}"
                            : ($delta >= 0 ? "{$whName} · {$req['from_bin']}" : 'Approved Discrepancy Write-off'),
                        'source_bin' => (string)$req['from_bin'],
                        'destination_bin' => $req['to_bin'] ?: (string)$req['from_bin'],
                        'reference_type' => 'StockRequest',
                        'reference_id' => (string)$req['request_number'],
                        'reason' => (string)$req['reason'],
                        'performed_by_id' => (int)($user['id'] ?? 1),
                        'performed_by_name' => (string)($user['name'] ?? 'Approver'),
                        'performed_by_role' => (string)($user['role'] ?? 'admin'),
                    ]);
                }
            }

            $upd = $this->pdo->prepare("UPDATE inventory_stock_requests SET status = ?, approved_by_id = ?, approved_by_name = ? WHERE id = ?");
            $upd->execute([$status, (int)($user['id'] ?? 1), (string)($user['name'] ?? 'Approver'), $id]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'User'), (string)($user['role'] ?? 'admin'), 'STOCK_REQUEST_' . strtoupper($status), 'StockRequest', $req['request_number'], $req, ['status' => $status]);
        $fetch = $this->pdo->prepare("SELECT r.*, w.name AS warehouse_name, p.sku, p.name AS product_name FROM inventory_stock_requests r JOIN warehouses w ON r.warehouse_id = w.id JOIN products p ON r.product_id = p.id WHERE r.id = ?");
        $fetch->execute([$id]);
        return $fetch->fetch(PDO::FETCH_ASSOC);
    }

    // =========================================================================
    // 3. ENGINEER SPARES CUSTODY LOOP (WH-02)
    // =========================================================================

    public function getSparesCustody(array $filters, array $user): array
    {
        $sql = "SELECT e.*, w.name AS warehouse_name, p.sku, p.name AS product_name,
                       (e.issued_qty - e.consumed_qty - e.returned_good_qty - e.returned_repair_qty) AS balance_qty
                FROM engineer_spares_custody e
                JOIN warehouses w ON e.warehouse_id = w.id
                JOIN products p ON e.product_id = p.id
                WHERE 1=1";
        $params = [];

        $this->applyWarehouseScope($sql, $params, $user, 'w');

        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND e.status = ?";
            $params[] = $filters['status'];
        }
        $sql .= " ORDER BY e.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function issueSparesToEngineer(array $data, array $user): array
    {
        $warehouseId = (int)($data['warehouse_id'] ?? 0);
        $productId = (int)($data['product_id'] ?? 0);
        $engineerId = (int)($data['engineer_id'] ?? 0);
        $qty = max(1, (int)($data['issued_qty'] ?? 0));
        $ticketRef = trim((string)($data['ticket_ref'] ?? '')) ?: null;
        $notes = trim((string)($data['notes'] ?? '')) ?: null;

        if ($warehouseId <= 0 || $productId <= 0 || $engineerId <= 0) {
            throw new InvalidArgumentException('Warehouse, Product, and Engineer are required.');
        }

        $this->assertWarehouseAccess($warehouseId, $user);

        $engStmt = $this->pdo->prepare("SELECT id, name FROM users WHERE id = ?");
        $engStmt->execute([$engineerId]);
        $eng = $engStmt->fetch(PDO::FETCH_ASSOC);
        if (!$eng) {
            throw new InvalidArgumentException("Engineer user #{$engineerId} not found.");
        }

        $custNo = $this->nextSequence('engineer_spares_custody', 'ESC');
        $whName = $this->getWarehouseName($warehouseId);
        $binBefore = $this->getBinQuantity($warehouseId, $productId, 'GOOD_STOCK');
        $stockBefore = $this->getProductCatalogStock($productId);

        $this->pdo->beginTransaction();
        try {
            $binRow = $this->applyBinDelta($warehouseId, $productId, 'GOOD_STOCK', -$qty, 0, (int)($user['id'] ?? 1), "Issued {$custNo} to {$eng['name']}");
            $this->syncProductStockFromBins($productId);
            $stockAfter = $this->getProductCatalogStock($productId);

            $stmt = $this->pdo->prepare("
                INSERT INTO engineer_spares_custody (
                    custody_number, warehouse_id, product_id, engineer_id, engineer_name,
                    ticket_ref, issued_qty, status, issued_by_id, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Issued', ?, ?)
            ");
            $stmt->execute([
                $custNo, $warehouseId, $productId, $engineerId, $eng['name'],
                $ticketRef, $qty, (int)($user['id'] ?? 1), $notes
            ]);
            $id = (int)$this->pdo->lastInsertId();

            InventoryAuditService::recordMovement($this->pdo, [
                'product_id' => $productId,
                'warehouse_id' => $warehouseId,
                'warehouse_name' => $whName,
                'movement_type' => 'ENGINEER_SPARES_ISSUE',
                'direction' => 'OUT',
                'moved_qty' => $qty,
                'quantity_delta' => -$qty,
                'stock_before' => $stockBefore,
                'stock_after' => $stockAfter,
                'bin_before' => $binBefore,
                'bin_after' => (int)($binRow['quantity'] ?? max(0, $binBefore - $qty)),
                'source_location' => "{$whName} · GOOD_STOCK",
                'destination_location' => "Field Engineer: {$eng['name']}" . ($ticketRef ? " ({$ticketRef})" : ''),
                'source_bin' => 'GOOD_STOCK',
                'reference_type' => 'EngineerCustody',
                'reference_id' => $custNo,
                'reason' => $notes ?: "Spares issued to field engineer {$eng['name']}",
                'performed_by_id' => (int)($user['id'] ?? 1),
                'performed_by_name' => (string)($user['name'] ?? 'User'),
                'performed_by_role' => (string)($user['role'] ?? 'operator'),
            ]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'User'), (string)($user['role'] ?? 'operator'), 'ENGINEER_SPARES_ISSUE', 'EngineerCustody', $custNo, null, ['product_id' => $productId, 'qty' => $qty, 'engineer' => $eng['name']]);

        $fetch = $this->pdo->prepare("SELECT e.*, w.name AS warehouse_name, p.sku, p.name AS product_name, (e.issued_qty - e.consumed_qty - e.returned_good_qty - e.returned_repair_qty) AS balance_qty FROM engineer_spares_custody e JOIN warehouses w ON e.warehouse_id = w.id JOIN products p ON e.product_id = p.id WHERE e.id = ?");
        $fetch->execute([$id]);
        return $fetch->fetch(PDO::FETCH_ASSOC);
    }

    public function settleEngineerSpares(int $id, array $data, array $user): array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM engineer_spares_custody WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException("Custody record #{$id} not found.");
        }

        $consumeDelta = max(0, (int)($data['consumed_delta'] ?? 0));
        $goodDelta = max(0, (int)($data['returned_good_delta'] ?? 0));
        $repairDelta = max(0, (int)($data['returned_repair_delta'] ?? 0));

        if ($consumeDelta + $goodDelta + $repairDelta === 0) {
            throw new InvalidArgumentException('Enter at least one quantity to consume or return.');
        }

        $remaining = (int)$row['issued_qty'] - (int)$row['consumed_qty'] - (int)$row['returned_good_qty'] - (int)$row['returned_repair_qty'];
        if (($consumeDelta + $goodDelta + $repairDelta) > $remaining) {
            throw new InvalidArgumentException("Settlement exceeds engineer open balance ({$remaining}).");
        }

        $newConsumed = (int)$row['consumed_qty'] + $consumeDelta;
        $newGood = (int)$row['returned_good_qty'] + $goodDelta;
        $newRepair = (int)$row['returned_repair_qty'] + $repairDelta;
        $newRemaining = (int)$row['issued_qty'] - ($newConsumed + $newGood + $newRepair);
        $newStatus = $newRemaining === 0 ? 'Closed' : 'Partially_Settled';

        $whId = (int)$row['warehouse_id'];
        $prodId = (int)$row['product_id'];
        $whName = $this->getWarehouseName($whId);
        $goodBefore = $this->getBinQuantity($whId, $prodId, 'GOOD_STOCK');
        $repairBefore = $this->getBinQuantity($whId, $prodId, 'NEED_TO_REPAIR');
        $stockBefore = $this->getProductCatalogStock($prodId);

        $this->pdo->beginTransaction();
        try {
            if ($goodDelta > 0) {
                $this->applyBinDelta($whId, $prodId, 'GOOD_STOCK', $goodDelta, 0, (int)($user['id'] ?? 1), "Returned good spares {$row['custody_number']}");
            }
            if ($repairDelta > 0) {
                $this->applyBinDelta($whId, $prodId, 'NEED_TO_REPAIR', $repairDelta, 0, (int)($user['id'] ?? 1), "Faulty return from {$row['engineer_name']} ({$row['custody_number']})");
            }
            $this->syncProductStockFromBins($prodId);
            $stockAfter = $this->getProductCatalogStock($prodId);

            if ($goodDelta > 0) {
                InventoryAuditService::recordMovement($this->pdo, [
                    'product_id' => $prodId,
                    'warehouse_id' => $whId,
                    'warehouse_name' => $whName,
                    'movement_type' => 'ENGINEER_SPARES_RETURN_GOOD',
                    'direction' => 'IN',
                    'moved_qty' => $goodDelta,
                    'quantity_delta' => $goodDelta,
                    'stock_before' => $stockBefore,
                    'stock_after' => $stockAfter,
                    'bin_before' => $goodBefore,
                    'bin_after' => $goodBefore + $goodDelta,
                    'source_location' => "Engineer: {$row['engineer_name']} ({$row['custody_number']})",
                    'destination_location' => "{$whName} · GOOD_STOCK",
                    'destination_bin' => 'GOOD_STOCK',
                    'reference_type' => 'EngineerCustody',
                    'reference_id' => (string)$row['custody_number'],
                    'reason' => "Unused good spares returned to warehouse ({$row['custody_number']})",
                    'performed_by_id' => (int)($user['id'] ?? 1),
                    'performed_by_name' => (string)($user['name'] ?? 'User'),
                    'performed_by_role' => (string)($user['role'] ?? 'operator'),
                ]);
            }
            if ($repairDelta > 0) {
                InventoryAuditService::recordMovement($this->pdo, [
                    'product_id' => $prodId,
                    'warehouse_id' => $whId,
                    'warehouse_name' => $whName,
                    'movement_type' => 'ENGINEER_SPARES_RETURN_REPAIR',
                    'direction' => 'TRANSFER',
                    'moved_qty' => $repairDelta,
                    'quantity_delta' => 0,
                    'stock_before' => $stockAfter,
                    'stock_after' => $stockAfter,
                    'bin_before' => $repairBefore,
                    'bin_after' => $repairBefore + $repairDelta,
                    'source_location' => "Engineer: {$row['engineer_name']} ({$row['custody_number']})",
                    'destination_location' => "{$whName} · NEED_TO_REPAIR",
                    'destination_bin' => 'NEED_TO_REPAIR',
                    'reference_type' => 'EngineerCustody',
                    'reference_id' => (string)$row['custody_number'],
                    'reason' => "Defective/removed spare returned for repair ({$row['custody_number']})",
                    'performed_by_id' => (int)($user['id'] ?? 1),
                    'performed_by_name' => (string)($user['name'] ?? 'User'),
                    'performed_by_role' => (string)($user['role'] ?? 'operator'),
                ]);
            }
            if ($consumeDelta > 0) {
                InventoryAuditService::recordMovement($this->pdo, [
                    'product_id' => $prodId,
                    'warehouse_id' => $whId,
                    'warehouse_name' => $whName,
                    'movement_type' => 'ENGINEER_SPARES_CONSUMED',
                    'direction' => 'TRANSFER',
                    'moved_qty' => $consumeDelta,
                    'quantity_delta' => 0,
                    'stock_before' => $stockAfter,
                    'stock_after' => $stockAfter,
                    'source_location' => "Engineer Custody: {$row['engineer_name']} ({$row['custody_number']})",
                    'destination_location' => "Installed at Client Site" . (!empty($row['ticket_ref']) ? " ({$row['ticket_ref']})" : ''),
                    'reference_type' => 'EngineerCustody',
                    'reference_id' => (string)$row['custody_number'],
                    'reason' => "Field spare consumption settled ({$consumeDelta} unit(s) deducted at issue)",
                    'performed_by_id' => (int)($user['id'] ?? 1),
                    'performed_by_name' => (string)($user['name'] ?? 'User'),
                    'performed_by_role' => (string)($user['role'] ?? 'operator'),
                ]);
            }

            $upd = $this->pdo->prepare("
                UPDATE engineer_spares_custody
                SET consumed_qty = ?, returned_good_qty = ?, returned_repair_qty = ?, status = ?
                WHERE id = ?
            ");
            $upd->execute([$newConsumed, $newGood, $newRepair, $newStatus, $id]);
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'User'), (string)($user['role'] ?? 'operator'), 'ENGINEER_SPARES_SETTLE', 'EngineerCustody', (string)$row['custody_number'], null, ['consumed' => $consumeDelta, 'good' => $goodDelta, 'repair' => $repairDelta, 'status' => $newStatus]);

        $fetch = $this->pdo->prepare("SELECT e.*, w.name AS warehouse_name, p.sku, p.name AS product_name, (e.issued_qty - e.consumed_qty - e.returned_good_qty - e.returned_repair_qty) AS balance_qty FROM engineer_spares_custody e JOIN warehouses w ON e.warehouse_id = w.id JOIN products p ON e.product_id = p.id WHERE e.id = ?");
        $fetch->execute([$id]);
        return $fetch->fetch(PDO::FETCH_ASSOC);
    }

    // =========================================================================
    // 4. FAT QUALITY GATE (WH-13)
    // =========================================================================

    public function getFatInspections(array $filters, array $user): array
    {
        $sql = "SELECT f.*, w.name AS warehouse_name, p.sku, p.name AS product_name,
                       d.dispatch_number, d.invoice_number, d.customer_name
                FROM warehouse_fat_inspections f
                JOIN warehouses w ON f.warehouse_id = w.id
                LEFT JOIN products p ON f.product_id = p.id
                LEFT JOIN warehouse_dispatches d ON f.dispatch_id = d.id
                WHERE 1=1";
        $params = [];

        $this->applyWarehouseScope($sql, $params, $user, 'w');

        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND f.status = ?";
            $params[] = $filters['status'];
        }
        $sql .= " ORDER BY f.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function submitFatDecision(int $fatId, array $data, array $user): array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM warehouse_fat_inspections WHERE id = ?");
        $stmt->execute([$fatId]);
        $fat = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$fat) {
            throw new InvalidArgumentException("FAT record #{$fatId} not found.");
        }

        $decision = strtoupper(trim((string)($data['decision'] ?? 'PASS')));
        $serial = trim((string)($data['serial_number'] ?? ($fat['serial_number'] ?? '')));
        $certRef = trim((string)($data['certificate_ref'] ?? ''));
        $thd = isset($data['thd_pct']) && $data['thd_pct'] !== '' ? (float)$data['thd_pct'] : null;
        $voltage = trim((string)($data['load_voltage'] ?? '')) ?: null;
        $notes = trim((string)($data['discharge_test_notes'] ?? '')) ?: null;

        if ($decision === 'PASS') {
            if ($certRef === '') {
                $certRef = 'QA-PASS-' . strtoupper(substr(md5(uniqid('', true)), 0, 6));
            }
            if ($fat['equipment_category'] === 'IN_HOUSE' && $thd !== null && $thd >= 3.0) {
                throw new InvalidArgumentException("WH-13 Quality Standard: In-House UPS THD ({$thd}%) must be below 3.0% to pass FAT.");
            }
            $newFatStatus = 'Cleared';
            $dispFatStatus = 'Cleared';
            $dispStatus = 'FAT_Cleared';
        } else {
            if ($notes === null) {
                throw new InvalidArgumentException('Defect/failure diagnostic notes are mandatory when failing FAT.');
            }
            $newFatStatus = 'Failed_Repair_Bin';
            $dispFatStatus = 'Failed';
            $dispStatus = 'Ready_For_FAT';
        }

        $this->pdo->beginTransaction();
        try {
            $updFat = $this->pdo->prepare("
                UPDATE warehouse_fat_inspections
                SET serial_number = COALESCE(NULLIF(?, ''), serial_number),
                    thd_pct = ?, load_voltage = ?, discharge_test_notes = ?, certificate_ref = ?,
                    status = ?, inspected_by_id = ?, inspected_by_name = ?, inspected_at = ?
                WHERE id = ?
            ");
            $updFat->execute([
                $serial, $thd, $voltage, $notes, $certRef ?: null,
                $newFatStatus, (int)($user['id'] ?? 1), (string)($user['name'] ?? 'QA Engineer'), date('Y-m-d H:i:s'),
                $fatId
            ]);

            if (!empty($fat['dispatch_id'])) {
                $updDisp = $this->pdo->prepare("
                    UPDATE warehouse_dispatches
                    SET fat_status = ?, fat_certificate_ref = ?, status = CASE WHEN status IN ('Ready_For_FAT','FAT_Cleared') THEN ? ELSE status END
                    WHERE id = ?
                ");
                $updDisp->execute([$dispFatStatus, $certRef ?: null, $dispStatus, (int)$fat['dispatch_id']]);
            }

            // WH-03 Quarantine defective unit into NEED_TO_REPAIR bin on failure
            if ($newFatStatus === 'Failed_Repair_Bin' && !empty($fat['product_id'])) {
                $fWhId = (int)$fat['warehouse_id'];
                $fProdId = (int)$fat['product_id'];
                $fWhName = $this->getWarehouseName($fWhId);
                $fGoodBefore = $this->getBinQuantity($fWhId, $fProdId, 'GOOD_STOCK');
                $fStockBefore = $this->getProductCatalogStock($fProdId);

                $this->applyBinDelta($fWhId, $fProdId, 'GOOD_STOCK', -1, 0, (int)($user['id'] ?? 1), "Quarantined failed FAT {$fat['fat_number']}");
                $this->applyBinDelta($fWhId, $fProdId, 'NEED_TO_REPAIR', 1, 0, (int)($user['id'] ?? 1), "FAT Failure ({$fat['fat_number']}): {$notes}");
                $this->syncProductStockFromBins($fProdId);
                $fStockAfter = $this->getProductCatalogStock($fProdId);

                InventoryAuditService::recordMovement($this->pdo, [
                    'product_id' => $fProdId,
                    'warehouse_id' => $fWhId,
                    'warehouse_name' => $fWhName,
                    'movement_type' => 'FAT_FAILURE_QUARANTINE',
                    'direction' => 'TRANSFER',
                    'moved_qty' => 1,
                    'quantity_delta' => -1,
                    'stock_before' => $fStockBefore,
                    'stock_after' => $fStockAfter,
                    'bin_before' => $fGoodBefore,
                    'bin_after' => max(0, $fGoodBefore - 1),
                    'source_location' => "{$fWhName} · GOOD_STOCK",
                    'destination_location' => "{$fWhName} · NEED_TO_REPAIR",
                    'source_bin' => 'GOOD_STOCK',
                    'destination_bin' => 'NEED_TO_REPAIR',
                    'reference_type' => 'WarehouseFAT',
                    'reference_id' => (string)$fat['fat_number'],
                    'reason' => "WH-13 FAT Fail Quarantine: {$notes}",
                    'performed_by_id' => (int)($user['id'] ?? 1),
                    'performed_by_name' => (string)($user['name'] ?? 'QA Engineer'),
                    'performed_by_role' => (string)($user['role'] ?? 'admin'),
                ]);
            }

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'QA'), (string)($user['role'] ?? 'admin'), 'FAT_' . $decision, 'WarehouseFAT', $fat['fat_number'], null, ['status' => $newFatStatus, 'certificate_ref' => $certRef]);
        $fetch = $this->pdo->prepare("SELECT f.*, w.name AS warehouse_name, p.sku, p.name AS product_name, d.dispatch_number, d.invoice_number, d.customer_name FROM warehouse_fat_inspections f JOIN warehouses w ON f.warehouse_id = w.id LEFT JOIN products p ON f.product_id = p.id LEFT JOIN warehouse_dispatches d ON f.dispatch_id = d.id WHERE f.id = ?");
        $fetch->execute([$fatId]);
        return $fetch->fetch(PDO::FETCH_ASSOC);
    }

    // =========================================================================
    // 5. DISPATCH QUEUE, SERIAL SCAN, TRACKING & POD (WH-05..09, WH-11..12)
    // =========================================================================

    public function getDispatches(array $filters, array $user): array
    {
        $sql = "SELECT d.*, w.code AS warehouse_code, w.name AS warehouse_name, z.zone_name AS destination_zone_name
                FROM warehouse_dispatches d
                JOIN warehouses w ON d.warehouse_id = w.id
                LEFT JOIN zones z ON d.destination_zone_id = z.id
                WHERE 1=1";
        $params = [];

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
                    'zone_id' => 'd.destination_zone_id',
                    'state_name' => 'd.destination_state',
                    'city_name' => 'd.destination_city',
                ]);
            }
        }

        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND d.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $term = '%' . trim((string)$filters['search']) . '%';
            $sql .= " AND (d.dispatch_number LIKE ? OR d.invoice_number LIKE ? OR d.order_number LIKE ? OR d.customer_name LIKE ? OR d.docket_lr_number LIKE ? OR d.serial_number LIKE ?)";
            array_push($params, $term, $term, $term, $term, $term, $term);
        }

        // WH-12: Dispatch aging queue sorted by Net SO Aging descending
        $sql .= " ORDER BY d.net_so_aging_days DESC, d.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function createOrImportDispatch(array $data, array $user): array
    {
        $warehouseId = (int)($data['warehouse_id'] ?? 0);
        $orderId = !empty($data['order_id']) ? (int)$data['order_id'] : null;
        $customerId = !empty($data['customer_id']) ? (int)$data['customer_id'] : null;
        $customerName = trim((string)($data['customer_name'] ?? ''));
        $orderNumber = trim((string)($data['order_number'] ?? ''));
        $invoiceNumber = trim((string)($data['invoice_number'] ?? ''));
        $destCity = trim((string)($data['destination_city'] ?? ''));
        $destState = trim((string)($data['destination_state'] ?? ''));
        $destZoneId = !empty($data['destination_zone_id']) ? (int)$data['destination_zone_id'] : null;
        $soCreated = !empty($data['so_created_date']) ? (string)$data['so_created_date'] : '';

        // Auto-resolve relational order, invoice, and customer geography from DB
        if ($orderId !== null) {
            $oStmt = $this->pdo->prepare("
                SELECT o.order_number, o.customer_id, o.customer_name, o.created_at,
                       (SELECT inv.invoice_number FROM invoices inv WHERE inv.order_id = o.id ORDER BY inv.id DESC LIMIT 1) AS linked_invoice_number
                FROM orders o WHERE o.id = ?
            ");
            $oStmt->execute([$orderId]);
            $oRow = $oStmt->fetch(PDO::FETCH_ASSOC);
            if ($oRow) {
                $customerId = $customerId ?? (!empty($oRow['customer_id']) ? (int)$oRow['customer_id'] : null);
                $customerName = $customerName !== '' ? $customerName : (string)$oRow['customer_name'];
                $orderNumber = $orderNumber !== '' ? $orderNumber : (string)$oRow['order_number'];
                if ($invoiceNumber === '' && !empty($oRow['linked_invoice_number'])) {
                    $invoiceNumber = (string)$oRow['linked_invoice_number'];
                }
                if ($soCreated === '' && !empty($oRow['created_at'])) {
                    $soCreated = date('Y-m-d', strtotime((string)$oRow['created_at']));
                }
            }
        }

        if ($customerId !== null) {
            $cStmt = $this->pdo->prepare("
                SELECT c.name, c.company, c.zone_id, s.state_name, ct.city_name
                FROM customers c
                LEFT JOIN states s ON c.state_id = s.id
                LEFT JOIN cities ct ON c.city_id = ct.id
                WHERE c.id = ?
            ");
            $cStmt->execute([$customerId]);
            $cRow = $cStmt->fetch(PDO::FETCH_ASSOC);
            if ($cRow) {
                $customerName = $customerName !== '' ? $customerName : ((string)($cRow['company'] ?: $cRow['name']));
                $destCity = $destCity !== '' ? $destCity : (string)($cRow['city_name'] ?? '');
                $destState = $destState !== '' ? $destState : (string)($cRow['state_name'] ?? '');
                $destZoneId = $destZoneId ?? (!empty($cRow['zone_id']) ? (int)$cRow['zone_id'] : null);
            }
        }

        $category = trim((string)($data['equipment_category'] ?? 'IN_HOUSE'));

        if ($warehouseId <= 0 || $customerName === '') {
            throw new InvalidArgumentException('Warehouse Hub and Customer are required.');
        }
        if (!in_array($category, self::VALID_CATEGORIES, true)) {
            $category = 'IN_HOUSE';
        }
        $this->assertWarehouseAccess($warehouseId, $user);

        $dispatchNo = $this->nextSequence('warehouse_dispatches', 'DSP');
        $soCreated = $soCreated !== '' ? $soCreated : date('Y-m-d');
        $creditHoldDays = max(0, (int)($data['credit_hold_days'] ?? 0));
        $grossDays = max(0, (int)floor((time() - strtotime($soCreated)) / 86400));
        $netAging = max(0, $grossDays - $creditHoldDays);

        // WH-13 Automated Sampling Policy: 100% for IN_HOUSE & BATTERY, 10% sample for THIRD_PARTY
        $sampleSelected = 1;
        $samplingPolicy = '100_MANDATORY';
        $fatStatus = 'Pending';
        $dispStatus = 'Ready_For_FAT';

        if ($category === 'THIRD_PARTY') {
            $samplingPolicy = 'SAMPLE_10_PCT';
            $sampleSelected = (mt_rand(1, 10) === 1) ? 1 : 0;
            if ($sampleSelected === 0) {
                $fatStatus = 'Sample_Exempt';
                $dispStatus = 'FAT_Cleared';
            }
        } elseif ($category === 'SPARES') {
            $samplingPolicy = 'STANDARD_CHECK';
        }

        $this->pdo->beginTransaction();
        try {
            $stmt = $this->pdo->prepare("
                INSERT INTO warehouse_dispatches (
                    dispatch_number, order_id, order_number, invoice_number, tally_voucher_ref, source_system,
                    warehouse_id, customer_id, customer_name, destination_city, destination_state, destination_zone_id,
                    equipment_category, credit_hold_days, so_created_date, net_so_aging_days,
                    fat_status, status, tracking_events_json, created_by_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $stmt->execute([
                $dispatchNo,
                $orderId,
                $orderNumber ?: null,
                $invoiceNumber ?: null,
                trim((string)($data['tally_voucher_ref'] ?? '')) ?: null,
                $data['source_system'] ?? 'ERP_SO',
                $warehouseId,
                $customerId,
                $customerName,
                $destCity ?: null,
                $destState ?: null,
                $destZoneId,
                $category,
                $creditHoldDays,
                $soCreated,
                $netAging,
                $fatStatus,
                $dispStatus,
                json_encode([]),
                (int)($user['id'] ?? 1),
            ]);
            $dispatchId = (int)$this->pdo->lastInsertId();

            // Create FAT queue entry automatically
            $fatNo = $this->nextSequence('warehouse_fat_inspections', 'FAT');
            $fatStmt = $this->pdo->prepare("
                INSERT INTO warehouse_fat_inspections (
                    fat_number, dispatch_id, order_id, warehouse_id, product_id, equipment_category,
                    sampling_policy, sample_selected, status
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $fatStmt->execute([
                $fatNo,
                $dispatchId,
                !empty($data['order_id']) ? (int)$data['order_id'] : null,
                $warehouseId,
                !empty($data['product_id']) ? (int)$data['product_id'] : null,
                $category,
                $samplingPolicy,
                $sampleSelected,
                $fatStatus === 'Sample_Exempt' ? 'Exempt_Sample' : 'Pending',
            ]);

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getDispatchById($dispatchId);
    }

    public function scanSerialAndPack(int $dispatchId, array $data, array $user): array
    {
        $dispatch = $this->getDispatchById($dispatchId);
        if (!$dispatch) {
            throw new InvalidArgumentException("Dispatch #{$dispatchId} not found.");
        }

        // WH-13 Hard Quality Gate Check
        if (!in_array($dispatch['fat_status'], ['Cleared', 'Sample_Exempt'], true)) {
            throw new RuntimeException(
                "WH-13 Hard Dispatch Block: Equipment category '{$dispatch['equipment_category']}' has FAT status '{$dispatch['fat_status']}'. Upload certified FAT QA clearance before serial packing or DC generation.",
                422
            );
        }

        $serial = trim((string)($data['serial_number'] ?? ''));
        $scanMode = strtoupper(trim((string)($data['scan_mode'] ?? 'SCAN')));
        if ($serial === '') {
            throw new InvalidArgumentException('Serial number is required for dock packing.');
        }
        if (!in_array($scanMode, ['SCAN', 'MOBILE', 'MANUAL'], true)) {
            $scanMode = 'SCAN';
        }

        $manualFlag = $scanMode === 'MANUAL' ? 1 : 0;
        $dcNumber = $dispatch['dc_number'] ?: ('DC-' . date('Y') . '-' . str_pad((string)$dispatchId, 4, '0', STR_PAD_LEFT));

        $upd = $this->pdo->prepare("
            UPDATE warehouse_dispatches
            SET serial_number = ?, scan_mode = ?, manual_entry_flag = ?, dc_number = ?,
                status = CASE WHEN status IN ('Ready_For_FAT','FAT_Cleared','Packed_DC_Ready') THEN 'Packed_DC_Ready' ELSE status END
            WHERE id = ?
        ");
        $upd->execute([$serial, $scanMode, $manualFlag, $dcNumber, $dispatchId]);

        if ($manualFlag === 1) {
            AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'Operator'), (string)($user['role'] ?? 'operator'), 'WH08_MANUAL_SERIAL_OVERRIDE', 'Dispatch', $dispatch['dispatch_number'], null, ['serial_number' => $serial, 'scan_mode' => 'MANUAL']);
        }

        return $this->getDispatchById($dispatchId);
    }

    public function assignCourierDispatch(int $dispatchId, array $data, array $user): array
    {
        $dispatch = $this->getDispatchById($dispatchId);
        if (!$dispatch) {
            throw new InvalidArgumentException("Dispatch #{$dispatchId} not found.");
        }
        if (!in_array($dispatch['fat_status'], ['Cleared', 'Sample_Exempt'], true)) {
            throw new RuntimeException('WH-13 Block: Dispatch cannot leave dock before FAT clearance.', 422);
        }
        if (empty($dispatch['serial_number'])) {
            throw new InvalidArgumentException('WH-08 Serial Scan required before courier handoff.');
        }

        $courierId = !empty($data['courier_id']) ? (int)$data['courier_id'] : null;
        $courierName = trim((string)($data['courier_name'] ?? ''));
        if ($courierId && $courierName === '') {
            $cStmt = $this->pdo->prepare("SELECT courier_name FROM couriers WHERE id = ?");
            $cStmt->execute([$courierId]);
            $courierName = (string)($cStmt->fetchColumn() ?: 'Assigned Carrier');
        }
        $lrNumber = strtoupper(trim((string)($data['docket_lr_number'] ?? '')));
        if ($courierName === '' || $lrNumber === '') {
            throw new InvalidArgumentException('Courier Name and LR / Docket Tracking Number are required.');
        }

        $events = json_decode((string)($dispatch['tracking_events_json'] ?? '[]'), true) ?: [];
        $events[] = [
            'ts' => date('Y-m-d H:i'),
            'status' => 'Dispatched / Dock Handoff',
            'location' => $dispatch['warehouse_name'] ?? 'Origin Warehouse',
            'note' => "LR {$lrNumber} handed to {$courierName}",
        ];

        $etdDate = !empty($data['etd_date']) ? (string)$data['etd_date'] : date('Y-m-d');
        $etaDate = !empty($data['eta_date']) ? (string)$data['eta_date'] : null;
        if ($etaDate === null) {
            $rateCard = $this->findBestRateCard((int)$dispatch['warehouse_id'], $dispatch['destination_zone_id'] ? (int)$dispatch['destination_zone_id'] : null, $courierId);
            if ($rateCard && !empty($rateCard['sla_days'])) {
                $etaDate = date('Y-m-d', strtotime($etdDate . ' +' . (int)$rateCard['sla_days'] . ' days'));
            }
        }

        $this->pdo->beginTransaction();
        try {
            $upd = $this->pdo->prepare("
                UPDATE warehouse_dispatches
                SET courier_id = ?, courier_name = ?, docket_lr_number = ?, vehicle_number = ?, staging_dock = ?,
                    etd_date = ?, eta_date = ?, tracking_events_json = ?, status = 'In_Transit', dispatched_at = ?
                WHERE id = ?
            ");
            $upd->execute([
                $courierId,
                $courierName,
                $lrNumber,
                trim((string)($data['vehicle_number'] ?? '')) ?: null,
                trim((string)($data['staging_dock'] ?? '')) ?: null,
                $etdDate,
                $etaDate,
                json_encode($events),
                date('Y-m-d H:i:s'),
                $dispatchId,
            ]);

            // FR-01 Auto-register LR in freight_ledger if not already tracked
            $lrExists = $this->pdo->prepare("SELECT COUNT(*) FROM freight_ledger WHERE lr_number = ?");
            $lrExists->execute([$lrNumber]);
            if ((int)$lrExists->fetchColumn() === 0) {
                $weightKg = max(1.0, (float)($data['weight_kg'] ?? 50.0));
                $expectedCost = $this->calculateRateCardCost((int)$dispatch['warehouse_id'], $dispatch['destination_zone_id'] ? (int)$dispatch['destination_zone_id'] : null, $courierId, $weightKg) ?? 0.0;
                $linked = [];
                if (!empty($dispatch['invoice_number'])) {
                    $invValStmt = $this->pdo->prepare("SELECT total_amount FROM invoices WHERE invoice_number = ? LIMIT 1");
                    $invValStmt->execute([$dispatch['invoice_number']]);
                    $invVal = (float)($invValStmt->fetchColumn() ?: 0);
                    $linked[] = [
                        'invoice_number' => $dispatch['invoice_number'],
                        'contract_ref' => $dispatch['order_number'] ?? $dispatch['dispatch_number'],
                        'invoice_value' => $invVal,
                        'allocated_freight' => $expectedCost,
                    ];
                }
                $this->pdo->prepare("
                    INSERT INTO freight_ledger (
                        lr_number, dispatch_id, courier_id, courier_name, transport_mode,
                        origin_warehouse_id, destination_zone_id, chargeable_weight_kg, expected_cost_inr,
                        billed_amount_inr, variance_inr, allocation_method, linked_invoices_json, recon_status, days_open, created_by_id
                    ) VALUES (?, ?, ?, ?, 'Courier_Contract', ?, ?, ?, ?, 0, 0, 'EQUAL', ?, 'Pending_Bill', 0, ?)
                ")->execute([
                    $lrNumber, $dispatchId, $courierId, $courierName,
                    (int)$dispatch['warehouse_id'], $dispatch['destination_zone_id'] ? (int)$dispatch['destination_zone_id'] : null,
                    $weightKg, $expectedCost, json_encode($linked), (int)($user['id'] ?? 1)
                ]);
            }

            if (!empty($dispatch['order_id'])) {
                $oiStmt = $this->pdo->prepare("SELECT product_id, sku, product_name, quantity FROM order_items WHERE order_id = ?");
                $oiStmt->execute([(int)$dispatch['order_id']]);
                foreach ($oiStmt->fetchAll(PDO::FETCH_ASSOC) as $oi) {
                    $curStock = $this->getProductCatalogStock((int)$oi['product_id']);
                    InventoryAuditService::recordMovement($this->pdo, [
                        'product_id' => (int)$oi['product_id'],
                        'product_sku' => (string)$oi['sku'],
                        'product_name' => (string)$oi['product_name'],
                        'warehouse_id' => (int)$dispatch['warehouse_id'],
                        'warehouse_name' => (string)($dispatch['warehouse_name'] ?? ''),
                        'movement_type' => 'DISPATCH_LR_HANDOFF',
                        'direction' => 'TRANSFER',
                        'moved_qty' => (int)$oi['quantity'],
                        'quantity_delta' => 0,
                        'stock_before' => $curStock,
                        'stock_after' => $curStock,
                        'source_location' => ($dispatch['warehouse_name'] ?? 'Dispatch Dock') . " ({$dispatch['dispatch_number']})",
                        'destination_location' => "{$dispatch['customer_name']} via {$courierName} (LR: {$lrNumber})",
                        'reference_type' => 'Dispatch',
                        'reference_id' => (string)$dispatch['dispatch_number'],
                        'reason' => "Dispatched to carrier {$courierName} (LR {$lrNumber}, Serial: {$dispatch['serial_number']})",
                        'performed_by_id' => (int)($user['id'] ?? 1),
                        'performed_by_name' => (string)($user['name'] ?? 'Operator'),
                        'performed_by_role' => (string)($user['role'] ?? 'operator'),
                    ]);
                }
            }

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getDispatchById($dispatchId);
    }

    public function updateTrackingOrPod(int $dispatchId, array $data, array $user): array
    {
        $dispatch = $this->getDispatchById($dispatchId);
        if (!$dispatch) {
            throw new InvalidArgumentException("Dispatch #{$dispatchId} not found.");
        }

        $events = json_decode((string)($dispatch['tracking_events_json'] ?? '[]'), true) ?: [];
        $podRef = trim((string)($data['pod_file_ref'] ?? ''));

        if (!empty($data['milestone_status'])) {
            $events[] = [
                'ts' => date('Y-m-d H:i'),
                'status' => trim((string)$data['milestone_status']),
                'location' => trim((string)($data['location'] ?? 'Transit Hub')),
                'note' => trim((string)($data['note'] ?? '')),
            ];
        }

        $newStatus = $dispatch['status'];
        $podAt = $dispatch['pod_uploaded_at'];
        $deliveredAt = $dispatch['delivered_at'];

        if (!empty($data['is_delayed'])) {
            $newStatus = 'Delayed_Alert';
        }
        if ($podRef !== '') {
            $newStatus = 'Delivered';
            $podAt = date('Y-m-d H:i:s');
            $deliveredAt = date('Y-m-d H:i:s');
            $events[] = [
                'ts' => date('Y-m-d H:i'),
                'status' => 'Delivered & Signed POD Uploaded',
                'location' => $dispatch['destination_city'] ?? 'Customer Site',
                'note' => "POD Document: {$podRef} (WH-09 Gate Closed)",
            ];
        }

        $upd = $this->pdo->prepare("
            UPDATE warehouse_dispatches
            SET pod_file_ref = COALESCE(NULLIF(?, ''), pod_file_ref),
                pod_uploaded_at = ?, delivered_at = ?, tracking_events_json = ?, status = ?
            WHERE id = ?
        ");
        $upd->execute([$podRef, $podAt, $deliveredAt, json_encode($events), $newStatus, $dispatchId]);

        if ($podRef !== '') {
            AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'Staff'), (string)($user['role'] ?? 'admin'), 'WH09_POD_UPLOADED', 'Dispatch', $dispatch['dispatch_number'], null, ['pod_file_ref' => $podRef]);
        }

        return $this->getDispatchById($dispatchId);
    }

    // =========================================================================
    // 6. FREIGHT LEDGER, RATE CARDS & RECONCILIATION (FR-01..FR-09)
    // =========================================================================

    public function getRateCards(): array
    {
        return $this->pdo->query("SELECT * FROM freight_rate_cards ORDER BY id DESC")->fetchAll(PDO::FETCH_ASSOC);
    }

    public function saveRateCard(array $data, array $user): array
    {
        $courierName = trim((string)($data['courier_name'] ?? ''));
        $originWhId = (int)($data['origin_warehouse_id'] ?? 0);
        $destZoneId = !empty($data['destination_zone_id']) ? (int)$data['destination_zone_id'] : null;
        $destZoneName = trim((string)($data['destination_zone_name'] ?? ''));

        if ($originWhId <= 0 || ($courierName === '' && empty($data['courier_id']))) {
            throw new InvalidArgumentException('Courier and Origin Warehouse are required for rate card.');
        }

        $courierId = !empty($data['courier_id']) ? (int)$data['courier_id'] : null;
        if ($courierId && $courierName === '') {
            $cStmt = $this->pdo->prepare("SELECT courier_name FROM couriers WHERE id = ?");
            $cStmt->execute([$courierId]);
            $courierName = (string)($cStmt->fetchColumn() ?: '');
        }
        $oStmt = $this->pdo->prepare("SELECT name FROM warehouses WHERE id = ?");
        $oStmt->execute([$originWhId]);
        $originName = (string)($oStmt->fetchColumn() ?: '');
        if ($courierName === '' || $originName === '') {
            throw new InvalidArgumentException('Valid Courier and Origin Warehouse are required from master database.');
        }
        if ($destZoneId && $destZoneName === '') {
            $zStmt = $this->pdo->prepare("SELECT zone_name FROM zones WHERE id = ?");
            $zStmt->execute([$destZoneId]);
            $destZoneName = (string)($zStmt->fetchColumn() ?: '');
        }

        $baseWeight = (float)($data['base_weight_kg'] ?? 0);
        $baseRate = (float)($data['base_rate_inr'] ?? -1);
        $perKg = (float)($data['per_kg_rate_inr'] ?? -1);
        if ($baseWeight <= 0 || $baseRate < 0 || $perKg < 0) {
            throw new InvalidArgumentException('Base weight (> 0), base rate (>= 0), and per-kg rate (>= 0) are required.');
        }

        $stmt = $this->pdo->prepare("
            INSERT INTO freight_rate_cards (
                courier_id, courier_name, origin_warehouse_id, origin_name,
                destination_zone_id, destination_zone_name, base_weight_kg,
                base_rate_inr, per_kg_rate_inr, volumetric_divisor, sla_days, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
        ");
        $stmt->execute([
            $courierId,
            $courierName,
            $originWhId,
            $originName,
            $destZoneId,
            $destZoneName !== '' ? $destZoneName : 'All Zones',
            $baseWeight,
            $baseRate,
            $perKg,
            max(1000, (int)($data['volumetric_divisor'] ?? 5000)),
            max(1, (int)($data['sla_days'] ?? 5)),
        ]);
        $id = (int)$this->pdo->lastInsertId();
        $res = $this->pdo->prepare("SELECT * FROM freight_rate_cards WHERE id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC);
    }

    public function getFreightLedger(array $filters, array $user): array
    {
        $sql = "SELECT f.*, w.name AS origin_warehouse_name, z.zone_name AS destination_zone_name
                FROM freight_ledger f
                LEFT JOIN warehouses w ON f.origin_warehouse_id = w.id
                LEFT JOIN zones z ON f.destination_zone_id = z.id
                WHERE 1=1";
        $params = [];

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
                    'zone_id' => 'f.destination_zone_id',
                ]);
            }
        }

        if (!empty($filters['recon_status']) && $filters['recon_status'] !== 'ALL') {
            $sql .= " AND f.recon_status = ?";
            $params[] = $filters['recon_status'];
        }
        if (!empty($filters['search'])) {
            $term = '%' . trim((string)$filters['search']) . '%';
            $sql .= " AND (f.lr_number LIKE ? OR f.courier_name LIKE ? OR f.debit_note_ref LIKE ? OR f.linked_invoices_json LIKE ?)";
            array_push($params, $term, $term, $term, $term);
        }
        $sql .= " ORDER BY f.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as &$r) {
            $r['linked_invoices'] = json_decode((string)($r['linked_invoices_json'] ?? '[]'), true) ?: [];
        }
        return $rows;
    }

    public function createOrReconcileFreight(array $data, array $user): array
    {
        $lrNumber = strtoupper(trim((string)($data['lr_number'] ?? '')));
        if ($lrNumber === '') {
            throw new InvalidArgumentException('LR / Docket number is required.');
        }

        $originWhId = !empty($data['origin_warehouse_id']) ? (int)$data['origin_warehouse_id'] : null;
        $destZoneId = !empty($data['destination_zone_id']) ? (int)$data['destination_zone_id'] : null;
        $courierId = !empty($data['courier_id']) ? (int)$data['courier_id'] : null;
        $transportMode = trim((string)($data['transport_mode'] ?? 'Courier_Contract'));
        $courierName = trim((string)($data['courier_name'] ?? ''));
        if ($courierId && $courierName === '') {
            $cStmt = $this->pdo->prepare("SELECT courier_name FROM couriers WHERE id = ?");
            $cStmt->execute([$courierId]);
            $courierName = (string)($cStmt->fetchColumn() ?: '');
        }
        if ($courierName === '') {
            if ($transportMode === 'Local_Tempo') {
                $courierName = 'Local Tempo';
            } else {
                throw new InvalidArgumentException('Courier / carrier selection is required.');
            }
        }

        $weight = max(1.0, (float)($data['chargeable_weight_kg'] ?? 0));
        if ($weight <= 0) {
            throw new InvalidArgumentException('Chargeable weight (> 0 kg) is required.');
        }
        $billed = max(0.0, (float)($data['billed_amount_inr'] ?? 0.0));
        $rateCardCost = $originWhId
            ? $this->calculateRateCardCost($originWhId, $destZoneId, $courierId, $weight)
            : null;
        $hasExpectedBaseline = ($rateCardCost !== null) || (isset($data['expected_cost_inr']) && $data['expected_cost_inr'] !== '');
        $expected = $rateCardCost !== null
            ? $rateCardCost
            : (isset($data['expected_cost_inr']) && $data['expected_cost_inr'] !== '' ? max(0.0, (float)$data['expected_cost_inr']) : 0.0);

        $variance = $hasExpectedBaseline ? round($billed - $expected, 2) : 0.0;
        $method = strtoupper(trim((string)($data['allocation_method'] ?? 'EQUAL'))) === 'VALUE' ? 'VALUE' : 'EQUAL';
        $invoicesInput = is_array($data['linked_invoices'] ?? null) ? $data['linked_invoices'] : [];
        $allocatedInvoices = $this->allocateFreightAcrossInvoices($invoicesInput, $billed > 0 ? $billed : $expected, $method);

        // Find matching dispatch if exists
        $dispStmt = $this->pdo->prepare("SELECT id FROM warehouse_dispatches WHERE docket_lr_number = ? LIMIT 1");
        $dispStmt->execute([$lrNumber]);
        $matchedDispatchId = $dispStmt->fetchColumn() ?: (!empty($data['dispatch_id']) ? (int)$data['dispatch_id'] : null);

        $daysOpen = max(0, (int)($data['days_open'] ?? 0));
        $debitNoteRef = null;
        if (!$matchedDispatchId && empty($invoicesInput) && $billed > 0) {
            $reconStatus = 'Ghost_Bill';
        } elseif ($billed <= 0 && $daysOpen > 60) {
            $reconStatus = 'Unbilled_Accrual_60d';
        } elseif ($billed > 0 && !$hasExpectedBaseline) {
            $reconStatus = 'No_Rate_Card';
        } elseif ($billed > 0 && $variance > 1.0) {
            $reconStatus = 'Over_Billed_Debit_Note';
            $debitNoteRef = 'DN-' . date('Y') . '-' . strtoupper(substr(md5($lrNumber), 0, 4));
        } elseif ($billed > 0) {
            $reconStatus = 'Reconciled';
        } else {
            $reconStatus = 'Pending_Bill';
        }

        $existsStmt = $this->pdo->prepare("SELECT id FROM freight_ledger WHERE lr_number = ?");
        $existsStmt->execute([$lrNumber]);
        $existingId = $existsStmt->fetchColumn();

        if ($existingId) {
            $upd = $this->pdo->prepare("
                UPDATE freight_ledger
                SET dispatch_id = COALESCE(?, dispatch_id), courier_id = COALESCE(?, courier_id), courier_name = ?,
                    transport_mode = ?, origin_warehouse_id = COALESCE(?, origin_warehouse_id),
                    destination_zone_id = COALESCE(?, destination_zone_id),
                    chargeable_weight_kg = ?, expected_cost_inr = ?, billed_amount_inr = ?, variance_inr = ?,
                    allocation_method = ?, linked_invoices_json = ?, recon_status = ?, debit_note_ref = COALESCE(?, debit_note_ref),
                    days_open = ?, notes = ?
                WHERE id = ?
            ");
            $upd->execute([
                $matchedDispatchId, $courierId, $courierName,
                $transportMode, $originWhId, $destZoneId,
                $weight, $expected, $billed, $variance,
                $method, json_encode($allocatedInvoices), $reconStatus, $debitNoteRef,
                $daysOpen, trim((string)($data['notes'] ?? '')) ?: null, $existingId
            ]);
            $id = (int)$existingId;
        } else {
            $ins = $this->pdo->prepare("
                INSERT INTO freight_ledger (
                    lr_number, dispatch_id, courier_id, courier_name, transport_mode,
                    origin_warehouse_id, destination_zone_id, chargeable_weight_kg,
                    expected_cost_inr, billed_amount_inr, variance_inr, allocation_method,
                    linked_invoices_json, recon_status, debit_note_ref, days_open, notes, created_by_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $ins->execute([
                $lrNumber, $matchedDispatchId, $courierId, $courierName,
                $transportMode, $originWhId, $destZoneId,
                $weight, $expected, $billed, $variance, $method,
                json_encode($allocatedInvoices), $reconStatus, $debitNoteRef,
                $daysOpen, trim((string)($data['notes'] ?? '')) ?: null, (int)($user['id'] ?? 1)
            ]);
            $id = (int)$this->pdo->lastInsertId();
        }

        $fetch = $this->pdo->prepare("SELECT * FROM freight_ledger WHERE id = ?");
        $fetch->execute([$id]);
        $row = $fetch->fetch(PDO::FETCH_ASSOC);
        $row['linked_invoices'] = $allocatedInvoices;
        return $row;
    }

    // =========================================================================
    // 7. TRANSIT LOSS CLAIMS & CFO WRITE-OFF GATE (FR-10..FR-12)
    // =========================================================================

    public function getClaims(array $user = []): array
    {
        return $this->pdo->query("SELECT * FROM transit_loss_claims ORDER BY id DESC")->fetchAll(PDO::FETCH_ASSOC);
    }

    public function getCarrierScorecards(): array
    {
        $couriers = $this->pdo->query("SELECT id, courier_name FROM couriers ORDER BY courier_name ASC")->fetchAll(PDO::FETCH_ASSOC);
        $dispatches = $this->pdo->query("SELECT courier_name, COUNT(*) AS cnt FROM warehouse_dispatches WHERE courier_name IS NOT NULL GROUP BY courier_name")->fetchAll(PDO::FETCH_KEY_PAIR);
        $claims = $this->pdo->query("
            SELECT transporter_name,
                   COUNT(*) AS claim_count,
                   COALESCE(SUM(claim_value_inr), 0) AS total_claimed,
                   COALESCE(SUM(recovered_amount_inr), 0) AS total_recovered,
                   COALESCE(AVG(recovery_days), 0) AS avg_recovery_days
            FROM transit_loss_claims
            GROUP BY transporter_name
        ")->fetchAll(PDO::FETCH_ASSOC);

        $claimsByName = [];
        foreach ($claims as $c) {
            $claimsByName[$c['transporter_name']] = $c;
        }

        $cards = [];
        $names = array_unique(array_merge(array_column($couriers, 'courier_name'), array_keys($claimsByName)));
        foreach ($names as $name) {
            $shipments = max((int)($dispatches[$name] ?? 0), (int)($claimsByName[$name]['claim_count'] ?? 0));
            $c = $claimsByName[$name] ?? ['claim_count' => 0, 'total_claimed' => 0, 'total_recovered' => 0, 'avg_recovery_days' => 0];
            $claimCount = (int)$c['claim_count'];
            $claimed = (float)$c['total_claimed'];
            $recovered = (float)$c['total_recovered'];
            $recoveryPct = $claimed > 0 ? round(($recovered / $claimed) * 100, 1) : 100.0;
            $damageRatePct = $shipments > 0 ? round(($claimCount / $shipments) * 100, 2) : 0.0;
            $avgDays = round((float)$c['avg_recovery_days'], 1);

            $cards[] = [
                'transporter_name' => $name,
                'shipments_count' => $shipments,
                'claim_count' => $claimCount,
                'damage_rate_pct' => $damageRatePct,
                'total_claimed_inr' => round($claimed, 2),
                'total_recovered_inr' => round($recovered, 2),
                'recovery_pct' => $recoveryPct,
                'avg_recovery_days' => $avgDays,
                'penalty_flagged' => ($damageRatePct > 0.5 || ($claimCount > 0 && $avgDays > 45.0)),
            ];
        }
        return $cards;
    }

    public function createClaim(array $data, array $user): array
    {
        $lrNumber = strtoupper(trim((string)($data['lr_number'] ?? '')));
        $courierId = !empty($data['courier_id']) ? (int)$data['courier_id'] : null;
        $transporter = trim((string)($data['transporter_name'] ?? ''));
        $dispatchId = !empty($data['dispatch_id']) ? (int)$data['dispatch_id'] : null;
        $invoiceNumber = trim((string)($data['invoice_number'] ?? ''));
        $equipment = trim((string)($data['damaged_equipment'] ?? ''));
        $claimValue = max(0.0, (float)($data['claim_value_inr'] ?? 0.0));
        $recovered = max(0.0, (float)($data['recovered_amount_inr'] ?? 0.0));

        if ($lrNumber !== '') {
            $dispStmt = $this->pdo->prepare("SELECT id, courier_id, courier_name, invoice_number FROM warehouse_dispatches WHERE docket_lr_number = ? LIMIT 1");
            $dispStmt->execute([$lrNumber]);
            if ($dRow = $dispStmt->fetch(PDO::FETCH_ASSOC)) {
                $dispatchId = $dispatchId ?? (int)$dRow['id'];
                $courierId = $courierId ?? (!empty($dRow['courier_id']) ? (int)$dRow['courier_id'] : null);
                if ($transporter === '' && !empty($dRow['courier_name'])) {
                    $transporter = (string)$dRow['courier_name'];
                }
                if ($invoiceNumber === '' && !empty($dRow['invoice_number'])) {
                    $invoiceNumber = (string)$dRow['invoice_number'];
                }
            }
            if ($courierId === null || $transporter === '') {
                $flStmt = $this->pdo->prepare("SELECT courier_id, courier_name FROM freight_ledger WHERE lr_number = ? LIMIT 1");
                $flStmt->execute([$lrNumber]);
                if ($fRow = $flStmt->fetch(PDO::FETCH_ASSOC)) {
                    $courierId = $courierId ?? (!empty($fRow['courier_id']) ? (int)$fRow['courier_id'] : null);
                    if ($transporter === '' && !empty($fRow['courier_name'])) {
                        $transporter = (string)$fRow['courier_name'];
                    }
                }
            }
        }

        if ($courierId !== null && $transporter === '') {
            $cStmt = $this->pdo->prepare("SELECT courier_name FROM couriers WHERE id = ?");
            $cStmt->execute([$courierId]);
            $transporter = (string)($cStmt->fetchColumn() ?: '');
        } elseif ($courierId === null && $transporter !== '') {
            $cStmt = $this->pdo->prepare("SELECT id FROM couriers WHERE LOWER(courier_name) = ? LIMIT 1");
            $cStmt->execute([strtolower($transporter)]);
            $cid = $cStmt->fetchColumn();
            $courierId = $cid ? (int)$cid : null;
        }

        if ($lrNumber === '' || $transporter === '' || $equipment === '' || $claimValue <= 0) {
            throw new InvalidArgumentException('LR Docket, Transporter, Damaged Equipment, and Claim Value > 0 are required.');
        }

        $shortfall = max(0.0, round($claimValue - $recovered, 2));
        $claimNo = $this->nextSequence('transit_loss_claims', 'CLM');
        $status = $shortfall === 0.0 ? '100_Recovered' : ($recovered > 0 ? 'Under_Settlement' : 'Filed');

        $stmt = $this->pdo->prepare("
            INSERT INTO transit_loss_claims (
                claim_number, lr_number, dispatch_id, invoice_number, courier_id, transporter_name,
                damaged_equipment, claim_value_inr, recovered_amount_inr, shortfall_inr,
                claim_date, recovery_days, surveyor_notes, status, created_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $claimNo,
            $lrNumber,
            $dispatchId,
            $invoiceNumber ?: null,
            $courierId,
            $transporter,
            $equipment,
            $claimValue,
            $recovered,
            $shortfall,
            !empty($data['claim_date']) ? $data['claim_date'] : date('Y-m-d'),
            max(0, (int)($data['recovery_days'] ?? 0)),
            trim((string)($data['surveyor_notes'] ?? '')) ?: null,
            $status,
            (int)($user['id'] ?? 1),
        ]);
        $id = (int)$this->pdo->lastInsertId();
        $res = $this->pdo->prepare("SELECT * FROM transit_loss_claims WHERE id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC);
    }

    public function cfoWriteOffClaim(int $claimId, array $data, array $user): array
    {
        $role = $user['role'] ?? '';
        $roleType = $user['role_type'] ?? '';
        $level = $user['level'] ?? 'L1';

        $isCfoOrExec = $role === 'admin'
            || in_array($roleType, ['Executive', 'Admin'], true)
            || ($roleType === 'Finance' && $level === 'L3');
        if (!$isCfoOrExec) {
            throw new RuntimeException('FR-11 Strict Security Gate: Only the CFO (Level 3 Finance), Executive Director, or System Admin can authorize transit loss write-offs.', 403);
        }

        $stmt = $this->pdo->prepare("SELECT * FROM transit_loss_claims WHERE id = ?");
        $stmt->execute([$claimId]);
        $claim = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$claim) {
            throw new InvalidArgumentException("Claim #{$claimId} not found.");
        }
        if ($claim['status'] === 'Written_Off') {
            throw new InvalidArgumentException("Claim {$claim['claim_number']} is already signed off.");
        }

        $justification = trim((string)($data['cfo_justification'] ?? ''));
        if (strlen($justification) < 10) {
            throw new InvalidArgumentException('Mandatory written CFO justification (min 10 characters) is required for FR-11 write-off.');
        }

        $signedAt = date('Y-m-d H:i:s');
        $signedHash = hash('sha256', "{$claim['claim_number']}|{$claim['shortfall_inr']}|{$user['id']}|{$signedAt}|{$justification}");

        $upd = $this->pdo->prepare("
            UPDATE transit_loss_claims
            SET status = 'Written_Off', cfo_approved_by_id = ?, cfo_approved_by_name = ?,
                cfo_justification = ?, cfo_signed_hash = ?, cfo_signed_at = ?
            WHERE id = ?
        ");
        $upd->execute([
            (int)($user['id'] ?? 1),
            (string)($user['name'] ?? 'CFO'),
            $justification,
            $signedHash,
            $signedAt,
            $claimId,
        ]);

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'CFO'), (string)$role, 'FR11_CFO_LOSS_WRITEOFF', 'TransitClaim', $claim['claim_number'], $claim, ['shortfall_inr' => $claim['shortfall_inr'], 'cfo_signed_hash' => $signedHash]);
        $res = $this->pdo->prepare("SELECT * FROM transit_loss_claims WHERE id = ?");
        $res->execute([$claimId]);
        return $res->fetch(PDO::FETCH_ASSOC);
    }

    // =========================================================================
    // 8. WAREHOUSE & DELIVERY EXPENSE CLAIMS (WH-10)
    // =========================================================================

    public function getExpenses(array $user = []): array
    {
        $sql = "SELECT e.*, w.name AS warehouse_name
                FROM warehouse_expenses e
                JOIN warehouses w ON e.warehouse_id = w.id
                WHERE 1=1";
        $params = [];
        $this->applyWarehouseScope($sql, $params, $user, 'w');
        $sql .= " ORDER BY e.id DESC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function createExpense(array $data, array $user): array
    {
        $whId = (int)($data['warehouse_id'] ?? 0);
        $desc = trim((string)($data['description'] ?? ''));
        $amount = (float)($data['amount_inr'] ?? 0);
        if ($whId <= 0 || $desc === '' || $amount <= 0) {
            throw new InvalidArgumentException('Warehouse, description, and amount > 0 are required.');
        }

        $this->assertWarehouseAccess($whId, $user);

        $expNo = $this->nextSequence('warehouse_expenses', 'EXP');
        $stmt = $this->pdo->prepare("
            INSERT INTO warehouse_expenses (
                expense_number, warehouse_id, expense_type, linked_ref, description,
                amount_inr, status, submitted_by_id, submitted_by_name
            ) VALUES (?, ?, ?, ?, ?, ?, 'Submitted', ?, ?)
        ");
        $stmt->execute([
            $expNo,
            $whId,
            $data['expense_type'] ?? 'Delivery_Expense',
            trim((string)($data['linked_ref'] ?? '')) ?: null,
            $desc,
            round($amount, 2),
            (int)($user['id'] ?? 1),
            (string)($user['name'] ?? 'Staff'),
        ]);
        $id = (int)$this->pdo->lastInsertId();
        $res = $this->pdo->prepare("SELECT e.*, w.name AS warehouse_name FROM warehouse_expenses e JOIN warehouses w ON e.warehouse_id = w.id WHERE e.id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC);
    }

    public function decideExpense(int $id, string $decision, array $user): array
    {
        $status = strtoupper($decision) === 'APPROVE' || $decision === 'Approved' ? 'Approved' : 'Rejected';
        $stmt = $this->pdo->prepare("UPDATE warehouse_expenses SET status = ?, approved_by_id = ? WHERE id = ?");
        $stmt->execute([$status, (int)($user['id'] ?? 1), $id]);
        $res = $this->pdo->prepare("SELECT e.*, w.name AS warehouse_name FROM warehouse_expenses e JOIN warehouses w ON e.warehouse_id = w.id WHERE e.id = ?");
        $res->execute([$id]);
        $row = $res->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException("Expense #{$id} not found.");
        }
        return $row;
    }

    // =========================================================================
    // HELPERS
    // =========================================================================

    private function getDispatchById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT d.*, w.code AS warehouse_code, w.name AS warehouse_name, z.zone_name AS destination_zone_name
            FROM warehouse_dispatches d
            JOIN warehouses w ON d.warehouse_id = w.id
            LEFT JOIN zones z ON d.destination_zone_id = z.id
            WHERE d.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        return $row ?: null;
    }

    private function applyBinDelta(int $warehouseId, int $productId, string $binType, int $delta, float $weightDelta, int $userId, string $remarks): array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM inventory_bin_stock WHERE warehouse_id = ? AND product_id = ? AND bin_type = ? LIMIT 1");
        $stmt->execute([$warehouseId, $productId, $binType]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);

        if ($existing) {
            $newQty = (int)$existing['quantity'] + $delta;
            if ($newQty < 0) {
                throw new InvalidArgumentException("Insufficient stock in {$binType} bin (Available: {$existing['quantity']}, Requested change: {$delta}).");
            }
            $newWt = max(0.0, (float)$existing['weight_kg'] + $weightDelta);
            $upd = $this->pdo->prepare("UPDATE inventory_bin_stock SET quantity = ?, weight_kg = ?, remarks = ?, updated_by_id = ? WHERE id = ?");
            $upd->execute([$newQty, $newWt, $remarks, $userId, (int)$existing['id']]);
            $id = (int)$existing['id'];
        } else {
            if ($delta < 0) {
                throw new InvalidArgumentException("No stock available in {$binType} bin to deduct.");
            }
            $ins = $this->pdo->prepare("
                INSERT INTO inventory_bin_stock (warehouse_id, product_id, bin_type, quantity, weight_kg, remarks, updated_by_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            ");
            $ins->execute([$warehouseId, $productId, $binType, $delta, max(0.0, $weightDelta), $remarks, $userId]);
            $id = (int)$this->pdo->lastInsertId();
        }

        $res = $this->pdo->prepare("SELECT b.*, w.name AS warehouse_name, p.sku, p.name AS product_name FROM inventory_bin_stock b JOIN warehouses w ON b.warehouse_id = w.id JOIN products p ON b.product_id = p.id WHERE b.id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC);
    }

    private function syncProductStockFromBins(int $productId): void
    {
        $stmt = $this->pdo->prepare("SELECT COALESCE(SUM(quantity), 0) FROM inventory_bin_stock WHERE product_id = ? AND bin_type = 'GOOD_STOCK'");
        $stmt->execute([$productId]);
        $goodTotal = (int)$stmt->fetchColumn();
        $this->pdo->prepare("UPDATE products SET stock_quantity = ? WHERE id = ?")->execute([$goodTotal, $productId]);
        \App\Core\Cache\CacheManager::delete('products:all');
    }

    private function getWarehouseName(int $warehouseId): string
    {
        $stmt = $this->pdo->prepare("SELECT name FROM warehouses WHERE id = ? LIMIT 1");
        $stmt->execute([$warehouseId]);
        return (string)($stmt->fetchColumn() ?: "Warehouse #{$warehouseId}");
    }

    private function getProductCatalogStock(int $productId): int
    {
        $stmt = $this->pdo->prepare("SELECT COALESCE(stock_quantity, 0) FROM products WHERE id = ? LIMIT 1");
        $stmt->execute([$productId]);
        return (int)$stmt->fetchColumn();
    }

    private function getBinQuantity(int $warehouseId, int $productId, string $binType): int
    {
        $stmt = $this->pdo->prepare("SELECT COALESCE(quantity, 0) FROM inventory_bin_stock WHERE warehouse_id = ? AND product_id = ? AND bin_type = ? LIMIT 1");
        $stmt->execute([$warehouseId, $productId, $binType]);
        return (int)$stmt->fetchColumn();
    }

    private function findBestRateCard(int $warehouseId, ?int $destZoneId, ?int $courierId): ?array
    {
        $sql = "SELECT * FROM freight_rate_cards WHERE status = 'active' AND origin_warehouse_id = ?";
        $params = [$warehouseId];
        if ($destZoneId !== null) {
            $sql .= " AND (destination_zone_id = ? OR destination_zone_id IS NULL)";
            $params[] = $destZoneId;
        }
        if ($courierId !== null) {
            $sql .= " AND (courier_id = ? OR courier_id IS NULL)";
            $params[] = $courierId;
        }
        $sql .= " ORDER BY courier_id DESC, destination_zone_id DESC LIMIT 1";

        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rc = $stmt->fetch(PDO::FETCH_ASSOC);
        return $rc ?: null;
    }

    private function calculateRateCardCost(int $warehouseId, ?int $destZoneId, ?int $courierId, float $weightKg): ?float
    {
        $rc = $this->findBestRateCard($warehouseId, $destZoneId, $courierId);
        if (!$rc) {
            return null;
        }
        $extra = max(0.0, $weightKg - (float)$rc['base_weight_kg']);
        return round((float)$rc['base_rate_inr'] + ($extra * (float)$rc['per_kg_rate_inr']), 2);
    }

    private function allocateFreightAcrossInvoices(array $invoices, float $totalFreight, string $method): array
    {
        if (empty($invoices)) {
            return [];
        }
        $count = count($invoices);
        $totalVal = 0.0;
        foreach ($invoices as $inv) {
            $totalVal += max(0.0, (float)($inv['invoice_value'] ?? 0));
        }

        $out = [];
        $allocatedSum = 0.0;
        foreach ($invoices as $idx => $inv) {
            $isLast = ($idx === $count - 1);
            if ($isLast) {
                $alloc = round($totalFreight - $allocatedSum, 2);
            } elseif ($method === 'VALUE' && $totalVal > 0) {
                $ratio = max(0.0, (float)($inv['invoice_value'] ?? 0)) / $totalVal;
                $alloc = round($totalFreight * $ratio, 2);
                $allocatedSum += $alloc;
            } else {
                $alloc = round($totalFreight / $count, 2);
                $allocatedSum += $alloc;
            }
            $out[] = [
                'invoice_number' => (string)($inv['invoice_number'] ?? ("INV-" . ($idx + 1))),
                'contract_ref' => (string)($inv['contract_ref'] ?? ''),
                'invoice_value' => (float)($inv['invoice_value'] ?? 0),
                'allocated_freight' => $alloc,
            ];
        }
        return $out;
    }

    private function applyWarehouseScope(string &$sql, array &$params, array $user, string $alias = 'w'): void
    {
        if (empty($user['id'])) {
            return;
        }
        $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
        if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
            DataScopeService::applyScopeSql($sql, $params, $user, 'Inventory', [
                'zone_id' => "{$alias}.zone_id",
                'state_id' => "{$alias}.state_id",
                'city_id' => "{$alias}.city_id",
            ]);
        }
    }

    private function assertWarehouseAccess(int $warehouseId, array $user): void
    {
        if (empty($user['id'])) {
            return;
        }
        $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
        if ($scope['is_global'] || $scope['scope_mode'] === 'own_only') {
            return;
        }
        $stmt = $this->pdo->prepare("SELECT zone_id, state_id, city_id FROM warehouses WHERE id = ?");
        $stmt->execute([$warehouseId]);
        $wh = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$wh || !DataScopeService::canAccessLocationRecord($user, $wh, 'Inventory')) {
            throw new RuntimeException('Access denied: Warehouse is outside your assigned geographic data scope.', 403);
        }
    }

    private function nextSequence(string $table, string $prefix): string
    {
        $year = date('Y');
        $cnt = (int)$this->pdo->query("SELECT COALESCE(MAX(id), 0) FROM {$table}")->fetchColumn() + 1;
        return sprintf('%s-%s-%04d', $prefix, $year, $cnt);
    }

    private function placeholders(array $items): string
    {
        return implode(',', array_fill(0, count($items), '?'));
    }

    // =========================================================================
    // 10. PRODUCT CATEGORY MASTER
    // =========================================================================

    public function ensureProductCategoriesSeeded(): void
    {
        $cnt = (int)$this->pdo->query("SELECT COUNT(*) FROM product_categories")->fetchColumn();
        if ($cnt > 0) {
            return;
        }

        $defaults = [
            ['name' => 'Servers & Hardware', 'code' => 'SRV', 'description' => 'Rack servers, storage nodes & enterprise compute hardware'],
            ['name' => 'Power & Infrastructure', 'code' => 'PWR', 'description' => 'Online UPS systems, power conditioning & racks'],
            ['name' => 'Networking', 'code' => 'NET', 'description' => 'Switches, routers, firewalls & structured cabling'],
            ['name' => 'Industrial Components', 'code' => 'IND', 'description' => 'Industrial IoT gateways, sensors & controllers'],
            ['name' => 'Software & Cloud', 'code' => 'SW', 'description' => 'Enterprise ERP licenses, monitoring & cloud subscriptions'],
            ['name' => 'Battery Bank', 'code' => 'BAT', 'description' => 'SMF/VRLA & Lithium battery banks for UPS backup'],
            ['name' => 'Spares & Consumables', 'code' => 'SPR', 'description' => 'Field replacement PCBs, IGBTs, fans & consumables'],
        ];

        // Also include any distinct category already present in products table
        try {
            $existing = $this->pdo->query("SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND TRIM(category) != '' ORDER BY category ASC")->fetchAll(PDO::FETCH_COLUMN);
            $knownNames = array_map(fn($d) => strtolower($d['name']), $defaults);
            foreach ($existing as $catName) {
                $trimmed = trim((string)$catName);
                if ($trimmed !== '' && !in_array(strtolower($trimmed), $knownNames, true)) {
                    $defaults[] = [
                        'name' => $trimmed,
                        'code' => strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $trimmed), 0, 4) ?: 'CAT'),
                        'description' => 'Imported from existing product catalog',
                    ];
                    $knownNames[] = strtolower($trimmed);
                }
            }
        } catch (\Throwable $t) {
            // Safe fallback
        }

        $ins = $this->pdo->prepare("INSERT INTO product_categories (name, code, description, status) VALUES (?, ?, ?, 'active')");
        foreach ($defaults as $d) {
            try {
                $ins->execute([$d['name'], $d['code'], $d['description']]);
            } catch (\Throwable $t) {
                // Ignore duplicate name if raced
            }
        }
    }

    public function getProductCategories(array $filters = []): array
    {
        $this->ensureProductCategoriesSeeded();

        $where = '1=1';
        $params = [];
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $where .= ' AND c.status = ?';
            $params[] = trim((string)$filters['status']);
        }
        if (!empty($filters['search'])) {
            $term = '%' . trim((string)$filters['search']) . '%';
            $where .= ' AND (c.name LIKE ? OR c.code LIKE ? OR c.description LIKE ?)';
            array_push($params, $term, $term, $term);
        }

        $stmt = $this->pdo->prepare("
            SELECT c.*,
                   (SELECT COUNT(*) FROM products p WHERE p.category = c.name) AS product_count
            FROM product_categories c
            WHERE {$where}
            ORDER BY c.name ASC
        ");
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public function createProductCategory(array $data, array $user): array
    {
        $this->ensureProductCategoriesSeeded();
        $name = trim((string)($data['name'] ?? ''));
        if ($name === '') {
            throw new InvalidArgumentException('Category name is required.');
        }

        $dup = $this->pdo->prepare("SELECT COUNT(*) FROM product_categories WHERE LOWER(name) = LOWER(?)");
        $dup->execute([$name]);
        if ((int)$dup->fetchColumn() > 0) {
            throw new InvalidArgumentException("Category '{$name}' already exists.");
        }

        $code = strtoupper(trim((string)($data['code'] ?? '')));
        if ($code === '') {
            $code = strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $name), 0, 6) ?: 'CAT');
        }
        $description = trim((string)($data['description'] ?? '')) ?: null;
        $status = (isset($data['status']) && $data['status'] === 'inactive') ? 'inactive' : 'active';

        $stmt = $this->pdo->prepare("
            INSERT INTO product_categories (name, code, description, status)
            VALUES (?, ?, ?, ?)
        ");
        $stmt->execute([$name, $code, $description, $status]);
        $id = (int)$this->pdo->lastInsertId();

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'Admin'), (string)($user['role'] ?? 'admin'), 'CREATE_PRODUCT_CATEGORY', 'ProductCategory', (string)$id, null, ['name' => $name, 'code' => $code]);

        $res = $this->pdo->prepare("SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category = c.name) AS product_count FROM product_categories c WHERE c.id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public function updateProductCategory(int $id, array $data, array $user): array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM product_categories WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            throw new InvalidArgumentException("Product category #{$id} not found.");
        }

        $name = trim((string)($data['name'] ?? $existing['name']));
        if ($name === '') {
            throw new InvalidArgumentException('Category name cannot be empty.');
        }

        $dup = $this->pdo->prepare("SELECT COUNT(*) FROM product_categories WHERE LOWER(name) = LOWER(?) AND id != ?");
        $dup->execute([$name, $id]);
        if ((int)$dup->fetchColumn() > 0) {
            throw new InvalidArgumentException("Another category named '{$name}' already exists.");
        }

        $code = array_key_exists('code', $data)
            ? strtoupper(trim((string)$data['code']))
            : (string)$existing['code'];
        $description = array_key_exists('description', $data)
            ? (trim((string)$data['description']) ?: null)
            : $existing['description'];
        $status = isset($data['status']) && in_array($data['status'], ['active', 'inactive'], true)
            ? $data['status']
            : (string)$existing['status'];

        $this->pdo->beginTransaction();
        try {
            $upd = $this->pdo->prepare("UPDATE product_categories SET name = ?, code = ?, description = ?, status = ? WHERE id = ?");
            $upd->execute([$name, $code ?: null, $description, $status, $id]);

            if ($name !== (string)$existing['name']) {
                $this->pdo->prepare("UPDATE products SET category = ?, updated_at = ? WHERE category = ?")
                    ->execute([$name, date('Y-m-d H:i:s'), (string)$existing['name']]);
                \App\Core\Cache\CacheManager::delete('products:all');
            }
            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'Admin'), (string)($user['role'] ?? 'admin'), 'UPDATE_PRODUCT_CATEGORY', 'ProductCategory', (string)$id, $existing, ['name' => $name, 'code' => $code, 'status' => $status]);

        $res = $this->pdo->prepare("SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category = c.name) AS product_count FROM product_categories c WHERE c.id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public function deleteProductCategory(int $id, array $user): void
    {
        $stmt = $this->pdo->prepare("SELECT * FROM product_categories WHERE id = ? LIMIT 1");
        $stmt->execute([$id]);
        $existing = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            throw new InvalidArgumentException("Product category #{$id} not found.");
        }

        $cntStmt = $this->pdo->prepare("SELECT COUNT(*) FROM products WHERE category = ?");
        $cntStmt->execute([$existing['name']]);
        $inUse = (int)$cntStmt->fetchColumn();
        if ($inUse > 0) {
            throw new InvalidArgumentException("Cannot delete '{$existing['name']}' because {$inUse} product(s) use it. Set status to Inactive instead.");
        }

        $this->pdo->prepare("DELETE FROM product_categories WHERE id = ?")->execute([$id]);
        AuditLog::log((int)($user['id'] ?? 1), (string)($user['name'] ?? 'Admin'), (string)($user['role'] ?? 'admin'), 'DELETE_PRODUCT_CATEGORY', 'ProductCategory', (string)$id, $existing, null);
    }
}
