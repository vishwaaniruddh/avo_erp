<?php

declare(strict_types=1);

/**
 * Safe Chunked Sync: Production (`avoservice_avoserviService` @ 145.223.22.45)
 *                 -> Local (`avoservice_avoserviservice` @ 127.0.0.1)
 *
 * Syncs Users & Engineer domain tables incrementally in small batches (500 rows/batch)
 * using ONE persistent/reused MySQL connection so heavy tables are NEVER dumped in one go.
 *
 * Usage:
 *   php backend/database/sync_legacy_users_engineers.php
 *   php backend/database/sync_legacy_users_engineers.php --batch=500 --table=login
 */

ini_set('memory_limit', '512M');
set_time_limit(0);
mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

$batchSize = 500;
$onlyTable = null;
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--batch=')) {
        $batchSize = max(50, min(2000, (int) substr($arg, 8)));
    } elseif (str_starts_with($arg, '--table=')) {
        $onlyTable = trim(substr($arg, 8));
    }
}

// Target lightweight & medium Users / Branch / Vendor / Expense / Engineer tables ONLY.
// Heavy >50k archival tables (eng_feedback_25 1.4M, alert_progress_25 1.1M, FSR_details 837k,
// Attendance 716k, distance_data 570k, start_end_day 131k, alert 96k, etc.) are intentionally
// excluded from full automatic sync to avoid overloading production or local MySQL.
$targetTables = [
    // Users & Organization Masters
    'designation',
    'deparment',
    'user_segment',
    'state',
    'cities',
    'avo_branch',
    'branch_details',
    'branch_head',
    'login',
    'employee',
    'avo_branchmgr_email',
    'batteryVendor',
    'branch_exphead',
    'br_exptype',
    'branch_expense',
    'salesman_login',
    'pcb_login',
    'pcb_eng',
    'customer',
    'clienthandle',
    // Engineer & Light/Medium Operational Tracking Tables
    'area_engg',
    'avo_attendence',
    'eng_mis',
    'engg_current_location',
    'area_engg_location_log',
    'engg_mapping',
];

if ($onlyTable !== null) {
    $targetTables = [$onlyTable];
}

$localConn = new mysqli('127.0.0.1', 'root', '', 'avoservice_avoserviservice');
$localConn->set_charset('utf8mb4');
$localConn->query("SET SESSION sql_mode = ''");

$serverConn = new mysqli('145.223.22.45', 'avoservice_avoserviceAvo', 'Myaccounts123*', 'avoservice_avoserviService');
$serverConn->set_charset('utf8mb4');

function getTableColumns(mysqli $conn, string $table): array
{
    $cols = [];
    $res = $conn->query("SHOW COLUMNS FROM `{$table}`");
    while ($row = $res->fetch_assoc()) {
        $cols[] = $row['Field'];
    }
    return $cols;
}

function getNumericPrimaryKey(mysqli $conn, string $table): ?string
{
    $res = $conn->query("SHOW COLUMNS FROM `{$table}`");
    $pks = [];
    while ($row = $res->fetch_assoc()) {
        if ($row['Key'] === 'PRI') {
            $isInt = (bool) preg_match('/int/i', (string) $row['Type']);
            $pks[] = ['field' => $row['Field'], 'is_int' => $isInt];
        }
    }
    if (count($pks) === 1 && $pks[0]['is_int']) {
        return $pks[0]['field'];
    }
    return null;
}

function tableExists(mysqli $conn, string $table): bool
{
    $stmt = $conn->prepare("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?");
    $stmt->bind_param('s', $table);
    $stmt->execute();
    $res = $stmt->get_result();
    return ((int) $res->fetch_row()[0]) > 0;
}

$summary = [];

foreach ($targetTables as $table) {
    if (!tableExists($serverConn, $table)) {
        echo "[SKIP] {$table} does not exist on production.\n";
        continue;
    }

    $prodCount = (int) $serverConn->query("SELECT COUNT(*) FROM `{$table}`")->fetch_row()[0];
    if ($prodCount > 50000 && $onlyTable === null) {
        echo "[GUARD] Skipping heavy table {$table} ({$prodCount} rows). Run with --table={$table} to sync specifically.\n";
        continue;
    }

    // 1. Create table locally if missing using production DDL (with sql_mode='' for legacy defaults)
    if (!tableExists($localConn, $table)) {
        $ddlRow = $serverConn->query("SHOW CREATE TABLE `{$table}`")->fetch_row();
        $createSql = (string) ($ddlRow[1] ?? '');
        if ($createSql !== '') {
            // Normalize legacy charset/collation issues cleanly if needed
            $createSql = str_replace('CREATE TABLE ', 'CREATE TABLE IF NOT EXISTS ', $createSql);
            $localConn->query($createSql);
            echo "[DDL] Created missing local table `{$table}`.\n";
        }
    }

    $localCountBefore = (int) $localConn->query("SELECT COUNT(*) FROM `{$table}`")->fetch_row()[0];
    if ($prodCount === 0) {
        echo "[OK] {$table}: 0 rows on production, local={$localCountBefore}.\n";
        $summary[$table] = ['prod' => 0, 'local' => $localCountBefore, 'synced' => 0];
        continue;
    }

    $cols = getTableColumns($serverConn, $table);
    $colList = implode(', ', array_map(static fn(string $c) => "`{$c}`", $cols));
    $pk = getNumericPrimaryKey($serverConn, $table);

    $synced = 0;

    if ($pk !== null) {
        // Check missing rows count or resume incremental keyset batching
        $lastPk = -2147483648;
        if ($localCountBefore === $prodCount) {
            // Quick spot-check max PK so already synced tables finish fast, or resync deltas only
            $maxProdPk = (int) $serverConn->query("SELECT COALESCE(MAX(`{$pk}`), 0) FROM `{$table}`")->fetch_row()[0];
            $maxLocalPk = (int) $localConn->query("SELECT COALESCE(MAX(`{$pk}`), 0) FROM `{$table}`")->fetch_row()[0];
            if ($maxProdPk === $maxLocalPk) {
                echo "[OK] {$table}: already in sync ({$localCountBefore}/{$prodCount} rows).\n";
                $summary[$table] = ['prod' => $prodCount, 'local' => $localCountBefore, 'synced' => 0];
                continue;
            }
        }

        while (true) {
            $res = $serverConn->query(
                "SELECT {$colList} FROM `{$table}` WHERE `{$pk}` > {$lastPk} ORDER BY `{$pk}` ASC LIMIT {$batchSize}"
            );
            $rows = $res->fetch_all(MYSQLI_ASSOC);
            if (empty($rows)) {
                break;
            }

            $valueSets = [];
            foreach ($rows as $row) {
                $vals = [];
                foreach ($cols as $c) {
                    $v = $row[$c];
                    $vals[] = ($v === null) ? 'NULL' : ("'" . $localConn->real_escape_string((string) $v) . "'");
                }
                $valueSets[] = '(' . implode(', ', $vals) . ')';
                $lastPk = (int) $row[$pk];
            }

            $localConn->query("REPLACE INTO `{$table}` ({$colList}) VALUES " . implode(', ', $valueSets));
            $synced += count($rows);
        }
    } else {
        // Non-integer or composite-PK tables (like engg_mapping / pcb_login)
        if ($localCountBefore === $prodCount) {
            echo "[OK] {$table}: count matches ({$localCountBefore}/{$prodCount} rows).\n";
            $summary[$table] = ['prod' => $prodCount, 'local' => $localCountBefore, 'synced' => 0];
            continue;
        }
        $localConn->query("TRUNCATE TABLE `{$table}`");
        $offset = 0;
        while (true) {
            $res = $serverConn->query(
                "SELECT {$colList} FROM `{$table}` LIMIT {$offset}, {$batchSize}"
            );
            $rows = $res->fetch_all(MYSQLI_ASSOC);
            if (empty($rows)) {
                break;
            }

            $valueSets = [];
            foreach ($rows as $row) {
                $vals = [];
                foreach ($cols as $c) {
                    $v = $row[$c];
                    $vals[] = ($v === null) ? 'NULL' : ("'" . $localConn->real_escape_string((string) $v) . "'");
                }
                $valueSets[] = '(' . implode(', ', $vals) . ')';
            }

            $localConn->query("INSERT INTO `{$table}` ({$colList}) VALUES " . implode(', ', $valueSets));
            $synced += count($rows);
            $offset += count($rows);
        }
    }

    $localCountAfter = (int) $localConn->query("SELECT COUNT(*) FROM `{$table}`")->fetch_row()[0];
    echo "[SYNCED] {$table}: prod={$prodCount}, batch_upserted={$synced}, local_after={$localCountAfter}\n";
    $summary[$table] = ['prod' => $prodCount, 'local' => $localCountAfter, 'synced' => $synced];
}

$serverConn->close();
$localConn->close();

echo "\nSYNC_COMPLETE_OK (" . count($summary) . " tables checked/synced)\n";
