<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use InvalidArgumentException;
use PDO;

/**
 * Module 01 Foundation Business Service (MA-02..06, TS-01..04):
 * - Customer Site Registry, Dual-Column In/Out Warranty Multi-Asset Split
 * - Geo-Haversine Engineer-to-Site Distance Mapping
 * - Bulk AMC/Warranty CSV Importer with atomic rollback
 * - Temp Site Engine with 0-7d / 8-15d / 16+d Ageing Clocks & Conversion Gate
 */
class SiteAssetService
{
    private const MAX_LIMIT = 20;

    public static function listSites(array $query): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $search = trim((string) ($query['search'] ?? ''));
        $coverage = trim((string) ($query['coverage_type'] ?? ''));
        $customerId = (int) ($query['customer_id'] ?? 0);

        if ($search !== '') {
            $where[] = '(cs.site_code LIKE ? OR cs.site_name LIKE ? OR cs.customer_name LIKE ? OR COALESCE(cs.pincode,\'\') LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
        }
        if ($coverage !== '' && $coverage !== 'ALL') {
            $where[] = 'cs.coverage_type = ?';
            $p[] = $coverage;
        }
        if ($customerId > 0) {
            $where[] = 'cs.customer_id = ?';
            $p[] = $customerId;
        }

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM customer_sites cs WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("
            SELECT cs.*,
                   (SELECT COUNT(*) FROM site_assets sa WHERE sa.site_id = cs.id AND sa.coverage_status IN ('IN_WARRANTY','AMC_ACTIVE','RENTAL_OPEX')) AS in_warranty_count,
                   (SELECT COUNT(*) FROM site_assets sa WHERE sa.site_id = cs.id AND sa.coverage_status = 'OUT_OF_WARRANTY') AS out_warranty_count,
                   (SELECT COUNT(*) FROM site_engineer_mappings sem WHERE sem.site_id = cs.id AND sem.is_active = 1) AS assigned_engineers_count
            FROM customer_sites cs
            WHERE {$wSql}
            ORDER BY cs.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ");
        $st->execute($p);

        return [
            'data' => $st->fetchAll(PDO::FETCH_ASSOC),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    public static function getSiteDetail(int $siteId): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $st = $pdo->prepare("SELECT * FROM customer_sites WHERE id = ? LIMIT 1");
        $st->execute([$siteId]);
        $site = $st->fetch(PDO::FETCH_ASSOC);
        if (!$site) {
            throw new InvalidArgumentException("Site #{$siteId} not found.");
        }

        $assetStmt = $pdo->prepare("SELECT * FROM site_assets WHERE site_id = ? ORDER BY id DESC");
        $assetStmt->execute([$siteId]);
        $assets = $assetStmt->fetchAll(PDO::FETCH_ASSOC);

        $today = date('Y-m-d');
        $inWarranty = [];
        $outWarranty = [];
        foreach ($assets as $a) {
            $activeDateOk = true;
            if ($a['coverage_status'] === 'IN_WARRANTY' && !empty($a['warranty_end']) && $a['warranty_end'] < $today) {
                $activeDateOk = false;
            }
            if ($a['coverage_status'] === 'AMC_ACTIVE' && !empty($a['amc_end']) && $a['amc_end'] < $today) {
                $activeDateOk = false;
            }
            if ($activeDateOk && in_array($a['coverage_status'], ['IN_WARRANTY', 'AMC_ACTIVE', 'RENTAL_OPEX'], true)) {
                $inWarranty[] = $a;
            } else {
                $outWarranty[] = $a;
            }
        }

        $mapStmt = $pdo->prepare("SELECT * FROM site_engineer_mappings WHERE site_id = ? ORDER BY distance_km ASC");
        $mapStmt->execute([$siteId]);
        $mappings = $mapStmt->fetchAll(PDO::FETCH_ASSOC);

        return [
            'site' => $site,
            'in_warranty_assets' => $inWarranty,
            'out_warranty_assets' => $outWarranty,
            'engineer_mappings' => $mappings,
        ];
    }

    public static function createSite(array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $customerId = (int) ($data['customer_id'] ?? 0);
        $siteCode = strtoupper(trim((string) ($data['site_code'] ?? '')));
        $siteName = trim((string) ($data['site_name'] ?? ''));
        if ($customerId <= 0 || $siteCode === '' || $siteName === '') {
            throw new InvalidArgumentException('Customer, Site Code (SOL ID), and Site Name are mandatory.');
        }

        $cust = $pdo->prepare("SELECT name, company FROM customers WHERE id = ? LIMIT 1");
        $cust->execute([$customerId]);
        $cRow = $cust->fetch(PDO::FETCH_ASSOC);
        if (!$cRow) {
            throw new InvalidArgumentException('Selected customer does not exist.');
        }
        $custName = (string) ($cRow['company'] ?: $cRow['name']);

        [$lat, $lng, $stateName, $cityName, $stateId, $cityId, $zoneId] = self::resolveGeoByPincode(
            $pdo,
            trim((string) ($data['pincode'] ?? '')),
            isset($data['latitude']) ? (float) $data['latitude'] : null,
            isset($data['longitude']) ? (float) $data['longitude'] : null
        );

        $ins = $pdo->prepare("
            INSERT INTO customer_sites (
                site_code, customer_id, customer_name, site_name, vertical, coverage_type,
                address, zone_id, state_id, city_id, state_name, city_name, pincode,
                latitude, longitude, spoc_name, spoc_phone, spoc_email,
                po_number, po_date, coverage_start, coverage_end,
                do_number, do_date, delivery_mode, site_category, pm_interval_months,
                buyer_address, buyer_gstin, salesperson_name, sites_batch_count,
                bank_end_user, area_landmark, branch_id, branch_name,
                others_description, others_rate, has_buyback, buyback_details, buyback_amount_inr,
                is_active, created_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        ");
        $ins->execute([
            $siteCode,
            $customerId,
            $custName,
            $siteName,
            trim((string) ($data['vertical'] ?? 'Enterprise')),
            trim((string) ($data['coverage_type'] ?? 'Warranty')),
            trim((string) ($data['address'] ?? '')),
            $zoneId,
            $stateId,
            $cityId,
            !empty($data['state_name']) ? trim((string) $data['state_name']) : $stateName,
            !empty($data['city_name']) ? trim((string) $data['city_name']) : $cityName,
            trim((string) ($data['pincode'] ?? '')),
            $lat,
            $lng,
            trim((string) ($data['spoc_name'] ?? '')),
            trim((string) ($data['spoc_phone'] ?? '')),
            trim((string) ($data['spoc_email'] ?? '')),
            trim((string) ($data['po_number'] ?? '')),
            !empty($data['po_date']) ? $data['po_date'] : null,
            !empty($data['coverage_start']) ? $data['coverage_start'] : null,
            !empty($data['coverage_end']) ? $data['coverage_end'] : null,
            trim((string) ($data['do_number'] ?? '')),
            !empty($data['do_date']) ? $data['do_date'] : null,
            trim((string) ($data['delivery_mode'] ?? 'site_del')),
            trim((string) ($data['site_category'] ?? 'sales')),
            (int) ($data['pm_interval_months'] ?? 3),
            trim((string) ($data['buyer_address'] ?? '')),
            trim((string) ($data['buyer_gstin'] ?? '')),
            trim((string) ($data['salesperson_name'] ?? '')),
            max(1, (int) ($data['sites_batch_count'] ?? 1)),
            trim((string) ($data['bank_end_user'] ?? '')),
            trim((string) ($data['area_landmark'] ?? '')),
            !empty($data['branch_id']) ? (int) $data['branch_id'] : null,
            trim((string) ($data['branch_name'] ?? '')),
            trim((string) ($data['others_description'] ?? '')),
            (float) ($data['others_rate'] ?? 0),
            !empty($data['has_buyback']) ? 1 : 0,
            trim((string) ($data['buyback_details'] ?? '')),
            (float) ($data['buyback_amount_inr'] ?? 0),
            (int) ($actor['id'] ?? 1),
        ]);

        $newId = (int) $pdo->lastInsertId();

        // Register inline multi-component assets submitted in Site form (UPS, Battery, Isolation, Stabilizer, AVR, etc.)
        if (!empty($data['assets']) && is_array($data['assets'])) {
            foreach ($data['assets'] as $idx => $assetRow) {
                if (!is_array($assetRow)) {
                    continue;
                }
                $aName = trim((string) ($assetRow['product_name'] ?? $assetRow['model_name'] ?? ''));
                $aSerial = trim((string) ($assetRow['serial_number'] ?? ''));
                if ($aName === '' && $aSerial === '' && empty($assetRow['model_spec_id'])) {
                    continue;
                }
                if ($aSerial === '') {
                    $aSerial = "{$siteCode}-" . strtoupper(substr((string) ($assetRow['asset_category'] ?? 'AST'), 0, 3)) . '-' . ($idx + 1) . '-' . strtoupper(bin2hex(random_bytes(2)));
                }
                $covStatus = ($data['site_category'] ?? 'sales') === 'AMC' ? 'AMC_ACTIVE' : ($assetRow['coverage_status'] ?? 'IN_WARRANTY');
                $wMonths = (int) ($assetRow['warranty_months'] ?? 12);
                $startDt = !empty($assetRow['warranty_start']) ? $assetRow['warranty_start'] : (!empty($data['coverage_start']) ? $data['coverage_start'] : date('Y-m-d'));
                $endDt = !empty($assetRow['warranty_end']) ? $assetRow['warranty_end'] : (!empty($data['coverage_end']) ? $data['coverage_end'] : date('Y-m-d', strtotime("+{$wMonths} months", strtotime($startDt))));

                self::addAsset($newId, [
                    'asset_category' => $assetRow['asset_category'] ?? 'UPS',
                    'model_spec_id' => $assetRow['model_spec_id'] ?? null,
                    'product_id' => $assetRow['product_id'] ?? null,
                    'product_name' => $aName !== '' ? $aName : ($assetRow['asset_category'] ?? 'UPS System'),
                    'serial_number' => $aSerial,
                    'quantity' => max(1, (int) ($assetRow['quantity'] ?? 1)),
                    'warranty_months' => $wMonths,
                    'unit_rate_inr' => (float) ($assetRow['unit_rate_inr'] ?? 0),
                    'buyback_rate_inr' => (float) ($assetRow['buyback_rate_inr'] ?? 0),
                    'coverage_status' => $covStatus,
                    'warranty_start' => $covStatus === 'AMC_ACTIVE' ? null : $startDt,
                    'warranty_end' => $covStatus === 'AMC_ACTIVE' ? null : $endDt,
                    'amc_start' => $covStatus === 'AMC_ACTIVE' ? $startDt : null,
                    'amc_end' => $covStatus === 'AMC_ACTIVE' ? $endDt : null,
                    'rate_card_per_visit_inr' => (float) ($assetRow['rate_card_per_visit_inr'] ?? 2500),
                ], $actor);
            }
        }
        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'CREATE_SITE',
            'CustomerSite',
            (string) $newId,
            null,
            ['site_code' => $siteCode, 'customer_id' => $customerId],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return self::getSiteDetail($newId);
    }

    public static function toggleSiteActive(int $siteId, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $st = $pdo->prepare("SELECT id, is_active, site_code FROM customer_sites WHERE id = ? LIMIT 1");
        $st->execute([$siteId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException('Site not found.');
        }
        $next = ((int) $row['is_active'] === 1) ? 0 : 1;
        $upd = $pdo->prepare("UPDATE customer_sites SET is_active = ?, updated_at = NOW() WHERE id = ?");
        $upd->execute([$next, $siteId]);

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'TOGGLE_SITE_STATUS',
            'CustomerSite',
            (string) $siteId,
            ['is_active' => (int) $row['is_active']],
            ['is_active' => $next],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return ['id' => $siteId, 'is_active' => $next];
    }

    public static function addAsset(int $siteId, array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $st = $pdo->prepare("SELECT id, customer_id FROM customer_sites WHERE id = ? LIMIT 1");
        $st->execute([$siteId]);
        $site = $st->fetch(PDO::FETCH_ASSOC);
        if (!$site) {
            throw new InvalidArgumentException("Site #{$siteId} not found.");
        }

        $serial = strtoupper(trim((string) ($data['serial_number'] ?? '')));
        $productName = trim((string) ($data['product_name'] ?? ''));
        $productId = !empty($data['product_id']) ? (int) $data['product_id'] : null;
        $sku = trim((string) ($data['sku'] ?? ''));

        if ($productId && $productName === '') {
            $pr = $pdo->prepare("SELECT sku, name FROM products WHERE id = ? LIMIT 1");
            $pr->execute([$productId]);
            $pRow = $pr->fetch(PDO::FETCH_ASSOC);
            if ($pRow) {
                $sku = $sku ?: (string) $pRow['sku'];
                $productName = (string) $pRow['name'];
            }
        }

        if ($serial === '' || $productName === '') {
            throw new InvalidArgumentException('Serial Number and Product Name are mandatory.');
        }

        $dup = $pdo->prepare("SELECT id FROM site_assets WHERE serial_number = ? LIMIT 1");
        $dup->execute([$serial]);
        if ($dup->fetch()) {
            throw new InvalidArgumentException("Duplicate serial number '{$serial}' already registered on another site.");
        }

        $ins = $pdo->prepare("
            INSERT INTO site_assets (
                site_id, customer_id, product_id, sku, product_name, serial_number,
                asset_category, model_spec_id, quantity, warranty_months, unit_rate_inr, buyback_rate_inr,
                capacity_kva, battery_bank_details, installation_date, coverage_status,
                warranty_start, warranty_end, amc_start, amc_end, rate_card_per_visit_inr, created_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $ins->execute([
            $siteId,
            (int) $site['customer_id'],
            $productId,
            $sku,
            $productName,
            $serial,
            trim((string) ($data['asset_category'] ?? 'UPS')),
            !empty($data['model_spec_id']) ? (int) $data['model_spec_id'] : null,
            max(1, (int) ($data['quantity'] ?? 1)),
            (int) ($data['warranty_months'] ?? 12),
            (float) ($data['unit_rate_inr'] ?? 0),
            (float) ($data['buyback_rate_inr'] ?? 0),
            trim((string) ($data['capacity_kva'] ?? '')),
            trim((string) ($data['battery_bank_details'] ?? '')),
            !empty($data['installation_date']) ? $data['installation_date'] : null,
            trim((string) ($data['coverage_status'] ?? 'IN_WARRANTY')),
            !empty($data['warranty_start']) ? $data['warranty_start'] : null,
            !empty($data['warranty_end']) ? $data['warranty_end'] : null,
            !empty($data['amc_start']) ? $data['amc_start'] : null,
            !empty($data['amc_end']) ? $data['amc_end'] : null,
            (float) ($data['rate_card_per_visit_inr'] ?? 2500),
            (int) ($actor['id'] ?? 1),
        ]);

        $assetId = (int) $pdo->lastInsertId();
        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'REGISTER_SITE_ASSET',
            'SiteAsset',
            (string) $assetId,
            null,
            ['site_id' => $siteId, 'serial_number' => $serial],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        $f = $pdo->prepare("SELECT * FROM site_assets WHERE id = ?");
        $f->execute([$assetId]);
        return $f->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public static function assignEngineer(int $siteId, array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $siteSt = $pdo->prepare("SELECT id, latitude, longitude, pincode FROM customer_sites WHERE id = ? LIMIT 1");
        $siteSt->execute([$siteId]);
        $site = $siteSt->fetch(PDO::FETCH_ASSOC);
        if (!$site) {
            throw new InvalidArgumentException("Site #{$siteId} not found.");
        }

        $engUserId = (int) ($data['engineer_user_id'] ?? 0);
        if ($engUserId <= 0) {
            throw new InvalidArgumentException('Select an engineer user.');
        }
        $uSt = $pdo->prepare("SELECT id, name, legacy_engg_id FROM users WHERE id = ? LIMIT 1");
        $uSt->execute([$engUserId]);
        $uRow = $uSt->fetch(PDO::FETCH_ASSOC);
        if (!$uRow) {
            throw new InvalidArgumentException('Selected engineer user not found.');
        }

        $distanceKm = isset($data['distance_km']) && $data['distance_km'] !== ''
            ? round((float) $data['distance_km'], 2)
            : self::computeEngineerDistanceKm($pdo, $site, $uRow);

        $chk = $pdo->prepare("SELECT id FROM site_engineer_mappings WHERE site_id = ? AND engineer_user_id = ? LIMIT 1");
        $chk->execute([$siteId, $engUserId]);
        $existingId = $chk->fetchColumn();
        if ($existingId) {
            $upd = $pdo->prepare("UPDATE site_engineer_mappings SET role_tag = ?, distance_km = ?, is_active = 1, updated_at = NOW() WHERE id = ?");
            $upd->execute([trim((string) ($data['role_tag'] ?? 'Primary')), $distanceKm, $existingId]);
        } else {
            $ins = $pdo->prepare("
                INSERT INTO site_engineer_mappings (site_id, engineer_user_id, engineer_name, role_tag, distance_km, is_active, assigned_by_id)
                VALUES (?, ?, ?, ?, ?, 1, ?)
            ");
            $ins->execute([
                $siteId,
                $engUserId,
                $uRow['name'],
                trim((string) ($data['role_tag'] ?? 'Primary')),
                $distanceKm,
                (int) ($actor['id'] ?? 1),
            ]);
        }

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'ASSIGN_SITE_ENGINEER',
            'CustomerSite',
            (string) $siteId,
            null,
            ['engineer_user_id' => $engUserId, 'distance_km' => $distanceKm],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return self::getSiteDetail($siteId)['engineer_mappings'];
    }

    /**
     * MA-02: Bulk CSV/JSON Site & Asset Importer with row validation & atomic rollback on fail_on_error.
     */
    public static function bulkImportSites(array $rows, string $filename, array $actor, bool $atomicRollback = true): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        if (empty($rows)) {
            throw new InvalidArgumentException('No import rows provided.');
        }

        $errors = [];
        $inserted = 0;

        if ($atomicRollback) {
            $pdo->beginTransaction();
        }
        try {
            foreach ($rows as $idx => $r) {
                $rowNum = $idx + 1;
                try {
                    $siteCode = strtoupper(trim((string) ($r['site_code'] ?? '')));
                    $custId = (int) ($r['customer_id'] ?? 0);
                    $siteName = trim((string) ($r['site_name'] ?? ''));
                    if ($custId <= 0 || $siteCode === '' || $siteName === '') {
                        throw new InvalidArgumentException('Missing customer_id, site_code, or site_name.');
                    }

                    $pincode = trim((string) ($r['pincode'] ?? ''));
                    if ($pincode !== '' && !preg_match('/^\d{6}$/', $pincode)) {
                        throw new InvalidArgumentException("Invalid 6-digit pincode '{$pincode}'.");
                    }

                    $siteRes = self::createSite([
                        'customer_id' => $custId,
                        'site_code' => $siteCode,
                        'site_name' => $siteName,
                        'vertical' => $r['vertical'] ?? 'Enterprise',
                        'coverage_type' => $r['coverage_type'] ?? 'AMC',
                        'pincode' => $pincode,
                        'address' => $r['address'] ?? '',
                        'spoc_name' => $r['spoc_name'] ?? '',
                        'spoc_phone' => $r['spoc_phone'] ?? '',
                        'coverage_start' => $r['coverage_start'] ?? null,
                        'coverage_end' => $r['coverage_end'] ?? null,
                    ], $actor);

                    if (!empty($r['serial_number'])) {
                        self::addAsset((int) $siteRes['site']['id'], [
                            'serial_number' => $r['serial_number'],
                            'product_name' => $r['product_name'] ?? 'UPS System',
                            'coverage_status' => $r['asset_coverage_status'] ?? 'AMC_ACTIVE',
                            'amc_start' => $r['coverage_start'] ?? null,
                            'amc_end' => $r['coverage_end'] ?? null,
                        ], $actor);
                    }
                    $inserted++;
                } catch (\Throwable $e) {
                    $errors[] = ['row' => $rowNum, 'error' => $e->getMessage()];
                }
            }

            if ($atomicRollback && !empty($errors)) {
                $pdo->rollBack();
                $inserted = 0;
                $status = 'ROLLED_BACK';
            } else {
                if ($atomicRollback && $pdo->inTransaction()) {
                    $pdo->commit();
                }
                $status = empty($errors) ? 'COMPLETED' : 'PARTIAL';
            }
        } catch (\Throwable $e) {
            if ($atomicRollback && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $bIns = $pdo->prepare("
            INSERT INTO site_bulk_import_batches (
                filename, total_rows, inserted_rows, failed_rows, error_report_json, status, uploaded_by_id, uploaded_by_name
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $bIns->execute([
            $filename,
            count($rows),
            $inserted,
            count($errors),
            json_encode($errors),
            $status,
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
        ]);

        return [
            'batch_id' => (int) $pdo->lastInsertId(),
            'status' => $status,
            'total_rows' => count($rows),
            'inserted_rows' => $inserted,
            'failed_rows' => count($errors),
            'errors' => $errors,
        ];
    }

    // -------------------------------------------------------------------------
    // TEMP SITE ENGINE (TS-01..04)
    // -------------------------------------------------------------------------
    public static function listTempSites(array $query): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $status = trim((string) ($query['status'] ?? ''));
        $bucket = trim((string) ($query['bucket'] ?? ''));
        $search = trim((string) ($query['search'] ?? ''));

        if ($status !== '' && $status !== 'ALL') {
            $where[] = 'ts.status = ?';
            $p[] = $status;
        }
        if ($search !== '') {
            $where[] = '(ts.temp_site_code LIKE ? OR ts.customer_name LIKE ? OR COALESCE(ts.reported_serial,\'\') LIKE ? OR COALESCE(ts.branch_name,\'\') LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
        }
        if ($bucket === '0-7d') {
            $where[] = 'DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at) <= 7';
        } elseif ($bucket === '8-15d') {
            $where[] = 'DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at) BETWEEN 8 AND 15';
        } elseif ($bucket === '16+d') {
            $where[] = 'DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at) >= 16';
        }

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM temp_sites ts WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("
            SELECT ts.*,
                   GREATEST(DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at), 0) AS elapsed_days,
                   CASE
                     WHEN DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at) >= 16 THEN '16+d Critical Lock'
                     WHEN DATEDIFF(COALESCE(ts.closed_at, NOW()), ts.opened_at) >= 8 THEN '8-15d Sales Escalation'
                     ELSE '0-7d Standard Dispatch'
                   END AS ageing_bucket
            FROM temp_sites ts
            WHERE {$wSql}
            ORDER BY (ts.status = 'OPEN') DESC, elapsed_days DESC, ts.id DESC
            LIMIT {$limit} OFFSET {$offset}
        ");
        $st->execute($p);

        return [
            'data' => $st->fetchAll(PDO::FETCH_ASSOC),
            'analytics' => self::getTempSiteAnalytics($pdo),
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    public static function createTempSite(array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $customerName = trim((string) ($data['customer_name'] ?? ''));
        $issue = trim((string) ($data['reported_issue'] ?? ''));
        if ($customerName === '' || $issue === '') {
            throw new InvalidArgumentException('Customer Name and Reported Breakdown Issue are mandatory.');
        }

        $code = 'TS-' . date('Ymd') . '-' . strtoupper(bin2hex(random_bytes(2)));
        $ins = $pdo->prepare("
            INSERT INTO temp_sites (
                temp_site_code, customer_name, contact_person, contact_phone, address,
                pincode, branch_name, reported_asset_model, reported_serial, reported_issue,
                assigned_salesperson_id, assigned_salesperson_name, assigned_engineer_id,
                assigned_engineer_name, status, estimated_cost_to_serve_inr, tickets_served_count,
                subject, po_number, atm_site_id, bank_end_user, area_landmark, city_name,
                state_name, branch_id, site_classification, call_type, problem_category,
                contact_email, whatsapp_numbers, cc_emails, approved_by, temp_reason, created_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $ins->execute([
            $code,
            $customerName,
            trim((string) ($data['contact_person'] ?? '')),
            trim((string) ($data['contact_phone'] ?? '')),
            trim((string) ($data['address'] ?? '')),
            trim((string) ($data['pincode'] ?? '')),
            trim((string) ($data['branch_name'] ?? 'Central')),
            trim((string) ($data['reported_asset_model'] ?? '')),
            trim((string) ($data['reported_serial'] ?? '')),
            $issue,
            !empty($data['assigned_salesperson_id']) ? (int) $data['assigned_salesperson_id'] : null,
            trim((string) ($data['assigned_salesperson_name'] ?? '')),
            !empty($data['assigned_engineer_id']) ? (int) $data['assigned_engineer_id'] : null,
            trim((string) ($data['assigned_engineer_name'] ?? '')),
            (float) ($data['estimated_cost_to_serve_inr'] ?? 2500),
            trim((string) ($data['subject'] ?? '')),
            trim((string) ($data['po_number'] ?? '')),
            trim((string) ($data['atm_site_id'] ?? '')),
            trim((string) ($data['bank_end_user'] ?? '')),
            trim((string) ($data['area_landmark'] ?? '')),
            trim((string) ($data['city_name'] ?? '')),
            trim((string) ($data['state_name'] ?? '')),
            !empty($data['branch_id']) ? (int) $data['branch_id'] : null,
            trim((string) ($data['site_classification'] ?? 'goodwill')),
            trim((string) ($data['call_type'] ?? 'service')),
            trim((string) ($data['problem_category'] ?? '')),
            trim((string) ($data['contact_email'] ?? '')),
            trim((string) ($data['whatsapp_numbers'] ?? '')),
            trim((string) ($data['cc_emails'] ?? '')),
            trim((string) ($data['approved_by'] ?? '')),
            trim((string) ($data['temp_reason'] ?? '')),
            (int) ($actor['id'] ?? 1),
        ]);

        $id = (int) $pdo->lastInsertId();
        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'CREATE_TEMP_SITE',
            'TempSite',
            (string) $id,
            null,
            ['temp_site_code' => $code, 'customer_name' => $customerName],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        $f = $pdo->prepare("SELECT * FROM temp_sites WHERE id = ?");
        $f->execute([$id]);
        return $f->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public static function convertTempSite(int $tempId, array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $st = $pdo->prepare("SELECT * FROM temp_sites WHERE id = ? LIMIT 1");
        $st->execute([$tempId]);
        $ts = $st->fetch(PDO::FETCH_ASSOC);
        if (!$ts) {
            throw new InvalidArgumentException("Temp Site #{$tempId} not found.");
        }
        if ($ts['status'] !== 'OPEN') {
            throw new InvalidArgumentException('Temp Site is already closed or converted.');
        }

        $siteResult = self::createSite([
            'customer_id' => (int) ($data['customer_id'] ?? 0),
            'site_code' => trim((string) ($data['site_code'] ?? $ts['temp_site_code'])),
            'site_name' => trim((string) ($data['site_name'] ?? ($ts['customer_name'] . ' — Converted Site'))),
            'vertical' => $data['vertical'] ?? 'Enterprise',
            'coverage_type' => $data['coverage_type'] ?? 'AMC',
            'address' => $data['address'] ?? $ts['address'],
            'pincode' => $data['pincode'] ?? $ts['pincode'],
            'spoc_name' => $data['spoc_name'] ?? $ts['contact_person'],
            'spoc_phone' => $data['spoc_phone'] ?? $ts['contact_phone'],
            'po_number' => $data['po_number'] ?? '',
            'coverage_start' => $data['coverage_start'] ?? date('Y-m-d'),
            'coverage_end' => $data['coverage_end'] ?? date('Y-m-d', strtotime('+1 year')),
        ], $actor);

        $newSiteId = (int) $siteResult['site']['id'];
        if (!empty($ts['reported_serial']) || !empty($data['serial_number'])) {
            self::addAsset($newSiteId, [
                'serial_number' => $data['serial_number'] ?? $ts['reported_serial'],
                'product_name' => $data['product_name'] ?? ($ts['reported_asset_model'] ?: 'Converted Field Unit'),
                'coverage_status' => 'AMC_ACTIVE',
                'amc_start' => $data['coverage_start'] ?? date('Y-m-d'),
                'amc_end' => $data['coverage_end'] ?? date('Y-m-d', strtotime('+1 year')),
            ], $actor);
        }

        $upd = $pdo->prepare("
            UPDATE temp_sites
            SET status = 'CONVERTED_PERMANENT', converted_site_id = ?, closed_at = NOW()
            WHERE id = ?
        ");
        $upd->execute([$newSiteId, $tempId]);

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'CONVERT_TEMP_SITE',
            'TempSite',
            (string) $tempId,
            ['status' => 'OPEN'],
            ['status' => 'CONVERTED_PERMANENT', 'converted_site_id' => $newSiteId],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return ['temp_site_id' => $tempId, 'converted_site_id' => $newSiteId];
    }

    public static function closeTempSite(int $tempId, array $data, array $actor): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $reason = trim((string) ($data['closure_reason_code'] ?? ''));
        if ($reason === '') {
            throw new InvalidArgumentException('Mandatory business closure reason is required.');
        }
        $status = $reason === 'ONE_OFF_BILLED' ? 'CLOSED_ONE_OFF_BILLED' : 'CLOSED_COMMERCIAL_REFUSAL';
        $dues = (float) ($data['dues_collected_inr'] ?? 0);
        $notes = trim((string) ($data['closure_notes'] ?? ''));

        $upd = $pdo->prepare("
            UPDATE temp_sites
            SET status = ?, closure_reason_code = ?, closure_notes = ?, dues_collected_inr = ?, closed_at = NOW()
            WHERE id = ?
        ");
        $upd->execute([$status, $reason, $notes, $dues, $tempId]);

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'CLOSE_TEMP_SITE',
            'TempSite',
            (string) $tempId,
            ['status' => 'OPEN'],
            ['status' => $status, 'closure_reason_code' => $reason, 'dues_collected_inr' => $dues],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return ['id' => $tempId, 'status' => $status];
    }

    private static function getTempSiteAnalytics(PDO $pdo): array
    {
        $row = $pdo->query("
            SELECT COUNT(*) AS total_count,
                   SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) AS open_count,
                   SUM(CASE WHEN status = 'CONVERTED_PERMANENT' THEN 1 ELSE 0 END) AS converted_count,
                   SUM(CASE WHEN status = 'OPEN' AND DATEDIFF(NOW(), opened_at) BETWEEN 8 AND 15 THEN 1 ELSE 0 END) AS bucket_8_15,
                   SUM(CASE WHEN status = 'OPEN' AND DATEDIFF(NOW(), opened_at) >= 16 THEN 1 ELSE 0 END) AS bucket_16_plus,
                   COALESCE(SUM(estimated_cost_to_serve_inr), 0) AS total_cost_to_serve,
                   COALESCE(SUM(dues_collected_inr), 0) AS total_dues_collected
            FROM temp_sites
        ")->fetch(PDO::FETCH_ASSOC) ?: [];

        $tot = max(1, (int) ($row['total_count'] ?? 0));
        return [
            'total_count' => (int) ($row['total_count'] ?? 0),
            'open_count' => (int) ($row['open_count'] ?? 0),
            'converted_count' => (int) ($row['converted_count'] ?? 0),
            'conversion_yield_pct' => round(((int) ($row['converted_count'] ?? 0) / $tot) * 100, 1),
            'bucket_8_15' => (int) ($row['bucket_8_15'] ?? 0),
            'bucket_16_plus' => (int) ($row['bucket_16_plus'] ?? 0),
            'total_cost_to_serve' => (float) ($row['total_cost_to_serve'] ?? 0),
            'total_dues_collected' => (float) ($row['total_dues_collected'] ?? 0),
        ];
    }

    private static function resolveGeoByPincode(PDO $pdo, string $pincode, ?float $lat, ?float $lng): array
    {
        $stateName = null;
        $cityName = null;
        $stateId = null;
        $cityId = null;
        $zoneId = null;
        if ($pincode !== '') {
            try {
                $st = $pdo->prepare("
                    SELECT pm.state_id, pm.city_id, pm.zone_id, pm.latitude, pm.longitude,
                           s.state_name AS state_name, c.city_name AS city_name
                    FROM pincode_masters pm
                    LEFT JOIN states s ON s.id = pm.state_id
                    LEFT JOIN cities c ON c.id = pm.city_id
                    WHERE pm.pincode = ? LIMIT 1
                ");
                $st->execute([$pincode]);
                $pm = $st->fetch(PDO::FETCH_ASSOC);
                if ($pm) {
                    $stateId = $pm['state_id'] ? (int) $pm['state_id'] : null;
                    $cityId = $pm['city_id'] ? (int) $pm['city_id'] : null;
                    $zoneId = $pm['zone_id'] ? (int) $pm['zone_id'] : null;
                    $stateName = $pm['state_name'] ?: null;
                    $cityName = $pm['city_name'] ?: null;
                    if ($lat === null && $pm['latitude'] !== null) {
                        $lat = (float) $pm['latitude'];
                    }
                    if ($lng === null && $pm['longitude'] !== null) {
                        $lng = (float) $pm['longitude'];
                    }
                }
            } catch (\Throwable $e) {
                // fallback silently
            }
        }
        return [$lat, $lng, $stateName, $cityName, $stateId, $cityId, $zoneId];
    }

    private static function computeEngineerDistanceKm(PDO $pdo, array $site, array $userRow): float
    {
        if (empty($site['latitude']) || empty($site['longitude']) || empty($userRow['legacy_engg_id'])) {
            return 0.0;
        }
        try {
            $st = $pdo->prepare("SELECT latitude, longitude FROM avoservice_avoserviservice.area_engg WHERE engg_id = ? LIMIT 1");
            $st->execute([$userRow['legacy_engg_id']]);
            $eng = $st->fetch(PDO::FETCH_ASSOC);
            if (!$eng || empty($eng['latitude']) || empty($eng['longitude'])) {
                return 0.0;
            }
            $lat1 = deg2rad((float) $site['latitude']);
            $lon1 = deg2rad((float) $site['longitude']);
            $lat2 = deg2rad((float) $eng['latitude']);
            $lon2 = deg2rad((float) $eng['longitude']);
            $dlat = $lat2 - $lat1;
            $dlon = $lon2 - $lon1;
            $a = sin($dlat / 2) ** 2 + cos($lat1) * cos($lat2) * sin($dlon / 2) ** 2;
            return round(6371 * 2 * asin(min(1, sqrt($a))), 2);
        } catch (\Throwable $e) {
            return 0.0;
        }
    }

    /**
     * Form metadata matching legacy avo_old_project dropdowns:
     * asset categories, asset models (1,391 specs), AVO branches, states, customers & engineers.
     */
    public static function getFormMetadata(): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $assetCategories = [];
        $assetSpecs = [];
        $branches = [];
        $legacyStates = [];

        try {
            $hasAssets = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='avoservice_avoserviservice' AND table_name='assets'")->fetchColumn() > 0;
            if ($hasAssets) {
                $assetCategories = $pdo->query("SELECT assets_id AS id, assets_name AS name FROM avoservice_avoserviservice.assets ORDER BY assets_id ASC")->fetchAll(PDO::FETCH_ASSOC);
                $assetSpecs = $pdo->query("SELECT ass_spc_id AS id, assets_id AS category_id, name, company_name, price FROM avoservice_avoserviservice.assets_specification ORDER BY assets_id ASC, name ASC")->fetchAll(PDO::FETCH_ASSOC);
                $branches = $pdo->query("SELECT id, name, lat, `long` AS lng, phone FROM avoservice_avoserviservice.avo_branch ORDER BY name ASC")->fetchAll(PDO::FETCH_ASSOC);
                $legacyStates = $pdo->query("SELECT state_id AS id, state AS name, branch_id FROM avoservice_avoserviservice.state ORDER BY state ASC")->fetchAll(PDO::FETCH_ASSOC);
            }
        } catch (\Throwable $e) {
            // fallback gracefully
        }

        $customers = $pdo->query("SELECT id, name, company, email, phone, tax_number, address, pincode FROM customers ORDER BY COALESCE(company, name) ASC LIMIT 500")->fetchAll(PDO::FETCH_ASSOC);
        $salespersons = $pdo->query("SELECT id, name, role_type FROM users WHERE is_active = 1 ORDER BY name ASC")->fetchAll(PDO::FETCH_ASSOC);
        $erpStates = $pdo->query("SELECT id, state_name AS name FROM states ORDER BY state_name ASC")->fetchAll(PDO::FETCH_ASSOC);

        return [
            'asset_categories' => $assetCategories ?: [
                ['id' => 1, 'name' => 'UPS'],
                ['id' => 2, 'name' => 'Battery'],
                ['id' => 7, 'name' => 'Stabilizer'],
                ['id' => 8, 'name' => 'Isolation Transformer'],
                ['id' => 10, 'name' => 'AVR'],
                ['id' => 11, 'name' => 'Solar'],
            ],
            'asset_specs' => $assetSpecs,
            'branches' => $branches,
            'states' => !empty($legacyStates) ? $legacyStates : $erpStates,
            'customers' => $customers,
            'salespersons' => $salespersons,
        ];
    }

    /**
     * ATM / SOL ID Lookup mimicking getatm_detail.php:
     * Checks avo_erp.customer_sites first, then legacy avoservice_avoserviservice.atm & Amc if synced.
     */
    public static function lookupAtmSite(string $code): array
    {
        SiteAssetSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $code = trim($code);
        if ($code === '') {
            return ['found' => false, 'source' => null, 'site' => null];
        }

        $st = $pdo->prepare("SELECT * FROM customer_sites WHERE site_code = ? LIMIT 1");
        $st->execute([$code]);
        $existing = $st->fetch(PDO::FETCH_ASSOC);
        if ($existing) {
            return ['found' => true, 'source' => 'avo_erp.customer_sites', 'site' => $existing];
        }

        try {
            $hasAtm = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='avoservice_avoserviservice' AND table_name='atm'")->fetchColumn() > 0;
            if ($hasAtm) {
                $lSt = $pdo->prepare("SELECT atm_id AS site_code, bank_name AS bank_end_user, area AS area_landmark, pincode, city AS city_name, branch_id, state1 AS state_name, address FROM avoservice_avoserviservice.atm WHERE atm_id = ? LIMIT 1");
                $lSt->execute([$code]);
                $lRow = $lSt->fetch(PDO::FETCH_ASSOC);
                if ($lRow) {
                    return ['found' => true, 'source' => 'avoservice_avoserviservice.atm', 'site' => $lRow];
                }
            }
            $hasAmc = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='avoservice_avoserviservice' AND table_name='Amc'")->fetchColumn() > 0;
            if ($hasAmc) {
                $aSt = $pdo->prepare("SELECT ATMID AS site_code, BANKNAME AS bank_end_user, AREA AS area_landmark, PINCODE AS pincode, CITY AS city_name, BRANCH AS branch_id, STATE AS state_name, ADDRESS AS address FROM avoservice_avoserviservice.Amc WHERE ATMID = ? LIMIT 1");
                $aSt->execute([$code]);
                $aRow = $aSt->fetch(PDO::FETCH_ASSOC);
                if ($aRow) {
                    return ['found' => true, 'source' => 'avoservice_avoserviservice.Amc', 'site' => $aRow];
                }
            }
        } catch (\Throwable $e) {
            // Ignore if legacy tables not synced yet
        }

        return ['found' => false, 'source' => null, 'site' => null];
    }
}
