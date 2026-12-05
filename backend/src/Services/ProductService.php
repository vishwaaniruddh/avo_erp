<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Product;

class ProductService
{
    private const CACHE_KEY_ALL = 'products:all';

    public static function getAll(): array
    {
        $cached = CacheManager::get(self::CACHE_KEY_ALL);
        if ($cached !== null) {
            return $cached;
        }

        $products = Product::all('id ASC');
        CacheManager::set(self::CACHE_KEY_ALL, $products, 300); // 5 min TTL
        return $products;
    }

    private static function buildFilterQuery(string $search = '', array $filters = []): array
    {
        $where = '1=1';
        $params = [];

        if ($search !== '') {
            $where .= ' AND (name LIKE :search OR sku LIKE :search OR category LIKE :search OR description LIKE :search)';
            $params[':search'] = "%{$search}%";
        }

        $category = trim((string) ($filters['category'] ?? ''));
        if ($category !== '' && strtoupper($category) !== 'ALL') {
            $where .= ' AND category = :category';
            $params[':category'] = $category;
        }

        $stockStatus = trim((string) ($filters['stock_status'] ?? ''));
        if ($stockStatus === 'in_stock') {
            $where .= ' AND stock_quantity > 0';
        } elseif ($stockStatus === 'low_stock') {
            $where .= ' AND stock_quantity > 0 AND stock_quantity <= reorder_level';
        } elseif ($stockStatus === 'out_of_stock') {
            $where .= ' AND stock_quantity <= 0';
        }

        $unit = trim((string) ($filters['unit'] ?? ''));
        if ($unit !== '' && strtoupper($unit) !== 'ALL') {
            $where .= ' AND unit = :unit';
            $params[':unit'] = $unit;
        }

        $sortMap = [
            'id_asc' => 'id ASC',
            'name_asc' => 'name ASC, id ASC',
            'name_desc' => 'name DESC, id ASC',
            'stock_desc' => 'stock_quantity DESC, id ASC',
            'stock_asc' => 'stock_quantity ASC, id ASC',
            'price_desc' => 'selling_price DESC, id ASC',
            'price_asc' => 'selling_price ASC, id ASC',
        ];
        $sortKey = trim((string) ($filters['sort'] ?? 'id_asc'));
        $orderBy = $sortMap[$sortKey] ?? 'id ASC';

        return [$where, $params, $orderBy];
    }

    public static function getPaginated(int $page = 1, int $limit = 10, string $search = '', array $filters = []): array
    {
        [$where, $params, $orderBy] = self::buildFilterQuery($search, $filters);
        return Product::paginate($page, $limit, $where, $params, $orderBy);
    }

    public static function getFilteredAll(string $search = '', array $filters = []): array
    {
        [$where, $params, $orderBy] = self::buildFilterQuery($search, $filters);
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare("SELECT * FROM products WHERE {$where} ORDER BY {$orderBy}");
        $stmt->execute($params);
        return $stmt->fetchAll(\PDO::FETCH_ASSOC);
    }

    public static function getById(int $id): ?array
    {
        return Product::find($id);
    }

    public static function create(array $data, array $user): array
    {
        // Validation
        if (empty($data['sku']) || empty($data['name'])) {
            throw new \InvalidArgumentException('Product SKU and Name are required');
        }

        if (Product::findBySku($data['sku'])) {
            throw new \InvalidArgumentException("Product with SKU '{$data['sku']}' already exists");
        }

        $insertData = [
            'sku' => trim($data['sku']),
            'name' => trim($data['name']),
            'description' => $data['description'] ?? null,
            'category' => $data['category'] ?? 'General',
            'cost_price' => max(0, (float) ($data['cost_price'] ?? 0)),
            'selling_price' => max(0, (float) ($data['selling_price'] ?? 0)),
            'tax_rate' => max(0, (float) ($data['tax_rate'] ?? 10.0)),
            'stock_quantity' => max(0, (int) ($data['stock_quantity'] ?? 0)),
            'reorder_level' => max(0, (int) ($data['reorder_level'] ?? 10)),
            'unit' => $data['unit'] ?? 'pcs',
        ];

        $id = Product::insert($insertData);
        CacheManager::delete(self::CACHE_KEY_ALL);

        AuditLog::log(
            $user['id'],
            $user['name'],
            $user['role'],
            'CREATE',
            'Product',
            (string) $id,
            null,
            $insertData
        );

        if ($insertData['stock_quantity'] > 0) {
            InventoryAuditService::recordMovement(Database::getConnection(), [
                'product_id' => $id,
                'product_sku' => $insertData['sku'],
                'product_name' => $insertData['name'],
                'warehouse_id' => !empty($data['warehouse_id']) ? (int) $data['warehouse_id'] : null,
                'movement_type' => 'OPENING_STOCK',
                'direction' => 'IN',
                'moved_qty' => $insertData['stock_quantity'],
                'quantity_delta' => $insertData['stock_quantity'],
                'stock_before' => 0,
                'stock_after' => $insertData['stock_quantity'],
                'source_location' => 'Initial Product Registration',
                'destination_location' => 'Product Catalog Stock Pool',
                'reference_type' => 'ProductCatalog',
                'reference_id' => 'SKU-' . $insertData['sku'],
                'reason' => 'Initial opening catalog stock balance',
                'unit_cost_snapshot' => $insertData['cost_price'],
                'performed_by_id' => (int) ($user['id'] ?? 1),
                'performed_by_name' => (string) ($user['name'] ?? 'User'),
                'performed_by_role' => (string) ($user['role'] ?? 'admin'),
            ]);
        }

        return Product::find($id);
    }

    public static function update(int $id, array $data, array $user): array
    {
        $existing = Product::find($id);
        if (!$existing) {
            throw new \RuntimeException('Product not found');
        }

        $updateData = [];
        $fields = ['name', 'description', 'category', 'cost_price', 'selling_price', 'tax_rate', 'stock_quantity', 'reorder_level', 'unit'];
        foreach ($fields as $field) {
            if (isset($data[$field])) {
                $updateData[$field] = $data[$field];
            }
        }
        $updateData['updated_at'] = date('Y-m-d H:i:s');

        Product::update($id, $updateData);
        CacheManager::delete(self::CACHE_KEY_ALL);

        AuditLog::log(
            $user['id'],
            $user['name'],
            $user['role'],
            'UPDATE',
            'Product',
            (string) $id,
            $existing,
            $updateData
        );

        if (isset($updateData['stock_quantity']) && (int) $updateData['stock_quantity'] !== (int) $existing['stock_quantity']) {
            $oldQty = (int) $existing['stock_quantity'];
            $newQty = (int) $updateData['stock_quantity'];
            $delta = $newQty - $oldQty;
            InventoryAuditService::recordMovement(Database::getConnection(), [
                'product_id' => $id,
                'product_sku' => $existing['sku'],
                'product_name' => $updateData['name'] ?? $existing['name'],
                'warehouse_id' => null,
                'movement_type' => 'CATALOG_DIRECT_EDIT',
                'direction' => $delta >= 0 ? 'IN' : 'OUT',
                'moved_qty' => abs($delta),
                'quantity_delta' => $delta,
                'stock_before' => $oldQty,
                'stock_after' => $newQty,
                'source_location' => $delta >= 0 ? 'Product Edit Override' : 'Product Catalog Stock Pool',
                'destination_location' => $delta >= 0 ? 'Product Catalog Stock Pool' : 'Product Edit Override',
                'reference_type' => 'ProductCatalog',
                'reference_id' => 'SKU-' . $existing['sku'],
                'reason' => 'Direct catalog product record edit',
                'performed_by_id' => (int) ($user['id'] ?? 1),
                'performed_by_name' => (string) ($user['name'] ?? 'User'),
                'performed_by_role' => (string) ($user['role'] ?? 'admin'),
            ]);
        }

        return Product::find($id);
    }

    public static function updateStock(
        int $productId,
        int $quantityDelta,
        array $user,
        string $reason = 'Manual adjustment',
        array $meta = []
    ): array {
        $product = Product::find($productId);
        if (!$product) {
            throw new \RuntimeException('Product not found');
        }

        $oldStock = (int) $product['stock_quantity'];
        $newStock = $oldStock + $quantityDelta;
        if ($newStock < 0) {
            throw new \InvalidArgumentException("Cannot reduce stock below zero. Current: {$oldStock}, requested change: {$quantityDelta}");
        }

        $pdo = Database::getConnection();
        $warehouseId = !empty($meta['warehouse_id']) ? (int) $meta['warehouse_id'] : null;
        $warehouseName = null;
        $binBefore = null;
        $binAfter = null;

        $rawType = strtoupper(trim((string) ($meta['movement_type'] ?? '')));
        $allowedTypes = [
            'MANUAL_ADJUSTMENT',
            'GRN_INWARD',
            'DISPATCH_OUTWARD',
            'DAMAGE_WRITE_OFF',
            'PHYSICAL_AUDIT_COUNT',
            'SALES_RETURN',
            'OPENING_STOCK',
        ];
        $movementType = in_array($rawType, $allowedTypes, true) ? $rawType : 'MANUAL_ADJUSTMENT';
        $refId = trim((string) ($meta['reference_id'] ?? '')) ?: null;
        $direction = $quantityDelta >= 0 ? 'IN' : 'OUT';
        $cleanReason = trim($reason) !== '' ? trim($reason) : 'Manual adjustment';

        $pdo->beginTransaction();
        try {
            if ($warehouseId !== null && $warehouseId > 0) {
                $wStmt = $pdo->prepare("SELECT id, name, zone_id, state_id, city_id FROM warehouses WHERE id = ? LIMIT 1");
                $wStmt->execute([$warehouseId]);
                $wh = $wStmt->fetch(\PDO::FETCH_ASSOC);
                if (!$wh) {
                    throw new \InvalidArgumentException("Warehouse #{$warehouseId} not found.");
                }
                if (!empty($user['id'])) {
                    $scope = DataScopeService::resolveEffectiveScope($user, 'Inventory');
                    if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $wh, 'Inventory')) {
                        throw new \RuntimeException('Access denied: Warehouse is outside your assigned geographic data scope.', 403);
                    }
                }
                $warehouseName = (string) $wh['name'];

                $bStmt = $pdo->prepare("SELECT * FROM inventory_bin_stock WHERE warehouse_id = ? AND product_id = ? AND bin_type = 'GOOD_STOCK' LIMIT 1");
                $bStmt->execute([$warehouseId, $productId]);
                $binRow = $bStmt->fetch(\PDO::FETCH_ASSOC);
                $binBefore = $binRow ? (int) $binRow['quantity'] : 0;
                $binAfter = $binBefore + $quantityDelta;
                if ($binAfter < 0) {
                    throw new \InvalidArgumentException("Insufficient GOOD_STOCK in {$warehouseName} (Available: {$binBefore}, Requested change: {$quantityDelta}).");
                }

                $remarkNote = "{$movementType}: {$cleanReason}" . ($refId ? " ({$refId})" : '');
                if ($binRow) {
                    $pdo->prepare("UPDATE inventory_bin_stock SET quantity = ?, remarks = ?, updated_by_id = ?, updated_at = ? WHERE id = ?")
                        ->execute([$binAfter, $remarkNote, (int) ($user['id'] ?? 1), date('Y-m-d H:i:s'), (int) $binRow['id']]);
                } else {
                    $pdo->prepare("INSERT INTO inventory_bin_stock (warehouse_id, product_id, bin_type, quantity, weight_kg, remarks, updated_by_id) VALUES (?, ?, 'GOOD_STOCK', ?, 0, ?, ?)")
                        ->execute([$warehouseId, $productId, $binAfter, $remarkNote, (int) ($user['id'] ?? 1)]);
                }
            }

            Product::update($productId, [
                'stock_quantity' => $newStock,
                'updated_at' => date('Y-m-d H:i:s'),
            ]);

            $poolLabel = $warehouseName ? "{$warehouseName} · GOOD_STOCK" : 'Product Catalog Stock Pool';
            $sourceLoc = trim((string) ($meta['source_location'] ?? ''));
            $destLoc = trim((string) ($meta['destination_location'] ?? ''));

            if ($sourceLoc === '' || $destLoc === '') {
                if ($direction === 'IN') {
                    $destLoc = $destLoc !== '' ? $destLoc : $poolLabel;
                    if ($sourceLoc === '') {
                        $sourceLoc = match ($movementType) {
                            'GRN_INWARD' => 'GRN / Purchase Receipt' . ($refId ? " ({$refId})" : ''),
                            'SALES_RETURN' => 'Customer / RMA Return' . ($refId ? " ({$refId})" : ''),
                            'PHYSICAL_AUDIT_COUNT' => 'Physical Cycle Count Surplus',
                            'OPENING_STOCK' => 'Opening Balance Entry',
                            default => 'Manual Restock Entry' . ($refId ? " ({$refId})" : ''),
                        };
                    }
                } else {
                    $sourceLoc = $sourceLoc !== '' ? $sourceLoc : $poolLabel;
                    if ($destLoc === '') {
                        $destLoc = match ($movementType) {
                            'DISPATCH_OUTWARD' => 'Customer Dispatch Outward' . ($refId ? " ({$refId})" : ''),
                            'DAMAGE_WRITE_OFF' => 'Damage / Shrinkage Write-Off' . ($refId ? " ({$refId})" : ''),
                            'PHYSICAL_AUDIT_COUNT' => 'Physical Cycle Count Deficit',
                            default => 'Manual Stock Deduction' . ($refId ? " ({$refId})" : ''),
                        };
                    }
                }
            }

            InventoryAuditService::recordMovement($pdo, [
                'product_id' => $productId,
                'product_sku' => $product['sku'],
                'product_name' => $product['name'],
                'warehouse_id' => $warehouseId,
                'warehouse_name' => $warehouseName,
                'movement_type' => $movementType,
                'direction' => $direction,
                'moved_qty' => abs($quantityDelta),
                'quantity_delta' => $quantityDelta,
                'stock_before' => $oldStock,
                'stock_after' => $newStock,
                'bin_before' => $binBefore,
                'bin_after' => $binAfter,
                'source_location' => $sourceLoc,
                'destination_location' => $destLoc,
                'source_bin' => ($warehouseId && $direction === 'OUT') ? 'GOOD_STOCK' : null,
                'destination_bin' => ($warehouseId && $direction === 'IN') ? 'GOOD_STOCK' : null,
                'reference_type' => $warehouseId ? 'WarehouseCatalogSync' : 'ProductCatalog',
                'reference_id' => $refId ?: ('ADJ-' . date('Ymd-His')),
                'reason' => $cleanReason,
                'unit_cost_snapshot' => (float) ($product['cost_price'] ?? 0),
                'performed_by_id' => (int) ($user['id'] ?? 1),
                'performed_by_name' => (string) ($user['name'] ?? 'User'),
                'performed_by_role' => (string) ($user['role'] ?? 'admin'),
            ]);

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        CacheManager::delete(self::CACHE_KEY_ALL);

        AuditLog::log(
            $user['id'],
            $user['name'],
            $user['role'],
            'STOCK_ADJUSTMENT',
            'Product',
            (string) $productId,
            ['old_stock' => $oldStock, 'warehouse_id' => $warehouseId, 'bin_before' => $binBefore],
            [
                'new_stock' => $newStock,
                'delta' => $quantityDelta,
                'reason' => $cleanReason,
                'movement_type' => $movementType,
                'warehouse_name' => $warehouseName,
                'reference_id' => $refId,
            ]
        );

        return Product::find($productId);
    }
}

