<?php

declare(strict_types=1);

/**
 * Idempotent Importer: Production Users & Field Engineers
 * Synced from `avoservice_avoserviservice` -> `avo_erp.users` + `avo_erp.user_data_scopes`
 *
 * Usage: php backend/database/import_legacy_users_engineers.php
 */

ini_set('memory_limit', '512M');
set_time_limit(0);

require_once __DIR__ . '/../vendor/autoload.php';

use App\Core\Database;

$erpPdo = Database::getConnection();
$driver = (string) $erpPdo->getAttribute(PDO::ATTR_DRIVER_NAME);
Database::initializeSchema($erpPdo, $driver);

$legacyPdo = new PDO(
    'mysql:host=127.0.0.1;dbname=avoservice_avoserviservice;charset=utf8mb4',
    'root',
    '',
    [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]
);

// Load Geography Lookups from avo_erp
$erpStates = $erpPdo->query("SELECT id, state_name, zone_id FROM states")->fetchAll();
$erpZones = $erpPdo->query("SELECT id, zone_name FROM zones")->fetchAll();
$erpStateByName = [];
foreach ($erpStates as $st) {
    $erpStateByName[strtolower(trim((string) $st['state_name']))] = $st;
}
$erpZoneById = [];
foreach ($erpZones as $zn) {
    $erpZoneById[(int) $zn['id']] = (string) $zn['zone_name'];
}

// Legacy branch/state lookup tables
$legacyBranches = [];
foreach ($legacyPdo->query("SELECT id, name, phone FROM avo_branch") as $br) {
    $legacyBranches[(int) $br['id']] = trim((string) $br['name']);
}
$legacyStates = [];
foreach ($legacyPdo->query("SELECT state_id, state, branch_id FROM state") as $st) {
    $legacyStates[(int) $st['state_id']] = [
        'name' => trim((string) $st['state']),
        'branch_id' => (int) $st['branch_id'],
    ];
}

function mapStateAlias(string $rawName): string
{
    $k = strtolower(trim($rawName));
    $aliases = [
        'orissa' => 'odisha',
        'tamilnadu' => 'tamil nadu',
        'uttaranchal' => 'uttarakhand',
        'siliguri' => 'west bengal',
        'jammu & kashmir' => 'jammu and kashmir',
        'pondicherry' => 'puducherry',
        'daman & diu' => 'dadra and nagar haveli and daman and diu',
        'dadra & nagar haveli' => 'dadra and nagar haveli and daman and diu',
    ];
    return $aliases[$k] ?? $k;
}

function resolveTerritory(
    string $rawBranch,
    int $fallbackStateId,
    array $legacyBranches,
    array $legacyStates,
    array $erpStateByName,
    array $erpZoneById
): array {
    $raw = strtolower(trim($rawBranch));
    if ($raw === '' || $raw === '0' || $raw === 'all') {
        return [
            'is_global' => true,
            'branch_label' => 'Central / All Branches',
            'region_label' => 'All Territories (Global)',
            'erp_state_ids' => [],
            'erp_zone_ids' => [],
        ];
    }

    $tokens = array_filter(array_map('trim', explode(',', $raw)), static fn($t) => $t !== '');
    $branchNames = [];
    $erpStateIds = [];
    $erpZoneIds = [];

    foreach ($tokens as $tok) {
        if (!ctype_digit($tok)) {
            $branchNames[] = $tok;
            continue;
        }
        $num = (int) $tok;
        $label = $legacyBranches[$num] ?? ($legacyStates[$num]['name'] ?? "Branch #{$num}");
        $branchNames[] = $label;

        $aliasKey = mapStateAlias($label);
        if (isset($erpStateByName[$aliasKey])) {
            $st = $erpStateByName[$aliasKey];
            $erpStateIds[] = (int) $st['id'];
            if (!empty($st['zone_id'])) {
                $erpZoneIds[] = (int) $st['zone_id'];
            }
        }
    }

    if ($fallbackStateId > 0 && isset($legacyStates[$fallbackStateId])) {
        $aliasKey = mapStateAlias($legacyStates[$fallbackStateId]['name']);
        if (isset($erpStateByName[$aliasKey])) {
            $st = $erpStateByName[$aliasKey];
            $erpStateIds[] = (int) $st['id'];
            if (!empty($st['zone_id'])) {
                $erpZoneIds[] = (int) $st['zone_id'];
            }
        }
    }

    $erpStateIds = array_values(array_unique($erpStateIds));
    $erpZoneIds = array_values(array_unique($erpZoneIds));
    $branchNames = array_values(array_unique($branchNames));

    $branchLabel = implode(', ', $branchNames) ?: 'HQ Hub';
    if (strlen($branchLabel) > 95) {
        $branchLabel = substr($branchLabel, 0, 92) . '...';
    }

    $regionLabel = 'National Operations';
    if (count($erpZoneIds) === 1 && isset($erpZoneById[$erpZoneIds[0]])) {
        $regionLabel = $erpZoneById[$erpZoneIds[0]];
    } elseif (count($erpZoneIds) > 1) {
        $regionLabel = 'Multi-Zone Territory';
    }

    return [
        'is_global' => false,
        'branch_label' => $branchLabel,
        'region_label' => $regionLabel,
        'erp_state_ids' => $erpStateIds,
        'erp_zone_ids' => $erpZoneIds,
    ];
}

function deriveLegacyRole(string $roleType): string
{
    return match ($roleType) {
        'Admin', 'Executive' => 'admin',
        'Finance' => 'accountant',
        'Operations/Warehouse' => 'inventory_clerk',
        default => 'sales_rep',
    };
}

// Track existing emails/usernames in avo_erp so we never collide
$usedEmails = [];
foreach ($erpPdo->query("SELECT id, email, username, legacy_login_id, legacy_engg_id FROM users") as $u) {
    $usedEmails[strtolower((string) $u['email'])] = (int) $u['id'];
}

// Pre-scan shared emails across legacy tables so group mailboxes (e.g. avoengineer@avoups.com) aren't assigned to one random person
$emailFreq = [];
$freqRes = $legacyPdo->query("
    SELECT LOWER(TRIM(COALESCE(NULLIF(bh.email_id, ''), NULLIF(ae.email_id, ''), ''))) AS em, COUNT(*) AS c
    FROM login l
    LEFT JOIN branch_head bh ON bh.loginid = l.srno
    LEFT JOIN area_engg ae ON ae.loginid = l.srno
    WHERE l.status = 1
    GROUP BY em
    HAVING em != '' AND c > 1
");
$sharedEmails = [];
foreach ($freqRes as $fr) {
    $sharedEmails[strtolower((string) $fr['em'])] = true;
}

function resolveUniqueEmail(string $rawEmail, string $username, array &$usedEmails, array $sharedEmails, ?int $existingUserId = null): string
{
    $cand = strtolower(trim($rawEmail));
    if (
        $cand !== ''
        && filter_var($cand, FILTER_VALIDATE_EMAIL)
        && empty($sharedEmails[$cand])
        && (!isset($usedEmails[$cand]) || $usedEmails[$cand] === $existingUserId)
    ) {
        $usedEmails[$cand] = $existingUserId ?? -1;
        return $cand;
    }

    $slug = strtolower(preg_replace('/[^a-zA-Z0-9._-]+/', '.', trim($username)) ?: 'user');
    $slug = trim($slug, '.') ?: 'user';
    $synth = "{$slug}@avoservice.local";
    $i = 1;
    while (isset($usedEmails[$synth]) && $usedEmails[$synth] !== $existingUserId) {
        $synth = "{$slug}.{$i}@avoservice.local";
        $i++;
    }
    $usedEmails[$synth] = $existingUserId ?? -1;
    return $synth;
}

// -----------------------------------------------------------------------------
// Build Candidate Import List
// -----------------------------------------------------------------------------

$candidates = [];
$seenUsernames = [];

// 1. Active Non-Engineer Users (`login.status = 1 AND designation != '4'`)
$nonEngStmt = $legacyPdo->query("
    SELECT l.srno AS login_id, l.username, l.password, l.branch, l.designation,
           bh.head_name, bh.email_id AS bh_email, bh.phone_no1, bh.phone_no2, bh.branchid AS bh_branch_detail_id,
           bd.state AS bd_state_id
    FROM login l
    LEFT JOIN branch_head bh ON bh.loginid = l.srno
    LEFT JOIN branch_details bd ON bd.branchid = bh.branchid
    WHERE l.status = 1 AND l.designation != '4'
    ORDER BY l.srno ASC
");

foreach ($nonEngStmt as $r) {
    $desigCode = trim((string) $r['designation']);
    $uname = trim((string) $r['username']);
    $displayName = trim((string) ($r['head_name'] ?: $uname));
    $rawEmail = trim((string) ($r['bh_email'] ?? ''));

    // Skip blank ghost accounts (e.g. srno 1493/1680/1714 with empty designation & name)
    if ($desigCode === '' && $rawEmail === '' && $displayName === $uname) {
        continue;
    }
    if ($uname === '') {
        continue;
    }

    $rawPhone = trim((string) ($r['phone_no1'] ?: $r['phone_no2'] ?: ''));
    $terr = resolveTerritory(
        (string) $r['branch'],
        (int) ($r['bd_state_id'] ?? 0),
        $legacyBranches,
        $legacyStates,
        $erpStateByName,
        $erpZoneById
    );

    [$roleType, $level, $scope, $title, $dept] = match ($desigCode) {
        '1' => [
            in_array(strtolower($uname), ['masteradmin', 'central_team', 'ops_admin', 'hr_admin'], true) ? 'Executive' : 'Admin',
            'L3',
            'global',
            'Legacy Admin / Central Team',
            'Executive & System Control',
        ],
        '2' => [
            'Service Desk',
            'L1',
            $terr['is_global'] ? 'global' : 'branch',
            'Help Desk Coordinator',
            'Service Desk',
        ],
        '3' => [
            'Service Desk',
            'L2',
            $terr['is_global'] ? 'global' : 'region',
            'Branch Head / Manager',
            'Branch Service Operations',
        ],
        '5' => [
            'Sales',
            'L2',
            $terr['is_global'] ? 'global' : 'region',
            'Account Manager',
            'Commercial & Key Accounts',
        ],
        '6' => [
            'Customer',
            'L1',
            'own',
            'Client Portal User',
            'Client Portal',
        ],
        '7' => [
            'Finance',
            'L1',
            $terr['is_global'] ? 'global' : 'branch',
            'Accounts Executive',
            'Finance & Accounting',
        ],
        '8' => [
            'Operations/Warehouse',
            'L1',
            'global',
            'Logistics Coordinator',
            'Warehouse Logistics',
        ],
        default => [
            'Service Desk',
            'L1',
            'branch',
            'Service Portal User',
            'Operations',
        ],
    };

    $key = strtolower($uname);
    $seenUsernames[$key] = true;

    $candidates[] = [
        'name' => substr($displayName, 0, 100),
        'username' => $uname,
        'raw_email' => $rawEmail,
        'raw_password' => (string) ($r['password'] ?: 'avo123'),
        'role_type' => $roleType,
        'scope' => $scope,
        'level' => $level,
        'designation' => $title,
        'department' => $dept,
        'phone' => $rawPhone ?: null,
        'emp_code' => null,
        'legacy_login_id' => (int) $r['login_id'],
        'legacy_engg_id' => null,
        'legacy_designation' => $desigCode ?: '0',
        'territory' => $terr,
    ];
}

// 2. Active Not-Deleted Engineers (`area_engg` where status = 1 AND (deleted = 0 OR deleted IS NULL))
$engStmt = $legacyPdo->query("
    SELECT ae.engg_id, ae.engg_name, ae.emp_code, ae.email_id, ae.phone_no1,
           ae.engg_desgn, ae.branch_id, ae.state_id, ae.loginid,
           l.username, l.password, l.branch AS login_branch,
           e.Grade AS emp_grade, e.department AS emp_dept
    FROM area_engg ae
    LEFT JOIN login l ON l.srno = ae.loginid
    LEFT JOIN employee e ON e.empcode = ae.emp_code AND ae.emp_code IS NOT NULL AND ae.emp_code != '' AND ae.emp_code != 'NA'
    WHERE ae.status = 1 AND (ae.deleted = 0 OR ae.deleted IS NULL)
    ORDER BY ae.engg_id ASC
");

foreach ($engStmt as $r) {
    $desgn = trim((string) ($r['engg_desgn'] ?? ''));
    if (strcasecmp($desgn, 'Dummy ID') === 0) {
        continue;
    }

    $name = trim((string) $r['engg_name']);
    $uname = trim((string) ($r['username'] ?: ('engg_' . $r['engg_id'])));
    $key = strtolower($uname);
    if ($name === '' || isset($seenUsernames[$key])) {
        continue;
    }
    $seenUsernames[$key] = true;

    $branchRaw = trim((string) ($r['branch_id'] ?: $r['login_branch'] ?: ''));
    $terr = resolveTerritory(
        $branchRaw,
        (int) ($r['state_id'] ?? 0),
        $legacyBranches,
        $legacyStates,
        $erpStateByName,
        $erpZoneById
    );

    $desgnLower = strtolower($desgn);
    if (str_contains($desgnLower, 'pcb/field') || str_contains($desgnLower, 'pcb / field')) {
        $roleType = 'Service Field';
        $level = 'L1';
        $scope = 'branch';
        $dept = 'Field & PCB Engineering';
    } elseif (str_contains($desgnLower, 'pcb')) {
        $roleType = 'Repair';
        $level = 'L1';
        $scope = 'branch';
        $dept = 'Repair Workshop';
    } elseif (str_contains($desgnLower, 'sr.engineer') || str_contains($desgnLower, 'sr engineer') || str_contains($desgnLower, 'team leader')) {
        $roleType = 'Service Field';
        $level = 'L2';
        $scope = 'branch';
        $dept = 'Field Engineering';
    } elseif ($desgnLower === 'sales' || $desgnLower === 'marketing') {
        $roleType = 'Sales';
        $level = 'L1';
        $scope = 'own';
        $dept = 'Commercial Sales';
    } else {
        $roleType = 'Service Field';
        $level = 'L1';
        $scope = 'own';
        $dept = 'Field Engineering';
    }

    $empCode = trim((string) ($r['emp_code'] ?? ''));
    if (in_array(strtoupper($empCode), ['', 'NA', '0', '000', '123'], true)) {
        $empCode = '';
    }

    $candidates[] = [
        'name' => substr($name, 0, 100),
        'username' => $uname,
        'raw_email' => trim((string) ($r['email_id'] ?? '')),
        'raw_password' => (string) ($r['password'] ?: 'avo123'),
        'role_type' => $roleType,
        'scope' => $scope,
        'level' => $level,
        'designation' => $desgn !== '' ? $desgn : 'Field Engineer',
        'department' => $dept,
        'phone' => trim((string) ($r['phone_no1'] ?? '')) ?: null,
        'emp_code' => $empCode !== '' ? $empCode : null,
        'legacy_login_id' => !empty($r['loginid']) ? (int) $r['loginid'] : null,
        'legacy_engg_id' => (int) $r['engg_id'],
        'legacy_designation' => '4',
        'territory' => $terr,
    ];
}

// 3. Active Salesman Logins (`salesman_login` status = 1 not already in `login`)
$salesStmt = $legacyPdo->query("
    SELECT id, username, Password, salesmanName, UserGrp
    FROM salesman_login
    WHERE status = 1 AND LOWER(username) != 'admin'
    ORDER BY id ASC
");

foreach ($salesStmt as $r) {
    $uname = trim((string) $r['username']);
    $name = trim((string) ($r['salesmanName'] ?: $uname));
    if ($uname === '') {
        continue;
    }
    $key = strtolower($uname);
    if (isset($seenUsernames[$key])) {
        continue;
    }
    $seenUsernames[$key] = true;

    $isAdminGrp = strtoupper(trim((string) $r['UserGrp'])) === 'A';
    $phone = preg_match('/^\d{10,12}$/', $uname) ? $uname : null;

    $candidates[] = [
        'name' => substr($name, 0, 100),
        'username' => $uname,
        'raw_email' => '',
        'raw_password' => (string) ($r['Password'] ?: 'avo123'),
        'role_type' => $isAdminGrp ? 'Admin' : 'Sales',
        'scope' => $isAdminGrp ? 'global' : 'own',
        'level' => $isAdminGrp ? 'L3' : 'L1',
        'designation' => $isAdminGrp ? 'Sales Admin' : 'Sales Representative',
        'department' => 'Commercial Sales',
        'phone' => $phone,
        'emp_code' => null,
        'legacy_login_id' => null,
        'legacy_engg_id' => null,
        'legacy_designation' => 'S',
        'territory' => [
            'is_global' => $isAdminGrp,
            'branch_label' => 'Commercial Sales Hub',
            'region_label' => $isAdminGrp ? 'All Territories (Global)' : 'National Sales',
            'erp_state_ids' => [],
            'erp_zone_ids' => [],
        ],
    ];
}

// -----------------------------------------------------------------------------
// Upsert into `avo_erp.users` + `avo_erp.user_data_scopes`
// -----------------------------------------------------------------------------

$findExistingStmt = $erpPdo->prepare("
    SELECT id, email FROM users
    WHERE (legacy_login_id IS NOT NULL AND legacy_login_id = ?)
       OR (legacy_engg_id IS NOT NULL AND legacy_engg_id = ?)
       OR LOWER(username) = LOWER(?)
    LIMIT 1
");

$insertStmt = $erpPdo->prepare("
    INSERT INTO users (
        name, username, email, password_hash, temp_password, role, role_type, scope, level,
        designation, region, branch, department, phone, emp_code,
        legacy_login_id, legacy_engg_id, legacy_designation, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
");

$updateStmt = $erpPdo->prepare("
    UPDATE users SET
        name = ?, username = ?, temp_password = COALESCE(temp_password, ?), role = ?, role_type = ?, scope = ?, level = ?,
        designation = ?, region = ?, branch = ?, department = ?,
        phone = ?, emp_code = ?, legacy_login_id = ?, legacy_engg_id = ?, legacy_designation = ?,
        is_active = 1
    WHERE id = ?
");

$checkScopeStmt = $erpPdo->prepare("SELECT COUNT(*) FROM user_data_scopes WHERE user_id = ?");
$insertScopeStmt = $erpPdo->prepare("
    INSERT INTO user_data_scopes (user_id, module_key, scope_mode, zone_id, state_id, city_id, created_by_id)
    VALUES (?, 'ALL', ?, ?, ?, NULL, 1)
");

$createdCount = 0;
$updatedCount = 0;
$branchMgrUserByBranch = [];
$countsByRoleType = [];

$erpPdo->beginTransaction();
try {
    foreach ($candidates as $cand) {
        $findExistingStmt->execute([
            $cand['legacy_login_id'] ?? -1,
            $cand['legacy_engg_id'] ?? -1,
            $cand['username'],
        ]);
        $existing = $findExistingStmt->fetch();
        $existingId = $existing ? (int) $existing['id'] : null;

        $terr = $cand['territory'];
        $legacyRole = deriveLegacyRole($cand['role_type']);

        if ($existingId) {
            $updateStmt->execute([
                $cand['name'],
                $cand['username'],
                $cand['raw_password'],
                $legacyRole,
                $cand['role_type'],
                $cand['scope'],
                $cand['level'],
                $cand['designation'],
                $terr['region_label'],
                $terr['branch_label'],
                $cand['department'],
                $cand['phone'],
                $cand['emp_code'],
                $cand['legacy_login_id'],
                $cand['legacy_engg_id'],
                $cand['legacy_designation'],
                $existingId,
            ]);
            $uid = $existingId;
            $updatedCount++;
        } else {
            $email = resolveUniqueEmail($cand['raw_email'], $cand['username'], $usedEmails, $sharedEmails);
            $pwHash = password_hash($cand['raw_password'], PASSWORD_BCRYPT);

            $insertStmt->execute([
                $cand['name'],
                $cand['username'],
                $email,
                $pwHash,
                $cand['raw_password'],
                $legacyRole,
                $cand['role_type'],
                $cand['scope'],
                $cand['level'],
                $cand['designation'],
                $terr['region_label'],
                $terr['branch_label'],
                $cand['department'],
                $cand['phone'],
                $cand['emp_code'],
                $cand['legacy_login_id'],
                $cand['legacy_engg_id'],
                $cand['legacy_designation'],
            ]);
            $uid = (int) $erpPdo->lastInsertId();
            $createdCount++;
        }

        $countsByRoleType[$cand['role_type']] = ($countsByRoleType[$cand['role_type']] ?? 0) + 1;

        // Track Branch Heads (L2) by branch name to link reporting_manager_id on L1 field/helpdesk staff
        if ($cand['role_type'] === 'Service Desk' && $cand['level'] === 'L2') {
            foreach (explode(',', $terr['branch_label']) as $bPart) {
                $bKey = strtolower(trim($bPart));
                if ($bKey !== '' && !isset($branchMgrUserByBranch[$bKey])) {
                    $branchMgrUserByBranch[$bKey] = $uid;
                }
            }
        }

        // Seed initial territorial data scope rules if user has none yet
        $checkScopeStmt->execute([$uid]);
        if ((int) $checkScopeStmt->fetchColumn() === 0 && !empty($terr['erp_state_ids'])) {
            $scopeMode = ($cand['scope'] === 'own') ? 'own_and_territory' : 'territory';
            foreach ($terr['erp_state_ids'] as $sid) {
                $zid = null;
                foreach ($erpStates as $stRow) {
                    if ((int) $stRow['id'] === $sid) {
                        $zid = !empty($stRow['zone_id']) ? (int) $stRow['zone_id'] : null;
                        break;
                    }
                }
                $insertScopeStmt->execute([$uid, $scopeMode, $zid, $sid]);
            }
        }
    }

    // Wire reporting_manager_id for L1 Engineers & Help Desk matching their primary branch manager
    $l1Stmt = $erpPdo->query("
        SELECT id, branch FROM users
        WHERE level = 'L1' AND role_type IN ('Service Field', 'Service Desk', 'Repair')
          AND reporting_manager_id IS NULL
          AND legacy_login_id IS NOT NULL
    ");
    $mgrUpdateStmt = $erpPdo->prepare("UPDATE users SET reporting_manager_id = ? WHERE id = ?");
    $linkedManagers = 0;
    foreach ($l1Stmt as $u) {
        $primaryBranch = strtolower(trim(explode(',', (string) $u['branch'])[0]));
        if (isset($branchMgrUserByBranch[$primaryBranch])) {
            $mgrUpdateStmt->execute([$branchMgrUserByBranch[$primaryBranch], (int) $u['id']]);
            $linkedManagers++;
        }
    }

    $erpPdo->commit();
} catch (\Throwable $e) {
    if ($erpPdo->inTransaction()) {
        $erpPdo->rollBack();
    }
    throw $e;
}

echo "IMPORT_LEGACY_USERS_OK\n";
echo "  Created: {$createdCount}\n";
echo "  Updated: {$updatedCount}\n";
echo "  Reporting Managers Linked: {$linkedManagers}\n";
echo "  Breakdown by Role Type: " . json_encode($countsByRoleType) . "\n";
