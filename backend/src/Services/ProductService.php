<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Product;

class ProductService
{
    private const CACHE_KEY_ALL = 'products:all';
    private static bool $priceHistorySchemaEnsured = false;

    public static function ensurePriceHistorySchema(?\PDO $pdo = null): void
    {
        if (self::$priceHistorySchemaEnsured) {
            return;
        }
        $pdo = $pdo ?? Database::getConnection();
        $driver = (string) $pdo->getAttribute(\PDO::ATTR_DRIVER_NAME);
        $pk = ($driver === 'mysql')
            ? 'INT NOT NULL AUTO_INCREMENT PRIMARY KEY'
            : 'INTEGER PRIMARY KEY AUTOINCREMENT';

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS product_price_history (
                id {$pk},
                product_id INT NOT NULL,
                change_source VARCHAR(40) NOT NULL DEFAULT 'STOCK_INWARD',
                pricing_strategy VARCHAR(30) NOT NULL DEFAULT 'latest_batch',
                qty_before INT NOT NULL DEFAULT 0,
                qty_delta INT NOT NULL DEFAULT 0,
                qty_after INT NOT NULL DEFAULT 0,
                old_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                new_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                applied_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                old_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                new_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                applied_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                weighted_avg_cost DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                weighted_avg_selling DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                reference_id VARCHAR(100) NULL,
                reason TEXT NULL,
                changed_by_id INT NULL,
                changed_by_name VARCHAR(120) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");
        if ($driver === 'sqlite') {
            $pdo->exec("CREATE INDEX IF NOT EXISTS idx_pph_product ON product_price_history (product_id, id)");
        } else {
            $idxStmt = $pdo->prepare("SHOW INDEX FROM product_price_history WHERE Key_name = 'idx_pph_product'");
            $idxStmt->execute();
            if (!$idxStmt->fetch()) {
                $pdo->exec("CREATE INDEX idx_pph_product ON product_price_history (product_id, id)");
            }
        }
        self::$priceHistorySchemaEnsured = true;
    }

    private static function recordPriceHistory(\PDO $pdo, array $entry): void
    {
        $stmt = $pdo->prepare("
            INSERT INTO product_price_history (
                product_id, change_source, pricing_strategy,
                qty_before, qty_delta, qty_after,
                old_cost_price, new_cost_price, applied_cost_price,
                old_selling_price, new_selling_price, applied_selling_price,
                weighted_avg_cost, weighted_avg_selling,
                reference_id, reason, changed_by_id, changed_by_name
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            (int) $entry['product_id'],
            (string) ($entry['change_source'] ?? 'STOCK_INWARD'),
            (string) ($entry['pricing_strategy'] ?? 'latest_batch'),
            (int) ($entry['qty_before'] ?? 0),
            (int) ($entry['qty_delta'] ?? 0),
            (int) ($entry['qty_after'] ?? 0),
            round((float) ($entry['old_cost_price'] ?? 0), 2),
            round((float) ($entry['new_cost_price'] ?? 0), 2),
            round((float) ($entry['applied_cost_price'] ?? 0), 2),
            round((float) ($entry['old_selling_price'] ?? 0), 2),
            round((float) ($entry['new_selling_price'] ?? 0), 2),
            round((float) ($entry['applied_selling_price'] ?? 0), 2),
            round((float) ($entry['weighted_avg_cost'] ?? 0), 2),
            round((float) ($entry['weighted_avg_selling'] ?? 0), 2),
            $entry['reference_id'] ?? null,
            $entry['reason'] ?? null,
            isset($entry['changed_by_id']) ? (int) $entry['changed_by_id'] : null,
            $entry['changed_by_name'] ?? 'User',
        ]);
    }

    public static function getPriceHistory(int $productId): array
    {
        $product = Product::find($productId);
        if (!$product) {
            throw new \RuntimeException("Product #{$productId} not found");
        }
        $pdo = Database::getConnection();
        self::ensurePriceHistorySchema($pdo);
        $stmt = $pdo->prepare("
            SELECT *
            FROM product_price_history
            WHERE product_id = ?
            ORDER BY id DESC
            LIMIT 50
        ");
        $stmt->execute([$productId]);
        return $stmt->fetchAll(\PDO::FETCH_ASSOC);
    }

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
            $term = "%{$search}%";
            $where .= ' AND (name LIKE :search_name OR sku LIKE :search_sku OR category LIKE :search_cat OR description LIKE :search_desc)';
            $params[':search_name'] = $term;
            $params[':search_sku'] = $term;
            $params[':search_cat'] = $term;
            $params[':search_desc'] = $term;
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

        $pdo = Database::getConnection();
        self::ensurePriceHistorySchema($pdo);

        $id = Product::insert($insertData);
        CacheManager::delete(self::CACHE_KEY_ALL);

        if ($insertData['cost_price'] > 0 || $insertData['selling_price'] > 0) {
            self::recordPriceHistory($pdo, [
                'product_id' => $id,
                'change_source' => 'INITIAL_CREATE',
                'pricing_strategy' => 'initial',
                'qty_before' => 0,
                'qty_delta' => $insertData['stock_quantity'],
                'qty_after' => $insertData['stock_quantity'],
                'old_cost_price' => 0,
                'new_cost_price' => $insertData['cost_price'],
                'applied_cost_price' => $insertData['cost_price'],
                'old_selling_price' => 0,
                'new_selling_price' => $insertData['selling_price'],
                'applied_selling_price' => $insertData['selling_price'],
                'weighted_avg_cost' => $insertData['cost_price'],
                'weighted_avg_selling' => $insertData['selling_price'],
                'reference_id' => 'SKU-' . $insertData['sku'],
                'reason' => 'Initial catalog product price registration',
                'changed_by_id' => (int) ($user['id'] ?? 1),
                'changed_by_name' => (string) ($user['name'] ?? 'User'),
            ]);
        }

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

        $pdo = Database::getConnection();
        self::ensurePriceHistorySchema($pdo);

        $updateData = [];
        if (isset($data['sku']) && trim((string) $data['sku']) !== '') {
            $newSku = strtoupper(trim((string) $data['sku']));
            if (strcasecmp($newSku, (string) $existing['sku']) !== 0) {
                $dup = Product::findBySku($newSku);
                if ($dup && (int) $dup['id'] !== $id) {
                    throw new \InvalidArgumentException("Another product with SKU '{$newSku}' already exists.");
                }
                $updateData['sku'] = $newSku;
            }
        }

        $fields = ['name', 'description', 'category', 'cost_price', 'selling_price', 'tax_rate', 'stock_quantity', 'reorder_level', 'unit'];
        foreach ($fields as $field) {
            if (array_key_exists($field, $data) && $data[$field] !== null) {
                $updateData[$field] = in_array($field, ['cost_price', 'selling_price', 'tax_rate'], true)
                    ? max(0, (float) $data[$field])
                    : (in_array($field, ['stock_quantity', 'reorder_level'], true)
                        ? max(0, (int) $data[$field])
                        : $data[$field]);
            }
        }
        $updateData['updated_at'] = date('Y-m-d H:i:s');

        Product::update($id, $updateData);
        CacheManager::delete(self::CACHE_KEY_ALL);

        $oldCost = round((float) ($existing['cost_price'] ?? 0), 2);
        $oldSelling = round((float) ($existing['selling_price'] ?? 0), 2);
        $newCost = isset($updateData['cost_price']) ? round((float) $updateData['cost_price'], 2) : $oldCost;
        $newSelling = isset($updateData['selling_price']) ? round((float) $updateData['selling_price'], 2) : $oldSelling;

        if (abs($newCost - $oldCost) >= 0.005 || abs($newSelling - $oldSelling) >= 0.005) {
            $currQty = isset($updateData['stock_quantity']) ? (int) $updateData['stock_quantity'] : (int) $existing['stock_quantity'];
            self::recordPriceHistory($pdo, [
                'product_id' => $id,
                'change_source' => 'DIRECT_EDIT',
                'pricing_strategy' => 'direct_edit',
                'qty_before' => $currQty,
                'qty_delta' => 0,
                'qty_after' => $currQty,
                'old_cost_price' => $oldCost,
                'new_cost_price' => $newCost,
                'applied_cost_price' => $newCost,
                'old_selling_price' => $oldSelling,
                'new_selling_price' => $newSelling,
                'applied_selling_price' => $newSelling,
                'weighted_avg_cost' => $newCost,
                'weighted_avg_selling' => $newSelling,
                'reference_id' => 'EDIT-' . date('Ymd-His'),
                'reason' => trim((string) ($data['price_change_reason'] ?? '')) ?: 'Direct product & price edit from Product Catalog',
                'changed_by_id' => (int) ($user['id'] ?? 1),
                'changed_by_name' => (string) ($user['name'] ?? 'User'),
            ]);
        }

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
        self::ensurePriceHistorySchema($pdo);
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

            $oldCost = round((float) ($product['cost_price'] ?? 0), 2);
            $oldSelling = round((float) ($product['selling_price'] ?? 0), 2);

            $hasNewCost = isset($meta['new_cost_price']) && $meta['new_cost_price'] !== '' && $meta['new_cost_price'] !== null && is_numeric($meta['new_cost_price']);
            $hasNewSelling = isset($meta['new_selling_price']) && $meta['new_selling_price'] !== '' && $meta['new_selling_price'] !== null && is_numeric($meta['new_selling_price']);
            $rawStrategy = strtolower(trim((string) ($meta['price_mode'] ?? 'latest_batch')));
            $priceStrategy = in_array($rawStrategy, ['latest_batch', 'weighted_avg', 'lot_only'], true)
                ? $rawStrategy
                : 'latest_batch';

            $productUpdate = [
                'stock_quantity' => $newStock,
                'updated_at' => date('Y-m-d H:i:s'),
            ];

            $snapshotCost = $oldCost;
            if ($quantityDelta > 0 && ($hasNewCost || $hasNewSelling)) {
                $batchCost = $hasNewCost ? round(max(0, (float) $meta['new_cost_price']), 2) : $oldCost;
                $batchSelling = $hasNewSelling ? round(max(0, (float) $meta['new_selling_price']), 2) : $oldSelling;
                $snapshotCost = $hasNewCost ? $batchCost : $oldCost;

                $weightedCost = ($oldStock > 0 && $oldCost > 0)
                    ? round((($oldStock * $oldCost) + ($quantityDelta * $batchCost)) / max(1, $newStock), 2)
                    : $batchCost;
                $weightedSelling = ($oldStock > 0 && $oldSelling > 0)
                    ? round((($oldStock * $oldSelling) + ($quantityDelta * $batchSelling)) / max(1, $newStock), 2)
                    : $batchSelling;

                if ($priceStrategy === 'weighted_avg') {
                    $appliedCost = $hasNewCost ? $weightedCost : $oldCost;
                    $appliedSelling = $hasNewSelling ? $weightedSelling : $oldSelling;
                } elseif ($priceStrategy === 'lot_only') {
                    $appliedCost = $oldCost;
                    $appliedSelling = $oldSelling;
                } else {
                    $appliedCost = $hasNewCost ? $batchCost : $oldCost;
                    $appliedSelling = $hasNewSelling ? $batchSelling : $oldSelling;
                }

                if ($hasNewCost) {
                    $productUpdate['cost_price'] = $appliedCost;
                }
                if ($hasNewSelling) {
                    $productUpdate['selling_price'] = $appliedSelling;
                }

                self::recordPriceHistory($pdo, [
                    'product_id' => $productId,
                    'change_source' => 'STOCK_INWARD',
                    'pricing_strategy' => $priceStrategy,
                    'qty_before' => $oldStock,
                    'qty_delta' => $quantityDelta,
                    'qty_after' => $newStock,
                    'old_cost_price' => $oldCost,
                    'new_cost_price' => $batchCost,
                    'applied_cost_price' => $appliedCost,
                    'old_selling_price' => $oldSelling,
                    'new_selling_price' => $batchSelling,
                    'applied_selling_price' => $appliedSelling,
                    'weighted_avg_cost' => $weightedCost,
                    'weighted_avg_selling' => $weightedSelling,
                    'reference_id' => $refId ?: ('ADJ-' . date('Ymd-His')),
                    'reason' => $cleanReason,
                    'changed_by_id' => (int) ($user['id'] ?? 1),
                    'changed_by_name' => (string) ($user['name'] ?? 'User'),
                ]);
            }

            Product::update($productId, $productUpdate);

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
                'unit_cost_snapshot' => $snapshotCost,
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

