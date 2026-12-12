<?php

namespace App\Models;

use PDO;

class ServiceTicket extends BaseModel
{
    protected static string $table = 'service_tickets';

    public static function findByTicketNumber(string $ticketNumber): ?array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT * FROM service_tickets WHERE ticket_number = :ticket_number LIMIT 1"
        );
        $stmt->execute(['ticket_number' => $ticketNumber]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public static function findBySourceReference(string $sourceChannel, string $sourceReference): ?array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT * FROM service_tickets WHERE source_channel = :source_channel AND source_reference = :source_reference LIMIT 1"
        );
        $stmt->execute([
            'source_channel' => $sourceChannel,
            'source_reference' => $sourceReference,
        ]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    /**
     * Match existing customer using email, phone, or tax number.
     */
    public static function findCustomer(array $data): ?array
    {
        $pdo = self::getPdo();

        if (!empty($data['customer_email'])) {
            $stmt = $pdo->prepare("SELECT * FROM customers WHERE email = :email LIMIT 1");
            $stmt->execute(['email' => trim((string) $data['customer_email'])]);
            $customer = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($customer) {
                return $customer;
            }
        }

        if (!empty($data['customer_phone'])) {
            $stmt = $pdo->prepare("SELECT * FROM customers WHERE phone = :phone LIMIT 1");
            $stmt->execute(['phone' => trim((string) $data['customer_phone'])]);
            $customer = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($customer) {
                return $customer;
            }
        }

        if (!empty($data['tax_number'])) {
            $stmt = $pdo->prepare("SELECT * FROM customers WHERE tax_number = :tax_number LIMIT 1");
            $stmt->execute(['tax_number' => trim((string) $data['tax_number'])]);
            $customer = $stmt->fetch(PDO::FETCH_ASSOC);
            if ($customer) {
                return $customer;
            }
        }

        return null;
    }

    public static function findWithDetails(int $id): ?array
    {
        $stmt = self::getPdo()->prepare(
            "SELECT
                st.*,
                sc.name AS category_name,
                c.name AS linked_customer_name,
                c.company AS linked_customer_company,
                c.email AS linked_customer_email,
                c.phone AS linked_customer_phone,
                u.name AS assigned_to_name
            FROM service_tickets st
            LEFT JOIN service_categories sc ON sc.id = st.category_id
            LEFT JOIN customers c ON c.id = st.customer_id
            LEFT JOIN users u ON u.id = st.assigned_to
            WHERE st.id = :id
            LIMIT 1"
        );
        $stmt->execute(['id' => $id]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public static function getUnresolvedCustomers(): array
    {
        $stmt = self::getPdo()->query(
            "SELECT st.*, sc.name AS category_name, u.name AS assigned_to_name
            FROM service_tickets st
            LEFT JOIN service_categories sc ON sc.id = st.category_id
            LEFT JOIN users u ON u.id = st.assigned_to
            WHERE st.customer_status = 'UNRESOLVED'
            ORDER BY st.created_at DESC, st.id DESC"
        );
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }
}
