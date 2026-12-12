<?php

namespace App\Models;

use PDO;

class ServiceCategory extends BaseModel
{
    protected static string $table = 'service_categories';

    public static function listAll(bool $activeOnly = false): array
    {
        $sql = "SELECT sc.*, p.name AS parent_name
                FROM service_categories sc
                LEFT JOIN service_categories p ON p.id = sc.parent_id";
        if ($activeOnly) {
            $sql .= " WHERE sc.is_active = 1";
        }
        $sql .= " ORDER BY sc.name ASC, sc.id ASC";
        $stmt = self::getPdo()->query($sql);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
}
