<?php

namespace App\Services;

use App\Models\AuditLog;
use App\Models\ServiceCategory;
use App\Models\ServiceTicket;
use App\Models\ServiceTicketAttachment;
use App\Models\ServiceTicketHistory;
use InvalidArgumentException;
use PDO;
use PDOException;
use RuntimeException;
use Throwable;

class ServiceTicketService
{
    public const CHANNELS = ['WEB', 'IVR', 'WHATSAPP', 'EMAIL', 'IOT_SCADA'];
    public const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
    public const STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'REOPENED'];

    private const MAX_ATTACHMENT_BYTES = 5242880; // 5 MB

    /**
     * Create a service ticket from any supported intake channel (WEB, IVR, WHATSAPP, EMAIL, IOT_SCADA).
     */
    public function createTicket(array $data, ?array $actor = null): array
    {
        $channel = strtoupper(trim((string) ($data['source_channel'] ?? '')));
        $subject = trim((string) ($data['subject'] ?? ''));
        $description = trim((string) ($data['description'] ?? ''));

        if (!in_array($channel, self::CHANNELS, true)) {
            throw new InvalidArgumentException('Invalid source channel. Allowed: ' . implode(', ', self::CHANNELS));
        }
        if ($subject === '') {
            throw new InvalidArgumentException('Ticket subject is required.');
        }
        if ($description === '') {
            throw new InvalidArgumentException('Ticket description is required.');
        }

        $priority = strtoupper(trim((string) ($data['priority'] ?? 'NORMAL')));
        if (!in_array($priority, self::PRIORITIES, true)) {
            throw new InvalidArgumentException('Invalid ticket priority. Allowed: ' . implode(', ', self::PRIORITIES));
        }

        $categoryId = !empty($data['category_id']) ? (int) $data['category_id'] : null;
        if ($categoryId !== null) {
            if (!ServiceCategory::find($categoryId)) {
                throw new InvalidArgumentException("Invalid category_id: {$categoryId}");
            }
        }

        $sourceReference = $this->nullableString($data['source_reference'] ?? null);
        $pdo = ServiceTicket::getPdo();

        // Idempotency check on (source_channel, source_reference)
        if ($sourceReference !== null) {
            $existing = ServiceTicket::findBySourceReference($channel, $sourceReference);
            if ($existing) {
                return [
                    'duplicate' => true,
                    'ticket' => ServiceTicket::findWithDetails((int) $existing['id']) ?? $existing,
                ];
            }
        }

        // Unambiguous customer resolution without silently creating duplicate masters
        $customer = $this->findMatchingCustomer($data);
        $customerId = $customer !== null ? (int) $customer['id'] : null;
        $customerStatus = $customerId !== null ? 'RESOLVED' : 'UNRESOLVED';

        $customerName = $this->nullableString($data['customer_name'] ?? null) ?? ($customer['name'] ?? null);
        $customerPhone = $this->nullableString($data['customer_phone'] ?? null) ?? ($customer['phone'] ?? null);
        $customerEmail = $this->nullableString($data['customer_email'] ?? null) ?? ($customer['email'] ?? null);
        $customerCompany = $this->nullableString($data['customer_company'] ?? null) ?? ($customer['company'] ?? null);

        $ticketNumber = $this->generateTicketNumber();
        $userId = isset($actor['id']) ? (int) $actor['id'] : null;

        try {
            $pdo->beginTransaction();

            $ticketId = ServiceTicket::insert([
                'ticket_number' => $ticketNumber,
                'customer_id' => $customerId,
                'category_id' => $categoryId,
                'customer_status' => $customerStatus,
                'external_customer_ref' => $this->nullableString($data['external_customer_ref'] ?? null),
                'source_reference' => $sourceReference,
                'customer_name' => $customerName,
                'customer_phone' => $customerPhone,
                'customer_email' => $customerEmail,
                'customer_company' => $customerCompany,
                'source_channel' => $channel,
                'subject' => mb_substr($subject, 0, 255),
                'description' => $description,
                'priority' => $priority,
                'status' => 'NEW',
                'reported_at' => date('Y-m-d H:i:s'),
            ]);

            ServiceTicketHistory::add(
                $ticketId,
                $userId,
                'CREATED',
                null,
                'NEW',
                'Ticket created through ' . $channel . ' intake.'
            );

            $pdo->commit();
        } catch (PDOException $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            // Safely resolve concurrent duplicate (source_channel, source_reference) race
            if ($sourceReference !== null) {
                $existing = ServiceTicket::findBySourceReference($channel, $sourceReference);
                if ($existing) {
                    return [
                        'duplicate' => true,
                        'ticket' => ServiceTicket::findWithDetails((int) $existing['id']) ?? $existing,
                    ];
                }
            }
            throw $e;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $created = ServiceTicket::findWithDetails($ticketId);
        $this->logAudit($actor, 'CREATE_SERVICE_TICKET', (string) $ticketId, null, [
            'ticket_number' => $ticketNumber,
            'source_channel' => $channel,
            'customer_status' => $customerStatus,
            'priority' => $priority,
        ]);

        return [
            'duplicate' => false,
            'ticket' => $created,
        ];
    }

    public function listTickets(array $filters = [], int $page = 1, int $limit = 20): array
    {
        $pdo = ServiceTicket::getPdo();
        $page = max(1, $page);
        $limit = min(100, max(1, $limit));
        $offset = ($page - 1) * $limit;

        $conditions = [];
        $params = [];

        foreach (['status', 'source_channel', 'customer_status', 'priority'] as $strCol) {
            if (!empty($filters[$strCol])) {
                $conditions[] = "st.{$strCol} = :{$strCol}";
                $params[$strCol] = strtoupper(trim((string) $filters[$strCol]));
            }
        }
        if (!empty($filters['assigned_to'])) {
            $conditions[] = 'st.assigned_to = :assigned_to';
            $params['assigned_to'] = (int) $filters['assigned_to'];
        }
        if (!empty($filters['category_id'])) {
            $conditions[] = 'st.category_id = :category_id';
            $params['category_id'] = (int) $filters['category_id'];
        }
        if (!empty($filters['search'])) {
            $conditions[] = '(st.ticket_number LIKE :q OR st.subject LIKE :q OR st.customer_name LIKE :q OR st.customer_phone LIKE :q OR st.source_reference LIKE :q OR st.external_customer_ref LIKE :q)';
            $params['q'] = '%' . trim((string) $filters['search']) . '%';
        }

        $where = $conditions ? 'WHERE ' . implode(' AND ', $conditions) : '';

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM service_tickets st {$where}");
        foreach ($params as $key => $val) {
            $countStmt->bindValue(':' . $key, $val);
        }
        $countStmt->execute();
        $total = (int) $countStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT
                st.*,
                sc.name AS category_name,
                c.name AS linked_customer_name,
                c.company AS linked_customer_company,
                u.name AS assigned_to_name
            FROM service_tickets st
            LEFT JOIN service_categories sc ON sc.id = st.category_id
            LEFT JOIN customers c ON c.id = st.customer_id
            LEFT JOIN users u ON u.id = st.assigned_to
            {$where}
            ORDER BY st.created_at DESC, st.id DESC
            LIMIT :limit OFFSET :offset"
        );
        foreach ($params as $key => $val) {
            $stmt->bindValue(':' . $key, $val);
        }
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
        $stmt->execute();

        return [
            'items' => $stmt->fetchAll(PDO::FETCH_ASSOC),
            'page' => $page,
            'limit' => $limit,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => (int) ceil($total / $limit),
            ],
        ];
    }

    public function getTicketDetails(int $ticketId): ?array
    {
        $ticket = ServiceTicket::findWithDetails($ticketId);
        if (!$ticket) {
            return null;
        }
        $ticket['history'] = ServiceTicketHistory::getByTicketId($ticketId);
        $ticket['attachments'] = ServiceTicketAttachment::getByTicketId($ticketId);
        return $ticket;
    }

    public function getTicketHistory(int $ticketId): array
    {
        if (!ServiceTicket::find($ticketId)) {
            throw new RuntimeException('Service ticket not found.', 404);
        }
        return ServiceTicketHistory::getByTicketId($ticketId);
    }

    public function linkCustomer(int $ticketId, int $customerId, array $actor, ?string $remarks = null): array
    {
        $ticket = ServiceTicket::find($ticketId);
        if (!$ticket) {
            throw new RuntimeException('Service ticket not found.', 404);
        }
        if ($customerId <= 0) {
            throw new InvalidArgumentException('Valid customer_id is required.');
        }

        $pdo = ServiceTicket::getPdo();
        $custStmt = $pdo->prepare("SELECT id, name, company, email, phone FROM customers WHERE id = :id LIMIT 1");
        $custStmt->execute(['id' => $customerId]);
        $customer = $custStmt->fetch(PDO::FETCH_ASSOC);
        if (!$customer) {
            throw new InvalidArgumentException("Customer #{$customerId} not found.");
        }

        $oldCustomerId = $ticket['customer_id'] !== null ? (string) $ticket['customer_id'] : null;
        $userId = isset($actor['id']) ? (int) $actor['id'] : null;

        $pdo->beginTransaction();
        try {
            ServiceTicket::update($ticketId, [
                'customer_id' => $customerId,
                'customer_status' => 'RESOLVED',
                'customer_name' => $ticket['customer_name'] ?: ($customer['name'] ?? null),
                'customer_company' => $ticket['customer_company'] ?: ($customer['company'] ?? null),
                'customer_email' => $ticket['customer_email'] ?: ($customer['email'] ?? null),
                'customer_phone' => $ticket['customer_phone'] ?: ($customer['phone'] ?? null),
                'updated_at' => date('Y-m-d H:i:s'),
            ]);

            ServiceTicketHistory::add(
                $ticketId,
                $userId,
                'CUSTOMER_LINKED',
                $oldCustomerId,
                (string) $customerId,
                $this->nullableString($remarks) ?? ('Linked to customer ' . ($customer['company'] ?: $customer['name']))
            );

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $this->logAudit($actor, 'LINK_SERVICE_TICKET_CUSTOMER', (string) $ticketId, ['customer_id' => $oldCustomerId], ['customer_id' => $customerId]);
        return $this->getTicketDetails($ticketId) ?? [];
    }

    public function assignTicket(int $ticketId, int $assigneeId, array $actor, ?string $remarks = null): array
    {
        $ticket = ServiceTicket::find($ticketId);
        if (!$ticket) {
            throw new RuntimeException('Service ticket not found.', 404);
        }
        if ($assigneeId <= 0) {
            throw new InvalidArgumentException('Valid assigned_to user_id is required.');
        }

        $pdo = ServiceTicket::getPdo();
        $userStmt = $pdo->prepare("SELECT id, name, role_type FROM users WHERE id = :id LIMIT 1");
        $userStmt->execute(['id' => $assigneeId]);
        $assignee = $userStmt->fetch(PDO::FETCH_ASSOC);
        if (!$assignee) {
            throw new InvalidArgumentException("Assignee user #{$assigneeId} not found.");
        }

        $oldAssigned = $ticket['assigned_to'] !== null ? (string) $ticket['assigned_to'] : null;
        $nextStatus = ($ticket['status'] === 'NEW') ? 'ASSIGNED' : $ticket['status'];
        $userId = isset($actor['id']) ? (int) $actor['id'] : null;

        $pdo->beginTransaction();
        try {
            ServiceTicket::update($ticketId, [
                'assigned_to' => $assigneeId,
                'status' => $nextStatus,
                'updated_at' => date('Y-m-d H:i:s'),
            ]);

            ServiceTicketHistory::add(
                $ticketId,
                $userId,
                'ASSIGNED',
                $oldAssigned,
                (string) $assigneeId,
                $this->nullableString($remarks) ?? ('Assigned to ' . $assignee['name'])
            );

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $this->logAudit($actor, 'ASSIGN_SERVICE_TICKET', (string) $ticketId, ['assigned_to' => $oldAssigned], ['assigned_to' => $assigneeId, 'status' => $nextStatus]);
        return $this->getTicketDetails($ticketId) ?? [];
    }

    public function updateStatus(int $ticketId, string $nextStatus, array $actor, ?string $remarks = null): array
    {
        $ticket = ServiceTicket::find($ticketId);
        if (!$ticket) {
            throw new RuntimeException('Service ticket not found.', 404);
        }

        $nextStatus = strtoupper(trim($nextStatus));
        if (!in_array($nextStatus, self::STATUSES, true)) {
            throw new InvalidArgumentException('Invalid status. Allowed: ' . implode(', ', self::STATUSES));
        }

        $oldStatus = (string) $ticket['status'];
        $now = date('Y-m-d H:i:s');
        $updates = [
            'status' => $nextStatus,
            'updated_at' => $now,
        ];

        if ($nextStatus === 'RESOLVED') {
            $updates['resolved_at'] = $ticket['resolved_at'] ?: $now;
        } elseif ($nextStatus === 'CLOSED') {
            $updates['resolved_at'] = $ticket['resolved_at'] ?: $now;
            $updates['closed_at'] = $now;
        } elseif ($nextStatus === 'REOPENED') {
            $updates['resolved_at'] = null;
            $updates['closed_at'] = null;
        }

        $userId = isset($actor['id']) ? (int) $actor['id'] : null;
        $pdo = ServiceTicket::getPdo();
        $pdo->beginTransaction();
        try {
            ServiceTicket::update($ticketId, $updates);
            ServiceTicketHistory::add(
                $ticketId,
                $userId,
                'STATUS_CHANGED',
                $oldStatus,
                $nextStatus,
                $this->nullableString($remarks) ?? "Status changed from {$oldStatus} to {$nextStatus}"
            );
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        $this->logAudit($actor, 'UPDATE_SERVICE_TICKET_STATUS', (string) $ticketId, ['status' => $oldStatus], ['status' => $nextStatus, 'remarks' => $remarks]);
        return $this->getTicketDetails($ticketId) ?? [];
    }

    public function addNote(int $ticketId, string $remarks, array $actor): array
    {
        if (!ServiceTicket::find($ticketId)) {
            throw new RuntimeException('Service ticket not found.', 404);
        }
        $clean = trim($remarks);
        if ($clean === '') {
            throw new InvalidArgumentException('Note remarks are required.');
        }

        $userId = isset($actor['id']) ? (int) $actor['id'] : null;
        ServiceTicketHistory::add($ticketId, $userId, 'NOTE', null, null, $clean);
        return $this->getTicketDetails($ticketId) ?? [];
    }

    public function addAttachment(int $ticketId, array $payload, ?array $uploadedFile, array $actor): array
    {
        if (!ServiceTicket::find($ticketId)) {
            throw new RuntimeException('Service ticket not found.', 404);
        }

        $storageBase = dirname(__DIR__, 2) . '/storage/service_attachments/' . $ticketId;
        if (!is_dir($storageBase) && !mkdir($storageBase, 0775, true) && !is_dir($storageBase)) {
            throw new RuntimeException('Unable to prepare attachment storage directory.');
        }

        $origName = '';
        $mimeType = 'application/octet-stream';
        $bytes = null;

        if ($uploadedFile && ($uploadedFile['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_OK) {
            $origName = basename((string) ($uploadedFile['name'] ?? 'attachment.bin'));
            $mimeType = (string) ($uploadedFile['type'] ?? 'application/octet-stream');
            $size = (int) ($uploadedFile['size'] ?? 0);
            if ($size <= 0 || $size > self::MAX_ATTACHMENT_BYTES) {
                throw new InvalidArgumentException('Uploaded attachment must be between 1 byte and 5 MB.');
            }
            $bytes = file_get_contents((string) $uploadedFile['tmp_name']);
        } elseif (!empty($payload['content_base64'])) {
            $origName = basename((string) ($payload['file_name'] ?? 'attachment.bin'));
            $mimeType = $this->nullableString($payload['mime_type'] ?? null) ?? 'application/octet-stream';
            $rawB64 = (string) $payload['content_base64'];
            if (preg_match('/^data:([^;]+);base64,(.*)$/s', $rawB64, $m)) {
                $mimeType = $m[1];
                $rawB64 = $m[2];
            }
            $bytes = base64_decode($rawB64, true);
            if ($bytes === false || strlen($bytes) === 0 || strlen($bytes) > self::MAX_ATTACHMENT_BYTES) {
                throw new InvalidArgumentException('Invalid or oversized base64 attachment (max 5 MB).');
            }
        } else {
            throw new InvalidArgumentException('Provide multipart file or file_name + content_base64.');
        }

        $safeName = preg_replace('/[^a-zA-Z0-9._-]/', '_', $origName) ?: 'attachment.bin';
        $storedName = date('YmdHis') . '_' . bin2hex(random_bytes(4)) . '_' . $safeName;
        $fullPath = $storageBase . '/' . $storedName;
        if (file_put_contents($fullPath, $bytes) === false) {
            throw new RuntimeException('Failed saving attachment file.');
        }

        $relPath = 'service_attachments/' . $ticketId . '/' . $storedName;
        $userId = isset($actor['id']) ? (int) $actor['id'] : null;

        $attachmentId = ServiceTicketAttachment::add(
            $ticketId,
            $safeName,
            $relPath,
            mb_substr($mimeType, 0, 150),
            strlen($bytes),
            $userId
        );

        ServiceTicketHistory::add($ticketId, $userId, 'ATTACHMENT_ADDED', null, $safeName, "Uploaded attachment {$safeName}");
        $this->logAudit($actor, 'ADD_SERVICE_TICKET_ATTACHMENT', (string) $ticketId, null, ['attachment_id' => $attachmentId, 'file_name' => $safeName]);

        return ServiceTicketAttachment::findForTicket($ticketId, $attachmentId) ?? ['id' => $attachmentId];
    }

    public function resolveAttachmentFile(int $ticketId, int $attachmentId): array
    {
        $att = ServiceTicketAttachment::findForTicket($ticketId, $attachmentId);
        if (!$att) {
            throw new RuntimeException('Attachment not found.', 404);
        }
        $fullPath = dirname(__DIR__, 2) . '/storage/' . ltrim((string) $att['file_path'], '/');
        if (!is_file($fullPath)) {
            throw new RuntimeException('Attachment file is missing from storage.', 404);
        }
        $att['absolute_path'] = $fullPath;
        return $att;
    }

    public function listCategories(bool $activeOnly = false): array
    {
        return ServiceCategory::listAll($activeOnly);
    }

    public function createCategory(array $data, array $actor): array
    {
        $name = trim((string) ($data['name'] ?? ''));
        if ($name === '') {
            throw new InvalidArgumentException('Category name is required.');
        }
        $parentId = !empty($data['parent_id']) ? (int) $data['parent_id'] : null;
        if ($parentId !== null && !ServiceCategory::find($parentId)) {
            throw new InvalidArgumentException("Parent category #{$parentId} not found.");
        }

        $id = ServiceCategory::insert([
            'parent_id' => $parentId,
            'name' => mb_substr($name, 0, 150),
            'description' => $this->nullableString($data['description'] ?? null),
            'is_active' => isset($data['is_active']) ? ((int) (bool) $data['is_active']) : 1,
        ]);

        $this->logAudit($actor, 'CREATE_SERVICE_CATEGORY', (string) $id, null, ['name' => $name, 'parent_id' => $parentId]);
        return ServiceCategory::find($id) ?? ['id' => $id];
    }

    public function updateCategory(int $id, array $data, array $actor): array
    {
        $existing = ServiceCategory::find($id);
        if (!$existing) {
            throw new RuntimeException('Service category not found.', 404);
        }
        $updates = ['updated_at' => date('Y-m-d H:i:s')];
        if (array_key_exists('name', $data)) {
            $name = trim((string) $data['name']);
            if ($name === '') {
                throw new InvalidArgumentException('Category name cannot be empty.');
            }
            $updates['name'] = mb_substr($name, 0, 150);
        }
        if (array_key_exists('description', $data)) {
            $updates['description'] = $this->nullableString($data['description']);
        }
        if (array_key_exists('is_active', $data)) {
            $updates['is_active'] = (int) (bool) $data['is_active'];
        }
        if (array_key_exists('parent_id', $data)) {
            $pid = !empty($data['parent_id']) ? (int) $data['parent_id'] : null;
            if ($pid === $id || ($pid !== null && !ServiceCategory::find($pid))) {
                throw new InvalidArgumentException('Invalid parent_id.');
            }
            $updates['parent_id'] = $pid;
        }

        ServiceCategory::update($id, $updates);
        $this->logAudit($actor, 'UPDATE_SERVICE_CATEGORY', (string) $id, $existing, $updates);
        return ServiceCategory::find($id) ?? [];
    }

    /**
     * Match customer by email, phone, and tax_number.
     * Leaves customer unresolved if matches conflict across multiple customer IDs.
     */
    private function findMatchingCustomer(array $data): ?array
    {
        $pdo = ServiceTicket::getPdo();
        $matchedIds = [];

        $email = $this->nullableString($data['customer_email'] ?? null);
        $phone = $this->nullableString($data['customer_phone'] ?? null);
        $taxNumber = $this->nullableString($data['tax_number'] ?? null);

        $lookup = [
            ['email', $email],
            ['phone', $phone],
            ['tax_number', $taxNumber],
        ];

        foreach ($lookup as [$column, $value]) {
            if ($value === null) {
                continue;
            }
            $stmt = $pdo->prepare("SELECT id FROM customers WHERE {$column} = :value");
            $stmt->execute(['value' => $value]);
            foreach ($stmt->fetchAll(PDO::FETCH_COLUMN) as $id) {
                $matchedIds[(int) $id] = true;
            }
        }

        if (count($matchedIds) !== 1) {
            return null;
        }

        $customerId = (int) array_key_first($matchedIds);
        $stmt = $pdo->prepare("SELECT id, name, company, email, phone FROM customers WHERE id = :id LIMIT 1");
        $stmt->execute(['id' => $customerId]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    private function generateTicketNumber(): string
    {
        return 'ST-' . date('Ymd') . '-' . strtoupper(bin2hex(random_bytes(6)));
    }

    private function nullableString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }
        $trimmed = trim((string) $value);
        return $trimmed === '' ? null : $trimmed;
    }

    private function logAudit(?array $actor, string $action, string $entityId, mixed $oldValues, mixed $newValues): void
    {
        try {
            AuditLog::log(
                isset($actor['id']) ? (int) $actor['id'] : null,
                (string) ($actor['name'] ?? $actor['username'] ?? 'System'),
                (string) ($actor['role_type'] ?? $actor['role'] ?? 'service'),
                $action,
                'ServiceTicket',
                $entityId,
                $oldValues,
                $newValues,
                (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
            );
        } catch (Throwable) {
            // Do not fail service ticket workflow if audit write hits transient error
        }
    }
}
