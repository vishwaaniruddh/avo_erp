<?php

declare(strict_types=1);

/**
 * Idempotent importer for legacy AVO Service product categories and products
 * from `avoservice_avoserviservice` (`assets`, `assets_make`, `assets_specification`)
 * into `avo_erp` (`product_categories`, `products`).
 *
 * Usage: php backend/database/import_legacy_products.php
 */

require_once __DIR__ . '/../vendor/autoload.php';

use App\Core\Cache\CacheManager;
use App\Core\Database;

$erpPdo = Database::getConnection();

$legacyPdo = new PDO(
    'mysql:host=127.0.0.1;dbname=avoservice_avoserviservice;charset=utf8mb4',
    'root',
    '',
    [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]
);

$categoryCodeMap = [
    'UPS' => 'UPS',
    'Battery' => 'BATT',
    'Stabilizer' => 'STAB',
    'Isolation Transformer' => 'ISOT',
    'AVR' => 'AVR',
    'Solar' => 'SOL',
    'SPD' => 'SPD',
    'Misc. / Others' => 'MISC',
    'Spare Parts' => 'SPAR',
    'Services' => 'SVC',
    'Lithium Battery' => 'LBAT',
    'Old Battery' => 'OBAT',
    'Battery Cabinet / Rack' => 'BCAB',
];

$unitMap = [
    'Services' => 'service',
    'Spare Parts' => 'pcs',
    'SPD' => 'pcs',
    'Misc. / Others' => 'pcs',
];

$legacyAssets = $legacyPdo->query("SELECT assets_id, assets_name FROM assets ORDER BY assets_id ASC")->fetchAll();
$legacySpecs = $legacyPdo->query("
    SELECT
        s.ass_spc_id,
        s.assets_id,
        s.name,
        s.company_name,
        s.price,
        s.make_id,
        a.assets_name,
        m.asset_make
    FROM assets_specification s
    LEFT JOIN assets a ON a.assets_id = s.assets_id
    LEFT JOIN assets_make m ON m.id = s.make_id
    WHERE s.status = 1
    ORDER BY s.ass_spc_id ASC
")->fetchAll();

$catStmt = $erpPdo->prepare("
    INSERT INTO product_categories (name, code, description, status)
    VALUES (?, ?, ?, 'active')
    ON DUPLICATE KEY UPDATE
        code = VALUES(code),
        description = VALUES(description),
        status = 'active'
");

$prodStmt = $erpPdo->prepare("
    INSERT INTO products (
        sku, name, description, category,
        cost_price, selling_price, tax_rate,
        stock_quantity, reorder_level, unit
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 10, ?)
    ON DUPLICATE KEY UPDATE
        name = VALUES(name),
        description = VALUES(description),
        category = VALUES(category),
        unit = VALUES(unit)
");

$catSynced = 0;
$prodSynced = 0;

$erpPdo->beginTransaction();
try {
    foreach ($legacyAssets as $asset) {
        $catName = trim((string) ($asset['assets_name'] ?? ''));
        if ($catName === '') {
            continue;
        }
        $code = $categoryCodeMap[$catName]
            ?? strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $catName) ?: 'CAT', 0, 6));
        $desc = 'Imported from legacy AVO Service assets master (ID #' . (int) $asset['assets_id'] . ')';
        $catStmt->execute([$catName, $code, $desc]);
        $catSynced++;
    }

    foreach ($legacySpecs as $spec) {
        $specId = (int) $spec['ass_spc_id'];
        $name = trim((string) ($spec['name'] ?? ''));
        if ($name === '') {
            continue;
        }
        if (mb_strlen($name, 'UTF-8') > 150) {
            $name = mb_substr($name, 0, 150, 'UTF-8');
        }

        $catName = trim((string) ($spec['assets_name'] ?? ''));
        if ($catName === '') {
            $catName = 'Misc. / Others';
        }
        $catCode = $categoryCodeMap[$catName]
            ?? strtoupper(substr(preg_replace('/[^A-Za-z0-9]/', '', $catName) ?: 'CAT', 0, 6));

        $sku = 'AVO-' . $catCode . '-' . $specId;

        $descParts = [];
        $make = trim((string) ($spec['asset_make'] ?? ''));
        if ($make !== '') {
            $descParts[] = 'Make: ' . $make;
        }
        $company = trim((string) ($spec['company_name'] ?? ''));
        if ($company !== '') {
            $descParts[] = 'Company: ' . $company;
        }
        $descParts[] = 'Legacy ID: #' . $specId;
        $description = implode(' | ', $descParts);

        $price = max(0.0, (float) ($spec['price'] ?? 0));
        $unit = $unitMap[$catName] ?? 'unit';

        $prodStmt->execute([
            $sku,
            $name,
            $description,
            $catName,
            $price,
            $price,
            18.00,
            $unit,
        ]);
        $prodSynced++;
    }

    $erpPdo->commit();
} catch (Throwable $e) {
    if ($erpPdo->inTransaction()) {
        $erpPdo->rollBack();
    }
    fwrite(STDERR, 'Import failed: ' . $e->getMessage() . PHP_EOL);
    exit(1);
}

// Invalidate product catalog cache so API immediately returns imported products
CacheManager::delete('products:all');

$totalCategories = (int) $erpPdo->query("SELECT COUNT(*) FROM product_categories")->fetchColumn();
$totalProducts = (int) $erpPdo->query("SELECT COUNT(*) FROM products")->fetchColumn();

echo "Synced legacy categories: {$catSynced}\n";
echo "Synced legacy products:   {$prodSynced}\n";
echo "Total avo_erp categories: {$totalCategories}\n";
echo "Total avo_erp products:   {$totalProducts}\n";
