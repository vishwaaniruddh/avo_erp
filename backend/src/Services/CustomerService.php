<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Customer;
use PDO;

class CustomerService
{
    public static function getAll(?array $user = null): array
    {
        $pdo = Database::getConnection();
        $sql = "SELECT c.*, z.zone_name, s.state_name, ct.city_name
                FROM customers c
                LEFT JOIN zones z ON c.zone_id = z.id
                LEFT JOIN states s ON c.state_id = s.id
                LEFT JOIN cities ct ON c.city_id = ct.id
                WHERE 1=1";
        $params = [];

        if ($user !== null && !empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Customers');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($sql, $params, $user, 'Customers', [
                    'zone_id' => 'c.zone_id',
                    'state_id' => 'c.state_id',
                    'city_id' => 'c.city_id',
                ]);
            }
        }

        $sql .= " ORDER BY c.name ASC";
        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public static function getPaginated(int $page = 1, int $limit = 10, string $search = '', ?array $user = null): array
    {
        $pdo = Database::getConnection();
        $page = max(1, $page);
        $limit = max(1, min(100, $limit));
        $offset = ($page - 1) * $limit;

        $where = '1=1';
        $params = [];

        if (!empty($search)) {
            $where .= ' AND (c.name LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR c.pincode LIKE ?)';
            $term = "%{$search}%";
            array_push($params, $term, $term, $term, $term);
        }

        if ($user !== null && !empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Customers');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only') {
                DataScopeService::applyScopeSql($where, $params, $user, 'Customers', [
                    'zone_id' => 'c.zone_id',
                    'state_id' => 'c.state_id',
                    'city_id' => 'c.city_id',
                ]);
            }
        }

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM customers c WHERE {$where}");
        $countStmt->execute($params);
        $total = (int) $countStmt->fetchColumn();

        $dataStmt = $pdo->prepare("
            SELECT c.*, z.zone_name, s.state_name, ct.city_name
            FROM customers c
            LEFT JOIN zones z ON c.zone_id = z.id
            LEFT JOIN states s ON c.state_id = s.id
            LEFT JOIN cities ct ON c.city_id = ct.id
            WHERE {$where}
            ORDER BY c.name ASC
            LIMIT ? OFFSET ?
        ");
        $idx = 1;
        foreach ($params as $val) {
            $dataStmt->bindValue($idx++, $val);
        }
        $dataStmt->bindValue($idx++, $limit, PDO::PARAM_INT);
        $dataStmt->bindValue($idx, $offset, PDO::PARAM_INT);
        $dataStmt->execute();
        $items = $dataStmt->fetchAll(PDO::FETCH_ASSOC);

        return [
            'data' => $items,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => (int) ceil($total / $limit),
            ],
        ];
    }

    public static function getById(int $id, ?array $user = null): ?array
    {
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare("
            SELECT c.*, z.zone_name, s.state_name, ct.city_name
            FROM customers c
            LEFT JOIN zones z ON c.zone_id = z.id
            LEFT JOIN states s ON c.state_id = s.id
            LEFT JOIN cities ct ON c.city_id = ct.id
            WHERE c.id = ?
            LIMIT 1
        ");
        $stmt->execute([$id]);
        $customer = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$customer) {
            return null;
        }

        if ($user !== null && !empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Customers');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $customer, 'Customers')) {
                throw new \RuntimeException('Access denied: Customer is outside your assigned data scope.', 403);
            }
        }

        return $customer;
    }

    public static function create(array $data, array $user): array
    {
        if (empty($data['name']) || empty($data['email'])) {
            throw new \InvalidArgumentException('Customer Name and Email are required');
        }

        if (Customer::findByEmail($data['email'])) {
            throw new \InvalidArgumentException("Customer with email '{$data['email']}' already exists");
        }

        $pdo = Database::getConnection();
        $geo = self::resolveCustomerGeo($pdo, $data);

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Customers');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $geo, 'Customers')) {
                throw new \RuntimeException('Access denied: Customer territory is outside your assigned data scope.', 403);
            }
        }

        $insertData = [
            'name' => trim($data['name']),
            'company' => $data['company'] ?? null,
            'email' => trim($data['email']),
            'phone' => $data['phone'] ?? null,
            'tax_number' => $data['tax_number'] ?? null,
            'credit_limit' => max(0, (float) ($data['credit_limit'] ?? 5000.0)),
            'outstanding_balance' => 0.0,
            'address' => $data['address'] ?? null,
            'pincode' => $geo['pincode'],
            'zone_id' => $geo['zone_id'],
            'state_id' => $geo['state_id'],
            'city_id' => $geo['city_id'],
        ];

        $id = Customer::insert($insertData);

        AuditLog::log(
            $user['id'],
            $user['name'],
            $user['role'],
            'CREATE',
            'Customer',
            (string) $id,
            null,
            $insertData
        );

        return self::getById($id) ?? Customer::find($id);
    }

    public static function update(int $id, array $data, array $user): array
    {
        $customer = Customer::find($id);
        if (!$customer) {
            throw new \InvalidArgumentException("Customer with ID {$id} not found");
        }

        $scope = !empty($user['id']) ? DataScopeService::resolveEffectiveScope($user, 'Customers') : ['is_global' => true, 'scope_mode' => 'global'];
        if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $customer, 'Customers')) {
            throw new \RuntimeException('Access denied: Customer is outside your assigned data scope.', 403);
        }

        if (isset($data['name']) && trim($data['name']) === '') {
            throw new \InvalidArgumentException('Customer Name cannot be empty');
        }

        if (isset($data['email']) && trim($data['email']) !== '') {
            $existing = Customer::findByEmail(trim($data['email']));
            if ($existing && (int)$existing['id'] !== $id) {
                throw new \InvalidArgumentException("Email '{$data['email']}' is already in use by another customer");
            }
        }

        $updateData = [];
        if (isset($data['name'])) $updateData['name'] = trim($data['name']);
        if (array_key_exists('company', $data)) $updateData['company'] = $data['company'];
        if (isset($data['email'])) $updateData['email'] = trim($data['email']);
        if (array_key_exists('phone', $data)) $updateData['phone'] = $data['phone'];
        if (array_key_exists('tax_number', $data)) $updateData['tax_number'] = $data['tax_number'];
        if (isset($data['credit_limit'])) $updateData['credit_limit'] = max(0, (float) $data['credit_limit']);
        if (array_key_exists('address', $data)) $updateData['address'] = $data['address'];

        $hasGeoInput = array_key_exists('pincode', $data)
            || array_key_exists('zone_id', $data)
            || array_key_exists('state_id', $data)
            || array_key_exists('city_id', $data);
        if ($hasGeoInput) {
            $pdo = Database::getConnection();
            $geo = self::resolveCustomerGeo($pdo, $data, $customer);
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $geo, 'Customers')) {
                throw new \RuntimeException('Access denied: Updated customer territory is outside your assigned data scope.', 403);
            }
            $updateData['pincode'] = $geo['pincode'];
            $updateData['zone_id'] = $geo['zone_id'];
            $updateData['state_id'] = $geo['state_id'];
            $updateData['city_id'] = $geo['city_id'];
        }

        if (!empty($updateData)) {
            Customer::update($id, $updateData);

            AuditLog::log(
                $user['id'],
                $user['name'],
                $user['role'],
                'UPDATE',
                'Customer',
                (string) $id,
                $customer,
                $updateData
            );
        }

        return self::getById($id) ?? Customer::find($id);
    }

    public static function delete(int $id, array $user): bool
    {
        $customer = Customer::find($id);
        if (!$customer) {
            throw new \InvalidArgumentException("Customer with ID {$id} not found");
        }

        if (!empty($user['id'])) {
            $scope = DataScopeService::resolveEffectiveScope($user, 'Customers');
            if (!$scope['is_global'] && $scope['scope_mode'] !== 'own_only' && !DataScopeService::canAccessLocationRecord($user, $customer, 'Customers')) {
                throw new \RuntimeException('Access denied: Customer is outside your assigned data scope.', 403);
            }
        }

        $deleted = Customer::delete($id);

        if ($deleted) {
            AuditLog::log(
                $user['id'],
                $user['name'],
                $user['role'],
                'DELETE',
                'Customer',
                (string) $id,
                $customer,
                null
            );
        }

        return $deleted;
    }

    private static function resolveCustomerGeo(PDO $pdo, array $data, array $existing = []): array
    {
        $pincode = array_key_exists('pincode', $data)
            ? (trim((string)($data['pincode'] ?? '')) ?: null)
            : ($existing['pincode'] ?? null);

        $cityId = array_key_exists('city_id', $data)
            ? (!empty($data['city_id']) ? (int)$data['city_id'] : null)
            : (!empty($existing['city_id']) ? (int)$existing['city_id'] : null);
        $stateId = array_key_exists('state_id', $data)
            ? (!empty($data['state_id']) ? (int)$data['state_id'] : null)
            : (!empty($existing['state_id']) ? (int)$existing['state_id'] : null);
        $zoneId = array_key_exists('zone_id', $data)
            ? (!empty($data['zone_id']) ? (int)$data['zone_id'] : null)
            : (!empty($existing['zone_id']) ? (int)$existing['zone_id'] : null);

        // If a valid PIN is provided and caller didn't explicitly supply a city_id, auto-resolve from pincode_masters
        if ($pincode !== null && preg_match('/^[0-9]{6}$/', $pincode) && empty($data['city_id'])) {
            $stmt = $pdo->prepare("
                SELECT pm.city_id, COALESCE(pm.state_id, c.state_id) AS state_id, COALESCE(pm.zone_id, s.zone_id) AS zone_id
                FROM pincode_masters pm
                LEFT JOIN cities c ON pm.city_id = c.id
                LEFT JOIN states s ON COALESCE(pm.state_id, c.state_id) = s.id
                WHERE pm.pincode = ?
                LIMIT 1
            ");
            $stmt->execute([$pincode]);
            $pm = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($pm) {
                if (!empty($pm['city_id'])) $cityId = (int)$pm['city_id'];
                if (!empty($pm['state_id']) && empty($data['state_id'])) $stateId = (int)$pm['state_id'];
                if (!empty($pm['zone_id']) && empty($data['zone_id'])) $zoneId = (int)$pm['zone_id'];
            }
        }

        // Fill parent state/zone from city_id
        if ($cityId !== null) {
            $stmt = $pdo->prepare("
                SELECT c.state_id, s.zone_id
                FROM cities c
                LEFT JOIN states s ON c.state_id = s.id
                WHERE c.id = ?
                LIMIT 1
            ");
            $stmt->execute([$cityId]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($row) {
                if ($stateId === null && !empty($row['state_id'])) $stateId = (int)$row['state_id'];
                if ($zoneId === null && !empty($row['zone_id'])) $zoneId = (int)$row['zone_id'];
            }
        } elseif ($stateId !== null && $zoneId === null) {
            $stmt = $pdo->prepare("SELECT zone_id FROM states WHERE id = ? LIMIT 1");
            $stmt->execute([$stateId]);
            $zid = $stmt->fetchColumn();
            if ($zid) $zoneId = (int)$zid;
        }

        return [
            'pincode' => $pincode,
            'zone_id' => $zoneId,
            'state_id' => $stateId,
            'city_id' => $cityId,
        ];
    }
}

