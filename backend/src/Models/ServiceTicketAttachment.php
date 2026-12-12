<?php

namespace App\Models;

use PDO;

class ServiceTicketAttachment extends BaseModel
{
    protected static string $table = 'service_ticket_attachments';

    public static function add(
        int $ticketId,
        string $fileName,
        string $filePath,
        ?string $mimeType,
        ?int $fileSize,
        ?int $uploadedBy
    ): int {
        return self::insert([
            'ticket_id' => $ticketId,
            'file_name' => $fileName,
            'file_path' => $filePath,
            'mime_type' => $mimeType,
            'file_size' => $fileSize,
            'uploaded_by' => $uploadedBy,
        ]);
    }

    public static function getByTicketId(int $ticketId): array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT a.*, u.name AS uploaded_by_name
            FROM service_ticket_attachments a
            LEFT JOIN users u ON u.id = a.uploaded_by
            WHERE a.ticket_id = :ticket_id
            ORDER BY a.created_at DESC, a.id DESC"
        );
        $stmt->execute(['ticket_id' => $ticketId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    public static function findForTicket(int $ticketId, int $attachmentId): ?array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT * FROM service_ticket_attachments WHERE id = :id AND ticket_id = :ticket_id LIMIT 1"
        );
        $stmt->execute(['id' => $attachmentId, 'ticket_id' => $ticketId]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }
}
