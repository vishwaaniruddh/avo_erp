<?php

namespace App\Models;

use PDO;

class ServiceTicketHistory extends BaseModel
{
    protected static string $table = 'service_ticket_history';

    public static function add(
        int $ticketId,
        ?int $userId,
        string $action,
        ?string $oldValue = null,
        ?string $newValue = null,
        ?string $remarks = null
    ): int {
        return self::insert([
            'ticket_id' => $ticketId,
            'user_id' => $userId,
            'action' => $action,
            'old_value' => $oldValue,
            'new_value' => $newValue,
            'remarks' => $remarks,
        ]);
    }

    public static function getByTicketId(int $ticketId): array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT h.*, u.name AS actor_name, u.role_type AS actor_role_type
            FROM service_ticket_history h
            LEFT JOIN users u ON u.id = h.user_id
            WHERE h.ticket_id = :ticket_id
            ORDER BY h.created_at ASC, h.id ASC"
        );
        $stmt->execute(['ticket_id' => $ticketId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
}
