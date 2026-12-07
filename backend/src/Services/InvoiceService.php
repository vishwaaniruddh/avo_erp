<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Invoice;
use App\Models\Order;
use InvalidArgumentException;
use PDO;
use RuntimeException;

class InvoiceService
{
    /**
     * Authoritative Invoice Generation (PHP Enforced)
     */
    public static function generateFromOrder(int $orderId, array $user, int $dueDays = 30, array $options = []): array
    {
        $order = Order::findWithItems($orderId);
        if (!$order) {
            throw new RuntimeException("Order not found with ID {$orderId}");
        }

        if ($order['status'] !== OrderService::STATUS_APPROVED) {
            throw new InvalidArgumentException(
                "Authoritative invoice can only be generated for an APPROVED order. Current order status: '{$order['status']}'"
            );
        }

        // Check if invoice already exists
        $stmt = Invoice::getPdo()->prepare("SELECT * FROM invoices WHERE order_id = :order_id LIMIT 1");
        $stmt->execute(['order_id' => $orderId]);
        $existing = $stmt->fetch();
        if ($existing) {
            return Invoice::findWithDetails($existing['id']);
        }

        $targetCustomerId = !empty($options['customer_id']) ? (int) $options['customer_id'] : (int) $order['customer_id'];
        $customer = Customer::find($targetCustomerId);
        if (!$customer) {
            $customer = Customer::find((int) $order['customer_id']);
        }
        if (!$customer) {
            throw new RuntimeException("Customer not found");
        }

        $billingName = trim((string) ($options['customer_name'] ?? ''));
        if ($billingName === '') {
            $billingName = trim((string) ($order['customer_name'] ?? '')) ?: (string) $customer['name'];
        }
        $billingAddress = array_key_exists('billing_address', $options)
            ? trim((string) $options['billing_address'])
            : (string) ($customer['address'] ?? '');
        $customerTaxId = array_key_exists('customer_tax_id', $options)
            ? trim((string) $options['customer_tax_id'])
            : (string) ($customer['tax_number'] ?? '');
        $poReference = trim((string) ($options['po_reference'] ?? ''));
        $paymentTerms = trim((string) ($options['payment_terms'] ?? '')) ?: "Net {$dueDays} Days";

        $dueDate = trim((string) ($options['due_date'] ?? ''));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate)) {
            $dueDate = date('Y-m-d', strtotime("+{$dueDays} days"));
        }

        $discountAmount = array_key_exists('discount_amount', $options) && $options['discount_amount'] !== ''
            ? max(0.0, round((float) $options['discount_amount'], 2))
            : round((float) ($order['discount_amount'] ?? 0), 2);
        $additionalCharges = array_key_exists('additional_charges', $options) && $options['additional_charges'] !== ''
            ? max(0.0, round((float) $options['additional_charges'], 2))
            : 0.00;

        $customItems = isset($options['items']) && is_array($options['items']) && !empty($options['items'])
            ? $options['items']
            : null;

        $finalItemsSnapshot = null;
        if ($customItems !== null) {
            $subtotal = 0.0;
            $taxAmount = 0.0;
            $normalizedItems = [];

            foreach ($customItems as $item) {
                $qty = (int) ($item['quantity'] ?? 0);
                $unitPrice = (float) ($item['unit_price'] ?? -1);
                $taxRate = (float) ($item['tax_rate'] ?? 0);
                $prodName = trim((string) ($item['product_name'] ?? ''));

                if ($qty <= 0 || $unitPrice < 0 || $taxRate < 0 || $taxRate > 100 || $prodName === '') {
                    throw new InvalidArgumentException('Each invoice line item requires a valid description, qty (>0), unit price (>=0), and tax rate (0-100%).');
                }

                $lineSub = round($qty * $unitPrice, 2);
                $lineTax = round($lineSub * ($taxRate / 100), 2);
                $lineTotal = round($lineSub + $lineTax, 2);

                $subtotal += $lineSub;
                $taxAmount += $lineTax;

                $normalizedItems[] = [
                    'product_id' => !empty($item['product_id']) ? (int) $item['product_id'] : null,
                    'sku' => trim((string) ($item['sku'] ?? 'ITEM')),
                    'product_name' => $prodName,
                    'quantity' => $qty,
                    'unit_price' => round($unitPrice, 2),
                    'tax_rate' => round($taxRate, 2),
                    'tax_amount' => $lineTax,
                    'line_total' => $lineTotal,
                ];
            }

            $subtotal = round($subtotal, 2);
            $taxAmount = round($taxAmount, 2);
            $grandTotal = max(0.0, round($subtotal + $taxAmount - $discountAmount + $additionalCharges, 2));
            $finalItemsSnapshot = json_encode($normalizedItems);
        } else {
            $subtotal = round((float) $order['subtotal'], 2);
            $taxAmount = round((float) $order['tax_amount'], 2);
            if (array_key_exists('discount_amount', $options) || array_key_exists('additional_charges', $options)) {
                $grandTotal = max(0.0, round($subtotal + $taxAmount - $discountAmount + $additionalCharges, 2));
            } else {
                $grandTotal = round((float) $order['grand_total'], 2);
            }
        }

        $notes = trim((string) ($options['notes'] ?? ''));
        if ($notes === '') {
            $notes = "Official invoice generated from Order {$order['order_number']}";
        }

        $invoiceNumber = 'INV-' . date('Ymd') . '-' . str_pad((string) $orderId, 5, '0', STR_PAD_LEFT);
        $issuedAt = date('Y-m-d H:i:s');

        // Authoritative Checksum
        $checksumPayload = "{$invoiceNumber}|{$orderId}|{$customer['id']}|{$grandTotal}|{$issuedAt}";
        $checksum = hash('sha256', $checksumPayload);

        $invoiceId = Invoice::insert([
            'invoice_number' => $invoiceNumber,
            'order_id' => $orderId,
            'customer_id' => $customer['id'],
            'customer_name' => $billingName,
            'subtotal' => $subtotal,
            'tax_amount' => $taxAmount,
            'discount_amount' => $discountAmount,
            'additional_charges' => $additionalCharges,
            'total_amount' => $grandTotal,
            'paid_amount' => 0.00,
            'status' => 'unpaid',
            'due_date' => $dueDate,
            'checksum' => $checksum,
            'billing_address' => $billingAddress ?: null,
            'customer_tax_id' => $customerTaxId ?: null,
            'po_reference' => $poReference ?: null,
            'payment_terms' => $paymentTerms ?: null,
            'items_json' => $finalItemsSnapshot,
            'issued_at' => $issuedAt,
            'notes' => $notes,
        ]);

        // Transition Order status to 'invoiced'
        Order::update($orderId, [
            'status' => OrderService::STATUS_INVOICED,
            'updated_at' => date('Y-m-d H:i:s'),
        ]);

        // Reconcile customer AR delta if bill amount changed from original approved ORD total
        $totalDiff = round($grandTotal - (float) $order['grand_total'], 2);
        if (abs($totalDiff) > 0.01 && str_starts_with((string) $order['order_number'], 'ORD-')) {
            Customer::update((int) $customer['id'], [
                'outstanding_balance' => max(0.0, round((float) $customer['outstanding_balance'] + $totalDiff, 2)),
            ]);
        }

        CacheManager::delete('dashboard:metrics');

        AuditLog::log(
            $user['id'],
            $user['name'],
            $user['role'],
            'GENERATE_INVOICE',
            'Invoice',
            (string) $invoiceId,
            null,
            [
                'invoice_number' => $invoiceNumber,
                'order_id' => $orderId,
                'customer_name' => $billingName,
                'total_amount' => $grandTotal,
                'discount_amount' => $discountAmount,
                'additional_charges' => $additionalCharges,
                'due_date' => $dueDate,
                'checksum' => $checksum,
            ]
        );

        return Invoice::findWithDetails($invoiceId);
    }

    public static function recordPayment(int $invoiceId, array $data, array $user): array
    {
        $pdo = Database::getConnection();
        self::ensureBackfilledPayments($pdo);

        $invoice = Invoice::find($invoiceId);
        if (!$invoice) {
            throw new RuntimeException("Invoice not found");
        }

        $totalAmount = round((float) $invoice['total_amount'], 2);
        $alreadyPaid = round((float) ($invoice['paid_amount'] ?? ($invoice['status'] === 'paid' ? $totalAmount : 0)), 2);
        $balanceDue = max(0.0, round($totalAmount - $alreadyPaid, 2));

        if ($invoice['status'] === 'paid' && $balanceDue <= 0.009) {
            return Invoice::findWithDetails($invoiceId);
        }

        $hasExplicitAmount = isset($data['amount']) && $data['amount'] !== '' && $data['amount'] !== null;
        $payAmount = $hasExplicitAmount ? round((float) $data['amount'], 2) : $balanceDue;

        if ($payAmount <= 0) {
            throw new InvalidArgumentException('Payment amount must be greater than zero.');
        }
        if ($payAmount > $balanceDue + 0.01) {
            throw new InvalidArgumentException(
                "Payment amount ({$payAmount}) exceeds remaining invoice balance due ({$balanceDue})."
            );
        }
        $payAmount = min($payAmount, $balanceDue);

        $allowedMethods = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'BANK_TRANSFER', 'CASH', 'CARD', 'TDS_ADJUSTMENT'];
        $method = strtoupper(trim((string) ($data['payment_method'] ?? 'NEFT')));
        if ($method === '') {
            $method = 'NEFT';
        } elseif (!in_array($method, $allowedMethods, true)) {
            $method = substr($method, 0, 50);
        }

        $reference = trim((string) ($data['reference_number'] ?? ''));
        $paymentDate = trim((string) ($data['payment_date'] ?? date('Y-m-d')));
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $paymentDate)) {
            $paymentDate = date('Y-m-d');
        }
        $notes = trim((string) ($data['notes'] ?? ''));

        $newPaidAmount = round($alreadyPaid + $payAmount, 2);
        $newBalance = max(0.0, round($totalAmount - $newPaidAmount, 2));
        $isFullSettlement = $newBalance <= 0.009;
        $newStatus = $isFullSettlement ? 'paid' : 'partially_paid';

        if ($isFullSettlement) {
            $newPaidAmount = $totalAmount;
            $paymentType = ($alreadyPaid <= 0.009) ? 'FULL' : 'FINAL';
        } else {
            $paymentType = 'PARTIAL';
        }

        $actorId = (int) ($user['id'] ?? 1);
        $actorName = (string) ($user['name'] ?? 'Accounts Officer');
        $actorRole = (string) ($user['role'] ?? 'accountant');

        $seq = (int) $pdo->query("SELECT COALESCE(MAX(id), 0) FROM invoice_payments")->fetchColumn() + 1;
        $receiptNumber = sprintf('RCPT-%s-%05d', date('Y'), $seq);
        $refToStore = $reference !== '' ? $reference : $receiptNumber;

        $startedTx = !$pdo->inTransaction();
        if ($startedTx) {
            $pdo->beginTransaction();
        }
        try {
            $ins = $pdo->prepare("
                INSERT INTO invoice_payments (
                    receipt_number, invoice_id, customer_id, amount, payment_type,
                    payment_method, reference_number, payment_date, notes,
                    recorded_by_id, recorded_by_name
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ");
            $ins->execute([
                $receiptNumber,
                $invoiceId,
                (int) $invoice['customer_id'],
                $payAmount,
                $paymentType,
                $method,
                $refToStore,
                $paymentDate,
                $notes !== '' ? $notes : ($isFullSettlement ? 'Full invoice settlement' : 'Partial installment received'),
                $actorId,
                $actorName,
            ]);

            $updateFields = [
                'status' => $newStatus,
                'paid_amount' => $newPaidAmount,
                'last_payment_method' => $method,
                'last_payment_reference' => $refToStore,
            ];
            if ($isFullSettlement) {
                $updateFields['paid_at'] = date('Y-m-d H:i:s');
            }
            Invoice::update($invoiceId, $updateFields);

            $customer = Customer::find((int) $invoice['customer_id']);
            if ($customer) {
                $newCustomerBal = max(0.0, round((float) $customer['outstanding_balance'] - $payAmount, 2));
                Customer::update((int) $customer['id'], [
                    'outstanding_balance' => $newCustomerBal,
                ]);
            }

            if ($startedTx) {
                $pdo->commit();
            }
        } catch (\Throwable $e) {
            if ($startedTx && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        CacheManager::delete('dashboard:metrics');

        AuditLog::log(
            $actorId,
            $actorName,
            $actorRole,
            'PAY_INVOICE',
            'Invoice',
            (string) $invoiceId,
            [
                'status' => $invoice['status'],
                'paid_amount' => $alreadyPaid,
                'balance_due' => $balanceDue,
            ],
            [
                'status' => $newStatus,
                'receipt_number' => $receiptNumber,
                'payment_type' => $paymentType,
                'payment_amount' => $payAmount,
                'paid_amount_total' => $newPaidAmount,
                'balance_due' => $newBalance,
                'payment_method' => $method,
                'reference_number' => $refToStore,
                'payment_date' => $paymentDate,
                'notes' => $notes,
            ]
        );

        return Invoice::findWithDetails($invoiceId);
    }

    public static function markAsPaid(int $invoiceId, array $user, array $data = []): array
    {
        return self::recordPayment($invoiceId, $data, $user);
    }

    public static function ensureBackfilledPayments(PDO $pdo): void
    {
        try {
            $rows = $pdo->query("
                SELECT i.*
                FROM invoices i
                WHERE i.status = 'paid'
                  AND COALESCE(i.paid_amount, 0) = 0
                  AND NOT EXISTS (SELECT 1 FROM invoice_payments p WHERE p.invoice_id = i.id)
            ")->fetchAll(PDO::FETCH_ASSOC);

            if (empty($rows)) {
                return;
            }

            $seqBase = (int) $pdo->query("SELECT COALESCE(MAX(id), 0) FROM invoice_payments")->fetchColumn();
            $ins = $pdo->prepare("
                INSERT INTO invoice_payments (
                    receipt_number, invoice_id, customer_id, amount, payment_type,
                    payment_method, reference_number, payment_date, notes,
                    recorded_by_id, recorded_by_name, created_at
                ) VALUES (?, ?, ?, ?, 'FULL', 'BANK_TRANSFER', ?, ?, ?, NULL, 'System Migration', ?)
            ");
            $upd = $pdo->prepare("
                UPDATE invoices
                SET paid_amount = ?, last_payment_method = COALESCE(last_payment_method, 'BANK_TRANSFER'), last_payment_reference = COALESCE(last_payment_reference, ?)
                WHERE id = ?
            ");

            foreach ($rows as $row) {
                $seqBase++;
                $rcpt = sprintf('RCPT-%s-%05d', date('Y'), $seqBase);
                $paidAt = !empty($row['paid_at']) ? (string) $row['paid_at'] : date('Y-m-d H:i:s');
                $paidDate = substr($paidAt, 0, 10);
                $ins->execute([
                    $rcpt,
                    (int) $row['id'],
                    (int) $row['customer_id'],
                    (float) $row['total_amount'],
                    $rcpt,
                    $paidDate,
                    'Backfilled prior Mark Paid settlement',
                    $paidAt,
                ]);
                $upd->execute([(float) $row['total_amount'], $rcpt, (int) $row['id']]);
            }
        } catch (\Throwable $t) {
            // Safe skip during partial schema setup
        }
    }

    public static function getPaginated(int $page = 1, int $limit = 10, string $status = '', string $search = ''): array
    {
        $pdo = Database::getConnection();
        self::ensureBackfilledPayments($pdo);

        $where = '1=1';
        $params = [];

        if (!empty($status)) {
            $where .= ' AND status = :status';
            $params[':status'] = $status;
        }

        if (!empty($search)) {
            $term = "%{$search}%";
            $where .= ' AND (invoice_number LIKE :search_inv OR customer_name LIKE :search_cust OR last_payment_reference LIKE :search_ref)';
            $params[':search_inv'] = $term;
            $params[':search_cust'] = $term;
            $params[':search_ref'] = $term;
        }

        $result = Invoice::paginate($page, $limit, $where, $params, 'id DESC');

        if (!empty($result['data'])) {
            $invIds = array_map(fn($r) => (int) $r['id'], $result['data']);
            $ph = implode(',', array_fill(0, count($invIds), '?'));
            $cntStmt = $pdo->prepare("SELECT invoice_id, COUNT(*) AS cnt FROM invoice_payments WHERE invoice_id IN ({$ph}) GROUP BY invoice_id");
            $cntStmt->execute($invIds);
            $counts = [];
            foreach ($cntStmt->fetchAll(PDO::FETCH_ASSOC) as $c) {
                $counts[(int) $c['invoice_id']] = (int) $c['cnt'];
            }

            foreach ($result['data'] as &$row) {
                $total = round((float) $row['total_amount'], 2);
                $paid = round((float) ($row['paid_amount'] ?? ($row['status'] === 'paid' ? $total : 0)), 2);
                if ($paid <= 0 && $row['status'] === 'paid') {
                    $paid = $total;
                }
                $row['paid_amount'] = $paid;
                $row['balance_due'] = max(0.0, round($total - $paid, 2));
                $row['payment_count'] = $counts[(int) $row['id']] ?? 0;
            }
            unset($row);
        }

        return $result;
    }
}

