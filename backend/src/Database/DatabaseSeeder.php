<?php

namespace App\Database;

use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use App\Services\IdentityService;
use App\Services\SiteSettingsService;

class DatabaseSeeder
{
    public static function run(): void
    {
        $pdo = Database::getConnection();

        // 1. Seed All 14 Archetype Users (SS-35)
        foreach (IdentityService::ARCHETYPES as $arch) {
            $existing = User::findByEmail($arch['email']);
            if (!$existing) {
                User::insert([
                    'name' => $arch['sample_name'],
                    'email' => $arch['email'],
                    'password_hash' => password_hash('admin123', PASSWORD_BCRYPT),
                    'role' => match ($arch['role_type']) {
                        'Executive', 'Admin' => 'admin',
                        'Finance' => 'accountant',
                        'Sales' => ($arch['level'] === 'L2' ? 'manager' : 'sales_rep'),
                        'Operations/Warehouse' => ($arch['level'] === 'L2' ? 'manager' : 'inventory_clerk'),
                        default => 'sales_rep',
                    },
                    'role_type' => $arch['role_type'],
                    'scope' => $arch['scope'],
                    'level' => $arch['level'],
                    'designation' => $arch['title'],
                    'region' => match ($arch['scope']) {
                        'own' => 'North Zone',
                        'region' => 'Western Territory',
                        'branch' => 'Delhi Central Hub',
                        default => 'All Territories (Global)',
                    },
                    'branch' => 'Delhi Central Hub',
                    'department' => $arch['department'],
                ]);
            } else {
                // Update with 3-tuple
                User::update($existing['id'], [
                    'role_type' => $arch['role_type'],
                    'scope' => $arch['scope'],
                    'level' => $arch['level'],
                    'designation' => $arch['title'],
                    'department' => $arch['department'],
                ]);
            }
        }

        // Establish reporting hierarchy (RA-03)
        $admin = User::findByEmail('admin@avoerp.com');
        $salesHead = User::findByEmail('manager@avoerp.com');
        $spA = User::findByEmail('sales@avoerp.com');
        $spB = User::findByEmail('sales2@avoerp.com');

        if ($admin && $salesHead) {
            User::update($salesHead['id'], ['reporting_manager_id' => $admin['id']]);
        }
        if ($salesHead && $spA && $spB) {
            User::update($spA['id'], ['reporting_manager_id' => $salesHead['id']]);
            User::update($spB['id'], ['reporting_manager_id' => $salesHead['id']]);
        }

        // 2. Seed Products
        $products = [
            [
                'sku' => 'SRV-DL-380',
                'name' => 'Enterprise Rack Server X9',
                'description' => '2U Dual Xeon 64-core 256GB ECC RAM with Redundant Power',
                'category' => 'Servers & Hardware',
                'cost_price' => 2400.00,
                'selling_price' => 3850.00,
                'tax_rate' => 18.00,
                'stock_quantity' => 15,
                'reorder_level' => 5,
                'unit' => 'unit',
            ],
            [
                'sku' => 'SW-ERP-ENT',
                'name' => 'AVO ERP Enterprise License (1-Year)',
                'description' => 'Unlimited users, full API integrations, dedicated SLA support',
                'category' => 'Software & Cloud',
                'cost_price' => 800.00,
                'selling_price' => 1950.00,
                'tax_rate' => 18.00,
                'stock_quantity' => 200,
                'reorder_level' => 20,
                'unit' => 'license',
            ],
            [
                'sku' => 'NET-SW-48P',
                'name' => 'Managed 48-Port PoE+ Gigabit Switch',
                'description' => 'Layer 3 Managed Switch with 4x 10G SFP+ Uplinks',
                'category' => 'Networking',
                'cost_price' => 620.00,
                'selling_price' => 980.00,
                'tax_rate' => 12.00,
                'stock_quantity' => 4,
                'reorder_level' => 8,
                'unit' => 'pcs',
            ],
            [
                'sku' => 'IOT-SEN-IND',
                'name' => 'Industrial Telemetry Sensor Probe',
                'description' => 'High-precision vibration, temperature & pressure IoT transducer',
                'category' => 'Industrial Components',
                'cost_price' => 95.00,
                'selling_price' => 175.00,
                'tax_rate' => 10.00,
                'stock_quantity' => 85,
                'reorder_level' => 25,
                'unit' => 'pcs',
            ],
            [
                'sku' => 'CAB-FO-OM4',
                'name' => 'Fiber Optic Patch Cord OM4 50M',
                'description' => 'Duplex LC-LC Multimode 100G ready aqua jacket',
                'category' => 'Networking',
                'cost_price' => 22.00,
                'selling_price' => 48.00,
                'tax_rate' => 12.00,
                'stock_quantity' => 140,
                'reorder_level' => 30,
                'unit' => 'pcs',
            ],
            [
                'sku' => 'PWR-UPS-3KVA',
                'name' => 'Online Double-Conversion UPS 3000VA',
                'description' => 'Rackmount battery backup with LCD and network card',
                'category' => 'Power & Infrastructure',
                'cost_price' => 710.00,
                'selling_price' => 1150.00,
                'tax_rate' => 18.00,
                'stock_quantity' => 3,
                'reorder_level' => 6,
                'unit' => 'unit',
            ],
        ];

        foreach ($products as $p) {
            if (!Product::findBySku($p['sku'])) {
                Product::insert($p);
            }
        }

        // 3. Seed Customers
        $customers = [
            [
                'name' => 'Global Logistics Tech Corp',
                'company' => 'Global Logistics Tech Corp',
                'email' => 'procurement@globallogistics.io',
                'phone' => '+1-555-019-2831',
                'tax_number' => 'US-EIN-9843101',
                'credit_limit' => 25000.00,
                'outstanding_balance' => 4543.00,
                'address' => '742 Evergreen Gateway, Suite 400, Chicago, IL',
            ],
            [
                'name' => 'Apex Healthcare Systems',
                'company' => 'Apex Health Group Ltd',
                'email' => 'purchasing@apexhealth.org',
                'phone' => '+1-555-014-9922',
                'tax_number' => 'US-EIN-8812903',
                'credit_limit' => 50000.00,
                'outstanding_balance' => 0.00,
                'address' => '1200 Medical Center Way, Austin, TX',
            ],
            [
                'name' => 'Vanguard Cyber Defense',
                'company' => 'Vanguard Defense Solutions Inc',
                'email' => 'orders@vanguardcyber.net',
                'phone' => '+1-555-018-7711',
                'tax_number' => 'US-EIN-7721094',
                'credit_limit' => 15000.00,
                'outstanding_balance' => 1097.60,
                'address' => '300 Silicon Hill Blvd, San Jose, CA',
            ],
        ];

        foreach ($customers as $c) {
            $existingCust = Customer::findByEmail($c['email']);
            if (!$existingCust) {
                Customer::insert($c);
            } else {
                Customer::update($existingCust['id'], [
                    'credit_limit' => $c['credit_limit'],
                    'outstanding_balance' => $c['outstanding_balance'],
                ]);
            }
        }

        // 4. Seed Chinese-Wall Bidding Quotes for RFP # 2026-NTPC-09 (RA-04, RA-05)
        $rfpCheck = $pdo->query("SELECT COUNT(*) as cnt FROM rfp_bids");
        if ((int)$rfpCheck->fetch()['cnt'] === 0 && $spA && $spB) {
            $rfpNumber = '2026-NTPC-09';
            $norm = '2026ntpc09';
            $silentLinkId = 'LINK-' . strtoupper(substr(md5($norm), 0, 8));

            // Quote 1: Salesperson A quoting Integrator Alpha
            $pdo->prepare("INSERT INTO rfp_bids (rfp_number, normalized_rfp, rfp_title, end_client, integrator_name, salesperson_id, salesperson_name, quote_amount, cost_amount, est_margin_pct, status, silent_link_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")->execute([
                $rfpNumber,
                $norm,
                '50MW Solar Substation SCADA & UPS Deployment',
                'NTPC Renewable Energy Corporation',
                'Integrator Alpha Tech Solutions',
                $spA['id'],
                $spA['name'],
                485000.00,
                360000.00,
                25.77,
                'submitted',
                $silentLinkId,
            ]);

            // Quote 2: Salesperson B quoting Integrator Beta (Competing Integrator)
            $pdo->prepare("INSERT INTO rfp_bids (rfp_number, normalized_rfp, rfp_title, end_client, integrator_name, salesperson_id, salesperson_name, quote_amount, cost_amount, est_margin_pct, status, silent_link_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")->execute([
                $rfpNumber,
                $norm,
                '50MW Solar Substation SCADA & UPS Deployment',
                'NTPC Renewable Energy Corporation',
                'Integrator Beta Power Systems',
                $spB['id'],
                $spB['name'],
                512000.00,
                375000.00,
                26.76,
                'submitted',
                $silentLinkId,
            ]);
        }

        // 5. Seed Scrap Ledger (RA-07, RA-08)
        $clerk = User::findByEmail('clerk@avoerp.com');
        $scrapCheck = $pdo->query("SELECT COUNT(*) as cnt FROM scrap_ledger");
        if ((int)$scrapCheck->fetch()['cnt'] === 0 && $clerk) {
            $sampleScraps = [
                ['material_type' => 'Copper Wire Coils', 'weight_kg' => 145.5, 'defect_reason' => 'Damaged during high-tension coil rewinding', 'est_recovery_value' => 1746.00],
                ['material_type' => 'Tested Battery Cells (Lithium)', 'weight_kg' => 84.0, 'defect_reason' => 'Capacity degraded below 60% SOH in thermal bench', 'est_recovery_value' => 2394.00],
                ['material_type' => 'Salvageable Inverter PCBs', 'weight_kg' => 32.0, 'defect_reason' => 'Blown IGBT gates, copper planes intact for rework', 'est_recovery_value' => 1440.00],
            ];
            foreach ($sampleScraps as $s) {
                $pdo->prepare("INSERT INTO scrap_ledger (material_type, weight_kg, serial_number, defect_reason, warehouse_branch, operator_id, operator_name, est_recovery_value) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")->execute([
                    $s['material_type'],
                    $s['weight_kg'],
                    'SN-SCRAP-' . strtoupper(substr(uniqid(), -6)),
                    $s['defect_reason'],
                    'Delhi Central Hub',
                    $clerk['id'],
                    $clerk['name'],
                    $s['est_recovery_value'],
                ]);
            }
        }

        // 6. Seed Dynamic Permission Matrix (SS-25) & Site Settings
        IdentityService::seedDefaultPermissionMatrix($pdo);
        SiteSettingsService::ensureDefaultRow($pdo);

        // 7. Seed Module 11: Inventory, Warehouse, Dispatch & Freight Demo Data
        self::seedInventoryAndLogistics($pdo);

        if ((int)$pdo->query("SELECT COUNT(*) FROM inventory_stock_movements")->fetchColumn() === 0) {
            \App\Services\InventoryAuditService::backfillFromLegacyRecords($pdo);
        }
    }

    public static function seedInventoryAndLogistics(\PDO $pdo, bool $forceReset = false): void
    {
        if (!$forceReset) {
            $whCount = (int)$pdo->query("SELECT COUNT(*) FROM warehouses")->fetchColumn();
            if ($whCount > 0) {
                return;
            }
        } else {
            $tablesToClear = [
                'inventory_stock_movements',
                'warehouse_expenses',
                'transit_loss_claims',
                'freight_ledger',
                'freight_rate_cards',
                'warehouse_fat_inspections',
                'warehouse_dispatches',
                'engineer_spares_custody',
                'inventory_stock_requests',
                'inventory_bin_stock',
                'warehouses',
            ];
            $driver = $pdo->getAttribute(\PDO::ATTR_DRIVER_NAME);
            foreach ($tablesToClear as $tbl) {
                $pdo->exec("DELETE FROM {$tbl}");
                if ($driver === 'mysql') {
                    $pdo->exec("ALTER TABLE {$tbl} AUTO_INCREMENT = 1");
                }
            }
        }

        $pdo->beginTransaction();
        try {
            $findId = function (string $sql) use ($pdo): ?int {
                $val = $pdo->query($sql)->fetchColumn();
                return $val ? (int)$val : null;
            };

            $zones = $pdo->query("SELECT id, zone_name, zone_code, regional_hub FROM zones ORDER BY id ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $zoneByCode = [];
            foreach ($zones as $z) {
                $zoneByCode[$z['zone_code']] = $z;
            }
            $westZoneId = isset($zoneByCode['ZN-WEST']) ? (int)$zoneByCode['ZN-WEST']['id'] : $findId("SELECT id FROM zones WHERE zone_name LIKE 'West%' LIMIT 1");
            $northZoneId = isset($zoneByCode['ZN-NORTH']) ? (int)$zoneByCode['ZN-NORTH']['id'] : $findId("SELECT id FROM zones WHERE zone_name LIKE 'North%' LIMIT 1");
            $southZoneId = isset($zoneByCode['ZN-SOUTH']) ? (int)$zoneByCode['ZN-SOUTH']['id'] : $findId("SELECT id FROM zones WHERE zone_name LIKE 'South%' LIMIT 1");
            $eastZoneId = isset($zoneByCode['ZN-EAST']) ? (int)$zoneByCode['ZN-EAST']['id'] : $findId("SELECT id FROM zones WHERE zone_name LIKE 'East%' LIMIT 1");
            $centralZoneId = isset($zoneByCode['ZN-CENTRAL']) ? (int)$zoneByCode['ZN-CENTRAL']['id'] : $findId("SELECT id FROM zones WHERE zone_name LIKE 'Central%' LIMIT 1");

            $lookupCityState = function (string $cityLike, string $stateLike) use ($pdo, $findId): array {
                $stmt = $pdo->prepare("
                    SELECT c.id AS city_id, c.city_name, c.pincode_prefix, s.id AS state_id, s.state_name
                    FROM cities c
                    JOIN states s ON c.state_id = s.id
                    WHERE LOWER(c.city_name) LIKE ? AND LOWER(s.state_name) LIKE ?
                    ORDER BY c.id ASC LIMIT 1
                ");
                $stmt->execute([strtolower($cityLike), strtolower($stateLike)]);
                $row = $stmt->fetch(\PDO::FETCH_ASSOC);
                if ($row) {
                    return $row;
                }
                return [
                    'city_id' => $findId("SELECT id FROM cities WHERE LOWER(city_name) LIKE " . $pdo->quote(strtolower($cityLike)) . " LIMIT 1"),
                    'state_id' => $findId("SELECT id FROM states WHERE LOWER(state_name) LIKE " . $pdo->quote(strtolower($stateLike)) . " LIMIT 1"),
                    'pincode_prefix' => null,
                ];
            };

            $puneLoc = $lookupCityState('Pune', 'Maharashtra');
            $delhiLoc = $lookupCityState('%delhi%', 'Delhi');
            $blrLoc = $lookupCityState('Bengaluru', 'Karnataka');
            $kolLoc = $lookupCityState('Kolkata', 'West Bengal');
            $ngpLoc = $lookupCityState('Nagpur', 'Maharashtra');

            $users = $pdo->query("SELECT id, name, role_type, level FROM users ORDER BY id ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $findUser = function (array $roleTypes, ?string $level = null) use ($users): array {
                foreach ($users as $u) {
                    if (in_array($u['role_type'], $roleTypes, true) && ($level === null || $u['level'] === $level)) {
                        return $u;
                    }
                }
                foreach ($users as $u) {
                    if (in_array($u['role_type'], $roleTypes, true)) {
                        return $u;
                    }
                }
                return $users[0] ?? ['id' => 1, 'name' => 'System User'];
            };

            $opsMgr = $findUser(['Operations/Warehouse', 'Admin', 'Executive']);
            $fieldEng1 = $findUser(['Service Field', 'Operations/Warehouse']);
            $fieldEng2 = $findUser(['Service Desk', 'Repair', 'Project']);
            $clerk = $findUser(['Operations/Warehouse'], 'L1');
            $cfoUser = $findUser(['Finance', 'Executive'], 'L3');

            // 1. Seed Regional / Factory Warehouses across all zones in DB
            $hubDefs = [
                ['WH-PUNE-HQ', 'Pune Factory Hub', 'Factory_Hub', $westZoneId, $puneLoc['state_id'], $puneLoc['city_id'], ($puneLoc['pincode_prefix'] ?: '411') . '019', 'MIDC Chakan Industrial Area, Phase II, Pune', $opsMgr['id']],
                ['WH-DELHI-N', 'Delhi Central Hub', 'Regional_Hub', $northZoneId, $delhiLoc['state_id'], $delhiLoc['city_id'], ($delhiLoc['pincode_prefix'] ?: '110') . '020', 'Okhla Industrial Estate Phase III, New Delhi', $opsMgr['id']],
                ['WH-BLR-S', 'Bengaluru South Hub', 'Regional_Hub', $southZoneId, $blrLoc['state_id'], $blrLoc['city_id'], ($blrLoc['pincode_prefix'] ?: '560') . '058', 'Peenya Industrial Area Stage II, Bengaluru', $opsMgr['id']],
                ['WH-KOL-E', 'Kolkata East Hub', 'Regional_Hub', $eastZoneId, $kolLoc['state_id'], $kolLoc['city_id'], ($kolLoc['pincode_prefix'] ?: '700') . '091', 'Salt Lake Electronics Sector V, Kolkata', $clerk['id']],
                ['WH-NGP-C', 'Nagpur Central Buffer', 'Branch_Store', $centralZoneId, $ngpLoc['state_id'], $ngpLoc['city_id'], ($ngpLoc['pincode_prefix'] ?: '440') . '016', 'Hingna MIDC Logistics Park, Nagpur', $clerk['id']],
            ];

            $insWh = $pdo->prepare("
                INSERT INTO warehouses (code, name, hub_type, zone_id, state_id, city_id, pincode, address, manager_user_id, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
            ");
            $warehouses = [];
            foreach ($hubDefs as $hd) {
                $insWh->execute($hd);
                $warehouses[] = [
                    'id' => (int)$pdo->lastInsertId(),
                    'code' => $hd[0],
                    'name' => $hd[1],
                    'zone_id' => $hd[3],
                ];
            }

            // 2. Seed Randomized 4-Bin Stock Matrix linked to real DB products & recompute products.stock_quantity
            $products = $pdo->query("SELECT id, sku, name, reorder_level FROM products ORDER BY id ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $insBin = $pdo->prepare("
                INSERT INTO inventory_bin_stock (warehouse_id, product_id, bin_type, quantity, reserved_quantity, reorder_level, weight_kg, remarks, updated_by_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");

            $updProdStock = $pdo->prepare("UPDATE products SET stock_quantity = ? WHERE id = ?");
            foreach ($products as $pIdx => $p) {
                $goodTotal = 0;
                $reorder = max(4, (int)$p['reorder_level']);
                foreach ($warehouses as $wIdx => $wh) {
                    $qtyGood = random_int(8, 45);
                    $reserved = random_int(0, min(4, $qtyGood));
                    $unitWt = (float)random_int(12, 85);
                    $insBin->execute([
                        $wh['id'],
                        $p['id'],
                        'GOOD_STOCK',
                        $qtyGood,
                        $reserved,
                        $reorder,
                        round($qtyGood * $unitWt, 1),
                        "Verified cycle balance at {$wh['name']}",
                        $opsMgr['id'],
                    ]);
                    $goodTotal += $qtyGood;

                    if (($pIdx + $wIdx) % 2 === 0) {
                        $repQty = random_int(2, 9);
                        $insBin->execute([
                            $wh['id'],
                            $p['id'],
                            'NEED_TO_REPAIR',
                            $repQty,
                            0,
                            2,
                            round($repQty * $unitWt, 1),
                            "RMA / field fault batch awaiting PCB bench diagnosis",
                            $opsMgr['id'],
                        ]);
                    }
                    if ($wIdx === 0 || ($pIdx % 3 === $wIdx % 3)) {
                        $bufQty = random_int(2, 7);
                        $insBin->execute([
                            $wh['id'],
                            $p['id'],
                            'STANDBY_BUFFER',
                            $bufQty,
                            random_int(0, 1),
                            2,
                            round($bufQty * $unitWt, 1),
                            "Emergency SLA hot-swap unit reserve",
                            $opsMgr['id'],
                        ]);
                    }
                    if ($wIdx === 1 && $pIdx % 2 === 1) {
                        $scrapQty = random_int(4, 16);
                        $insBin->execute([
                            $wh['id'],
                            $p['id'],
                            'SCRAP_STOCK',
                            $scrapQty,
                            0,
                            0,
                            round($scrapQty * ($unitWt + 10), 1),
                            "Condemned unserviceable sub-assemblies awaiting salvage disposal",
                            $clerk['id'],
                        ]);
                    }
                }
                $updProdStock->execute([$goodTotal, $p['id']]);
            }

            // 3. Seed Stock Discrepancy & Bin Transfer Requests (WH-01 / WH-04)
            if (!empty($products)) {
                $reqSamples = [
                    ['DISCREPANCY', 'GOOD_STOCK', 'NEED_TO_REPAIR', -random_int(1, 3), 'Cycle audit spotted transit enclosure scuffing; quarantine to repair bay', 'Pending', null, null],
                    ['BIN_TRANSFER', 'NEED_TO_REPAIR', 'GOOD_STOCK', random_int(2, 4), 'Refurbished boards passed thermal burn-in re-certification', 'Approved', $opsMgr['id'], $opsMgr['name']],
                    ['BIN_TRANSFER', 'STANDBY_BUFFER', 'GOOD_STOCK', random_int(1, 2), 'Releasing reserve swap stock back to main fulfillment shelf', 'Pending', null, null],
                    ['DISCREPANCY', 'NEED_TO_REPAIR', 'SCRAP_STOCK', -random_int(1, 3), 'Burned power stage unrecoverable; transfer to condemned scrap bin', 'Rejected', $opsMgr['id'], $opsMgr['name']],
                ];
                $insReq = $pdo->prepare("
                    INSERT INTO inventory_stock_requests (request_number, warehouse_id, product_id, from_bin, to_bin, request_type, quantity_delta, reason, status, requested_by_id, requested_by_name, approved_by_id, approved_by_name)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                foreach ($reqSamples as $idx => $rs) {
                    $wh = $warehouses[$idx % count($warehouses)];
                    $prod = $products[$idx % count($products)];
                    $insReq->execute([
                        sprintf('SR-%s-%04d', date('Y'), $idx + 1),
                        $wh['id'],
                        $prod['id'],
                        $rs[1],
                        $rs[2],
                        $rs[0],
                        $rs[3],
                        $rs[4],
                        $rs[5],
                        $clerk['id'],
                        $clerk['name'],
                        $rs[6],
                        $rs[7],
                    ]);
                }
            }

            // 4. Seed Engineer Spares Custody Loop (WH-02)
            if (!empty($products)) {
                $custodyTemplates = [
                    [$fieldEng1, 4, 1, 0, 1, 'Partially_Settled', 'AMC battery string preventive maintenance'],
                    [$fieldEng2, 3, 0, 0, 0, 'Issued', 'Emergency inverter IGBT bridge standby kit'],
                    [$fieldEng1, 2, 2, 0, 0, 'Closed', 'Completed site commissioning spare consumption'],
                    [$fieldEng2, 5, 2, 2, 1, 'Closed', 'Returned unused sensors + 1 faulty board to repair bin'],
                ];
                $insCust = $pdo->prepare("
                    INSERT INTO engineer_spares_custody (custody_number, warehouse_id, product_id, engineer_id, engineer_name, ticket_ref, issued_qty, consumed_qty, returned_good_qty, returned_repair_qty, status, issued_by_id, notes)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                foreach ($custodyTemplates as $idx => $ct) {
                    $wh = $warehouses[$idx % count($warehouses)];
                    $prod = $products[$idx % count($products)];
                    $eng = $ct[0];
                    $insCust->execute([
                        sprintf('ESC-%s-%04d', date('Y'), $idx + 1),
                        $wh['id'],
                        $prod['id'],
                        $eng['id'],
                        $eng['name'],
                        'TKT-' . date('Y') . '-' . random_int(1100, 9999),
                        $ct[1],
                        $ct[2],
                        $ct[3],
                        $ct[4],
                        $ct[5],
                        $opsMgr['id'],
                        $ct[6],
                    ]);
                }
            }

            // 5. Load Real Master Customers, Orders, Invoices, Couriers, and Cities for Dispatches + Rate Cards + Freight
            $couriers = $pdo->query("SELECT id, courier_name, courier_code FROM couriers ORDER BY id ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $customers = $pdo->query("SELECT id, name, company FROM customers ORDER BY id ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $orders = $pdo->query("SELECT id, order_number, customer_id, customer_name, grand_total, created_at FROM orders ORDER BY id DESC LIMIT 10")->fetchAll(\PDO::FETCH_ASSOC);
            $invoices = $pdo->query("SELECT id, invoice_number, order_id, customer_id, customer_name, total_amount FROM invoices ORDER BY id DESC LIMIT 10")->fetchAll(\PDO::FETCH_ASSOC);
            $citiesList = $pdo->query("SELECT c.city_name, s.state_name, s.zone_id FROM cities c JOIN states s ON c.state_id = s.id WHERE c.tier = 'Tier-1' ORDER BY c.id ASC LIMIT 12")->fetchAll(\PDO::FETCH_ASSOC);

            if (empty($citiesList)) {
                $citiesList = [['city_name' => 'Mumbai', 'state_name' => 'Maharashtra', 'zone_id' => $westZoneId]];
            }

            // 6. Seed Freight Rate Cards across real DB Couriers × Warehouses × Zones
            $insRc = $pdo->prepare("
                INSERT INTO freight_rate_cards (courier_id, courier_name, origin_warehouse_id, origin_name, destination_zone_id, destination_zone_name, base_weight_kg, base_rate_inr, per_kg_rate_inr, volumetric_divisor, sla_days, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 5000, ?, 'active')
            ");
            $rateMap = [];
            foreach ($warehouses as $wIdx => $wh) {
                foreach ($zones as $zIdx => $zn) {
                    if (($wIdx + $zIdx) % 2 !== 0 && $wIdx > 1) {
                        continue;
                    }
                    $cour = !empty($couriers) ? $couriers[($wIdx + $zIdx) % count($couriers)] : ['id' => null, 'courier_name' => 'Contract Courier', 'courier_code' => 'CR'];
                    $baseWt = 50.0;
                    $baseRate = (float)(random_int(12, 24) * 100);
                    $perKg = (float)random_int(10, 22);
                    $sla = random_int(2, 6);
                    $insRc->execute([
                        $cour['id'],
                        $cour['courier_name'],
                        $wh['id'],
                        $wh['name'],
                        $zn['id'],
                        $zn['zone_name'],
                        $baseWt,
                        $baseRate,
                        $perKg,
                        $sla,
                    ]);
                    $rateMap[$wh['id'] . ':' . $zn['id'] . ':' . ($cour['id'] ?? '0')] = ['base_wt' => $baseWt, 'base_rate' => $baseRate, 'per_kg' => $perKg, 'sla' => $sla];
                    if (!isset($rateMap[$wh['id'] . ':' . $zn['id']])) {
                        $rateMap[$wh['id'] . ':' . $zn['id']] = ['base_wt' => $baseWt, 'base_rate' => $baseRate, 'per_kg' => $perKg, 'sla' => $sla];
                    }
                }
            }

            // 7. Seed Warehouse Dispatches & Matched FAT Inspections (WH-05..13)
            $insDisp = $pdo->prepare("
                INSERT INTO warehouse_dispatches (
                    dispatch_number, order_id, order_number, invoice_number, tally_voucher_ref, source_system,
                    warehouse_id, customer_id, customer_name, destination_city, destination_state, destination_zone_id,
                    equipment_category, credit_hold_days, so_created_date, net_so_aging_days, fat_status, fat_certificate_ref,
                    serial_number, scan_mode, manual_entry_flag, dc_number, courier_id, courier_name,
                    docket_lr_number, vehicle_number, staging_dock, etd_date, eta_date, pod_file_ref,
                    pod_uploaded_at, tracking_events_json, status, dispatched_at, delivered_at, created_by_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $insFat = $pdo->prepare("
                INSERT INTO warehouse_fat_inspections (
                    fat_number, dispatch_id, order_id, warehouse_id, product_id, equipment_category,
                    serial_number, sampling_policy, sample_selected, thd_pct, load_voltage,
                    discharge_test_notes, certificate_ref, status, inspected_by_id, inspected_by_name, inspected_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");

            $stageProfiles = [
                ['Ready_For_FAT', 'IN_HOUSE', 'ERP_SO', 'Pending'],
                ['Ready_For_FAT', 'BATTERY', 'TALLY_API', 'Pending'],
                ['FAT_Cleared', 'IN_HOUSE', 'ERP_SO', 'Cleared'],
                ['FAT_Cleared', 'THIRD_PARTY', 'TALLY_API', 'Sample_Exempt'],
                ['Packed_DC_Ready', 'IN_HOUSE', 'ERP_SO', 'Cleared'],
                ['In_Transit', 'IN_HOUSE', 'ERP_SO', 'Cleared'],
                ['Delayed_Alert', 'BATTERY', 'TALLY_API', 'Cleared'],
                ['Delivered', 'IN_HOUSE', 'ERP_SO', 'Cleared'],
            ];

            $dispatchedRows = [];
            foreach ($stageProfiles as $idx => $prof) {
                [$stage, $cat, $src, $fatSt] = $prof;
                $wh = $warehouses[$idx % count($warehouses)];
                $prod = !empty($products) ? $products[$idx % count($products)] : ['id' => null];
                $dest = $citiesList[$idx % count($citiesList)];
                $destZId = !empty($dest['zone_id']) ? (int)$dest['zone_id'] : (!empty($zones) ? (int)$zones[$idx % count($zones)]['id'] : $westZoneId);

                $ord = !empty($orders) ? $orders[$idx % count($orders)] : null;
                $inv = !empty($invoices) ? $invoices[$idx % count($invoices)] : null;
                $cust = !empty($customers) ? $customers[$idx % count($customers)] : null;

                $orderId = $ord ? (int)$ord['id'] : null;
                $orderNo = $ord ? $ord['order_number'] : ($src === 'ERP_SO' ? sprintf('SO-%s-%04d', date('Y'), random_int(1000, 9999)) : null);
                $invNo = $inv ? $inv['invoice_number'] : ($src === 'TALLY_API' ? sprintf('TLY-%s-%04d', date('Y'), random_int(1000, 9999)) : null);
                $custId = $cust ? (int)$cust['id'] : ($ord ? (int)$ord['customer_id'] : null);
                $custName = $cust ? ($cust['company'] ?: $cust['name']) : ($ord['customer_name'] ?? 'Enterprise Customer');

                $daysOld = random_int(2, 11);
                $holdDays = random_int(0, 2);
                $soDate = date('Y-m-d', strtotime("-{$daysOld} days"));
                $netAging = max(0, $daysOld - $holdDays);

                $serial = null;
                $scanMode = 'SCAN';
                $manualFlag = 0;
                $dcNumber = null;
                $courId = null;
                $courName = null;
                $lrNo = null;
                $vehNo = null;
                $dock = null;
                $etd = null;
                $eta = null;
                $podRef = null;
                $podAt = null;
                $dispAt = null;
                $delivAt = null;
                $events = [];

                $fatCert = null;
                $thd = null;
                $volt = null;
                $fatNotes = 'Queued in FAT Quality Lab pending load & waveform telemetry.';
                $fatInspStatus = 'Pending';
                $inspById = null;
                $inspByName = null;
                $inspAt = null;

                if ($fatSt === 'Cleared') {
                    $fatCert = 'QA-CERT-' . random_int(10000, 99999);
                    $thd = $cat === 'IN_HOUSE' ? round(random_int(12, 26) / 10, 2) : 0.00;
                    $volt = $cat === 'BATTERY' ? '240V DC Bank' : '415V +/- 0.8%';
                    $fatNotes = 'Burn-in & harmonic distortion inspection certified within tolerance.';
                    $fatInspStatus = 'Cleared';
                    $inspById = $opsMgr['id'];
                    $inspByName = $opsMgr['name'];
                    $inspAt = date('Y-m-d H:i:s', strtotime('-1 day'));
                } elseif ($fatSt === 'Sample_Exempt') {
                    $fatInspStatus = 'Exempt_Sample';
                    $fatNotes = '10% Third-Party bought-out audit lot skipped per WH-13 sampling policy.';
                }

                if (in_array($stage, ['Packed_DC_Ready', 'In_Transit', 'Delayed_Alert', 'Delivered'], true)) {
                    $serial = sprintf('SN-%s-%05d', date('Y'), random_int(10000, 99999));
                    $manualFlag = ($idx === 4) ? 1 : 0;
                    $scanMode = $manualFlag ? 'MANUAL' : 'SCAN';
                    $dcNumber = sprintf('DC-%s-%04d', date('Y'), $idx + 1);
                }

                if (in_array($stage, ['In_Transit', 'Delayed_Alert', 'Delivered'], true)) {
                    $c = !empty($couriers) ? $couriers[$idx % count($couriers)] : ['id' => null, 'courier_name' => 'Blue Dart Express', 'courier_code' => 'BD'];
                    $courId = $c['id'];
                    $courName = $c['courier_name'];
                    $prefix = strtoupper(substr(preg_replace('/[^A-Z0-9]/', '', (string)$c['courier_code']), 0, 4)) ?: 'LR';
                    $lrNo = $prefix . '-' . random_int(100000, 999999);
                    $vehNo = 'MH-14-' . chr(random_int(65, 90)) . chr(random_int(65, 90)) . '-' . random_int(1000, 9999);
                    $dock = 'BAY-' . ($idx + 1);
                    $etd = date('Y-m-d', strtotime('-' . random_int(2, 5) . ' days'));
                    $eta = $stage === 'Delayed_Alert' ? date('Y-m-d', strtotime('-2 days')) : date('Y-m-d', strtotime('+2 days'));
                    $dispAt = date('Y-m-d H:i:s', strtotime($etd));
                    $events = [
                        ['ts' => date('Y-m-d H:i', strtotime($etd)), 'status' => 'Dispatched / Dock Handoff', 'location' => $wh['name'], 'note' => "LR {$lrNo}"],
                        ['ts' => date('Y-m-d H:i', strtotime('-1 day')), 'status' => $stage === 'Delayed_Alert' ? 'Transit SLA Delay Exception' : 'In-Transit Hub Scan', 'location' => $dest['city_name']],
                    ];
                }

                if ($stage === 'Delivered') {
                    $podRef = "POD_{$dcNumber}.pdf";
                    $podAt = date('Y-m-d H:i:s');
                    $delivAt = date('Y-m-d H:i:s');
                    $events[] = ['ts' => date('Y-m-d H:i'), 'status' => 'Delivered & Signed POD Uploaded', 'location' => $dest['city_name'], 'note' => $podRef];
                }

                $dispNo = sprintf('DSP-%s-%04d', date('Y'), $idx + 1);
                $insDisp->execute([
                    $dispNo, $orderId, $orderNo, $invNo, $src === 'TALLY_API' ? 'VCH-' . random_int(1000, 9999) : null, $src,
                    $wh['id'], $custId, $custName, $dest['city_name'], $dest['state_name'], $destZId,
                    $cat, $holdDays, $soDate, $netAging, $fatSt, $fatCert,
                    $serial, $scanMode, $manualFlag, $dcNumber, $courId, $courName,
                    $lrNo, $vehNo, $dock, $etd, $eta, $podRef,
                    $podAt, json_encode($events), $stage, $dispAt, $delivAt, $opsMgr['id'],
                ]);
                $dispId = (int)$pdo->lastInsertId();

                $insFat->execute([
                    sprintf('FAT-%s-%04d', date('Y'), $idx + 1),
                    $dispId,
                    $orderId,
                    $wh['id'],
                    $prod['id'],
                    $cat,
                    $serial,
                    $cat === 'THIRD_PARTY' ? 'SAMPLE_10_PCT' : '100_MANDATORY',
                    $fatSt === 'Sample_Exempt' ? 0 : 1,
                    $thd,
                    $volt,
                    $fatNotes,
                    $fatCert,
                    $fatInspStatus,
                    $inspById,
                    $inspByName,
                    $inspAt,
                ]);

                if ($lrNo !== null) {
                    $dispatchedRows[] = [
                        'dispatch_id' => $dispId,
                        'lr_number' => $lrNo,
                        'courier_id' => $courId,
                        'courier_name' => $courName,
                        'warehouse_id' => $wh['id'],
                        'zone_id' => $destZId,
                        'invoice_number' => $invNo,
                        'order_number' => $orderNo,
                    ];
                }
            }

            // 8. Seed Freight Cost Ledger entries linked to DB couriers, rate cards, and real invoices
            $insFl = $pdo->prepare("
                INSERT INTO freight_ledger (
                    lr_number, dispatch_id, courier_id, courier_name, transport_mode,
                    origin_warehouse_id, destination_zone_id, chargeable_weight_kg, expected_cost_inr,
                    billed_amount_inr, variance_inr, allocation_method, linked_invoices_json,
                    recon_status, debit_note_ref, days_open, notes, created_by_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");

            $computeExpected = function (int $whId, ?int $znId, ?int $cId, float $wt) use ($rateMap): float {
                $rc = $rateMap[$whId . ':' . ($znId ?? 0) . ':' . ($cId ?? 0)]
                    ?? $rateMap[$whId . ':' . ($znId ?? 0)]
                    ?? reset($rateMap)
                    ?: ['base_wt' => 50.0, 'base_rate' => 1500.0, 'per_kg' => 12.0];
                return round($rc['base_rate'] + max(0.0, $wt - $rc['base_wt']) * $rc['per_kg'], 2);
            };

            $claimSeedTargets = [];
            foreach ($dispatchedRows as $idx => $dr) {
                $wt = (float)random_int(90, 420);
                $exp = $computeExpected($dr['warehouse_id'], $dr['zone_id'], $dr['courier_id'], $wt);
                $isOverBilled = ($idx === 0);
                $billed = $isOverBilled ? round($exp + random_int(450, 950), 2) : $exp;
                $var = round($billed - $exp, 2);
                $status = $isOverBilled ? 'Over_Billed_Debit_Note' : 'Reconciled';
                $dn = $isOverBilled ? 'DN-' . date('Y') . '-' . random_int(1000, 9999) : null;

                $inv1 = !empty($invoices[0]) ? $invoices[0] : ['invoice_number' => $dr['invoice_number'] ?: ('INV-' . date('Y') . '-01'), 'total_amount' => random_int(2500, 12000)];
                $inv2 = !empty($invoices[1]) ? $invoices[1] : null;
                $linked = [];
                if ($inv2 && $isOverBilled) {
                    $v1 = max(1000.0, (float)$inv1['total_amount']);
                    $v2 = max(500.0, (float)$inv2['total_amount']);
                    $a1 = round($billed * ($v1 / ($v1 + $v2)), 2);
                    $linked[] = ['invoice_number' => $inv1['invoice_number'], 'contract_ref' => $dr['order_number'] ?? '', 'invoice_value' => $v1, 'allocated_freight' => $a1];
                    $linked[] = ['invoice_number' => $inv2['invoice_number'], 'contract_ref' => 'CONSOLIDATED', 'invoice_value' => $v2, 'allocated_freight' => round($billed - $a1, 2)];
                } else {
                    $linked[] = ['invoice_number' => $inv1['invoice_number'], 'contract_ref' => $dr['order_number'] ?? '', 'invoice_value' => (float)$inv1['total_amount'], 'allocated_freight' => $billed];
                }

                $insFl->execute([
                    $dr['lr_number'], $dr['dispatch_id'], $dr['courier_id'], $dr['courier_name'], 'Courier_Contract',
                    $dr['warehouse_id'], $dr['zone_id'], $wt, $exp, $billed, $var,
                    $inv2 && $isOverBilled ? 'VALUE' : 'EQUAL', json_encode($linked), $status, $dn, random_int(1, 14),
                    $isOverBilled ? 'Carrier billed above contracted lane rate slab — debit note raised' : 'Matched contracted rate card cleanly',
                    $opsMgr['id'],
                ]);
                $claimSeedTargets[] = $dr;
            }

            // Plus Ghost Bill + Unbilled >60d exception entries using real DB couriers
            if (!empty($couriers) && !empty($warehouses)) {
                $cGhost = $couriers[0];
                $wh0 = $warehouses[0];
                $prefixG = strtoupper(substr(preg_replace('/[^A-Z0-9]/', '', (string)$cGhost['courier_code']), 0, 4)) ?: 'LR';
                $lrGhost = $prefixG . '-' . random_int(100000, 999999);
                $expG = $computeExpected($wh0['id'], $northZoneId, $cGhost['id'], 140.0);
                $insFl->execute([
                    $lrGhost, null, $cGhost['id'], $cGhost['courier_name'], 'Courier_Contract',
                    $wh0['id'], $northZoneId, 140.0, $expG, $expG + 620.0, 620.0,
                    'EQUAL', json_encode([]), 'Ghost_Bill', null, 15,
                    'Carrier invoice has no matching warehouse dispatch DC — flagged for audit',
                    $opsMgr['id'],
                ]);

                $cAcc = $couriers[1 % count($couriers)];
                $prefixA = strtoupper(substr(preg_replace('/[^A-Z0-9]/', '', (string)$cAcc['courier_code']), 0, 4)) ?: 'LR';
                $lrAcc = $prefixA . '-' . random_int(100000, 999999);
                $expA = $computeExpected($wh0['id'], $southZoneId, $cAcc['id'], 220.0);
                $insFl->execute([
                    $lrAcc, null, $cAcc['id'], $cAcc['courier_name'], 'Courier_Contract',
                    $wh0['id'], $southZoneId, 220.0, $expA, 0.0, 0.0,
                    'EQUAL', json_encode([]), 'Unbilled_Accrual_60d', null, 65,
                    'Delivered dispatch >60d awaiting carrier invoice billing',
                    $opsMgr['id'],
                ]);
                $claimSeedTargets[] = ['dispatch_id' => null, 'lr_number' => $lrAcc, 'courier_id' => $cAcc['id'], 'courier_name' => $cAcc['courier_name'], 'invoice_number' => $invoices[0]['invoice_number'] ?? null];
            }

            // 9. Seed Transit Loss Claims (FR-10..12) using real DB couriers & LRs
            if (!empty($claimSeedTargets)) {
                $insClm = $pdo->prepare("
                    INSERT INTO transit_loss_claims (
                        claim_number, lr_number, dispatch_id, invoice_number, courier_id, transporter_name,
                        damaged_equipment, claim_value_inr, recovered_amount_inr, shortfall_inr,
                        claim_date, recovery_days, surveyor_notes, status,
                        cfo_approved_by_id, cfo_approved_by_name, cfo_justification, cfo_signed_hash, cfo_signed_at, created_by_id
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ");
                $claimDefs = [
                    ['Rectifier chassis impact dent in transit', 165000.0, 125000.0, 48, 'Under_Settlement', false],
                    ['Battery module terminal shorting claim', 84000.0, 84000.0, 21, '100_Recovered', false],
                    ['Static switch control card moisture damage', 95000.0, 72000.0, 52, 'Written_Off', true],
                ];
                foreach ($claimDefs as $idx => $cd) {
                    $tgt = $claimSeedTargets[$idx % count($claimSeedTargets)];
                    $clmNo = sprintf('CLM-%s-%04d', date('Y'), $idx + 1);
                    $shortfall = max(0.0, $cd[1] - $cd[2]);
                    $cfoId = null;
                    $cfoName = null;
                    $cfoJust = null;
                    $cfoHash = null;
                    $cfoAt = null;
                    if ($cd[5]) {
                        $cfoId = $cfoUser['id'];
                        $cfoName = $cfoUser['name'];
                        $cfoJust = 'Surveyor final recovery settled; residual shortfall approved under FR-11 CFO authority.';
                        $cfoAt = date('Y-m-d H:i:s', strtotime('-3 days'));
                        $cfoHash = hash('sha256', "{$clmNo}|{$shortfall}|{$cfoId}|{$cfoAt}|{$cfoJust}");
                    }
                    $insClm->execute([
                        $clmNo,
                        $tgt['lr_number'],
                        $tgt['dispatch_id'],
                        $tgt['invoice_number'],
                        $tgt['courier_id'],
                        $tgt['courier_name'],
                        $cd[0],
                        $cd[1],
                        $cd[2],
                        $shortfall,
                        date('Y-m-d', strtotime("-{$cd[3]} days")),
                        $cd[3],
                        'Carrier joint survey report attached.',
                        $cd[4],
                        $cfoId,
                        $cfoName,
                        $cfoJust,
                        $cfoHash,
                        $cfoAt,
                        $opsMgr['id'],
                    ]);
                }
            }

            // 10. Seed Warehouse & Delivery Expenses (WH-10)
            $insExp = $pdo->prepare("
                INSERT INTO warehouse_expenses (expense_number, warehouse_id, expense_type, linked_ref, description, amount_inr, status, submitted_by_id, submitted_by_name, approved_by_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $expDefs = [
                ['Delivery_Expense', 'Crane & tail-lift unloading charge at site gate', (float)random_int(2500, 6500), 'Submitted', null],
                ['Warehouse_Expense', 'Pallet heat-treatment & fumigation certificate fee', (float)random_int(1800, 4200), 'Approved', $opsMgr['id']],
                ['Local_Purchase_Claim', 'Heavy duty strapping & corner protection kits', (float)random_int(1200, 3500), 'Submitted', null],
            ];
            foreach ($expDefs as $idx => $ed) {
                $wh = $warehouses[$idx % count($warehouses)];
                $ref = !empty($dispatchedRows[$idx]) ? ('DSP-' . date('Y') . '-' . sprintf('%04d', $idx + 1)) : null;
                $insExp->execute([
                    sprintf('EXP-%s-%04d', date('Y'), $idx + 1),
                    $wh['id'],
                    $ed[0],
                    $ref,
                    $ed[1],
                    $ed[2],
                    $ed[3],
                    $clerk['id'],
                    $clerk['name'],
                    $ed[4],
                ]);
            }

            \App\Services\InventoryAuditService::backfillFromLegacyRecords($pdo);

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }
}
