<?php

namespace App\Models;

class Invoice extends BaseModel
{
    protected static string $table = 'invoices';

    public static function findWithDetails(int $id): ?array
    {
        $invoice = self::find($id);
        if (!$invoice) {
            return null;
        }

        $order = Order::findWithItems($invoice['order_id']);
        $customer = Customer::find($invoice['customer_id']);

        $payments = [];
        try {
            $pStmt = self::getPdo()->prepare("
                SELECT * FROM invoice_payments
                WHERE invoice_id = :invoice_id
                ORDER BY payment_date DESC, id DESC
            ");
            $pStmt->execute(['invoice_id' => $id]);
            $payments = $pStmt->fetchAll(\PDO::FETCH_ASSOC);
        } catch (\Throwable $t) {
            $payments = [];
        }

        $paidAmount = (float) ($invoice['paid_amount'] ?? 0);
        if ($paidAmount <= 0 && ($invoice['status'] ?? '') === 'paid') {
            $paidAmount = (float) $invoice['total_amount'];
        }
        $balanceDue = max(0.0, round((float) $invoice['total_amount'] - $paidAmount, 2));

        $invoice['paid_amount'] = round($paidAmount, 2);
        $invoice['balance_due'] = $balanceDue;
        $invoice['payments'] = $payments;
        $decodedItems = !empty($invoice['items_json']) ? json_decode((string) $invoice['items_json'], true) : null;
        $invoice['items'] = (is_array($decodedItems) && !empty($decodedItems))
            ? $decodedItems
            : ($order['items'] ?? []);
        $invoice['order'] = $order;
        $invoice['customer'] = $customer;

        return $invoice;
    }

    public static function findByInvoiceNumber(string $num): ?array
    {
        $stmt = self::getPdo()->prepare("SELECT * FROM invoices WHERE invoice_number = :num LIMIT 1");
        $stmt->execute(['num' => $num]);
        $row = $stmt->fetch();
        return $row ?: null;
    }
}

