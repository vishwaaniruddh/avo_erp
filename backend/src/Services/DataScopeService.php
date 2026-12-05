<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use App\Models\User;
use InvalidArgumentException;
use PDO;

/**
 * Resolves and enforces hierarchical micro-level Data Access & Scope rules
 * across Zones -> States -> Cities for individual ERP users.
 */
class DataScopeService
{
    public const VALID_MODES = ['global', 'territory', 'own_only', 'own_and_territory'];

    public static function getUserScopeConfig(int $userId, string $moduleKey = 'ALL'): array
    {
        $pdo = Database::getConnection();
        $user = User::find($userId);
        if (!$user) {
            throw new InvalidArgumentException("User with ID {$userId} not found.");
        }

        $moduleKey = self::normalizeModuleKey($moduleKey);
        $stmt = $pdo->prepare("
            SELECT zone_id, state_id, city_id, scope_mode
            FROM user_data_scopes
            WHERE user_id = ? AND module_key = ?
            ORDER BY id ASC
        ");
        $stmt->execute([$userId, $moduleKey]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($rows) && $moduleKey !== 'ALL') {
            $stmt->execute([$userId, 'ALL']);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }

        if (empty($rows)) {
            $mode = self::inferLegacyMode($user);
            $zoneIds = [];
            $stateIds = [];
            $cityIds = [];
        } else {
            $mode = $rows[0]['scope_mode'] ?: 'global';
            $zoneIds = [];
            $stateIds = [];
            $cityIds = [];
            foreach ($rows as $r) {
                if (!empty($r['zone_id'])) $zoneIds[] = (int)$r['zone_id'];
                if (!empty($r['state_id'])) $stateIds[] = (int)$r['state_id'];
                if (!empty($r['city_id'])) $cityIds[] = (int)$r['city_id'];
            }
            $zoneIds = array_values(array_unique($zoneIds));
            $stateIds = array_values(array_unique($stateIds));
            $cityIds = array_values(array_unique($cityIds));
        }

        $effective = self::expandTerritoryIds($pdo, $mode, $zoneIds, $stateIds, $cityIds);

        return [
            'user_id' => $userId,
            'module_key' => $moduleKey,
            'scope_mode' => $mode,
            'is_admin_override' => self::isSuperUser($user),
            'zone_ids' => $zoneIds,
            'state_ids' => $stateIds,
            'city_ids' => $cityIds,
            'effective' => $effective,
        ];
    }

    public static function getAllUsersScopeSummaries(): array
    {
        $pdo = Database::getConnection();
        $users = IdentityService::getAllUsers();

        $scopeRows = $pdo->query("
            SELECT uds.user_id, uds.module_key, uds.scope_mode, uds.zone_id, uds.state_id, uds.city_id,
                   z.zone_name, s.state_name, ct.city_name
            FROM user_data_scopes uds
            LEFT JOIN zones z ON uds.zone_id = z.id
            LEFT JOIN states s ON uds.state_id = s.id
            LEFT JOIN cities ct ON uds.city_id = ct.id
            WHERE uds.module_key = 'ALL'
            ORDER BY uds.id ASC
        ")->fetchAll(PDO::FETCH_ASSOC);

        $byUser = [];
        foreach ($scopeRows as $r) {
            $uid = (int)$r['user_id'];
            if (!isset($byUser[$uid])) {
                $byUser[$uid] = [
                    'scope_mode' => $r['scope_mode'],
                    'zones' => [],
                    'states' => [],
                    'cities' => [],
                ];
            }
            if (!empty($r['zone_id'])) $byUser[$uid]['zones'][$r['zone_id']] = $r['zone_name'] ?: "Zone #{$r['zone_id']}";
            if (!empty($r['state_id'])) $byUser[$uid]['states'][$r['state_id']] = $r['state_name'] ?: "State #{$r['state_id']}";
            if (!empty($r['city_id'])) $byUser[$uid]['cities'][$r['city_id']] = $r['city_name'] ?: "City #{$r['city_id']}";
        }

        $summaries = [];
        foreach ($users as $u) {
            $uid = (int)$u['id'];
            $isAdmin = self::isSuperUser($u);
            $rec = $byUser[$uid] ?? null;

            if ($isAdmin) {
                $mode = 'global';
                $label = 'Unrestricted (Executive / Admin)';
                $zc = 0;
                $sc = 0;
                $cc = 0;
            } elseif ($rec === null) {
                $mode = self::inferLegacyMode($u);
                $label = $mode === 'own_only' ? 'Own Records Only' : 'Global (Unassigned)';
                $zc = 0;
                $sc = 0;
                $cc = 0;
            } else {
                $mode = $rec['scope_mode'];
                $zc = count($rec['zones']);
                $sc = count($rec['states']);
                $cc = count($rec['cities']);
                if ($mode === 'global') {
                    $label = 'Global Access';
                } elseif ($mode === 'own_only') {
                    $label = 'Own Records Only';
                } else {
                    $parts = [];
                    if ($zc > 0) $parts[] = $zc === 1 ? reset($rec['zones']) : "{$zc} Zones";
                    if ($sc > 0) $parts[] = $sc === 1 ? reset($rec['states']) : "{$sc} States";
                    if ($cc > 0) $parts[] = $cc === 1 ? reset($rec['cities']) : "{$cc} Cities";
                    $label = !empty($parts) ? implode(' · ', $parts) : 'Territory (None Selected)';
                    if ($mode === 'own_and_territory') {
                        $label = 'Own + ' . $label;
                    }
                }
            }

            $summaries[$uid] = [
                'user_id' => $uid,
                'scope_mode' => $mode,
                'zone_count' => $zc,
                'state_count' => $sc,
                'city_count' => $cc,
                'summary_label' => $label,
            ];
        }

        return $summaries;
    }

    public static function saveUserScopeConfig(int $userId, array $data, array $actor): array
    {
        $pdo = Database::getConnection();
        $targetUser = User::find($userId);
        if (!$targetUser) {
            throw new InvalidArgumentException("User with ID {$userId} not found.");
        }

        $moduleKey = self::normalizeModuleKey((string)($data['module_key'] ?? 'ALL'));
        $mode = trim((string)($data['scope_mode'] ?? 'global'));
        if (!in_array($mode, self::VALID_MODES, true)) {
            throw new InvalidArgumentException("Invalid scope mode '{$mode}'.");
        }

        $zoneIds = self::normalizeIdArray($data['zone_ids'] ?? []);
        $stateIds = self::normalizeIdArray($data['state_ids'] ?? []);
        $cityIds = self::normalizeIdArray($data['city_ids'] ?? []);

        if (in_array($mode, ['territory', 'own_and_territory'], true)) {
            if (empty($zoneIds) && empty($stateIds) && empty($cityIds)) {
                throw new InvalidArgumentException("Select at least one Zone, State, or City when enabling Territory access.");
            }
            self::assertIdsExist($pdo, 'zones', $zoneIds, 'Zone');
            self::assertIdsExist($pdo, 'states', $stateIds, 'State');
            self::assertIdsExist($pdo, 'cities', $cityIds, 'City');
        } else {
            $zoneIds = [];
            $stateIds = [];
            $cityIds = [];
        }

        $before = self::getUserScopeConfig($userId, $moduleKey);

        $pdo->beginTransaction();
        try {
            $delStmt = $pdo->prepare("DELETE FROM user_data_scopes WHERE user_id = ? AND module_key = ?");
            $delStmt->execute([$userId, $moduleKey]);

            $insStmt = $pdo->prepare("
                INSERT INTO user_data_scopes (user_id, module_key, scope_mode, zone_id, state_id, city_id, created_by_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            ");
            $actorId = (int)($actor['id'] ?? 1);

            if ($mode === 'global' || $mode === 'own_only') {
                $insStmt->execute([$userId, $moduleKey, $mode, null, null, null, $actorId]);
            } else {
                foreach ($zoneIds as $zid) {
                    $insStmt->execute([$userId, $moduleKey, $mode, $zid, null, null, $actorId]);
                }
                foreach ($stateIds as $sid) {
                    $insStmt->execute([$userId, $moduleKey, $mode, null, $sid, null, $actorId]);
                }
                foreach ($cityIds as $cid) {
                    $insStmt->execute([$userId, $moduleKey, $mode, null, null, $cid, $actorId]);
                }
            }

            // Sync coarse users.scope for module_key = 'ALL'
            if ($moduleKey === 'ALL') {
                $legacyScope = match ($mode) {
                    'global' => 'global',
                    'own_only' => 'own',
                    default => 'region',
                };
                $pdo->prepare("UPDATE users SET scope = ? WHERE id = ?")->execute([$legacyScope, $userId]);
            }

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $after = self::getUserScopeConfig($userId, $moduleKey);
        AuditLog::log(
            (int)($actor['id'] ?? 1),
            (string)($actor['name'] ?? 'Admin'),
            (string)($actor['role'] ?? 'admin'),
            'UPDATE_DATA_SCOPE',
            'DataScope',
            (string)$userId,
            [
                'scope_mode' => $before['scope_mode'],
                'zone_ids' => $before['zone_ids'],
                'state_ids' => $before['state_ids'],
                'city_ids' => $before['city_ids'],
            ],
            [
                'scope_mode' => $after['scope_mode'],
                'zone_ids' => $after['zone_ids'],
                'state_ids' => $after['state_ids'],
                'city_ids' => $after['city_ids'],
            ]
        );

        return $after;
    }

    /**
     * Resolves runtime enforcement criteria for the currently authenticated user.
     */
    public static function resolveEffectiveScope(array $user, string $moduleKey = 'ALL'): array
    {
        if (empty($user['id']) || self::isSuperUser($user)) {
            return [
                'is_global' => true,
                'scope_mode' => 'global',
                'include_own' => false,
                'has_explicit_rules' => false,
                'effective_zone_ids' => [],
                'effective_state_ids' => [],
                'effective_city_ids' => [],
                'zone_names' => [],
                'state_names' => [],
                'city_names' => [],
            ];
        }

        $pdo = Database::getConnection();
        $userId = (int)$user['id'];
        $moduleKey = self::normalizeModuleKey($moduleKey);

        $stmt = $pdo->prepare("
            SELECT scope_mode, zone_id, state_id, city_id
            FROM user_data_scopes
            WHERE user_id = ? AND module_key = ?
        ");
        $stmt->execute([$userId, $moduleKey]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($rows) && $moduleKey !== 'ALL') {
            $stmt->execute([$userId, 'ALL']);
            $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        }

        if (empty($rows)) {
            $mode = self::inferLegacyMode($user);
            $expanded = self::expandTerritoryIds($pdo, $mode, [], [], []);
            $expanded['has_explicit_rules'] = false;
            return $expanded;
        }

        $mode = $rows[0]['scope_mode'] ?: 'global';
        $z = [];
        $s = [];
        $c = [];
        foreach ($rows as $r) {
            if (!empty($r['zone_id'])) $z[] = (int)$r['zone_id'];
            if (!empty($r['state_id'])) $s[] = (int)$r['state_id'];
            if (!empty($r['city_id'])) $c[] = (int)$r['city_id'];
        }
        $expanded = self::expandTerritoryIds($pdo, $mode, array_unique($z), array_unique($s), array_unique($c));
        $expanded['has_explicit_rules'] = true;
        return $expanded;
    }

    /**
     * Appends parameterized territory/ownership SQL predicates to a query.
     * Supports both structured location IDs (zone_id, state_id, city_id) and legacy string columns.
     */
    public static function applyScopeSql(
        string &$sql,
        array &$params,
        array $user,
        string $moduleKey,
        array $columns
    ): void {
        $scope = self::resolveEffectiveScope($user, $moduleKey);
        if ($scope['is_global']) {
            return;
        }

        $orClauses = [];
        $ownerCol = $columns['owner'] ?? null;
        if ($ownerCol && $scope['include_own'] && !empty($user['id'])) {
            $orClauses[] = "{$ownerCol} = ?";
            $params[] = (int)$user['id'];
        }

        if ($scope['scope_mode'] !== 'own_only') {
            if (!empty($columns['city_id']) && !empty($scope['effective_city_ids'])) {
                $ph = self::placeholders($scope['effective_city_ids']);
                $orClauses[] = "{$columns['city_id']} IN ({$ph})";
                array_push($params, ...$scope['effective_city_ids']);
            }
            if (!empty($columns['state_id']) && !empty($scope['effective_state_ids'])) {
                $ph = self::placeholders($scope['effective_state_ids']);
                $orClauses[] = "{$columns['state_id']} IN ({$ph})";
                array_push($params, ...$scope['effective_state_ids']);
            }
            if (!empty($columns['zone_id']) && !empty($scope['effective_zone_ids'])) {
                $ph = self::placeholders($scope['effective_zone_ids']);
                $orClauses[] = "{$columns['zone_id']} IN ({$ph})";
                array_push($params, ...$scope['effective_zone_ids']);
            }
            if (!empty($columns['city_name']) && !empty($scope['city_names'])) {
                $lowerCities = array_map('strtolower', $scope['city_names']);
                $ph = self::placeholders($lowerCities);
                $orClauses[] = "LOWER(TRIM({$columns['city_name']})) IN ({$ph})";
                array_push($params, ...$lowerCities);
            }
            if (!empty($columns['state_name']) && !empty($scope['state_names'])) {
                $lowerStates = array_map('strtolower', $scope['state_names']);
                $ph = self::placeholders($lowerStates);
                $orClauses[] = "LOWER(TRIM({$columns['state_name']})) IN ({$ph})";
                array_push($params, ...$lowerStates);
            }
            if (!empty($columns['zone_name']) && !empty($scope['zone_names'])) {
                $zoneAliases = self::expandZoneAliases($scope['zone_names']);
                $ph = self::placeholders($zoneAliases);
                $orClauses[] = "LOWER(TRIM({$columns['zone_name']})) IN ({$ph})";
                array_push($params, ...$zoneAliases);
            }
        }

        if (empty($orClauses)) {
            $sql .= " AND 1 = 0";
            return;
        }

        $sql .= " AND (" . implode(" OR ", $orClauses) . ")";
    }

    public static function canAccessLocationRecord(array $user, array $record, string $moduleKey = 'ALL', ?string $ownerKey = null): bool
    {
        $scope = self::resolveEffectiveScope($user, $moduleKey);
        if ($scope['is_global']) {
            return true;
        }

        if ($ownerKey && $scope['include_own'] && !empty($user['id']) && (int)($record[$ownerKey] ?? 0) === (int)$user['id']) {
            return true;
        }

        if ($scope['scope_mode'] === 'own_only') {
            return false;
        }

        if (!empty($record['city_id']) && in_array((int)$record['city_id'], $scope['effective_city_ids'], true)) {
            return true;
        }
        if (!empty($record['state_id']) && in_array((int)$record['state_id'], $scope['effective_state_ids'], true)) {
            return true;
        }
        if (!empty($record['zone_id']) && in_array((int)$record['zone_id'], $scope['effective_zone_ids'], true)) {
            return true;
        }

        $cityLower = strtolower(trim((string)($record['city'] ?? '')));
        if ($cityLower !== '' && in_array($cityLower, array_map('strtolower', $scope['city_names']), true)) {
            return true;
        }

        $stateLower = strtolower(trim((string)($record['state'] ?? '')));
        if ($stateLower !== '' && in_array($stateLower, array_map('strtolower', $scope['state_names']), true)) {
            return true;
        }

        $regionLower = strtolower(trim((string)($record['region'] ?? '')));
        if ($regionLower !== '' && in_array($regionLower, self::expandZoneAliases($scope['zone_names']), true)) {
            return true;
        }

        return false;
    }

    private static function expandTerritoryIds(PDO $pdo, string $mode, array $zoneIds, array $stateIds, array $cityIds): array
    {
        if ($mode === 'global') {
            return [
                'is_global' => true,
                'scope_mode' => 'global',
                'include_own' => false,
                'effective_zone_ids' => [],
                'effective_state_ids' => [],
                'effective_city_ids' => [],
                'zone_names' => [],
                'state_names' => [],
                'city_names' => [],
            ];
        }

        if ($mode === 'own_only') {
            return [
                'is_global' => false,
                'scope_mode' => 'own_only',
                'include_own' => true,
                'effective_zone_ids' => [],
                'effective_state_ids' => [],
                'effective_city_ids' => [],
                'zone_names' => [],
                'state_names' => [],
                'city_names' => [],
            ];
        }

        $effectiveZoneIds = array_values(array_unique(array_map('intval', $zoneIds)));
        $effectiveStateIds = array_values(array_unique(array_map('intval', $stateIds)));
        $effectiveCityIds = array_values(array_unique(array_map('intval', $cityIds)));

        // Expand selected zones -> all states inside those zones
        if (!empty($effectiveZoneIds)) {
            $ph = self::placeholders($effectiveZoneIds);
            $stRows = $pdo->prepare("SELECT id FROM states WHERE zone_id IN ({$ph})");
            $stRows->execute($effectiveZoneIds);
            foreach ($stRows->fetchAll(PDO::FETCH_COLUMN) as $sid) {
                $effectiveStateIds[] = (int)$sid;
            }
            $effectiveStateIds = array_values(array_unique($effectiveStateIds));
        }

        // Expand effective states -> all cities inside those states
        if (!empty($effectiveStateIds)) {
            $ph = self::placeholders($effectiveStateIds);
            $ctRows = $pdo->prepare("SELECT id FROM cities WHERE state_id IN ({$ph})");
            $ctRows->execute($effectiveStateIds);
            foreach ($ctRows->fetchAll(PDO::FETCH_COLUMN) as $cid) {
                $effectiveCityIds[] = (int)$cid;
            }
            $effectiveCityIds = array_values(array_unique($effectiveCityIds));
        }

        $zoneNames = self::fetchNamesByIds($pdo, 'zones', 'zone_name', $effectiveZoneIds);
        $stateNames = self::fetchNamesByIds($pdo, 'states', 'state_name', $effectiveStateIds);
        $cityNames = self::fetchNamesByIds($pdo, 'cities', 'city_name', $effectiveCityIds);

        return [
            'is_global' => false,
            'scope_mode' => $mode,
            'include_own' => $mode === 'own_and_territory',
            'effective_zone_ids' => $effectiveZoneIds,
            'effective_state_ids' => $effectiveStateIds,
            'effective_city_ids' => $effectiveCityIds,
            'zone_names' => $zoneNames,
            'state_names' => $stateNames,
            'city_names' => $cityNames,
        ];
    }

    private static function fetchNamesByIds(PDO $pdo, string $table, string $col, array $ids): array
    {
        if (empty($ids)) return [];
        $ph = self::placeholders($ids);
        $stmt = $pdo->prepare("SELECT {$col} FROM {$table} WHERE id IN ({$ph})");
        $stmt->execute($ids);
        return array_values(array_filter(array_map('strval', $stmt->fetchAll(PDO::FETCH_COLUMN))));
    }

    private static function isSuperUser(array $user): bool
    {
        $role = $user['role'] ?? '';
        $roleType = $user['role_type'] ?? '';
        $level = $user['level'] ?? 'L1';
        return $role === 'admin' || $roleType === 'Admin' || ($roleType === 'Executive' && $level === 'L3');
    }

    private static function inferLegacyMode(array $user): string
    {
        $scope = $user['scope'] ?? 'own';
        $roleType = $user['role_type'] ?? 'Sales';
        $level = $user['level'] ?? 'L1';
        if ($scope === 'own' && $level === 'L1' && in_array($roleType, ['Sales', 'Service Field'], true)) {
            return 'own_only';
        }
        return 'global';
    }

    private static function normalizeModuleKey(string $moduleKey): string
    {
        $k = trim($moduleKey);
        return $k === '' ? 'ALL' : $k;
    }

    private static function normalizeIdArray(mixed $vals): array
    {
        if (!is_array($vals)) return [];
        return array_values(array_unique(array_filter(array_map('intval', $vals), fn($v) => $v > 0)));
    }

    private static function assertIdsExist(PDO $pdo, string $table, array $ids, string $label): void
    {
        if (empty($ids)) return;
        $ph = self::placeholders($ids);
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM {$table} WHERE id IN ({$ph})");
        $stmt->execute($ids);
        if ((int)$stmt->fetchColumn() !== count($ids)) {
            throw new InvalidArgumentException("One or more selected {$label} IDs do not exist.");
        }
    }

    private static function expandZoneAliases(array $zoneNames): array
    {
        $aliases = [];
        foreach ($zoneNames as $zn) {
            $lower = strtolower(trim((string)$zn));
            if ($lower === '') continue;
            $aliases[] = $lower;
            $stripped = preg_replace('/\s+zone$/', '', $lower);
            if ($stripped !== null && $stripped !== '' && $stripped !== $lower) {
                $aliases[] = $stripped;
            }
        }
        return array_values(array_unique($aliases));
    }

    private static function placeholders(array $items): string
    {
        return implode(',', array_fill(0, count($items), '?'));
    }
}
