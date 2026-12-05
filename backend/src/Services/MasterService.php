<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use PDO;
use Exception;
use InvalidArgumentException;

class MasterService
{
    private PDO $pdo;

    public function __construct()
    {
        $this->pdo = Database::getConnection();
    }

    private function actorMeta(array $actor): array
    {
        return [
            (int)($actor['id'] ?? 1),
            (string)($actor['name'] ?? 'Admin'),
            (string)($actor['role'] ?? 'admin'),
        ];
    }

    private function normalizeStatus(array $data, string $default = 'active'): string
    {
        if (array_key_exists('is_active', $data)) {
            $active = filter_var($data['is_active'], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE);
            if ($active !== null) {
                return $active ? 'active' : 'inactive';
            }
            return !empty($data['is_active']) ? 'active' : 'inactive';
        }
        if (!empty($data['status']) && in_array($data['status'], ['active', 'inactive'], true)) {
            return $data['status'];
        }
        return $default;
    }

    /**
     * Resolves an input field across candidate keys while distinguishing an explicit null/empty clear from an omitted key.
     */
    private function resolveField(array $data, array $keys, mixed $fallback, bool $nullable = false): mixed
    {
        foreach ($keys as $key) {
            if (array_key_exists($key, $data)) {
                $val = trim((string)($data[$key] ?? ''));
                if ($val === '' && $nullable) {
                    return null;
                }
                return $val;
            }
        }
        return $fallback;
    }

    private function ensureRecordExists(string $table, int $id, string $label): void
    {
        $stmt = $this->pdo->prepare("SELECT COUNT(*) FROM {$table} WHERE id = ?");
        $stmt->execute([$id]);
        if ((int)$stmt->fetchColumn() === 0) {
            throw new InvalidArgumentException("Selected {$label} does not exist.");
        }
    }

    private function assertUnique(string $sql, array $params, string $errorMessage): void
    {
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        if ((int)$stmt->fetchColumn() > 0) {
            throw new InvalidArgumentException($errorMessage);
        }
    }

    // -------------------------------------------------------------------------
    // 1. COUNTRIES MASTER
    // -------------------------------------------------------------------------

    public function getCountries(array $filters = []): array
    {
        $sql = "SELECT * FROM countries WHERE 1=1";
        $params = [];
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $sql .= " AND (country_name LIKE ? OR country_code LIKE ? OR phone_code LIKE ? OR currency_code LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }
        $sql .= " ORDER BY country_name ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(function ($r) {
            $r['name'] = $r['country_name'];
            $r['code'] = $r['country_code'];
            $r['currency'] = $r['currency_code'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            return $r;
        }, $rows);
    }

    public function getCountryById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM countries WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['country_name'];
        $row['code'] = $row['country_code'];
        $row['currency'] = $row['currency_code'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createCountry(array $data, array $actor): array
    {
        $name = trim((string)($data['country_name'] ?? $data['name'] ?? ''));
        $code = strtoupper(trim((string)($data['country_code'] ?? $data['code'] ?? '')));
        $phone = trim((string)($data['phone_code'] ?? ''));
        $curr = strtoupper(trim((string)($data['currency_code'] ?? $data['currency'] ?? 'INR')));
        if ($curr === '') {
            $curr = 'INR';
        }
        $status = $this->normalizeStatus($data, 'active');

        if ($name === '' || $code === '') {
            throw new InvalidArgumentException("Country Name and ISO Code are required.");
        }

        $this->assertUnique(
            "SELECT COUNT(*) FROM countries WHERE LOWER(country_name) = ? OR UPPER(country_code) = ?",
            [strtolower($name), $code],
            "Country name or ISO code already exists."
        );

        $stmt = $this->pdo->prepare("
            INSERT INTO countries (country_name, country_code, phone_code, currency_code, status)
            VALUES (?, ?, ?, ?, ?)
        ");
        $stmt->execute([$name, $code, $phone, $curr, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_COUNTRY', 'Country', (string)$id, null, ['name' => $name]);
        return $this->getCountryById($id);
    }

    public function updateCountry(int $id, array $data, array $actor): array
    {
        $existing = $this->getCountryById($id);
        if (!$existing) throw new InvalidArgumentException("Country not found");

        $name = (string)$this->resolveField($data, ['country_name', 'name'], $existing['country_name']);
        $code = strtoupper((string)$this->resolveField($data, ['country_code', 'code'], $existing['country_code']));
        $phone = (string)$this->resolveField($data, ['phone_code'], (string)$existing['phone_code']);
        $curr = strtoupper((string)$this->resolveField($data, ['currency_code', 'currency'], (string)$existing['currency_code']));
        $status = $this->normalizeStatus($data, $existing['status']);

        if ($name === '' || $code === '') {
            throw new InvalidArgumentException("Country Name and ISO Code are required.");
        }

        $this->assertUnique(
            "SELECT COUNT(*) FROM countries WHERE (LOWER(country_name) = ? OR UPPER(country_code) = ?) AND id != ?",
            [strtolower($name), $code, $id],
            "Another country with this name or ISO code already exists."
        );

        $stmt = $this->pdo->prepare("
            UPDATE countries SET country_name = ?, country_code = ?, phone_code = ?, currency_code = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$name, $code, $phone, $curr, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_COUNTRY', 'Country', (string)$id, $existing, ['name' => $name]);
        return $this->getCountryById($id);
    }

    public function deleteCountry(int $id, array $actor): bool
    {
        $existing = $this->getCountryById($id);
        if (!$existing) throw new InvalidArgumentException("Country not found");

        // Check state dependency
        $chk = $this->pdo->prepare("SELECT COUNT(*) FROM states WHERE country_id = ?");
        $chk->execute([$id]);
        if ((int)$chk->fetchColumn() > 0) {
            throw new InvalidArgumentException("Cannot delete country: dependent states exist.");
        }

        $stmt = $this->pdo->prepare("DELETE FROM countries WHERE id = ?");
        $stmt->execute([$id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_COUNTRY', 'Country', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 2. STATES MASTER
    // -------------------------------------------------------------------------

    public function getStates(array $filters = []): array
    {
        $sql = "
            SELECT s.*, c.country_name, c.country_code, z.zone_name, z.zone_code
            FROM states s
            JOIN countries c ON s.country_id = c.id
            LEFT JOIN zones z ON s.zone_id = z.id
            WHERE 1=1
        ";
        $params = [];
        if (!empty($filters['country_id']) && $filters['country_id'] !== 'ALL') {
            $sql .= " AND s.country_id = ?";
            $params[] = (int)$filters['country_id'];
        }
        if (!empty($filters['zone_id']) && $filters['zone_id'] !== 'ALL') {
            $sql .= " AND s.zone_id = ?";
            $params[] = (int)$filters['zone_id'];
        }
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND s.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $sql .= " AND (s.state_name LIKE ? OR s.state_code LIKE ? OR c.country_name LIKE ? OR z.zone_name LIKE ? OR s.postal_circle LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }
        $sql .= " ORDER BY s.state_name ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(function ($r) {
            $r['name'] = $r['state_name'];
            $r['code'] = $r['state_code'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            return $r;
        }, $rows);
    }

    public function getStateById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT s.*, c.country_name, c.country_code, z.zone_name, z.zone_code
            FROM states s
            JOIN countries c ON s.country_id = c.id
            LEFT JOIN zones z ON s.zone_id = z.id
            WHERE s.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['state_name'];
        $row['code'] = $row['state_code'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createState(array $data, array $actor): array
    {
        $name = trim((string)($data['state_name'] ?? $data['name'] ?? ''));
        $countryId = (int)($data['country_id'] ?? 0);
        $rawCode = trim((string)($data['state_code'] ?? $data['code'] ?? ''));
        $code = $rawCode !== '' ? strtoupper($rawCode) : null;
        $zoneId = !empty($data['zone_id']) ? (int)$data['zone_id'] : null;
        $circle = $this->resolveField($data, ['postal_circle'], null, true);
        $status = $this->normalizeStatus($data, 'active');

        if ($name === '' || $countryId <= 0) {
            throw new InvalidArgumentException("State Name and Country are required.");
        }
        $this->ensureRecordExists('countries', $countryId, 'Country');
        if ($zoneId !== null) {
            $this->ensureRecordExists('zones', $zoneId, 'Zone');
        }
        $this->assertUnique(
            "SELECT COUNT(*) FROM states WHERE country_id = ? AND LOWER(state_name) = ?",
            [$countryId, strtolower($name)],
            "State '{$name}' already exists in this country."
        );

        $stmt = $this->pdo->prepare("
            INSERT INTO states (country_id, state_name, state_code, zone_id, postal_circle, status)
            VALUES (?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$countryId, $name, $code, $zoneId, $circle, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_STATE', 'State', (string)$id, null, ['name' => $name]);
        return $this->getStateById($id);
    }

    public function updateState(int $id, array $data, array $actor): array
    {
        $existing = $this->getStateById($id);
        if (!$existing) throw new InvalidArgumentException("State not found");

        $countryId = isset($data['country_id']) ? (int)$data['country_id'] : (int)$existing['country_id'];
        $name = (string)$this->resolveField($data, ['state_name', 'name'], $existing['state_name']);
        $codeVal = $this->resolveField($data, ['state_code', 'code'], $existing['state_code'], true);
        $code = $codeVal !== null ? strtoupper((string)$codeVal) : null;
        $zoneId = array_key_exists('zone_id', $data)
            ? (!empty($data['zone_id']) ? (int)$data['zone_id'] : null)
            : ($existing['zone_id'] !== null ? (int)$existing['zone_id'] : null);
        $circle = $this->resolveField($data, ['postal_circle'], $existing['postal_circle'] ?? null, true);
        $status = $this->normalizeStatus($data, $existing['status']);

        if ($name === '' || $countryId <= 0) {
            throw new InvalidArgumentException("State Name and Country are required.");
        }
        $this->ensureRecordExists('countries', $countryId, 'Country');
        if ($zoneId !== null) {
            $this->ensureRecordExists('zones', $zoneId, 'Zone');
        }
        $this->assertUnique(
            "SELECT COUNT(*) FROM states WHERE country_id = ? AND LOWER(state_name) = ? AND id != ?",
            [$countryId, strtolower($name), $id],
            "Another state named '{$name}' already exists in this country."
        );

        $stmt = $this->pdo->prepare("
            UPDATE states SET country_id = ?, state_name = ?, state_code = ?, zone_id = ?, postal_circle = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$countryId, $name, $code, $zoneId, $circle, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_STATE', 'State', (string)$id, $existing, ['name' => $name]);
        return $this->getStateById($id);
    }

    public function deleteState(int $id, array $actor): bool
    {
        $existing = $this->getStateById($id);
        if (!$existing) throw new InvalidArgumentException("State not found");

        // Check city dependency
        $chk = $this->pdo->prepare("SELECT COUNT(*) FROM cities WHERE state_id = ?");
        $chk->execute([$id]);
        if ((int)$chk->fetchColumn() > 0) {
            throw new InvalidArgumentException("Cannot delete state: dependent cities exist.");
        }

        $stmt = $this->pdo->prepare("DELETE FROM states WHERE id = ?");
        $stmt->execute([$id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_STATE', 'State', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 3. CITIES MASTER
    // -------------------------------------------------------------------------

    public function getCities(array $filters = []): array
    {
        $sql = "
            SELECT ct.*, s.state_name, s.state_code, s.country_id, s.zone_id, z.zone_name, c.country_name, c.country_code
            FROM cities ct
            JOIN states s ON ct.state_id = s.id
            JOIN countries c ON s.country_id = c.id
            LEFT JOIN zones z ON s.zone_id = z.id
            WHERE 1=1
        ";
        $params = [];
        if (!empty($filters['country_id']) && $filters['country_id'] !== 'ALL') {
            $sql .= " AND s.country_id = ?";
            $params[] = (int)$filters['country_id'];
        }
        if (!empty($filters['state_id']) && $filters['state_id'] !== 'ALL') {
            $sql .= " AND ct.state_id = ?";
            $params[] = (int)$filters['state_id'];
        }
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND ct.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['tier']) && $filters['tier'] !== 'ALL') {
            $sql .= " AND ct.tier = ?";
            $params[] = $filters['tier'];
        }
        if (!empty($filters['search'])) {
            $sql .= " AND (ct.city_name LIKE ? OR ct.pincode_prefix LIKE ? OR ct.tier LIKE ? OR ct.postal_region LIKE ? OR s.state_name LIKE ? OR c.country_name LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }
        $sql .= " ORDER BY ct.city_name ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(function ($r) {
            $r['name'] = $r['city_name'];
            $r['pincode'] = $r['pincode_prefix'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            return $r;
        }, $rows);
    }

    public function getCityById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT ct.*, s.state_name, s.state_code, s.country_id, s.zone_id, z.zone_name, c.country_name, c.country_code
            FROM cities ct
            JOIN states s ON ct.state_id = s.id
            JOIN countries c ON s.country_id = c.id
            LEFT JOIN zones z ON s.zone_id = z.id
            WHERE ct.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['city_name'];
        $row['pincode'] = $row['pincode_prefix'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createCity(array $data, array $actor): array
    {
        $name = trim((string)($data['city_name'] ?? $data['name'] ?? ''));
        $stateId = (int)($data['state_id'] ?? 0);
        $rawPincode = trim((string)($data['pincode_prefix'] ?? $data['pincode'] ?? ''));
        $pincode = $rawPincode !== '' ? $rawPincode : null;
        $tier = trim((string)($data['tier'] ?? 'Tier-2'));
        if ($tier === '') {
            $tier = 'Tier-2';
        }
        $region = $this->resolveField($data, ['postal_region'], null, true);
        [$lat, $lon] = $this->validateCoordinates($data['latitude'] ?? null, $data['longitude'] ?? null);
        $isDistrict = !empty($data['is_district']) ? 1 : 0;
        $status = $this->normalizeStatus($data, 'active');

        if ($name === '' || $stateId <= 0) {
            throw new InvalidArgumentException("City Name and State are required.");
        }
        $this->ensureRecordExists('states', $stateId, 'State');
        $this->assertUnique(
            "SELECT COUNT(*) FROM cities WHERE state_id = ? AND LOWER(city_name) = ?",
            [$stateId, strtolower($name)],
            "City '{$name}' already exists in this state."
        );

        $stmt = $this->pdo->prepare("
            INSERT INTO cities (state_id, city_name, pincode_prefix, tier, postal_region, latitude, longitude, is_district, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$stateId, $name, $pincode, $tier, $region, $lat, $lon, $isDistrict, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_CITY', 'City', (string)$id, null, ['name' => $name]);
        return $this->getCityById($id);
    }

    public function updateCity(int $id, array $data, array $actor): array
    {
        $existing = $this->getCityById($id);
        if (!$existing) throw new InvalidArgumentException("City not found");

        $stateId = isset($data['state_id']) ? (int)$data['state_id'] : (int)$existing['state_id'];
        $name = (string)$this->resolveField($data, ['city_name', 'name'], $existing['city_name']);
        $pincode = $this->resolveField($data, ['pincode_prefix', 'pincode'], $existing['pincode_prefix'], true);
        $tier = (string)$this->resolveField($data, ['tier'], $existing['tier'] ?? 'Tier-2');
        if ($tier === '') {
            $tier = 'Tier-2';
        }
        $region = $this->resolveField($data, ['postal_region'], $existing['postal_region'] ?? null, true);
        $latInput = array_key_exists('latitude', $data) ? $data['latitude'] : ($existing['latitude'] ?? null);
        $lonInput = array_key_exists('longitude', $data) ? $data['longitude'] : ($existing['longitude'] ?? null);
        [$lat, $lon] = $this->validateCoordinates($latInput, $lonInput);
        $isDistrict = array_key_exists('is_district', $data) ? (!empty($data['is_district']) ? 1 : 0) : (int)($existing['is_district'] ?? 0);
        $status = $this->normalizeStatus($data, $existing['status']);

        if ($name === '' || $stateId <= 0) {
            throw new InvalidArgumentException("City Name and State are required.");
        }
        $this->ensureRecordExists('states', $stateId, 'State');
        $this->assertUnique(
            "SELECT COUNT(*) FROM cities WHERE state_id = ? AND LOWER(city_name) = ? AND id != ?",
            [$stateId, strtolower($name), $id],
            "Another city named '{$name}' already exists in this state."
        );

        $stmt = $this->pdo->prepare("
            UPDATE cities SET state_id = ?, city_name = ?, pincode_prefix = ?, tier = ?, postal_region = ?, latitude = ?, longitude = ?, is_district = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$stateId, $name, $pincode, $tier, $region, $lat, $lon, $isDistrict, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_CITY', 'City', (string)$id, $existing, ['name' => $name]);
        return $this->getCityById($id);
    }

    public function deleteCity(int $id, array $actor): bool
    {
        $existing = $this->getCityById($id);
        if (!$existing) throw new InvalidArgumentException("City not found");

        $stmt = $this->pdo->prepare("DELETE FROM cities WHERE id = ?");
        $stmt->execute([$id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_CITY', 'City', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 4. ZONES MASTER
    // -------------------------------------------------------------------------

    public function getZones(array $filters = []): array
    {
        $sql = "
            SELECT z.*,
                (SELECT COUNT(*) FROM states s WHERE s.zone_id = z.id) AS state_count,
                (SELECT COUNT(*) FROM pincode_masters pm WHERE pm.zone_id = z.id) AS pincode_count
            FROM zones z
            WHERE 1=1
        ";
        $params = [];
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND z.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $sql .= " AND (z.zone_name LIKE ? OR z.zone_code LIKE ? OR z.regional_hub LIKE ? OR z.description LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }
        $sql .= " ORDER BY z.zone_name ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(function ($r) {
            $r['name'] = $r['zone_name'];
            $r['code'] = $r['zone_code'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            $r['state_count'] = (int)($r['state_count'] ?? 0);
            $r['pincode_count'] = (int)($r['pincode_count'] ?? 0);
            return $r;
        }, $rows);
    }

    public function getZoneById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM zones WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['zone_name'];
        $row['code'] = $row['zone_code'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createZone(array $data, array $actor): array
    {
        $name = trim((string)($data['zone_name'] ?? $data['name'] ?? ''));
        $code = strtoupper(trim((string)($data['zone_code'] ?? $data['code'] ?? '')));
        $hub = $this->resolveField($data, ['regional_hub'], null, true);
        $desc = $this->resolveField($data, ['description'], null, true);
        $status = $this->normalizeStatus($data, 'active');

        if ($name === '' || $code === '') {
            throw new InvalidArgumentException("Zone Name and Code are required.");
        }
        $this->assertUnique(
            "SELECT COUNT(*) FROM zones WHERE LOWER(zone_name) = ? OR UPPER(zone_code) = ?",
            [strtolower($name), $code],
            "Zone name or code already exists."
        );

        $stmt = $this->pdo->prepare("
            INSERT INTO zones (zone_name, zone_code, regional_hub, description, status)
            VALUES (?, ?, ?, ?, ?)
        ");
        $stmt->execute([$name, $code, $hub, $desc, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_ZONE', 'Zone', (string)$id, null, ['name' => $name]);
        return $this->getZoneById($id);
    }

    public function updateZone(int $id, array $data, array $actor): array
    {
        $existing = $this->getZoneById($id);
        if (!$existing) throw new InvalidArgumentException("Zone not found");

        $name = (string)$this->resolveField($data, ['zone_name', 'name'], $existing['zone_name']);
        $code = strtoupper((string)$this->resolveField($data, ['zone_code', 'code'], $existing['zone_code']));
        $hub = $this->resolveField($data, ['regional_hub'], $existing['regional_hub'], true);
        $desc = $this->resolveField($data, ['description'], $existing['description'], true);
        $status = $this->normalizeStatus($data, $existing['status']);

        if ($name === '' || $code === '') {
            throw new InvalidArgumentException("Zone Name and Code are required.");
        }
        $this->assertUnique(
            "SELECT COUNT(*) FROM zones WHERE (LOWER(zone_name) = ? OR UPPER(zone_code) = ?) AND id != ?",
            [strtolower($name), $code, $id],
            "Another zone with this name or code already exists."
        );

        $stmt = $this->pdo->prepare("
            UPDATE zones SET zone_name = ?, zone_code = ?, regional_hub = ?, description = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$name, $code, $hub, $desc, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_ZONE', 'Zone', (string)$id, $existing, ['name' => $name]);
        return $this->getZoneById($id);
    }

    public function deleteZone(int $id, array $actor): bool
    {
        $existing = $this->getZoneById($id);
        if (!$existing) throw new InvalidArgumentException("Zone not found");

        $stmt = $this->pdo->prepare("DELETE FROM zones WHERE id = ?");
        $stmt->execute([$id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_ZONE', 'Zone', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 5. COURIERS MASTER
    // -------------------------------------------------------------------------

    public function getCouriers(array $filters = []): array
    {
        $sql = "SELECT * FROM couriers WHERE 1=1";
        $params = [];
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $sql .= " AND status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $sql .= " AND (courier_name LIKE ? OR courier_code LIKE ? OR contact_person LIKE ? OR contact_phone LIKE ? OR contact_email LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
            $params[] = $term;
        }
        $sql .= " ORDER BY courier_name ASC";
        $stmt = $this->pdo->prepare($sql);
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);
        return array_map(function ($r) {
            $r['name'] = $r['courier_name'];
            $r['code'] = $r['courier_code'];
            $r['contact_number'] = !empty($r['contact_phone']) ? $r['contact_phone'] : ($r['helpline_number'] ?? '');
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            return $r;
        }, $rows);
    }

    public function getCourierById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("SELECT * FROM couriers WHERE id = ?");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['courier_name'];
        $row['code'] = $row['courier_code'];
        $row['contact_number'] = !empty($row['contact_phone']) ? $row['contact_phone'] : ($row['helpline_number'] ?? '');
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    private function validateCourierFields(string $name, string $code, ?string $phone, ?string $email, ?string $url, ?int $excludeId = null): void
    {
        if ($name === '' || $code === '') {
            throw new InvalidArgumentException("Courier Name and Code are required.");
        }

        if ($excludeId !== null) {
            $this->assertUnique(
                "SELECT COUNT(*) FROM couriers WHERE (LOWER(courier_name) = ? OR UPPER(courier_code) = ?) AND id != ?",
                [strtolower($name), $code, $excludeId],
                "Another courier with this name or code already exists."
            );
        } else {
            $this->assertUnique(
                "SELECT COUNT(*) FROM couriers WHERE LOWER(courier_name) = ? OR UPPER(courier_code) = ?",
                [strtolower($name), $code],
                "Courier name or code already exists."
            );
        }

        if ($phone !== null && $phone !== '') {
            $cleanPhone = preg_replace('/[\s\-\(\)\.]/', '', $phone);
            $digitsOnly = ltrim($cleanPhone, '+');
            if (
                strlen($digitsOnly) < 8 ||
                strlen($digitsOnly) > 15 ||
                !preg_match('/^\+?[0-9]{8,15}$/', $cleanPhone) ||
                preg_match('/^(\d)\1+$/', $digitsOnly)
            ) {
                throw new InvalidArgumentException("Invalid courier helpline/contact number '{$phone}'. Must be 8 to 15 digits.");
            }
        }

        if ($email !== null && $email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException("Invalid courier contact email '{$email}'.");
        }

        if ($url !== null && $url !== '' && !preg_match('#^https?://#i', $url)) {
            throw new InvalidArgumentException("Tracking URL template must start with http:// or https://");
        }
    }

    public function createCourier(array $data, array $actor): array
    {
        $name = trim((string)($data['courier_name'] ?? $data['name'] ?? ''));
        $code = strtoupper(trim((string)($data['courier_code'] ?? $data['code'] ?? '')));
        if ($code === '' && $name !== '') {
            $code = strtoupper(substr((string)preg_replace('/[^A-Za-z0-9]/', '', $name), 0, 12));
        }
        $url = $this->resolveField($data, ['tracking_url_template'], null, true);
        $contactPerson = $this->resolveField($data, ['contact_person'], null, true);
        $phone = $this->resolveField($data, ['contact_phone', 'contact_number', 'helpline_number'], null, true);
        $email = $this->resolveField($data, ['contact_email'], null, true);
        $status = $this->normalizeStatus($data, 'active');

        $this->validateCourierFields($name, $code, $phone, $email, $url);

        $stmt = $this->pdo->prepare("
            INSERT INTO couriers (courier_name, courier_code, tracking_url_template, contact_person, contact_phone, contact_email, status)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$name, $code, $url, $contactPerson, $phone, $email, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_COURIER', 'Courier', (string)$id, null, ['name' => $name]);
        return $this->getCourierById($id);
    }

    public function updateCourier(int $id, array $data, array $actor): array
    {
        $existing = $this->getCourierById($id);
        if (!$existing) throw new InvalidArgumentException("Courier not found");

        $name = (string)$this->resolveField($data, ['courier_name', 'name'], $existing['courier_name']);
        $code = strtoupper((string)$this->resolveField($data, ['courier_code', 'code'], $existing['courier_code']));
        $url = $this->resolveField($data, ['tracking_url_template'], $existing['tracking_url_template'], true);
        $contactPerson = $this->resolveField($data, ['contact_person'], $existing['contact_person'], true);
        $phone = $this->resolveField($data, ['contact_phone', 'contact_number', 'helpline_number'], $existing['contact_phone'], true);
        $email = $this->resolveField($data, ['contact_email'], $existing['contact_email'], true);
        $status = $this->normalizeStatus($data, $existing['status']);

        $this->validateCourierFields($name, $code, $phone, $email, $url, $id);

        $stmt = $this->pdo->prepare("
            UPDATE couriers SET courier_name = ?, courier_code = ?, tracking_url_template = ?, contact_person = ?, contact_phone = ?, contact_email = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$name, $code, $url, $contactPerson, $phone, $email, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_COURIER', 'Courier', (string)$id, $existing, ['name' => $name]);
        return $this->getCourierById($id);
    }

    public function deleteCourier(int $id, array $actor): bool
    {
        $existing = $this->getCourierById($id);
        if (!$existing) throw new InvalidArgumentException("Courier not found");

        $stmt = $this->pdo->prepare("DELETE FROM couriers WHERE id = ?");
        $stmt->execute([$id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_COURIER', 'Courier', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // SHARED GEO & PAGINATION HELPERS
    // -------------------------------------------------------------------------

    /**
     * Validates optional lat/lon and computes whether coordinates lie within verified India bounds [6..38, 68..98].
     *
     * @return array{0: ?float, 1: ?float, 2: int}
     */
    private function validateCoordinates(mixed $rawLat, mixed $rawLon): array
    {
        $latStr = trim((string)($rawLat ?? ''));
        $lonStr = trim((string)($rawLon ?? ''));
        if ($latStr === '' && $lonStr === '') {
            return [null, null, 0];
        }
        if ($latStr === '' || $lonStr === '' || !is_numeric($latStr) || !is_numeric($lonStr)) {
            throw new InvalidArgumentException("Both Latitude and Longitude must be valid numeric coordinates when provided.");
        }
        $lat = round((float)$latStr, 7);
        $lon = round((float)$lonStr, 7);
        if ($lat < -90.0 || $lat > 90.0 || $lon < -180.0 || $lon > 180.0) {
            throw new InvalidArgumentException("Coordinates out of global range (lat -90..90, lon -180..180).");
        }
        $verified = ($lat >= 6.0 && $lat <= 38.0 && $lon >= 68.0 && $lon <= 98.0) ? 1 : 0;
        return [$lat, $lon, $verified];
    }

    private function executePaginatedQuery(string $countSql, string $dataSql, array $params, array $filters): array
    {
        $page = max(1, (int)($filters['page'] ?? 1));
        $limit = max(1, min(100, (int)($filters['limit'] ?? 25)));
        $offset = ($page - 1) * $limit;

        $cntStmt = $this->pdo->prepare($countSql);
        $cntStmt->execute($params);
        $total = (int)$cntStmt->fetchColumn();

        $stmt = $this->pdo->prepare("{$dataSql} LIMIT {$limit} OFFSET {$offset}");
        $stmt->execute($params);
        $items = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return [
            'items' => $items,
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'total_pages' => max(1, (int)ceil($total / $limit)),
        ];
    }

    // -------------------------------------------------------------------------
    // 6. POSTAL DIVISIONS MASTER (Circle -> Region -> Division)
    // -------------------------------------------------------------------------

    public function getDivisions(array $filters = []): array
    {
        $where = " FROM postal_divisions d LEFT JOIN states s ON d.state_id = s.id LEFT JOIN zones z ON d.zone_id = z.id WHERE 1=1";
        $params = [];

        if (!empty($filters['state_id']) && $filters['state_id'] !== 'ALL') {
            $where .= " AND d.state_id = ?";
            $params[] = (int)$filters['state_id'];
        }
        if (!empty($filters['zone_id']) && $filters['zone_id'] !== 'ALL') {
            $where .= " AND d.zone_id = ?";
            $params[] = (int)$filters['zone_id'];
        }
        if (!empty($filters['circle_name']) && $filters['circle_name'] !== 'ALL') {
            $where .= " AND d.circle_name = ?";
            $params[] = $filters['circle_name'];
        }
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $where .= " AND d.status = ?";
            $params[] = $filters['status'];
        }
        if (isset($filters['is_aps_defense']) && $filters['is_aps_defense'] !== '' && $filters['is_aps_defense'] !== 'ALL') {
            $where .= " AND d.is_aps_defense = ?";
            $params[] = (int)$filters['is_aps_defense'];
        }
        if (!empty($filters['search'])) {
            $where .= " AND (d.division_name LIKE ? OR d.region_name LIKE ? OR d.circle_name LIKE ? OR s.state_name LIKE ?)";
            $term = '%' . $filters['search'] . '%';
            array_push($params, $term, $term, $term, $term);
        }

        $select = "SELECT d.*, s.state_name, z.zone_name, z.zone_code, (SELECT COUNT(*) FROM pincode_masters pm WHERE pm.division_id = d.id) AS pincode_count";
        $mapRow = function ($r) {
            $r['name'] = $r['division_name'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            $r['pincode_count'] = (int)($r['pincode_count'] ?? 0);
            return $r;
        };

        if (!empty($filters['all'])) {
            $stmt = $this->pdo->prepare("{$select}{$where} ORDER BY d.circle_name ASC, d.division_name ASC");
            $stmt->execute($params);
            return array_map($mapRow, $stmt->fetchAll(PDO::FETCH_ASSOC));
        }

        $res = $this->executePaginatedQuery(
            "SELECT COUNT(*){$where}",
            "{$select}{$where} ORDER BY d.circle_name ASC, d.division_name ASC",
            $params,
            $filters
        );
        $res['items'] = array_map($mapRow, $res['items']);
        $res['circles'] = $this->pdo->query("SELECT DISTINCT circle_name FROM postal_divisions ORDER BY circle_name ASC")->fetchAll(PDO::FETCH_COLUMN);
        return $res;
    }

    public function getDivisionById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT d.*, s.state_name, z.zone_name, z.zone_code
            FROM postal_divisions d
            LEFT JOIN states s ON d.state_id = s.id
            LEFT JOIN zones z ON d.zone_id = z.id
            WHERE d.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['division_name'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createDivision(array $data, array $actor): array
    {
        $circle = trim((string)($data['circle_name'] ?? ''));
        $region = $this->resolveField($data, ['region_name'], null, true);
        $division = trim((string)($data['division_name'] ?? $data['name'] ?? ''));
        $countryId = !empty($data['country_id']) ? (int)$data['country_id'] : 1;
        $stateId = !empty($data['state_id']) ? (int)$data['state_id'] : null;
        $zoneId = !empty($data['zone_id']) ? (int)$data['zone_id'] : null;
        $isAps = !empty($data['is_aps_defense']) ? 1 : 0;
        $status = $this->normalizeStatus($data, 'active');

        if ($circle === '' || $division === '') {
            throw new InvalidArgumentException("Circle Name and Division Name are required.");
        }
        $this->ensureRecordExists('countries', $countryId, 'Country');
        if ($stateId !== null) $this->ensureRecordExists('states', $stateId, 'State');
        if ($zoneId !== null) $this->ensureRecordExists('zones', $zoneId, 'Zone');

        $this->assertUnique(
            "SELECT COUNT(*) FROM postal_divisions WHERE LOWER(circle_name) = ? AND LOWER(division_name) = ?",
            [strtolower($circle), strtolower($division)],
            "Division '{$division}' already exists in '{$circle}'."
        );

        $stmt = $this->pdo->prepare("
            INSERT INTO postal_divisions (country_id, state_id, zone_id, circle_name, region_name, division_name, is_aps_defense, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$countryId, $stateId, $zoneId, $circle, $region, $division, $isAps, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_DIVISION', 'PostalDivision', (string)$id, null, ['name' => $division]);
        return $this->getDivisionById($id);
    }

    public function updateDivision(int $id, array $data, array $actor): array
    {
        $existing = $this->getDivisionById($id);
        if (!$existing) throw new InvalidArgumentException("Postal division not found");

        $circle = (string)$this->resolveField($data, ['circle_name'], $existing['circle_name']);
        $region = $this->resolveField($data, ['region_name'], $existing['region_name'], true);
        $division = (string)$this->resolveField($data, ['division_name', 'name'], $existing['division_name']);
        $stateId = array_key_exists('state_id', $data) ? (!empty($data['state_id']) ? (int)$data['state_id'] : null) : ($existing['state_id'] !== null ? (int)$existing['state_id'] : null);
        $zoneId = array_key_exists('zone_id', $data) ? (!empty($data['zone_id']) ? (int)$data['zone_id'] : null) : ($existing['zone_id'] !== null ? (int)$existing['zone_id'] : null);
        $isAps = array_key_exists('is_aps_defense', $data) ? (!empty($data['is_aps_defense']) ? 1 : 0) : (int)$existing['is_aps_defense'];
        $status = $this->normalizeStatus($data, $existing['status']);

        if ($circle === '' || $division === '') {
            throw new InvalidArgumentException("Circle Name and Division Name are required.");
        }
        if ($stateId !== null) $this->ensureRecordExists('states', $stateId, 'State');
        if ($zoneId !== null) $this->ensureRecordExists('zones', $zoneId, 'Zone');

        $this->assertUnique(
            "SELECT COUNT(*) FROM postal_divisions WHERE LOWER(circle_name) = ? AND LOWER(division_name) = ? AND id != ?",
            [strtolower($circle), strtolower($division), $id],
            "Another division named '{$division}' already exists in '{$circle}'."
        );

        $stmt = $this->pdo->prepare("
            UPDATE postal_divisions SET state_id = ?, zone_id = ?, circle_name = ?, region_name = ?, division_name = ?, is_aps_defense = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$stateId, $zoneId, $circle, $region, $division, $isAps, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_DIVISION', 'PostalDivision', (string)$id, $existing, ['name' => $division]);
        return $this->getDivisionById($id);
    }

    public function deleteDivision(int $id, array $actor): bool
    {
        $existing = $this->getDivisionById($id);
        if (!$existing) throw new InvalidArgumentException("Postal division not found");

        $chk = $this->pdo->prepare("SELECT COUNT(*) FROM pincode_masters WHERE division_id = ?");
        $chk->execute([$id]);
        $cnt = (int)$chk->fetchColumn();
        if ($cnt > 0) {
            throw new InvalidArgumentException("Cannot delete division: {$cnt} pincode records reference this division.");
        }

        $this->pdo->prepare("DELETE FROM postal_divisions WHERE id = ?")->execute([$id]);
        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_DIVISION', 'PostalDivision', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 7. PINCODES MASTER & FAST PIN LOOKUP (19,586+ PINs)
    // -------------------------------------------------------------------------

    public function lookupPincode(string $pincode): ?array
    {
        $pin = trim($pincode);
        if ($pin === '') return null;

        $stmt = $this->pdo->prepare("
            SELECT pm.*, c.country_name, c.country_code, s.state_code,
                   COALESCE(s.state_name, pm.state_name) AS resolved_state_name,
                   COALESCE(ct.city_name, pm.district_name) AS resolved_city_name,
                   z.zone_name, z.zone_code
            FROM pincode_masters pm
            LEFT JOIN countries c ON pm.country_id = c.id
            LEFT JOIN states s ON pm.state_id = s.id
            LEFT JOIN cities ct ON pm.city_id = ct.id
            LEFT JOIN zones z ON pm.zone_id = z.id
            WHERE pm.pincode = ?
            LIMIT 1
        ");
        $stmt->execute([$pin]);
        $pinRow = $stmt->fetch(PDO::FETCH_ASSOC);

        $offStmt = $this->pdo->prepare("
            SELECT id, pincode, office_name, office_type, delivery_status, division_name, region_name, circle_name, district_name, state_name, latitude, longitude, is_geo_verified, is_aps_defense, status
            FROM post_offices
            WHERE pincode = ?
            ORDER BY CASE office_type WHEN 'HO' THEN 1 WHEN 'PO' THEN 2 ELSE 3 END, office_name ASC
        ");
        $offStmt->execute([$pin]);
        $offices = $offStmt->fetchAll(PDO::FETCH_ASSOC);

        if (!$pinRow && empty($offices)) {
            return null;
        }
        if ($pinRow) {
            $pinRow['name'] = $pinRow['pincode'];
            $pinRow['is_active'] = $pinRow['status'] === 'active' ? 1 : 0;
        }
        return [
            'pincode_master' => $pinRow ?: null,
            'post_offices' => $offices,
        ];
    }

    public function getPincodes(array $filters = []): array
    {
        $where = " FROM pincode_masters pm
                   LEFT JOIN states s ON pm.state_id = s.id
                   LEFT JOIN cities ct ON pm.city_id = ct.id
                   LEFT JOIN zones z ON pm.zone_id = z.id
                   WHERE 1=1";
        $params = [];

        if (!empty($filters['state_id']) && $filters['state_id'] !== 'ALL') {
            $where .= " AND pm.state_id = ?";
            $params[] = (int)$filters['state_id'];
        }
        if (!empty($filters['city_id']) && $filters['city_id'] !== 'ALL') {
            $where .= " AND pm.city_id = ?";
            $params[] = (int)$filters['city_id'];
        }
        if (!empty($filters['zone_id']) && $filters['zone_id'] !== 'ALL') {
            $where .= " AND pm.zone_id = ?";
            $params[] = (int)$filters['zone_id'];
        }
        if (!empty($filters['division_id']) && $filters['division_id'] !== 'ALL') {
            $where .= " AND pm.division_id = ?";
            $params[] = (int)$filters['division_id'];
        }
        if (isset($filters['delivery_available']) && $filters['delivery_available'] !== '' && $filters['delivery_available'] !== 'ALL') {
            $where .= " AND pm.delivery_available = ?";
            $params[] = (int)$filters['delivery_available'];
        }
        if (isset($filters['is_geo_verified']) && $filters['is_geo_verified'] !== '' && $filters['is_geo_verified'] !== 'ALL') {
            $where .= " AND pm.is_geo_verified = ?";
            $params[] = (int)$filters['is_geo_verified'];
        }
        if (isset($filters['is_aps_defense']) && $filters['is_aps_defense'] !== '' && $filters['is_aps_defense'] !== 'ALL') {
            $where .= " AND pm.is_aps_defense = ?";
            $params[] = (int)$filters['is_aps_defense'];
        }
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $where .= " AND pm.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $q = trim($filters['search']);
            if (ctype_digit($q)) {
                $where .= " AND pm.pincode LIKE ?";
                $params[] = $q . '%';
            } else {
                $where .= " AND (pm.pincode LIKE ? OR pm.primary_office LIKE ? OR pm.district_name LIKE ? OR pm.state_name LIKE ? OR pm.division_name LIKE ? OR pm.region_name LIKE ?)";
                $term = '%' . $q . '%';
                array_push($params, $term, $term, $term, $term, $term, $term);
            }
        }

        $select = "SELECT pm.*, COALESCE(s.state_name, pm.state_name) AS state_name_display, COALESCE(ct.city_name, pm.district_name) AS city_name_display, z.zone_name";
        $res = $this->executePaginatedQuery(
            "SELECT COUNT(*){$where}",
            "{$select}{$where} ORDER BY pm.pincode ASC",
            $params,
            $filters
        );
        $res['items'] = array_map(function ($r) {
            $r['name'] = $r['pincode'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            $r['delivery_available'] = (int)$r['delivery_available'];
            $r['office_count'] = (int)$r['office_count'];
            $r['is_geo_verified'] = (int)$r['is_geo_verified'];
            $r['is_aps_defense'] = (int)$r['is_aps_defense'];
            return $r;
        }, $res['items']);

        $statsRow = $this->pdo->query("
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_count,
                   SUM(CASE WHEN status != 'active' THEN 1 ELSE 0 END) AS inactive_count,
                   SUM(CASE WHEN delivery_available = 1 THEN 1 ELSE 0 END) AS delivery_count,
                   SUM(CASE WHEN is_geo_verified = 1 THEN 1 ELSE 0 END) AS geo_verified_count
            FROM pincode_masters
        ")->fetch(PDO::FETCH_ASSOC) ?: [];

        $res['stats'] = [
            'total' => (int)($statsRow['total'] ?? 0),
            'active' => (int)($statsRow['active_count'] ?? 0),
            'inactive' => (int)($statsRow['inactive_count'] ?? 0),
            'delivery_available' => (int)($statsRow['delivery_count'] ?? 0),
            'geo_verified' => (int)($statsRow['geo_verified_count'] ?? 0),
        ];
        return $res;
    }

    public function getPincodeById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT pm.*, COALESCE(s.state_name, pm.state_name) AS state_name_display, COALESCE(ct.city_name, pm.district_name) AS city_name_display, z.zone_name
            FROM pincode_masters pm
            LEFT JOIN states s ON pm.state_id = s.id
            LEFT JOIN cities ct ON pm.city_id = ct.id
            LEFT JOIN zones z ON pm.zone_id = z.id
            WHERE pm.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['pincode'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createPincode(array $data, array $actor): array
    {
        $pincode = trim((string)($data['pincode'] ?? $data['name'] ?? ''));
        if ($pincode === '' || !preg_match('/^[0-9]{4,10}$/', $pincode)) {
            throw new InvalidArgumentException("Valid numeric PIN code (4-10 digits) is required.");
        }
        $this->assertUnique("SELECT COUNT(*) FROM pincode_masters WHERE pincode = ?", [$pincode], "PIN code '{$pincode}' already exists.");

        $countryId = !empty($data['country_id']) ? (int)$data['country_id'] : 1;
        $stateId = !empty($data['state_id']) ? (int)$data['state_id'] : null;
        $cityId = !empty($data['city_id']) ? (int)$data['city_id'] : null;
        $zoneId = !empty($data['zone_id']) ? (int)$data['zone_id'] : null;
        $divId = !empty($data['division_id']) ? (int)$data['division_id'] : null;

        if ($stateId !== null) {
            $st = $this->getStateById($stateId);
            if (!$st) throw new InvalidArgumentException("Selected State does not exist.");
            $stateName = $st['state_name'];
            if ($zoneId === null && !empty($st['zone_id'])) {
                $zoneId = (int)$st['zone_id'];
            }
        } else {
            $stateName = $this->resolveField($data, ['state_name'], null, true);
        }

        if ($cityId !== null) {
            $ct = $this->getCityById($cityId);
            if (!$ct) throw new InvalidArgumentException("Selected City/District does not exist.");
            $districtName = $ct['city_name'];
        } else {
            $districtName = $this->resolveField($data, ['district_name'], null, true);
        }

        $circle = trim((string)($data['circle_name'] ?? ($stateName ? "{$stateName} Circle" : 'General Circle')));
        $region = $this->resolveField($data, ['region_name'], null, true);
        $division = $this->resolveField($data, ['division_name'], null, true);
        $primaryOffice = $this->resolveField($data, ['primary_office'], null, true);
        $primaryType = strtoupper(trim((string)($data['primary_office_type'] ?? 'PO')));
        $deliveryAvail = array_key_exists('delivery_available', $data) ? (!empty($data['delivery_available']) ? 1 : 0) : 1;
        [$lat, $lon, $isGeoVerified] = $this->validateCoordinates($data['latitude'] ?? null, $data['longitude'] ?? null);
        $isAps = !empty($data['is_aps_defense']) ? 1 : 0;
        $status = $this->normalizeStatus($data, 'active');

        $stmt = $this->pdo->prepare("
            INSERT INTO pincode_masters (pincode, country_id, state_id, city_id, zone_id, division_id, circle_name, region_name, division_name, district_name, state_name, primary_office, primary_office_type, delivery_available, office_count, latitude, longitude, is_geo_verified, is_aps_defense, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([$pincode, $countryId, $stateId, $cityId, $zoneId, $divId, $circle, $region, $division, $districtName, $stateName, $primaryOffice, $primaryType, $deliveryAvail, $lat, $lon, $isGeoVerified, $isAps, $status]);
        $id = (int)$this->pdo->lastInsertId();

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_PINCODE', 'Pincode', (string)$id, null, ['pincode' => $pincode]);
        return $this->getPincodeById($id);
    }

    public function updatePincode(int $id, array $data, array $actor): array
    {
        $existing = $this->getPincodeById($id);
        if (!$existing) throw new InvalidArgumentException("Pincode record not found");

        $pincode = (string)$this->resolveField($data, ['pincode', 'name'], $existing['pincode']);
        if (!preg_match('/^[0-9]{4,10}$/', $pincode)) {
            throw new InvalidArgumentException("Valid numeric PIN code (4-10 digits) is required.");
        }
        $this->assertUnique("SELECT COUNT(*) FROM pincode_masters WHERE pincode = ? AND id != ?", [$pincode, $id], "Another record already uses PIN code '{$pincode}'.");

        $stateId = array_key_exists('state_id', $data) ? (!empty($data['state_id']) ? (int)$data['state_id'] : null) : ($existing['state_id'] !== null ? (int)$existing['state_id'] : null);
        $cityId = array_key_exists('city_id', $data) ? (!empty($data['city_id']) ? (int)$data['city_id'] : null) : ($existing['city_id'] !== null ? (int)$existing['city_id'] : null);
        $zoneId = array_key_exists('zone_id', $data) ? (!empty($data['zone_id']) ? (int)$data['zone_id'] : null) : ($existing['zone_id'] !== null ? (int)$existing['zone_id'] : null);

        $stateName = $stateId !== null ? ($this->getStateById($stateId)['state_name'] ?? $existing['state_name']) : $this->resolveField($data, ['state_name'], $existing['state_name'], true);
        $districtName = $cityId !== null ? ($this->getCityById($cityId)['city_name'] ?? $existing['district_name']) : $this->resolveField($data, ['district_name'], $existing['district_name'], true);

        $circle = (string)$this->resolveField($data, ['circle_name'], $existing['circle_name']);
        $region = $this->resolveField($data, ['region_name'], $existing['region_name'], true);
        $division = $this->resolveField($data, ['division_name'], $existing['division_name'], true);
        $primaryOffice = $this->resolveField($data, ['primary_office'], $existing['primary_office'], true);
        $primaryType = strtoupper((string)$this->resolveField($data, ['primary_office_type'], $existing['primary_office_type'] ?? 'PO'));
        $deliveryAvail = array_key_exists('delivery_available', $data) ? (!empty($data['delivery_available']) ? 1 : 0) : (int)$existing['delivery_available'];

        $latInput = array_key_exists('latitude', $data) ? $data['latitude'] : $existing['latitude'];
        $lonInput = array_key_exists('longitude', $data) ? $data['longitude'] : $existing['longitude'];
        [$lat, $lon, $isGeoVerified] = $this->validateCoordinates($latInput, $lonInput);
        $isAps = array_key_exists('is_aps_defense', $data) ? (!empty($data['is_aps_defense']) ? 1 : 0) : (int)$existing['is_aps_defense'];
        $status = $this->normalizeStatus($data, $existing['status']);

        $stmt = $this->pdo->prepare("
            UPDATE pincode_masters
            SET pincode = ?, state_id = ?, city_id = ?, zone_id = ?, circle_name = ?, region_name = ?, division_name = ?, district_name = ?, state_name = ?, primary_office = ?, primary_office_type = ?, delivery_available = ?, latitude = ?, longitude = ?, is_geo_verified = ?, is_aps_defense = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([$pincode, $stateId, $cityId, $zoneId, $circle, $region, $division, $districtName, $stateName, $primaryOffice, $primaryType, $deliveryAvail, $lat, $lon, $isGeoVerified, $isAps, $status, $id]);

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_PINCODE', 'Pincode', (string)$id, $existing, ['pincode' => $pincode]);
        return $this->getPincodeById($id);
    }

    public function deletePincode(int $id, array $actor): bool
    {
        $existing = $this->getPincodeById($id);
        if (!$existing) throw new InvalidArgumentException("Pincode record not found");

        $chk = $this->pdo->prepare("SELECT COUNT(*) FROM post_offices WHERE pincode_id = ? OR pincode = ?");
        $chk->execute([$id, $existing['pincode']]);
        $cnt = (int)$chk->fetchColumn();
        if ($cnt > 0) {
            throw new InvalidArgumentException("Cannot delete PIN code {$existing['pincode']}: {$cnt} post offices are linked to it.");
        }

        $this->pdo->prepare("DELETE FROM pincode_masters WHERE id = ?")->execute([$id]);
        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_PINCODE', 'Pincode', (string)$id, $existing, null);
        return true;
    }

    // -------------------------------------------------------------------------
    // 8. POST OFFICES / LOCALITIES MASTER (165,627+ Records)
    // -------------------------------------------------------------------------

    public function getPostOffices(array $filters = []): array
    {
        $where = " FROM post_offices po
                   LEFT JOIN states s ON po.state_id = s.id
                   LEFT JOIN cities ct ON po.city_id = ct.id
                   LEFT JOIN zones z ON po.zone_id = z.id
                   WHERE 1=1";
        $params = [];

        if (!empty($filters['pincode'])) {
            $where .= " AND po.pincode = ?";
            $params[] = trim($filters['pincode']);
        }
        if (!empty($filters['state_id']) && $filters['state_id'] !== 'ALL') {
            $where .= " AND po.state_id = ?";
            $params[] = (int)$filters['state_id'];
        }
        if (!empty($filters['city_id']) && $filters['city_id'] !== 'ALL') {
            $where .= " AND po.city_id = ?";
            $params[] = (int)$filters['city_id'];
        }
        if (!empty($filters['division_id']) && $filters['division_id'] !== 'ALL') {
            $where .= " AND po.division_id = ?";
            $params[] = (int)$filters['division_id'];
        }
        if (!empty($filters['office_type']) && $filters['office_type'] !== 'ALL') {
            $where .= " AND po.office_type = ?";
            $params[] = strtoupper($filters['office_type']);
        }
        if (!empty($filters['delivery_status']) && $filters['delivery_status'] !== 'ALL') {
            $where .= " AND po.delivery_status = ?";
            $params[] = $filters['delivery_status'];
        }
        if (isset($filters['is_geo_verified']) && $filters['is_geo_verified'] !== '' && $filters['is_geo_verified'] !== 'ALL') {
            $where .= " AND po.is_geo_verified = ?";
            $params[] = (int)$filters['is_geo_verified'];
        }
        if (!empty($filters['status']) && $filters['status'] !== 'ALL') {
            $where .= " AND po.status = ?";
            $params[] = $filters['status'];
        }
        if (!empty($filters['search'])) {
            $q = trim($filters['search']);
            if (ctype_digit($q)) {
                $where .= " AND po.pincode LIKE ?";
                $params[] = $q . '%';
            } else {
                $where .= " AND (po.office_name LIKE ? OR po.pincode LIKE ? OR po.district_name LIKE ? OR po.division_name LIKE ?)";
                $term = '%' . $q . '%';
                array_push($params, $term, $term, $term, $term);
            }
        }

        $select = "SELECT po.*, COALESCE(s.state_name, po.state_name) AS state_name_display, COALESCE(ct.city_name, po.district_name) AS city_name_display, z.zone_name";
        $res = $this->executePaginatedQuery(
            "SELECT COUNT(*){$where}",
            "{$select}{$where} ORDER BY po.pincode ASC, po.office_name ASC",
            $params,
            $filters
        );
        $res['items'] = array_map(function ($r) {
            $r['name'] = $r['office_name'];
            $r['is_active'] = $r['status'] === 'active' ? 1 : 0;
            $r['is_geo_verified'] = (int)$r['is_geo_verified'];
            $r['is_aps_defense'] = (int)$r['is_aps_defense'];
            return $r;
        }, $res['items']);
        return $res;
    }

    public function getPostOfficeById(int $id): ?array
    {
        $stmt = $this->pdo->prepare("
            SELECT po.*, COALESCE(s.state_name, po.state_name) AS state_name_display, COALESCE(ct.city_name, po.district_name) AS city_name_display, z.zone_name
            FROM post_offices po
            LEFT JOIN states s ON po.state_id = s.id
            LEFT JOIN cities ct ON po.city_id = ct.id
            LEFT JOIN zones z ON po.zone_id = z.id
            WHERE po.id = ?
        ");
        $stmt->execute([$id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) return null;
        $row['name'] = $row['office_name'];
        $row['is_active'] = $row['status'] === 'active' ? 1 : 0;
        return $row;
    }

    public function createPostOffice(array $data, array $actor): array
    {
        $officeName = trim((string)($data['office_name'] ?? $data['name'] ?? ''));
        $pincode = trim((string)($data['pincode'] ?? ''));
        if ($officeName === '' || !preg_match('/^[0-9]{4,10}$/', $pincode)) {
            throw new InvalidArgumentException("Office Name and valid numeric PIN code are required.");
        }

        $officeType = strtoupper(trim((string)($data['office_type'] ?? 'PO')));
        if (!in_array($officeType, ['HO', 'PO', 'BO'], true)) {
            $officeType = 'PO';
        }
        $deliveryStatus = ($data['delivery_status'] ?? 'Delivery') === 'Non Delivery' ? 'Non Delivery' : 'Delivery';

        $pinStmt = $this->pdo->prepare("SELECT * FROM pincode_masters WHERE pincode = ? LIMIT 1");
        $pinStmt->execute([$pincode]);
        $pinRow = $pinStmt->fetch(PDO::FETCH_ASSOC);

        $stateId = !empty($data['state_id']) ? (int)$data['state_id'] : ($pinRow ? (int)$pinRow['state_id'] : null);
        $cityId = !empty($data['city_id']) ? (int)$data['city_id'] : ($pinRow ? (int)$pinRow['city_id'] : null);
        $zoneId = !empty($data['zone_id']) ? (int)$data['zone_id'] : ($pinRow ? (int)$pinRow['zone_id'] : null);
        $divId = !empty($data['division_id']) ? (int)$data['division_id'] : ($pinRow ? (int)$pinRow['division_id'] : null);

        $stateName = $stateId ? ($this->getStateById($stateId)['state_name'] ?? null) : $this->resolveField($data, ['state_name'], $pinRow['state_name'] ?? null, true);
        $districtName = $cityId ? ($this->getCityById($cityId)['city_name'] ?? null) : $this->resolveField($data, ['district_name'], $pinRow['district_name'] ?? null, true);
        $division = trim((string)($data['division_name'] ?? $pinRow['division_name'] ?? 'General Division'));
        $region = $this->resolveField($data, ['region_name'], $pinRow['region_name'] ?? null, true);
        $circle = trim((string)($data['circle_name'] ?? $pinRow['circle_name'] ?? ($stateName ? "{$stateName} Circle" : 'General Circle')));

        [$lat, $lon, $isGeoVerified] = $this->validateCoordinates($data['latitude'] ?? null, $data['longitude'] ?? null);
        $isAps = !empty($data['is_aps_defense']) ? 1 : 0;
        $status = $this->normalizeStatus($data, 'active');

        $stmt = $this->pdo->prepare("
            INSERT INTO post_offices (pincode_id, pincode, office_name, office_type, delivery_status, division_id, division_name, region_name, circle_name, district_name, state_name, state_id, city_id, zone_id, latitude, longitude, raw_latitude, raw_longitude, is_geo_verified, is_aps_defense, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            $pinRow ? (int)$pinRow['id'] : null,
            $pincode,
            $officeName,
            $officeType,
            $deliveryStatus,
            $divId,
            $division,
            $region,
            $circle,
            $districtName,
            $stateName,
            $stateId,
            $cityId,
            $zoneId,
            $lat,
            $lon,
            $lat !== null ? (string)$lat : null,
            $lon !== null ? (string)$lon : null,
            $isGeoVerified,
            $isAps,
            $status,
        ]);
        $id = (int)$this->pdo->lastInsertId();

        if ($pinRow) {
            $this->syncPincodeOfficeCount((int)$pinRow['id'], $pincode);
        }

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'CREATE_POST_OFFICE', 'PostOffice', (string)$id, null, ['name' => $officeName, 'pincode' => $pincode]);
        return $this->getPostOfficeById($id);
    }

    public function updatePostOffice(int $id, array $data, array $actor): array
    {
        $existing = $this->getPostOfficeById($id);
        if (!$existing) throw new InvalidArgumentException("Post office record not found");

        $officeName = (string)$this->resolveField($data, ['office_name', 'name'], $existing['office_name']);
        $pincode = (string)$this->resolveField($data, ['pincode'], $existing['pincode']);
        if ($officeName === '' || !preg_match('/^[0-9]{4,10}$/', $pincode)) {
            throw new InvalidArgumentException("Office Name and valid numeric PIN code are required.");
        }

        $officeType = strtoupper((string)$this->resolveField($data, ['office_type'], $existing['office_type']));
        if (!in_array($officeType, ['HO', 'PO', 'BO'], true)) {
            $officeType = 'PO';
        }
        $deliveryStatus = ($data['delivery_status'] ?? $existing['delivery_status']) === 'Non Delivery' ? 'Non Delivery' : 'Delivery';

        $stateId = array_key_exists('state_id', $data) ? (!empty($data['state_id']) ? (int)$data['state_id'] : null) : ($existing['state_id'] !== null ? (int)$existing['state_id'] : null);
        $cityId = array_key_exists('city_id', $data) ? (!empty($data['city_id']) ? (int)$data['city_id'] : null) : ($existing['city_id'] !== null ? (int)$existing['city_id'] : null);
        $zoneId = array_key_exists('zone_id', $data) ? (!empty($data['zone_id']) ? (int)$data['zone_id'] : null) : ($existing['zone_id'] !== null ? (int)$existing['zone_id'] : null);
        $stateName = $stateId ? ($this->getStateById($stateId)['state_name'] ?? $existing['state_name']) : $this->resolveField($data, ['state_name'], $existing['state_name'], true);
        $districtName = $cityId ? ($this->getCityById($cityId)['city_name'] ?? $existing['district_name']) : $this->resolveField($data, ['district_name'], $existing['district_name'], true);
        $division = (string)$this->resolveField($data, ['division_name'], $existing['division_name']);
        $region = $this->resolveField($data, ['region_name'], $existing['region_name'], true);
        $circle = (string)$this->resolveField($data, ['circle_name'], $existing['circle_name']);

        $latInput = array_key_exists('latitude', $data) ? $data['latitude'] : $existing['latitude'];
        $lonInput = array_key_exists('longitude', $data) ? $data['longitude'] : $existing['longitude'];
        [$lat, $lon, $isGeoVerified] = $this->validateCoordinates($latInput, $lonInput);
        $isAps = array_key_exists('is_aps_defense', $data) ? (!empty($data['is_aps_defense']) ? 1 : 0) : (int)$existing['is_aps_defense'];
        $status = $this->normalizeStatus($data, $existing['status']);

        $pinStmt = $this->pdo->prepare("SELECT id FROM pincode_masters WHERE pincode = ? LIMIT 1");
        $pinStmt->execute([$pincode]);
        $pincodeId = $pinStmt->fetchColumn() ?: null;

        $stmt = $this->pdo->prepare("
            UPDATE post_offices
            SET pincode_id = ?, pincode = ?, office_name = ?, office_type = ?, delivery_status = ?, division_name = ?, region_name = ?, circle_name = ?, district_name = ?, state_name = ?, state_id = ?, city_id = ?, zone_id = ?, latitude = ?, longitude = ?, raw_latitude = ?, raw_longitude = ?, is_geo_verified = ?, is_aps_defense = ?, status = ?
            WHERE id = ?
        ");
        $stmt->execute([
            $pincodeId ? (int)$pincodeId : null,
            $pincode,
            $officeName,
            $officeType,
            $deliveryStatus,
            $division,
            $region,
            $circle,
            $districtName,
            $stateName,
            $stateId,
            $cityId,
            $zoneId,
            $lat,
            $lon,
            $lat !== null ? (string)$lat : $existing['raw_latitude'],
            $lon !== null ? (string)$lon : $existing['raw_longitude'],
            $isGeoVerified,
            $isAps,
            $status,
            $id,
        ]);

        if ($pincodeId) {
            $this->syncPincodeOfficeCount((int)$pincodeId, $pincode);
        }

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'UPDATE_POST_OFFICE', 'PostOffice', (string)$id, $existing, ['name' => $officeName]);
        return $this->getPostOfficeById($id);
    }

    public function deletePostOffice(int $id, array $actor): bool
    {
        $existing = $this->getPostOfficeById($id);
        if (!$existing) throw new InvalidArgumentException("Post office record not found");

        $this->pdo->prepare("DELETE FROM post_offices WHERE id = ?")->execute([$id]);
        if (!empty($existing['pincode_id'])) {
            $this->syncPincodeOfficeCount((int)$existing['pincode_id'], $existing['pincode']);
        }

        [$actorId, $actorName, $actorRole] = $this->actorMeta($actor);
        AuditLog::log($actorId, $actorName, $actorRole, 'DELETE_POST_OFFICE', 'PostOffice', (string)$id, $existing, null);
        return true;
    }

    private function syncPincodeOfficeCount(int $pincodeId, string $pincode): void
    {
        $stmt = $this->pdo->prepare("
            SELECT COUNT(*) AS cnt, MAX(CASE WHEN delivery_status = 'Delivery' THEN 1 ELSE 0 END) AS has_del
            FROM post_offices
            WHERE pincode = ? AND status = 'active'
        ");
        $stmt->execute([$pincode]);
        $agg = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($agg) {
            $this->pdo->prepare("UPDATE pincode_masters SET office_count = ?, delivery_available = ? WHERE id = ?")
                ->execute([(int)$agg['cnt'], (int)($agg['has_del'] ?? 0), $pincodeId]);
        }
    }
}
