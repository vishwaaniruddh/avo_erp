<?php

/**
 * Lossless Bulk Importer for All-India Post Office, Pincode & Geo Master CSV
 * Usage: php backend/database/import_pincode_master.php [path/to/file.csv]
 */

require_once __DIR__ . '/../vendor/autoload.php';

use App\Core\Database;
use App\Models\AuditLog;

class PincodeMasterImporter
{
    private const DEFAULT_CSV = 'F:\\download\\5c2f62fe-5afa-4119-a499-fec9d604d5bd.csv';
    private const BATCH_SIZE = 500;

    /**
     * Official 36 Indian States/UTs mapping: CSV uppercase statename => [Official Name, GST/ISO Code, Zone Code]
     */
    private const STATE_MAP = [
        'ANDAMAN AND NICOBAR ISLANDS' => ['Andaman and Nicobar Islands', 'AN', 'ZN-SOUTH'],
        'ANDHRA PRADESH' => ['Andhra Pradesh', 'AP', 'ZN-SOUTH'],
        'ARUNACHAL PRADESH' => ['Arunachal Pradesh', 'AR', 'ZN-EAST'],
        'ASSAM' => ['Assam', 'AS', 'ZN-EAST'],
        'BIHAR' => ['Bihar', 'BR', 'ZN-EAST'],
        'CHANDIGARH' => ['Chandigarh', 'CH', 'ZN-NORTH'],
        'CHHATTISGARH' => ['Chhattisgarh', 'CG', 'ZN-CENTRAL'],
        'DELHI' => ['Delhi', 'DL', 'ZN-NORTH'],
        'GOA' => ['Goa', 'GA', 'ZN-WEST'],
        'GUJARAT' => ['Gujarat', 'GJ', 'ZN-WEST'],
        'HARYANA' => ['Haryana', 'HR', 'ZN-NORTH'],
        'HIMACHAL PRADESH' => ['Himachal Pradesh', 'HP', 'ZN-NORTH'],
        'JAMMU AND KASHMIR' => ['Jammu and Kashmir', 'JK', 'ZN-NORTH'],
        'JHARKHAND' => ['Jharkhand', 'JH', 'ZN-EAST'],
        'KARNATAKA' => ['Karnataka', 'KA', 'ZN-SOUTH'],
        'KERALA' => ['Kerala', 'KL', 'ZN-SOUTH'],
        'LADAKH' => ['Ladakh', 'LA', 'ZN-NORTH'],
        'LAKSHADWEEP' => ['Lakshadweep', 'LD', 'ZN-SOUTH'],
        'MADHYA PRADESH' => ['Madhya Pradesh', 'MP', 'ZN-CENTRAL'],
        'MAHARASHTRA' => ['Maharashtra', 'MH', 'ZN-WEST'],
        'MANIPUR' => ['Manipur', 'MN', 'ZN-EAST'],
        'MEGHALAYA' => ['Meghalaya', 'ML', 'ZN-EAST'],
        'MIZORAM' => ['Mizoram', 'MZ', 'ZN-EAST'],
        'NAGALAND' => ['Nagaland', 'NL', 'ZN-EAST'],
        'ODISHA' => ['Odisha', 'OD', 'ZN-EAST'],
        'PUDUCHERRY' => ['Puducherry', 'PY', 'ZN-SOUTH'],
        'PUNJAB' => ['Punjab', 'PB', 'ZN-NORTH'],
        'RAJASTHAN' => ['Rajasthan', 'RJ', 'ZN-NORTH'],
        'SIKKIM' => ['Sikkim', 'SK', 'ZN-EAST'],
        'TAMIL NADU' => ['Tamil Nadu', 'TN', 'ZN-SOUTH'],
        'TELANGANA' => ['Telangana', 'TS', 'ZN-SOUTH'],
        'THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU' => ['The Dadra and Nagar Haveli and Daman and Diu', 'DN', 'ZN-WEST'],
        'TRIPURA' => ['Tripura', 'TR', 'ZN-EAST'],
        'UTTAR PRADESH' => ['Uttar Pradesh', 'UP', 'ZN-NORTH'],
        'UTTARAKHAND' => ['Uttarakhand', 'UK', 'ZN-NORTH'],
        'WEST BENGAL' => ['West Bengal', 'WB', 'ZN-EAST'],
    ];

    private const LEGACY_STATE_RENAMES = [
        'orissa' => 'ODISHA',
        'pondicherry' => 'PUDUCHERRY',
        'dadra and nagar haveli' => 'THE DADRA AND NAGAR HAVELI AND DAMAN AND DIU',
    ];

    private const TIER1_DISTRICTS = [
        'MUMBAI', 'MUMBAI SUBURBAN', 'THANE', 'PUNE',
        'DELHI', 'NEW DELHI', 'CENTRAL DELHI', 'SOUTH DELHI', 'NORTH DELHI', 'EAST DELHI', 'WEST DELHI', 'SOUTH WEST DELHI', 'NORTH WEST DELHI',
        'BENGALURU', 'BENGALURU URBAN', 'CHENNAI', 'HYDERABAD', 'KOLKATA', 'AHMADABAD', 'AHMEDABAD',
    ];

    private static function cleanStr(?string $val): ?string
    {
        if ($val === null) return null;
        $trimmed = trim(str_replace("\xEF\xBB\xBF", '', $val));
        if ($trimmed === '' || in_array(strtoupper($trimmed), ['NA', 'N/A', 'NULL', '-'], true)) {
            return null;
        }
        return $trimmed;
    }

    private static function toTitleCase(string $val): string
    {
        $clean = preg_replace('/\s+/', ' ', trim($val));
        return ucwords(strtolower((string)$clean));
    }

    private static function parseIndiaCoords(?string $rawLat, ?string $rawLon): array
    {
        $latStr = self::cleanStr($rawLat);
        $lonStr = self::cleanStr($rawLon);
        if ($latStr === null || $lonStr === null || !is_numeric($latStr) || !is_numeric($lonStr)) {
            return [null, null, 0];
        }
        $lat = (float)$latStr;
        $lon = (float)$lonStr;
        if ($lat >= 6.0 && $lat <= 38.0 && $lon >= 68.0 && $lon <= 98.0) {
            return [round($lat, 7), round($lon, 7), 1];
        }
        return [null, null, 0];
    }

    public static function import(string $csvPath = self::DEFAULT_CSV): array
    {
        if (!file_exists($csvPath)) {
            throw new RuntimeException("CSV file not found: {$csvPath}");
        }

        $startTime = microtime(true);
        $pdo = Database::getConnection();
        $driver = Database::getDriver();

        // 1. Ensure India country & Zones exist
        $indiaId = self::ensureIndiaCountry($pdo);
        $zoneIdsByCode = self::ensureDefaultZones($pdo);

        // 2. First pass over CSV: collect state circles, divisions, districts, and pincode aggregates
        $handle = fopen($csvPath, 'rb');
        if (!$handle) {
            throw new RuntimeException("Unable to open CSV: {$csvPath}");
        }

        $rawHeaders = fgetcsv($handle);
        if (!$rawHeaders) {
            fclose($handle);
            throw new RuntimeException("CSV header row is empty.");
        }
        $headers = array_map(fn($h) => strtolower(trim(str_replace("\xEF\xBB\xBF", '', (string)$h))), $rawHeaders);
        $idx = array_flip($headers);

        $stateCircles = [];     // STATENAME_UPPER => [circle => count]
        $divisions = [];        // circle|division => [circle, region, division, state_upper, aps]
        $districts = [];        // state_upper|district_upper => [state_upper, name, prefix_counts, region_counts, lat_sum, lon_sum, geo_cnt, office_cnt]
        $pincodes = [];         // pincode => summary array
        $totalRows = 0;
        $apsRows = 0;
        $verifiedGeoRows = 0;
        $invalidGeoRows = 0;

        while (($row = fgetcsv($handle)) !== false) {
            $totalRows++;
            $circle = self::cleanStr($row[$idx['circlename']] ?? null) ?? 'Unknown Circle';
            $region = self::cleanStr($row[$idx['regionname']] ?? null);
            $division = self::cleanStr($row[$idx['divisionname']] ?? null) ?? 'General Division';
            $officeName = self::cleanStr($row[$idx['officename']] ?? null) ?? 'Unknown Office';
            $pincode = self::cleanStr($row[$idx['pincode']] ?? null);
            $officeType = strtoupper(self::cleanStr($row[$idx['officetype']] ?? null) ?? 'BO');
            $delivery = self::cleanStr($row[$idx['delivery']] ?? null) ?? 'Delivery';
            $districtRaw = self::cleanStr($row[$idx['district']] ?? null);
            $stateRaw = self::cleanStr($row[$idx['statename']] ?? null);
            $rawLat = $row[$idx['latitude']] ?? null;
            $rawLon = $row[$idx['longitude']] ?? null;

            if ($pincode === null) {
                continue;
            }

            $stateUpper = $stateRaw ? strtoupper($stateRaw) : null;
            $isAps = ($stateUpper === null || strtoupper($circle) === 'APS CIRCLE') ? 1 : 0;
            if ($isAps) {
                $apsRows++;
            }

            [$lat, $lon, $isGeoVerified] = self::parseIndiaCoords($rawLat, $rawLon);
            if ($isGeoVerified) {
                $verifiedGeoRows++;
            } elseif (self::cleanStr($rawLat) !== null || self::cleanStr($rawLon) !== null) {
                $invalidGeoRows++;
            }

            if ($stateUpper !== null) {
                $stateCircles[$stateUpper][$circle] = ($stateCircles[$stateUpper][$circle] ?? 0) + 1;
            }

            $divKey = $circle . '|' . $division;
            if (!isset($divisions[$divKey])) {
                $divisions[$divKey] = [
                    'circle' => $circle,
                    'region' => $region,
                    'division' => $division,
                    'state_counts' => [],
                    'is_aps' => $isAps,
                ];
            }
            if ($divisions[$divKey]['region'] === null && $region !== null) {
                $divisions[$divKey]['region'] = $region;
            }
            if ($stateUpper !== null) {
                $divisions[$divKey]['state_counts'][$stateUpper] = ($divisions[$divKey]['state_counts'][$stateUpper] ?? 0) + 1;
            }

            if ($stateUpper !== null && $districtRaw !== null) {
                $distUpper = strtoupper(preg_replace('/\s+/', ' ', $districtRaw));
                $distKey = $stateUpper . '|' . $distUpper;
                if (!isset($districts[$distKey])) {
                    $districts[$distKey] = [
                        'state_upper' => $stateUpper,
                        'dist_upper' => $distUpper,
                        'name' => self::toTitleCase($distUpper),
                        'prefixes' => [],
                        'regions' => [],
                        'lat_sum' => 0.0,
                        'lon_sum' => 0.0,
                        'geo_cnt' => 0,
                        'office_cnt' => 0,
                    ];
                }
                $prefix = substr($pincode, 0, 3);
                $districts[$distKey]['prefixes'][$prefix] = ($districts[$distKey]['prefixes'][$prefix] ?? 0) + 1;
                if ($region !== null) {
                    $districts[$distKey]['regions'][$region] = ($districts[$distKey]['regions'][$region] ?? 0) + 1;
                }
                if ($isGeoVerified) {
                    $districts[$distKey]['lat_sum'] += $lat;
                    $districts[$distKey]['lon_sum'] += $lon;
                    $districts[$distKey]['geo_cnt']++;
                }
                $districts[$distKey]['office_cnt']++;
            }

            // Pincode summary aggregation
            $typeScore = match ($officeType) {
                'HO' => 30,
                'PO' => 20,
                default => 10,
            } + (strcasecmp($delivery, 'Delivery') === 0 ? 5 : 0);

            if (!isset($pincodes[$pincode])) {
                $pincodes[$pincode] = [
                    'pincode' => $pincode,
                    'circle' => $circle,
                    'region' => $region,
                    'division' => $division,
                    'state_upper' => $stateUpper,
                    'state_name' => $stateUpper ? (self::STATE_MAP[$stateUpper][0] ?? self::toTitleCase($stateUpper)) : null,
                    'dist_upper' => $districtRaw ? strtoupper(preg_replace('/\s+/', ' ', $districtRaw)) : null,
                    'district_name' => $districtRaw ? self::toTitleCase($districtRaw) : null,
                    'primary_office' => $officeName,
                    'primary_type' => $officeType,
                    'best_score' => $typeScore,
                    'delivery_available' => strcasecmp($delivery, 'Delivery') === 0 ? 1 : 0,
                    'office_count' => 1,
                    'lat_sum' => $isGeoVerified ? $lat : 0.0,
                    'lon_sum' => $isGeoVerified ? $lon : 0.0,
                    'geo_cnt' => $isGeoVerified ? 1 : 0,
                    'is_aps' => $isAps,
                ];
            } else {
                $p = &$pincodes[$pincode];
                $p['office_count']++;
                if (strcasecmp($delivery, 'Delivery') === 0) {
                    $p['delivery_available'] = 1;
                }
                if ($typeScore > $p['best_score']) {
                    $p['best_score'] = $typeScore;
                    $p['primary_office'] = $officeName;
                    $p['primary_type'] = $officeType;
                    $p['circle'] = $circle;
                    $p['region'] = $region ?? $p['region'];
                    $p['division'] = $division;
                    if ($stateUpper) {
                        $p['state_upper'] = $stateUpper;
                        $p['state_name'] = self::STATE_MAP[$stateUpper][0] ?? self::toTitleCase($stateUpper);
                    }
                    if ($districtRaw) {
                        $p['dist_upper'] = strtoupper(preg_replace('/\s+/', ' ', $districtRaw));
                        $p['district_name'] = self::toTitleCase($districtRaw);
                    }
                }
                if ($isGeoVerified) {
                    $p['lat_sum'] += $lat;
                    $p['lon_sum'] += $lon;
                    $p['geo_cnt']++;
                }
                if ($isAps) {
                    $p['is_aps'] = 1;
                }
                unset($p);
            }
        }
        fclose($handle);

        // 3. Reconcile 36 States & UT master table (in-place preserving existing IDs!)
        $stateIdsByUpper = self::reconcileStates($pdo, $indiaId, $zoneIdsByCode, $stateCircles);

        // 4. Upsert Districts/Cities (~754 entries) cleanly preserving manual Tier-1 entries
        $cityIdsByKey = self::reconcileCities($pdo, $stateIdsByUpper, $districts);

        // 5. Reload postal_divisions (482 rows)
        $divisionIdsByKey = self::reloadDivisions($pdo, $indiaId, $stateIdsByUpper, $zoneIdsByCode, $divisions);

        // 6. Reload pincode_masters (~19,586 rows) in batches
        $pincodeIdsByCode = self::reloadPincodes($pdo, $driver, $indiaId, $stateIdsByUpper, $zoneIdsByCode, $cityIdsByKey, $divisionIdsByKey, $pincodes);

        // 7. Stream CSV a second time and batch-insert all 165,627 post_offices cleanly
        self::reloadPostOffices($pdo, $driver, $csvPath, $stateIdsByUpper, $zoneIdsByCode, $cityIdsByKey, $divisionIdsByKey, $pincodeIdsByCode);

        $elapsed = round(microtime(true) - $startTime, 2);
        $summary = [
            'csv_rows' => $totalRows,
            'states_reconciled' => count($stateIdsByUpper),
            'districts_upserted' => count($districts),
            'postal_divisions' => count($divisionIdsByKey),
            'pincodes' => count($pincodeIdsByCode),
            'post_offices_loaded' => $totalRows,
            'verified_geo_rows' => $verifiedGeoRows,
            'invalid_geo_rows_flagged' => $invalidGeoRows,
            'aps_defense_rows' => $apsRows,
            'elapsed_seconds' => $elapsed,
        ];

        AuditLog::log(1, 'System Importer', 'admin', 'IMPORT_PINCODE_MASTER', 'GeoLocation', 'INDIA', null, $summary);
        return $summary;
    }

    private static function ensureIndiaCountry(PDO $pdo): int
    {
        $stmt = $pdo->prepare("SELECT id FROM countries WHERE UPPER(country_code) = 'IN' OR LOWER(country_name) = 'india' LIMIT 1");
        $stmt->execute();
        $id = $stmt->fetchColumn();
        if ($id) return (int)$id;

        $ins = $pdo->prepare("INSERT INTO countries (country_name, country_code, phone_code, currency_code, status) VALUES ('India', 'IN', '+91', 'INR', 'active')");
        $ins->execute();
        return (int)$pdo->lastInsertId();
    }

    private static function ensureDefaultZones(PDO $pdo): array
    {
        $defaults = [
            'ZN-NORTH' => ['North Zone', 'Delhi Central Hub', 'Delhi NCR, Haryana, Punjab, HP, J&K, Ladakh, UP, Uttarakhand, Rajasthan, Chandigarh'],
            'ZN-WEST' => ['West Zone', 'Mumbai Central Hub', 'Maharashtra, Gujarat, Goa, Dadra & Nagar Haveli and Daman & Diu'],
            'ZN-SOUTH' => ['South Zone', 'Bengaluru South Hub', 'Karnataka, Tamil Nadu, Kerala, Andhra Pradesh, Telangana, Puducherry, Lakshadweep, Andaman & Nicobar'],
            'ZN-EAST' => ['East Zone', 'Kolkata Regional Hub', 'West Bengal, Bihar, Jharkhand, Odisha, Assam, North-East States, Sikkim'],
            'ZN-CENTRAL' => ['Central Zone', 'Nagpur Logistics Hub', 'Madhya Pradesh, Chhattisgarh'],
        ];
        foreach ($defaults as $code => [$name, $hub, $desc]) {
            $chk = $pdo->prepare("SELECT id FROM zones WHERE UPPER(zone_code) = ?");
            $chk->execute([$code]);
            if (!$chk->fetchColumn()) {
                $pdo->prepare("INSERT INTO zones (zone_name, zone_code, regional_hub, description, status) VALUES (?, ?, ?, ?, 'active')")
                    ->execute([$name, $code, $hub, $desc]);
            }
        }
        $rows = $pdo->query("SELECT id, UPPER(zone_code) AS zc FROM zones")->fetchAll(PDO::FETCH_ASSOC);
        $map = [];
        foreach ($rows as $r) {
            $map[$r['zc']] = (int)$r['id'];
        }
        return $map;
    }

    private static function reconcileStates(PDO $pdo, int $indiaId, array $zoneIdsByCode, array $stateCircles): array
    {
        $existingRows = $pdo->prepare("SELECT id, state_name FROM states WHERE country_id = ?");
        $existingRows->execute([$indiaId]);
        $existingByLower = [];
        foreach ($existingRows->fetchAll(PDO::FETCH_ASSOC) as $r) {
            $existingByLower[strtolower(trim($r['state_name']))] = (int)$r['id'];
        }

        // Handle merged UT: if "daman and diu" exists separately alongside dadra, merge any linked cities into Dadra row first
        if (isset($existingByLower['daman and diu']) && isset($existingByLower['dadra and nagar haveli'])) {
            $oldDdId = $existingByLower['daman and diu'];
            $dadraId = $existingByLower['dadra and nagar haveli'];
            $pdo->prepare("UPDATE cities SET state_id = ? WHERE state_id = ?")->execute([$dadraId, $oldDdId]);
            $pdo->prepare("DELETE FROM states WHERE id = ?")->execute([$oldDdId]);
            unset($existingByLower['daman and diu']);
        }

        // Rename legacy state labels cleanly in place so existing cities stay linked
        foreach (self::LEGACY_STATE_RENAMES as $legacyLower => $csvUpper) {
            if (isset($existingByLower[$legacyLower]) && !isset($existingByLower[strtolower(self::STATE_MAP[$csvUpper][0])])) {
                $id = $existingByLower[$legacyLower];
                $officialName = self::STATE_MAP[$csvUpper][0];
                $pdo->prepare("UPDATE states SET state_name = ? WHERE id = ?")->execute([$officialName, $id]);
                unset($existingByLower[$legacyLower]);
                $existingByLower[strtolower($officialName)] = $id;
            }
        }

        $stateIds = [];
        foreach (self::STATE_MAP as $csvUpper => [$officialName, $code, $zoneCode]) {
            $zoneId = $zoneIdsByCode[$zoneCode] ?? null;
            $topCircle = null;
            if (!empty($stateCircles[$csvUpper])) {
                arsort($stateCircles[$csvUpper]);
                $topCircle = (string)array_key_first($stateCircles[$csvUpper]);
            }

            $lowerKey = strtolower($officialName);
            if (isset($existingByLower[$lowerKey])) {
                $id = $existingByLower[$lowerKey];
                $pdo->prepare("UPDATE states SET state_name = ?, state_code = ?, zone_id = ?, postal_circle = ? WHERE id = ?")
                    ->execute([$officialName, $code, $zoneId, $topCircle, $id]);
                $stateIds[$csvUpper] = $id;
            } else {
                $pdo->prepare("INSERT INTO states (country_id, state_name, state_code, zone_id, postal_circle, status) VALUES (?, ?, ?, ?, ?, 'active')")
                    ->execute([$indiaId, $officialName, $code, $zoneId, $topCircle]);
                $stateIds[$csvUpper] = (int)$pdo->lastInsertId();
            }
        }

        return $stateIds;
    }

    private static function reconcileCities(PDO $pdo, array $stateIdsByUpper, array $districts): array
    {
        $pdo->beginTransaction();
        $existingRows = $pdo->query("SELECT id, state_id, city_name, tier FROM cities")->fetchAll(PDO::FETCH_ASSOC);
        $existingByKey = [];
        foreach ($existingRows as $r) {
            $k = $r['state_id'] . '|' . strtolower(trim($r['city_name']));
            $existingByKey[$k] = $r;
        }

        $updStmt = $pdo->prepare("
            UPDATE cities
            SET pincode_prefix = COALESCE(NULLIF(pincode_prefix, ''), ?),
                postal_region = ?,
                latitude = COALESCE(?, latitude),
                longitude = COALESCE(?, longitude),
                is_district = 1
            WHERE id = ?
        ");
        $insStmt = $pdo->prepare("
            INSERT INTO cities (state_id, city_name, pincode_prefix, tier, postal_region, latitude, longitude, is_district, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'active')
        ");

        $cityIdsByKey = [];
        foreach ($districts as $distKey => $info) {
            $stateId = $stateIdsByUpper[$info['state_upper']] ?? null;
            if (!$stateId) continue;

            arsort($info['prefixes']);
            $topPrefix = (string)array_key_first($info['prefixes']);
            $topRegion = null;
            if (!empty($info['regions'])) {
                arsort($info['regions']);
                $topRegion = (string)array_key_first($info['regions']);
            }
            $lat = $info['geo_cnt'] > 0 ? round($info['lat_sum'] / $info['geo_cnt'], 7) : null;
            $lon = $info['geo_cnt'] > 0 ? round($info['lon_sum'] / $info['geo_cnt'], 7) : null;

            $lookupKey = $stateId . '|' . strtolower($info['name']);
            if (isset($existingByKey[$lookupKey])) {
                $id = (int)$existingByKey[$lookupKey]['id'];
                $updStmt->execute([$topPrefix, $topRegion, $lat, $lon, $id]);
                $cityIdsByKey[$distKey] = $id;
            } else {
                $tier = in_array($info['dist_upper'], self::TIER1_DISTRICTS, true) ? 'Tier-1' : 'Tier-2';
                $insStmt->execute([$stateId, $info['name'], $topPrefix, $tier, $topRegion, $lat, $lon]);
                $id = (int)$pdo->lastInsertId();
                $cityIdsByKey[$distKey] = $id;
            }
        }
        $pdo->commit();
        return $cityIdsByKey;
    }

    private static function reloadDivisions(PDO $pdo, int $indiaId, array $stateIdsByUpper, array $zoneIdsByCode, array $divisions): array
    {
        $pdo->exec("DELETE FROM postal_divisions");
        $pdo->beginTransaction();

        $ins = $pdo->prepare("
            INSERT INTO postal_divisions (country_id, state_id, zone_id, circle_name, region_name, division_name, is_aps_defense, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
        ");

        $idsByKey = [];
        foreach ($divisions as $key => $d) {
            $topStateUpper = null;
            if (!empty($d['state_counts'])) {
                arsort($d['state_counts']);
                $topStateUpper = (string)array_key_first($d['state_counts']);
            }
            $stateId = $topStateUpper ? ($stateIdsByUpper[$topStateUpper] ?? null) : null;
            $zoneCode = $topStateUpper ? (self::STATE_MAP[$topStateUpper][2] ?? null) : null;
            $zoneId = $zoneCode ? ($zoneIdsByCode[$zoneCode] ?? null) : null;

            $ins->execute([
                $indiaId,
                $stateId,
                $zoneId,
                $d['circle'],
                $d['region'],
                $d['division'],
                $d['is_aps'],
            ]);
            $idsByKey[$key] = (int)$pdo->lastInsertId();
        }
        $pdo->commit();
        return $idsByKey;
    }

    private static function reloadPincodes(
        PDO $pdo,
        string $driver,
        int $indiaId,
        array $stateIdsByUpper,
        array $zoneIdsByCode,
        array $cityIdsByKey,
        array $divisionIdsByKey,
        array $pincodes
    ): array {
        if ($driver === 'mysql') {
            $pdo->exec("TRUNCATE TABLE pincode_masters");
        } else {
            $pdo->exec("DELETE FROM pincode_masters");
        }

        $pdo->beginTransaction();
        $cols = "(pincode, country_id, state_id, city_id, zone_id, division_id, circle_name, region_name, division_name, district_name, state_name, primary_office, primary_office_type, delivery_available, office_count, latitude, longitude, is_geo_verified, is_aps_defense, status)";
        $rowPlaceholder = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')";

        $batchRows = [];
        $batchParams = [];

        $flush = function () use ($pdo, $cols, &$batchRows, &$batchParams) {
            if (empty($batchRows)) return;
            $sql = "INSERT INTO pincode_masters {$cols} VALUES " . implode(',', $batchRows);
            $pdo->prepare($sql)->execute($batchParams);
            $batchRows = [];
            $batchParams = [];
        };

        foreach ($pincodes as $p) {
            $stateUpper = $p['state_upper'];
            $stateId = $stateUpper ? ($stateIdsByUpper[$stateUpper] ?? null) : null;
            $zoneCode = $stateUpper ? (self::STATE_MAP[$stateUpper][2] ?? null) : null;
            $zoneId = $zoneCode ? ($zoneIdsByCode[$zoneCode] ?? null) : null;
            $cityId = ($stateUpper && $p['dist_upper']) ? ($cityIdsByKey[$stateUpper . '|' . $p['dist_upper']] ?? null) : null;
            $divId = $divisionIdsByKey[$p['circle'] . '|' . $p['division']] ?? null;

            $lat = $p['geo_cnt'] > 0 ? round($p['lat_sum'] / $p['geo_cnt'], 7) : null;
            $lon = $p['geo_cnt'] > 0 ? round($p['lon_sum'] / $p['geo_cnt'], 7) : null;
            $isGeo = $p['geo_cnt'] > 0 ? 1 : 0;

            $batchRows[] = $rowPlaceholder;
            array_push(
                $batchParams,
                $p['pincode'],
                $indiaId,
                $stateId,
                $cityId,
                $zoneId,
                $divId,
                $p['circle'],
                $p['region'],
                $p['division'],
                $p['district_name'],
                $p['state_name'],
                $p['primary_office'],
                $p['primary_type'],
                $p['delivery_available'],
                $p['office_count'],
                $lat,
                $lon,
                $isGeo,
                $p['is_aps']
            );

            if (count($batchRows) >= self::BATCH_SIZE) {
                $flush();
            }
        }
        $flush();
        $pdo->commit();

        $map = [];
        $rows = $pdo->query("SELECT id, pincode FROM pincode_masters")->fetchAll(PDO::FETCH_ASSOC);
        foreach ($rows as $r) {
            $map[$r['pincode']] = (int)$r['id'];
        }
        return $map;
    }

    private static function reloadPostOffices(
        PDO $pdo,
        string $driver,
        string $csvPath,
        array $stateIdsByUpper,
        array $zoneIdsByCode,
        array $cityIdsByKey,
        array $divisionIdsByKey,
        array $pincodeIdsByCode
    ): void {
        if ($driver === 'mysql') {
            $pdo->exec("TRUNCATE TABLE post_offices");
        } else {
            $pdo->exec("DELETE FROM post_offices");
        }

        $handle = fopen($csvPath, 'rb');
        $rawHeaders = fgetcsv($handle);
        $headers = array_map(fn($h) => strtolower(trim(str_replace("\xEF\xBB\xBF", '', (string)$h))), $rawHeaders);
        $idx = array_flip($headers);

        $pdo->beginTransaction();
        $cols = "(pincode_id, pincode, office_name, office_type, delivery_status, division_id, division_name, region_name, circle_name, district_name, state_name, state_id, city_id, zone_id, latitude, longitude, raw_latitude, raw_longitude, is_geo_verified, is_aps_defense, status)";
        $rowPlaceholder = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')";

        $batchRows = [];
        $batchParams = [];

        $flush = function () use ($pdo, $cols, &$batchRows, &$batchParams) {
            if (empty($batchRows)) return;
            $sql = "INSERT INTO post_offices {$cols} VALUES " . implode(',', $batchRows);
            $pdo->prepare($sql)->execute($batchParams);
            $batchRows = [];
            $batchParams = [];
        };

        while (($row = fgetcsv($handle)) !== false) {
            $circle = self::cleanStr($row[$idx['circlename']] ?? null) ?? 'Unknown Circle';
            $region = self::cleanStr($row[$idx['regionname']] ?? null);
            $division = self::cleanStr($row[$idx['divisionname']] ?? null) ?? 'General Division';
            $officeName = self::cleanStr($row[$idx['officename']] ?? null) ?? 'Unknown Office';
            $pincode = self::cleanStr($row[$idx['pincode']] ?? null);
            if ($pincode === null) continue;

            $officeType = strtoupper(self::cleanStr($row[$idx['officetype']] ?? null) ?? 'BO');
            $delivery = self::cleanStr($row[$idx['delivery']] ?? null) ?? 'Delivery';
            $districtRaw = self::cleanStr($row[$idx['district']] ?? null);
            $stateRaw = self::cleanStr($row[$idx['statename']] ?? null);
            $rawLat = self::cleanStr($row[$idx['latitude']] ?? null);
            $rawLon = self::cleanStr($row[$idx['longitude']] ?? null);
            [$lat, $lon, $isGeoVerified] = self::parseIndiaCoords($rawLat, $rawLon);

            $stateUpper = $stateRaw ? strtoupper($stateRaw) : null;
            $stateOfficial = $stateUpper ? (self::STATE_MAP[$stateUpper][0] ?? self::toTitleCase($stateUpper)) : null;
            $distUpper = $districtRaw ? strtoupper(preg_replace('/\s+/', ' ', $districtRaw)) : null;
            $distTitle = $distUpper ? self::toTitleCase($distUpper) : null;

            $stateId = $stateUpper ? ($stateIdsByUpper[$stateUpper] ?? null) : null;
            $zoneCode = $stateUpper ? (self::STATE_MAP[$stateUpper][2] ?? null) : null;
            $zoneId = $zoneCode ? ($zoneIdsByCode[$zoneCode] ?? null) : null;
            $cityId = ($stateUpper && $distUpper) ? ($cityIdsByKey[$stateUpper . '|' . $distUpper] ?? null) : null;
            $divId = $divisionIdsByKey[$circle . '|' . $division] ?? null;
            $pinId = $pincodeIdsByCode[$pincode] ?? null;
            $isAps = ($stateUpper === null || strtoupper($circle) === 'APS CIRCLE') ? 1 : 0;

            $batchRows[] = $rowPlaceholder;
            array_push(
                $batchParams,
                $pinId,
                $pincode,
                $officeName,
                $officeType,
                $delivery,
                $divId,
                $division,
                $region,
                $circle,
                $distTitle,
                $stateOfficial,
                $stateId,
                $cityId,
                $zoneId,
                $lat,
                $lon,
                $rawLat,
                $rawLon,
                $isGeoVerified,
                $isAps
            );

            if (count($batchRows) >= self::BATCH_SIZE) {
                $flush();
            }
        }
        $flush();
        $pdo->commit();
        fclose($handle);
    }
}

if (php_sapi_name() === 'cli' && realpath($argv[0] ?? '') === __FILE__) {
    $file = $argv[1] ?? 'F:\\download\\5c2f62fe-5afa-4119-a499-fec9d604d5bd.csv';
    echo "Starting lossless Pincode & Geo Master import from: {$file}\n";
    $res = PincodeMasterImporter::import($file);
    echo json_encode($res, JSON_PRETTY_PRINT) . "\n";
}
