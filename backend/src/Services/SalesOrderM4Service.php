<?php

namespace App\Services;

use App\Core\Cache\CacheManager;
use App\Core\Database;
use App\Models\AuditLog;
use App\Models\Customer;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use InvalidArgumentException;
use PDO;
use RuntimeException;

/**
 * Module 10: Sales Order & Credit Control Engine (M4)
 * Enforces FRS requirements SO-01 through SO-13.
 */
class SalesOrderM4Service
{
    private static bool $schemaEnsured = false;

    public const SUPPLY_TYPES = [
        'New_Equipment' => [
            'label' => 'New Equipment',
            'zero_value_opex' => false,
            'po_exempt' => false,
            'requires_cfo_epc' => false,
            'accounting_treatment' => 'COMMERCIAL_GST_REVENUE',
            'voucher_type' => 'Sales_Voucher',
        ],
        'Rental_Opex' => [
            'label' => 'Rental / Opex',
            'zero_value_opex' => true,
            'po_exempt' => false,
            'requires_cfo_epc' => false,
            'accounting_treatment' => 'OPEX_ASSET_DEPLOYMENT',
            'voucher_type' => 'Opex_Asset_Transfer',
        ],
        'Standby_Buffer' => [
            'label' => 'Standby / Buffer',
            'zero_value_opex' => true,
            'po_exempt' => false,
            'requires_cfo_epc' => false,
            'accounting_treatment' => 'STANDBY_WARRANTY_GOODWILL',
            'voucher_type' => 'Opex_Asset_Transfer',
        ],
        'Branch_Transfer' => [
            'label' => 'Branch Transfer',
            'zero_value_opex' => true,
            'po_exempt' => true,
            'requires_cfo_epc' => false,
            'accounting_treatment' => 'INTER_BRANCH_TRANSFER',
            'voucher_type' => 'Opex_Asset_Transfer',
        ],
        'Recurring_AMC' => [
            'label' => 'Recurring AMC',
            'zero_value_opex' => false,
            'po_exempt' => false,
            'requires_cfo_epc' => false,
            'accounting_treatment' => 'RECURRING_SERVICE_REVENUE',
            'voucher_type' => 'Sales_Voucher',
        ],
        'Solar_EPC' => [
            'label' => 'Solar EPC',
            'zero_value_opex' => false,
            'po_exempt' => false,
            'requires_cfo_epc' => true,
            'accounting_treatment' => 'EPC_MILESTONE_REVENUE',
            'voucher_type' => 'Solar_EPC_Order',
        ],
    ];

    public static function ensureSchema(): void
    {
        if (self::$schemaEnsured) {
            return;
        }
        $pdo = Database::getConnection();
        $driver = $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        Database::ensureSalesOrderM4ColumnsAndIndexes($pdo, (string) $driver);
        self::$schemaEnsured = true;
    }

    public static function getSupplyTypeCatalog(): array
    {
        return self::SUPPLY_TYPES;
    }

    /**
     * SO-04: Return stored multi-state Buyer GSTIN mappings for a customer.
     */
    public static function getCustomerStateGstins(int $customerId): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $stmt = $pdo->prepare(
            "SELECT id, customer_id, state_code, state_name, gstin, is_default, updated_at
             FROM customer_state_gstins
             WHERE customer_id = ?
             ORDER BY is_default DESC, state_name ASC"
        );
        $stmt->execute([$customerId]);
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    }

    /**
     * SO-04: Save or update Buyer GSTIN for (customer_id, state_code) for future reuse.
     */
    public static function saveCustomerStateGstin(
        int $customerId,
        string $stateCode,
        string $stateName,
        string $gstin,
        bool $isDefault = false
    ): array {
        self::ensureSchema();
        $stateCode = strtoupper(trim($stateCode));
        $stateName = trim($stateName);
        $gstin = strtoupper(trim($gstin));

        if ($customerId <= 0 || $stateCode === '' || $gstin === '') {
            throw new InvalidArgumentException('Customer ID, State Code, and Buyer GSTIN are required.');
        }
        if (strlen($gstin) < 10 || strlen($gstin) > 20) {
            throw new InvalidArgumentException('Buyer GSTIN must be between 10 and 20 characters.');
        }

        $pdo = Database::getConnection();
        if ($isDefault) {
            $pdo->prepare('UPDATE customer_state_gstins SET is_default = 0 WHERE customer_id = ?')
                ->execute([$customerId]);
        }

        $existing = $pdo->prepare('SELECT id FROM customer_state_gstins WHERE customer_id = ? AND state_code = ? LIMIT 1');
        $existing->execute([$customerId, $stateCode]);
        $rowId = $existing->fetchColumn();

        if ($rowId) {
            $stmt = $pdo->prepare(
                'UPDATE customer_state_gstins SET state_name = ?, gstin = ?, is_default = ?, updated_at = ? WHERE id = ?'
            );
            $stmt->execute([$stateName ?: $stateCode, $gstin, $isDefault ? 1 : 0, date('Y-m-d H:i:s'), $rowId]);
        } else {
            $stmt = $pdo->prepare(
                'INSERT INTO customer_state_gstins (customer_id, state_code, state_name, gstin, is_default, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)'
            );
            $now = date('Y-m-d H:i:s');
            $stmt->execute([$customerId, $stateCode, $stateName ?: $stateCode, $gstin, $isDefault ? 1 : 0, $now, $now]);
        }

        return self::getCustomerStateGstins($customerId);
    }

    /**
     * SO-10 (Gate 1.4): Real-time Automated Credit Screening & Overdue Exposure Engine.
     */
    public static function screenCredit(
        int $customerId,
        float $orderAmount = 0.0,
        string $supplyType = 'New_Equipment',
        bool $isZeroValueOpex = false
    ): array {
        self::ensureSchema();
        $customer = Customer::find($customerId);
        if (!$customer) {
            throw new InvalidArgumentException("Customer with ID {$customerId} not found.");
        }

        $pdo = Database::getConnection();
        $invStmt = $pdo->prepare(
            "SELECT id, invoice_number, total_amount, paid_amount, due_date, status
             FROM invoices
             WHERE customer_id = ? AND status != 'paid'"
        );
        $invStmt->execute([$customerId]);
        $openInvoices = $invStmt->fetchAll(PDO::FETCH_ASSOC);

        $todayTs = strtotime(date('Y-m-d'));
        $overdueAmount = 0.0;
        $overdueInvoices = [];

        foreach ($openInvoices as $inv) {
            $total = (float) ($inv['total_amount'] ?? 0);
            $paid = (float) ($inv['paid_amount'] ?? 0);
            $balanceDue = max(0.0, round($total - $paid, 2));
            if ($balanceDue <= 0.0) {
                continue;
            }
            $dueStr = trim((string) ($inv['due_date'] ?? ''));
            $isOverdue = ($inv['status'] === 'overdue');
            $daysOverdue = 0;

            if ($dueStr !== '') {
                $dueTs = strtotime(substr($dueStr, 0, 10));
                if ($dueTs !== false && $dueTs < $todayTs) {
                    $isOverdue = true;
                    $daysOverdue = (int) floor(($todayTs - $dueTs) / 86400);
                }
            }

            if ($isOverdue) {
                $overdueAmount += $balanceDue;
                $overdueInvoices[] = [
                    'id' => (int) $inv['id'],
                    'invoice_number' => $inv['invoice_number'],
                    'due_date' => $dueStr,
                    'balance_due' => $balanceDue,
                    'days_overdue' => $daysOverdue,
                ];
            }
        }

        $overdueAmount = round($overdueAmount, 2);
        $creditLimit = round((float) ($customer['credit_limit'] ?? 0), 2);
        $currentOutstanding = round((float) ($customer['outstanding_balance'] ?? 0), 2);

        $effectiveZeroOpex = $isZeroValueOpex || !empty(self::SUPPLY_TYPES[$supplyType]['zero_value_opex']);
        $effectiveOrderAmount = $effectiveZeroOpex ? 0.0 : round(max(0.0, $orderAmount), 2);
        $projectedExposure = round($currentOutstanding + $effectiveOrderAmount, 2);
        $utilizationPct = $creditLimit > 0
            ? round(($projectedExposure / $creditLimit) * 100, 1)
            : ($projectedExposure > 0 ? 100.0 : 0.0);

        $breachesLimit = !$effectiveZeroOpex && (
            ($creditLimit <= 0 && $effectiveOrderAmount > 0) ||
            ($projectedExposure > $creditLimit)
        );
        $hasOverdue = $overdueAmount > 0.0;

        $screeningResult = 'Cleared';
        $creditCheckStatus = 'Cleared';
        $holdReason = null;
        $blockingReason = null;

        if ($supplyType === 'Branch_Transfer') {
            $screeningResult = 'Bypassed_Opex';
            $creditCheckStatus = 'Bypassed_Opex';
        } elseif ($supplyType === 'Solar_EPC') {
            $screeningResult = 'On_Hold_EPC';
            $creditCheckStatus = 'Blocked_EPC';
            $holdReason = 'CFO_EPC_Signoff';
            $blockingReason = 'Solar EPC work order requires explicit CFO milestone & margin sign-off (SO-09).';
        } elseif ($hasOverdue && !$effectiveZeroOpex) {
            $screeningResult = 'On_Hold_Overdue';
            $creditCheckStatus = 'Blocked_Overdue';
            $holdReason = 'Overdue_Invoice';
            $blockingReason = sprintf(
                'Customer has overdue unpaid invoices totaling %s across %d invoice(s).',
                number_format($overdueAmount, 2),
                count($overdueInvoices)
            );
        } elseif ($breachesLimit) {
            $screeningResult = 'On_Hold_Credit';
            $creditCheckStatus = 'Blocked_Limit';
            $holdReason = 'Credit_Exposure';
            $blockingReason = sprintf(
                'Projected exposure (%s) exceeds approved credit limit (%s).',
                number_format($projectedExposure, 2),
                number_format($creditLimit, 2)
            );
        } elseif ($effectiveZeroOpex) {
            $screeningResult = 'Bypassed_Opex';
            $creditCheckStatus = 'Bypassed_Opex';
        }

        return [
            'customer_id' => (int) $customer['id'],
            'customer_name' => $customer['name'],
            'customer_company' => $customer['company'] ?? '',
            'supply_type' => $supplyType,
            'is_zero_value_opex' => $effectiveZeroOpex,
            'credit_limit' => $creditLimit,
            'current_outstanding' => $currentOutstanding,
            'overdue_amount' => $overdueAmount,
            'overdue_invoice_count' => count($overdueInvoices),
            'overdue_invoices' => $overdueInvoices,
            'order_amount' => $effectiveOrderAmount,
            'projected_exposure' => $projectedExposure,
            'excess_amount' => max(0.0, round($projectedExposure - $creditLimit, 2)),
            'utilization_pct' => $utilizationPct,
            'has_overdue' => $hasOverdue,
            'breaches_limit' => $breachesLimit,
            'screening_result' => $screeningResult,
            'credit_check_status' => $creditCheckStatus,
            'hold_reason' => $holdReason,
            'blocking_reason' => $blockingReason,
            'requires_cfo_override' => in_array($creditCheckStatus, ['Blocked_Overdue', 'Blocked_Limit', 'Blocked_EPC'], true),
        ];
    }

    /**
     * Create a Module 10 Sales Order passing SO-01..SO-13 governance gates.
     */
    public static function createM4SalesOrder(array $data, array $user): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();

        $supplyType = trim((string) ($data['supply_type'] ?? 'New_Equipment'));
        if (!isset(self::SUPPLY_TYPES[$supplyType])) {
            throw new InvalidArgumentException("Invalid supply type '{$supplyType}'.");
        }
        $supplyCfg = self::SUPPLY_TYPES[$supplyType];

        if (empty($data['customer_id'])) {
            throw new InvalidArgumentException('Customer is required.');
        }
        if (empty($data['items']) || !is_array($data['items'])) {
            throw new InvalidArgumentException('At least one product line item is required.');
        }

        $customer = Customer::find((int) $data['customer_id']);
        if (!$customer) {
            throw new InvalidArgumentException('Selected customer does not exist.');
        }

        // SO-05 (Gate 1.2): Hard Customer PO Verification Gate (Branch_Transfer is exempt)
        $poNumber = trim((string) ($data['customer_po_number'] ?? ''));
        $poDate = trim((string) ($data['customer_po_date'] ?? ''));
        $poFileName = trim((string) ($data['customer_po_file_name'] ?? ''));
        $poFileData = trim((string) ($data['customer_po_file_data'] ?? ''));
        $poExempt = (bool) $supplyCfg['po_exempt'];

        if (!$poExempt && ($poNumber === '' || $poFileName === '')) {
            throw new InvalidArgumentException(
                'Gate 1.2 Blocked (SO-05): Verified Customer PO Number and uploaded PO attachment are mandatory for ' .
                $supplyCfg['label'] . ' orders.'
            );
        }

        // SO-03 / SO-04: State & GSTIN validation + vault persistence
        $placeStateCode = strtoupper(trim((string) ($data['place_of_supply_code'] ?? '')));
        $placeStateName = trim((string) ($data['place_of_supply_state'] ?? ''));
        $buyerGstin = strtoupper(trim((string) ($data['buyer_gstin'] ?? '')));

        if (!$poExempt && ($placeStateName === '' || $placeStateCode === '')) {
            throw new InvalidArgumentException('Place of Supply state is required (SO-03).');
        }
        if ($buyerGstin !== '' && $placeStateCode !== '') {
            self::saveCustomerStateGstin(
                (int) $customer['id'],
                $placeStateCode,
                $placeStateName ?: $placeStateCode,
                $buyerGstin,
                !empty($data['save_gstin_default'])
            );
        }

        // SO-08: Reverse Logistics / Buyback validation
        $hasBuyback = !empty($data['has_buyback']);
        $buybackModel = trim((string) ($data['buyback_old_equipment_model'] ?? ''));
        $buybackQty = max(1, (int) ($data['buyback_qty'] ?? 1));
        $buybackCredit = round(max(0.0, (float) ($data['buyback_scrap_credit'] ?? 0)), 2);
        if ($hasBuyback && $buybackModel === '') {
            throw new InvalidArgumentException('Buyback old equipment model / rating is required when buyback is checked (SO-08).');
        }

        // SO-09: Solar EPC milestones
        $isSolarEpc = ($supplyType === 'Solar_EPC') || !empty($data['is_solar_epc']);
        $epcMilestones = $isSolarEpc ? self::normalizeEpcMilestones($data['epc_milestones'] ?? []) : [];

        // 1. Verify stock availability and fetch authoritative DB products
        $verifiedProducts = OrderService::verifyStockAvailability($data['items']);
        $enrichedRawItems = [];
        foreach ($data['items'] as $raw) {
            $pid = (int) ($raw['product_id'] ?? 0);
            $p = $verifiedProducts[$pid];
            $unitPrice = (isset($raw['unit_price']) && $raw['unit_price'] !== '')
                ? (float) $raw['unit_price']
                : (float) $p['selling_price'];
            $enrichedRawItems[] = [
                'product_id' => (int) $p['id'],
                'product_name' => $p['name'],
                'sku' => $p['sku'],
                'quantity' => (int) ($raw['quantity'] ?? 0),
                'unit_price' => $unitPrice,
                'tax_rate' => (float) ($raw['tax_rate'] ?? $p['tax_rate'] ?? 18.0),
                'target_site_code' => trim((string) ($raw['target_site_code'] ?? '')) ?: null,
                'target_site_name' => trim((string) ($raw['target_site_name'] ?? '')) ?: null,
            ];
        }

        // 2. Calculate authoritative catalog totals
        $discountAmount = round(max(0.0, (float) ($data['discount_amount'] ?? 0)), 2);
        $calc = OrderService::calculateAuthoritativeTotals($enrichedRawItems, $discountAmount);
        $enrichedItems = $calc['items'];

        // SO-13: Zero-Value / Opex treatment zeroes commercial revenue totals while preserving cost allocation value
        $isZeroValueOpex = (bool) $supplyCfg['zero_value_opex'] || !empty($data['is_zero_value_opex']);
        $orderSubtotal = $isZeroValueOpex ? 0.0 : $calc['subtotal'];
        $orderTax = $isZeroValueOpex ? 0.0 : $calc['tax_amount'];
        $orderDiscount = $isZeroValueOpex ? 0.0 : $calc['discount_amount'];
        $orderGrandTotal = $isZeroValueOpex ? 0.0 : $calc['grand_total'];

        // SO-10: Credit Control Screening
        $screening = self::screenCredit((int) $customer['id'], $orderGrandTotal, $supplyType, $isZeroValueOpex);

        $manualHoldReason = trim((string) ($data['manual_hold_reason'] ?? ''));
        $now = date('Y-m-d H:i:s');
        $orderNumber = 'SO-' . date('Ymd') . '-' . strtoupper(substr(md5(uniqid('', true)), 0, 4));

        // Determine release vs Gate 1.4 / EPC / Manual Hold state
        $shouldHold = $manualHoldReason !== '' || !empty($screening['hold_reason']);
        $holdReason = $manualHoldReason !== '' ? $manualHoldReason : ($screening['hold_reason'] ?? null);
        $status = $shouldHold ? 'on_hold' : OrderService::STATUS_APPROVED;

        $pdo->beginTransaction();
        try {
            $orderId = Order::insert([
                'order_number' => $orderNumber,
                'customer_id' => (int) $customer['id'],
                'customer_name' => $customer['name'],
                'status' => $status,
                'subtotal' => $orderSubtotal,
                'tax_amount' => $orderTax,
                'discount_amount' => $orderDiscount,
                'grand_total' => $orderGrandTotal,
                'created_by_id' => (int) ($user['id'] ?? 1),
                'created_by_name' => (string) ($user['name'] ?? 'System'),
                'approved_by_id' => $status === OrderService::STATUS_APPROVED ? (int) ($user['id'] ?? 1) : null,
                'approved_by_name' => $status === OrderService::STATUS_APPROVED ? (string) ($user['name'] ?? 'System') : null,
                'notes' => trim((string) ($data['notes'] ?? '')) ?: null,
                'supply_type' => $supplyType,
                'is_zero_value_opex' => $isZeroValueOpex ? 1 : 0,
                'source_quotation_id' => !empty($data['source_quotation_id']) ? (int) $data['source_quotation_id'] : null,
                'source_quotation_number' => trim((string) ($data['source_quotation_number'] ?? '')) ?: null,
                'place_of_supply_state_id' => !empty($data['place_of_supply_state_id']) ? (int) $data['place_of_supply_state_id'] : null,
                'place_of_supply_state' => $placeStateName ?: null,
                'place_of_supply_code' => $placeStateCode ?: null,
                'buyer_gstin' => $buyerGstin ?: null,
                'consignee_name' => trim((string) ($data['consignee_name'] ?? $customer['company'] ?? $customer['name'])),
                'consignee_address' => trim((string) ($data['consignee_address'] ?? $customer['address'] ?? '')) ?: null,
                'consignee_city' => trim((string) ($data['consignee_city'] ?? '')) ?: null,
                'consignee_state' => trim((string) ($data['consignee_state'] ?? $placeStateName)) ?: null,
                'consignee_pincode' => trim((string) ($data['consignee_pincode'] ?? $customer['pincode'] ?? '')) ?: null,
                'consignee_contact' => trim((string) ($data['consignee_contact'] ?? $customer['name'])),
                'consignee_phone' => trim((string) ($data['consignee_phone'] ?? $customer['phone'] ?? '')) ?: null,
                'payment_terms' => trim((string) ($data['payment_terms'] ?? '100% Against Delivery / 30 Days')),
                'customer_po_number' => $poExempt && $poNumber === '' ? ('INT-XFER-' . date('Ymd')) : $poNumber,
                'customer_po_date' => $poDate ?: date('Y-m-d'),
                'customer_po_file_name' => $poExempt && $poFileName === '' ? 'Internal-Branch-Transfer-Memo.pdf' : $poFileName,
                'customer_po_file_data' => $poFileData ?: null,
                'po_verified' => 1,
                'delivery_mode' => trim((string) ($data['delivery_mode'] ?? 'Site_Delivery')),
                'installation_scope' => trim((string) ($data['installation_scope'] ?? 'AVO_Scope')),
                'has_buyback' => $hasBuyback ? 1 : 0,
                'is_solar_epc' => $isSolarEpc ? 1 : 0,
                'epc_milestones_json' => $isSolarEpc ? json_encode($epcMilestones) : null,
                'credit_check_status' => $screening['credit_check_status'],
                'credit_limit_snapshot' => $screening['credit_limit'],
                'outstanding_snapshot' => $screening['current_outstanding'],
                'overdue_amount_snapshot' => $screening['overdue_amount'],
                'projected_exposure' => $screening['projected_exposure'],
                'is_on_hold' => $shouldHold ? 1 : 0,
                'hold_reason' => $holdReason,
                'hold_started_at' => $shouldHold ? $now : null,
                'tally_sync_status' => $status === OrderService::STATUS_APPROVED ? 'pending' : 'on_hold',
                'released_for_dispatch' => $status === OrderService::STATUS_APPROVED ? 1 : 0,
                'released_at' => $status === OrderService::STATUS_APPROVED ? $now : null,
                'recurring_source_ref' => trim((string) ($data['recurring_source_ref'] ?? '')) ?: null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($enrichedItems as $item) {
                OrderItem::insert([
                    'order_id' => $orderId,
                    'product_id' => $item['product_id'],
                    'product_name' => $item['product_name'],
                    'sku' => $item['sku'],
                    'quantity' => $item['quantity'],
                    'unit_price' => $isZeroValueOpex ? 0.00 : $item['unit_price'],
                    'tax_rate' => $isZeroValueOpex ? 0.00 : $item['tax_rate'],
                    'tax_amount' => $isZeroValueOpex ? 0.00 : $item['tax_amount'],
                    'line_total' => $isZeroValueOpex ? 0.00 : $item['line_total'],
                    'target_site_code' => $item['target_site_code'],
                    'target_site_name' => $item['target_site_name'],
                ]);
            }

            if ($hasBuyback) {
                $bbStmt = $pdo->prepare(
                    "INSERT INTO so_buyback_commitments
                     (order_id, old_equipment_model, buyback_qty, scrap_credit_amount, custody_status, pickup_notes, created_at, updated_at)
                     VALUES (?, ?, ?, ?, 'Pending_Pickup', ?, ?, ?)"
                );
                $bbStmt->execute([
                    $orderId,
                    $buybackModel,
                    $buybackQty,
                    $buybackCredit,
                    trim((string) ($data['buyback_notes'] ?? '')) ?: null,
                    $now,
                    $now,
                ]);
            }

            if ($shouldHold) {
                self::openHoldPeriod(
                    $pdo,
                    $orderId,
                    (string) $holdReason,
                    (string) ($data['manual_hold_notes'] ?? $screening['blocking_reason'] ?? 'Automated Gate 1.4 Hold'),
                    $user,
                    $now
                );
            } else {
                self::commitOrderReleaseEffects($pdo, $orderId, $user);
            }

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log(
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'System'),
            (string) ($user['role'] ?? 'sales'),
            'CREATE_M4_SALES_ORDER',
            'Order',
            (string) $orderId,
            null,
            [
                'order_number' => $orderNumber,
                'supply_type' => $supplyType,
                'status' => $status,
                'credit_check_status' => $screening['credit_check_status'],
                'grand_total' => $orderGrandTotal,
                'is_zero_value_opex' => $isZeroValueOpex,
            ]
        );

        return self::getOrderM4Detail($orderId);
    }

    /**
     * SO-02: Generate synthetic recurring SOs for active Recurring_AMC / Rental_Opex orders in current billing cycle.
     */
    public static function generateRecurringSyntheticSOs(array $user, array $input = []): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $cycle = trim((string) ($input['billing_period'] ?? date('Y-m')));
        $targetOrderId = !empty($input['source_order_id']) ? (int) $input['source_order_id'] : null;

        $sql = "SELECT * FROM orders
                WHERE supply_type IN ('Recurring_AMC', 'Rental_Opex')
                  AND (recurring_source_ref IS NULL OR recurring_source_ref = '')
                  AND status IN ('approved', 'invoiced')";
        $params = [];
        if ($targetOrderId) {
            $sql .= " AND id = ?";
            $params[] = $targetOrderId;
        }
        $sql .= " ORDER BY id DESC";

        $stmt = $pdo->prepare($sql);
        $stmt->execute($params);
        $templates = $stmt->fetchAll(PDO::FETCH_ASSOC);

        if (empty($templates)) {
            return [
                'billing_period' => $cycle,
                'created_count' => 0,
                'skipped_count' => 0,
                'orders' => [],
                'message' => 'No base Recurring_AMC or Rental_Opex Sales Orders exist yet. Create one first to enroll it in automated synthetic billing.',
            ];
        }

        $created = [];
        $skipped = 0;

        foreach ($templates as $tpl) {
            $refKey = "REC-{$tpl['id']}-{$cycle}";
            $dupStmt = $pdo->prepare('SELECT id FROM orders WHERE recurring_source_ref = ? LIMIT 1');
            $dupStmt->execute([$refKey]);
            if ($dupStmt->fetchColumn()) {
                $skipped++;
                continue;
            }

            $itemStmt = $pdo->prepare('SELECT * FROM order_items WHERE order_id = ?');
            $itemStmt->execute([$tpl['id']]);
            $tplItems = $itemStmt->fetchAll(PDO::FETCH_ASSOC);
            if (empty($tplItems)) {
                $skipped++;
                continue;
            }

            $itemsPayload = array_map(static fn($it) => [
                'product_id' => (int) $it['product_id'],
                'quantity' => (int) $it['quantity'],
                'unit_price' => (float) $it['unit_price'],
                'tax_rate' => (float) $it['tax_rate'],
                'target_site_code' => $it['target_site_code'] ?? null,
                'target_site_name' => $it['target_site_name'] ?? null,
            ], $tplItems);

            try {
                $newOrder = self::createM4SalesOrder([
                    'supply_type' => $tpl['supply_type'],
                    'customer_id' => (int) $tpl['customer_id'],
                    'items' => $itemsPayload,
                    'discount_amount' => (float) ($tpl['discount_amount'] ?? 0),
                    'place_of_supply_state_id' => $tpl['place_of_supply_state_id'] ?? null,
                    'place_of_supply_state' => $tpl['place_of_supply_state'] ?: 'Maharashtra',
                    'place_of_supply_code' => $tpl['place_of_supply_code'] ?: 'MH',
                    'buyer_gstin' => $tpl['buyer_gstin'] ?? '',
                    'consignee_name' => $tpl['consignee_name'] ?? $tpl['customer_name'],
                    'consignee_address' => $tpl['consignee_address'] ?? '',
                    'consignee_city' => $tpl['consignee_city'] ?? '',
                    'consignee_state' => $tpl['consignee_state'] ?? '',
                    'consignee_pincode' => $tpl['consignee_pincode'] ?? '',
                    'consignee_contact' => $tpl['consignee_contact'] ?? '',
                    'consignee_phone' => $tpl['consignee_phone'] ?? '',
                    'payment_terms' => $tpl['payment_terms'] ?: 'Monthly Recurring Auto-Bill',
                    'customer_po_number' => ($tpl['customer_po_number'] ?: ('AMC-' . $tpl['id'])) . "/{$cycle}",
                    'customer_po_date' => date('Y-m-d'),
                    'customer_po_file_name' => $tpl['customer_po_file_name'] ?: "Recurring-Schedule-{$cycle}.pdf",
                    'delivery_mode' => $tpl['delivery_mode'] ?: 'Site_Delivery',
                    'installation_scope' => $tpl['installation_scope'] ?: 'AVO_Scope',
                    'notes' => "Synthetic Recurring SO ({$cycle}) cloned from {$tpl['order_number']}",
                    'recurring_source_ref' => $refKey,
                ], $user);
                $created[] = $newOrder;
            } catch (\Throwable $e) {
                $skipped++;
            }
        }

        return [
            'billing_period' => $cycle,
            'created_count' => count($created),
            'skipped_count' => $skipped,
            'orders' => $created,
            'message' => count($created) > 0
                ? sprintf('Generated %d synthetic recurring SO(s) for %s (%d skipped/already billed).', count($created), $cycle, $skipped)
                : sprintf('All eligible recurring contracts (%d) already have synthetic SOs for %s.', $skipped, $cycle),
        ];
    }

    /**
     * SO-10 & SO-09: CFO Cryptographic Credit / Overdue / Solar EPC Override & Release.
     */
    public static function cfoOverrideOrder(int $orderId, string $reason, array $user): array
    {
        self::ensureSchema();
        $roleType = (string) ($user['role_type'] ?? '');
        $level = (string) ($user['level'] ?? $user['hierarchy_level'] ?? '');
        $legacyRole = strtolower((string) ($user['role'] ?? ''));

        $isAuthorizedCfo = ($roleType === 'Finance' && $level === 'L3')
            || in_array($roleType, ['Executive', 'Admin'], true)
            || $legacyRole === 'admin';

        if (!$isAuthorizedCfo) {
            throw new RuntimeException('Forbidden: Cryptographic Credit Override / EPC Sign-off requires L3 Finance (CFO), Executive, or Admin.', 403);
        }

        $reason = trim($reason);
        if (strlen($reason) < 10) {
            throw new InvalidArgumentException('Audit justification must be at least 10 characters.');
        }

        $order = Order::findWithItems($orderId);
        if (!$order) {
            throw new RuntimeException("Order {$orderId} not found.");
        }
        if ($order['status'] === OrderService::STATUS_INVOICED || $order['status'] === OrderService::STATUS_REJECTED) {
            throw new InvalidArgumentException("Cannot override an order in '{$order['status']}' status.");
        }
        if (!$order['is_on_hold'] && $order['status'] === OrderService::STATUS_APPROVED) {
            throw new InvalidArgumentException('Order is already approved and released.');
        }

        OrderService::verifyStockAvailability($order['items']);

        $now = date('Y-m-d H:i:s');
        $hashPayload = implode('|', [
            $order['order_number'],
            $order['customer_id'],
            number_format((float) $order['grand_total'], 2, '.', ''),
            $user['id'] ?? 1,
            $reason,
            $now,
        ]);
        $cryptoHash = hash('sha256', $hashPayload);

        $pdo = Database::getConnection();
        $pdo->beginTransaction();
        try {
            $closedDays = self::closeOpenHoldPeriods($pdo, $orderId, $user, $now);

            $updateFields = [
                'status' => OrderService::STATUS_APPROVED,
                'is_on_hold' => 0,
                'hold_reason' => null,
                'total_hold_days' => (int) ($order['total_hold_days'] ?? 0) + $closedDays,
                'credit_check_status' => 'CFO_Overridden',
                'cfo_override_by_id' => (int) ($user['id'] ?? 1),
                'cfo_override_by_name' => (string) ($user['name'] ?? 'CFO'),
                'cfo_override_reason' => $reason,
                'cfo_override_hash' => $cryptoHash,
                'cfo_override_at' => $now,
                'approved_by_id' => (int) ($user['id'] ?? 1),
                'approved_by_name' => (string) ($user['name'] ?? 'CFO'),
                'released_for_dispatch' => 1,
                'released_at' => $now,
                'updated_at' => $now,
            ];

            if (!empty($order['is_solar_epc'])) {
                $updateFields['cfo_epc_approved_by'] = (string) ($user['name'] ?? 'CFO');
                $updateFields['cfo_epc_approved_at'] = $now;
            }

            Order::update($orderId, $updateFields);
            self::commitOrderReleaseEffects($pdo, $orderId, $user);

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log(
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'CFO'),
            (string) ($user['role'] ?? 'admin'),
            'CFO_CREDIT_OVERRIDE',
            'Order',
            (string) $orderId,
            [
                'status' => $order['status'],
                'credit_check_status' => $order['credit_check_status'] ?? null,
            ],
            [
                'status' => OrderService::STATUS_APPROVED,
                'credit_check_status' => 'CFO_Overridden',
                'cfo_override_hash' => $cryptoHash,
                'reason' => $reason,
            ]
        );

        return self::getOrderM4Detail($orderId);
    }

    /**
     * SO-12: Place an active Sales Order onto a tracked Hold Period (e.g., PO Revision, Site Not Ready).
     */
    public static function placeHold(int $orderId, string $holdReason, string $notes, array $user): array
    {
        self::ensureSchema();
        $order = Order::find($orderId);
        if (!$order) {
            throw new RuntimeException("Order {$orderId} not found.");
        }
        if (in_array($order['status'], [OrderService::STATUS_INVOICED, OrderService::STATUS_REJECTED], true)) {
            throw new InvalidArgumentException("Cannot place hold on an order with status '{$order['status']}'.");
        }
        if (!empty($order['released_for_dispatch']) && $order['status'] === OrderService::STATUS_APPROVED) {
            // Allow administrative/PO revision pause before invoicing, logging cleanly
        }

        $holdReason = trim($holdReason) ?: 'PO_Revision';
        $now = date('Y-m-d H:i:s');
        $pdo = Database::getConnection();

        $pdo->beginTransaction();
        try {
            $closedDays = self::closeOpenHoldPeriods($pdo, $orderId, $user, $now);
            self::openHoldPeriod($pdo, $orderId, $holdReason, $notes ?: 'Manual SLA Hold triggered', $user, $now);

            Order::update($orderId, [
                'status' => 'on_hold',
                'is_on_hold' => 1,
                'hold_reason' => $holdReason,
                'hold_started_at' => $now,
                'total_hold_days' => (int) ($order['total_hold_days'] ?? 0) + $closedDays,
                'updated_at' => $now,
            ]);

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        AuditLog::log(
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'System'),
            (string) ($user['role'] ?? 'sales'),
            'PLACE_SO_HOLD',
            'Order',
            (string) $orderId,
            ['status' => $order['status']],
            ['status' => 'on_hold', 'hold_reason' => $holdReason, 'notes' => $notes]
        );

        return self::getOrderM4Detail($orderId);
    }

    /**
     * SO-12: Release a non-credit Hold Period (e.g., PO Revision) cleanly.
     * Credit / Overdue / Solar EPC holds MUST go through CFO Cryptographic Override.
     */
    public static function releaseHold(int $orderId, array $data, array $user): array
    {
        self::ensureSchema();
        $order = Order::findWithItems($orderId);
        if (!$order) {
            throw new RuntimeException("Order {$orderId} not found.");
        }
        if (!$order['is_on_hold'] && $order['status'] !== 'on_hold') {
            throw new InvalidArgumentException('Order is not currently on hold.');
        }

        $currentCreditStatus = (string) ($order['credit_check_status'] ?? 'Cleared');
        $currentHoldReason = (string) ($order['hold_reason'] ?? '');
        if (
            in_array($currentCreditStatus, ['Blocked_Overdue', 'Blocked_Limit', 'Blocked_EPC'], true)
            || in_array($currentHoldReason, ['Credit_Exposure', 'Overdue_Invoice', 'CFO_EPC_Signoff'], true)
        ) {
            throw new InvalidArgumentException(
                'Credit, Overdue, and Solar EPC holds cannot be bypassed via standard release. Use CFO Cryptographic Override (SO-10).'
            );
        }

        $now = date('Y-m-d H:i:s');
        $pdo = Database::getConnection();
        $alreadyCommittedRelease = !empty($order['released_for_dispatch']);

        $newPoNumber = trim((string) ($data['customer_po_number'] ?? $order['customer_po_number'] ?? ''));

        $pdo->beginTransaction();
        try {
            $closedDays = self::closeOpenHoldPeriods($pdo, $orderId, $user, $now);

            $screening = self::screenCredit(
                (int) $order['customer_id'],
                (float) $order['grand_total'],
                (string) ($order['supply_type'] ?? 'New_Equipment'),
                !empty($order['is_zero_value_opex'])
            );

            if (!empty($screening['hold_reason'])) {
                self::openHoldPeriod($pdo, $orderId, $screening['hold_reason'], (string) $screening['blocking_reason'], $user, $now);
                Order::update($orderId, [
                    'status' => 'on_hold',
                    'is_on_hold' => 1,
                    'hold_reason' => $screening['hold_reason'],
                    'hold_started_at' => $now,
                    'total_hold_days' => (int) ($order['total_hold_days'] ?? 0) + $closedDays,
                    'credit_check_status' => $screening['credit_check_status'],
                    'customer_po_number' => $newPoNumber,
                    'updated_at' => $now,
                ]);
            } else {
                if (!$alreadyCommittedRelease) {
                    OrderService::verifyStockAvailability($order['items']);
                }
                Order::update($orderId, [
                    'status' => OrderService::STATUS_APPROVED,
                    'is_on_hold' => 0,
                    'hold_reason' => null,
                    'total_hold_days' => (int) ($order['total_hold_days'] ?? 0) + $closedDays,
                    'credit_check_status' => $screening['credit_check_status'],
                    'customer_po_number' => $newPoNumber,
                    'released_for_dispatch' => 1,
                    'released_at' => $order['released_at'] ?: $now,
                    'approved_by_id' => $order['approved_by_id'] ?: (int) ($user['id'] ?? 1),
                    'approved_by_name' => $order['approved_by_name'] ?: (string) ($user['name'] ?? 'System'),
                    'updated_at' => $now,
                ]);
                if (!$alreadyCommittedRelease) {
                    self::commitOrderReleaseEffects($pdo, $orderId, $user);
                }
            }

            $pdo->commit();
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        return self::getOrderM4Detail($orderId);
    }

    /**
     * Paginated M4 Register enriched with Net SLA Aging & summary KPIs.
     */
    public static function getOrdersM4(int $page = 1, int $limit = 20, array $filters = []): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $limit = max(1, min(20, $limit));
        $page = max(1, $page);
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $params = [];

        if (!empty($filters['status'])) {
            $where[] = 'status = ?';
            $params[] = trim((string) $filters['status']);
        }
        if (!empty($filters['supply_type'])) {
            $where[] = 'supply_type = ?';
            $params[] = trim((string) $filters['supply_type']);
        }
        if (!empty($filters['search'])) {
            $q = '%' . trim((string) $filters['search']) . '%';
            $where[] = '(order_number LIKE ? OR customer_name LIKE ? OR customer_po_number LIKE ? OR buyer_gstin LIKE ?)';
            array_push($params, $q, $q, $q, $q);
        }

        $whereSql = implode(' AND ', $where);
        $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE {$whereSql}");
        $cntStmt->execute($params);
        $total = (int) $cntStmt->fetchColumn();

        $dataStmt = $pdo->prepare("SELECT * FROM orders WHERE {$whereSql} ORDER BY id DESC LIMIT {$limit} OFFSET {$offset}");
        $dataStmt->execute($params);
        $rows = $dataStmt->fetchAll(PDO::FETCH_ASSOC);

        $holdMap = self::fetchHoldPeriodsForOrders($pdo, array_column($rows, 'id'));
        $buybackMap = self::fetchBuybacksForOrders($pdo, array_column($rows, 'id'));

        foreach ($rows as &$row) {
            $oid = (int) $row['id'];
            $sla = self::computeSlaMetrics($row, $holdMap[$oid] ?? []);
            $row['sla'] = $sla;
            $row['buyback'] = $buybackMap[$oid] ?? null;
        }
        unset($row);

        $summaryStmt = $pdo->query(
            "SELECT
                COUNT(*) AS total_orders,
                SUM(CASE WHEN is_on_hold = 1 OR status = 'on_hold' THEN 1 ELSE 0 END) AS on_hold_count,
                SUM(CASE WHEN is_zero_value_opex = 1 THEN 1 ELSE 0 END) AS zero_value_count,
                SUM(CASE WHEN is_solar_epc = 1 THEN 1 ELSE 0 END) AS solar_epc_count,
                SUM(CASE WHEN tally_sync_status IN ('queued', 'retrying', 'failed') THEN 1 ELSE 0 END) AS tally_pending_count
             FROM orders"
        );
        $summary = $summaryStmt->fetch(PDO::FETCH_ASSOC) ?: [];
        $summary['tally_online'] = self::isTallyOnline($pdo) ? 1 : 0;

        // Compute global >7d active hold watchlist count
        $watchlistRows = $pdo->query("SELECT * FROM orders WHERE is_on_hold = 1 OR status = 'on_hold'")->fetchAll(PDO::FETCH_ASSOC);
        $wlHoldMap = self::fetchHoldPeriodsForOrders($pdo, array_column($watchlistRows, 'id'));
        $watchlistCount = 0;
        foreach ($watchlistRows as $wr) {
            $sla = self::computeSlaMetrics($wr, $wlHoldMap[(int) $wr['id']] ?? []);
            if ($sla['sla_watchlist']) {
                $watchlistCount++;
            }
        }
        $summary['watchlist_alerts'] = $watchlistCount;

        return [
            'data' => $rows,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
            'summary' => $summary,
        ];
    }

    /**
     * Detailed Order View enriched with M4 Hold History, Buyback, Tally Outbox, Asset Allocations & Live Credit Screening.
     */
    public static function getOrderM4Detail(int $orderId): ?array
    {
        self::ensureSchema();
        $order = Order::findWithItems($orderId);
        if (!$order) {
            return null;
        }
        $pdo = Database::getConnection();

        $holdStmt = $pdo->prepare('SELECT * FROM so_hold_periods WHERE order_id = ? ORDER BY id DESC');
        $holdStmt->execute([$orderId]);
        $holdPeriods = $holdStmt->fetchAll(PDO::FETCH_ASSOC);

        $bbStmt = $pdo->prepare('SELECT * FROM so_buyback_commitments WHERE order_id = ? LIMIT 1');
        $bbStmt->execute([$orderId]);
        $buyback = $bbStmt->fetch(PDO::FETCH_ASSOC) ?: null;

        $tallyStmt = $pdo->prepare('SELECT * FROM so_tally_sync_queue WHERE order_id = ? ORDER BY id DESC');
        $tallyStmt->execute([$orderId]);
        $tallyQueue = $tallyStmt->fetchAll(PDO::FETCH_ASSOC);

        $allocStmt = $pdo->prepare('SELECT * FROM so_asset_allocations WHERE order_id = ? ORDER BY id ASC');
        $allocStmt->execute([$orderId]);
        $assetAllocations = $allocStmt->fetchAll(PDO::FETCH_ASSOC);

        $order['hold_periods'] = $holdPeriods;
        $order['buyback'] = $buyback;
        $order['tally_queue'] = $tallyQueue;
        $order['asset_allocations'] = $assetAllocations;
        $order['epc_milestones'] = !empty($order['epc_milestones_json'])
            ? (json_decode((string) $order['epc_milestones_json'], true) ?: [])
            : [];
        $order['sla'] = self::computeSlaMetrics($order, $holdPeriods);
        $order['live_credit_screening'] = self::screenCredit(
            (int) $order['customer_id'],
            (float) $order['grand_total'],
            (string) ($order['supply_type'] ?? 'New_Equipment'),
            !empty($order['is_zero_value_opex'])
        );

        return $order;
    }

    /**
     * SO-12: Net SLA Aging & Hold Watchlist Ledger.
     */
    public static function getHoldSlaWatchlist(int $page = 1, int $limit = 20): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $limit = max(1, min(20, $limit));
        $page = max(1, $page);
        $offset = ($page - 1) * $limit;

        $cnt = (int) $pdo->query("SELECT COUNT(*) FROM orders")->fetchColumn();
        $stmt = $pdo->prepare("SELECT * FROM orders ORDER BY is_on_hold DESC, id DESC LIMIT {$limit} OFFSET {$offset}");
        $stmt->execute();
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $holdMap = self::fetchHoldPeriodsForOrders($pdo, array_column($rows, 'id'));
        $enriched = [];
        foreach ($rows as $row) {
            $oid = (int) $row['id'];
            $periods = $holdMap[$oid] ?? [];
            $sla = self::computeSlaMetrics($row, $periods);
            $enriched[] = array_merge($row, [
                'sla' => $sla,
                'hold_periods' => $periods,
            ]);
        }

        return [
            'data' => $enriched,
            'pagination' => [
                'total' => $cnt,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => max(1, (int) ceil($cnt / $limit)),
            ],
        ];
    }

    /**
     * SO-11: Tally Outbox Queue & Network Outage Simulator.
     */
    public static function getTallyOutbox(int $page = 1, int $limit = 20, string $syncStatus = ''): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $limit = max(1, min(20, $limit));
        $page = max(1, $page);
        $offset = ($page - 1) * $limit;

        $where = '1=1';
        $params = [];
        if ($syncStatus !== '') {
            $where = 'q.sync_status = ?';
            $params[] = $syncStatus;
        }

        $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM so_tally_sync_queue q WHERE {$where}");
        $cntStmt->execute($params);
        $total = (int) $cntStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT q.*, o.customer_name, o.supply_type, o.grand_total, o.buyer_gstin
             FROM so_tally_sync_queue q
             LEFT JOIN orders o ON o.id = q.order_id
             WHERE {$where}
             ORDER BY q.id DESC
             LIMIT {$limit} OFFSET {$offset}"
        );
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $stats = $pdo->query(
            "SELECT
                SUM(CASE WHEN sync_status = 'queued' THEN 1 ELSE 0 END) AS queued_count,
                SUM(CASE WHEN sync_status = 'retrying' THEN 1 ELSE 0 END) AS retrying_count,
                SUM(CASE WHEN sync_status = 'synced' THEN 1 ELSE 0 END) AS synced_count,
                SUM(CASE WHEN sync_status = 'failed' THEN 1 ELSE 0 END) AS failed_count
             FROM so_tally_sync_queue"
        )->fetch(PDO::FETCH_ASSOC) ?: [];

        return [
            'data' => $rows,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
            'tally_online' => self::isTallyOnline($pdo),
            'stats' => $stats,
        ];
    }

    public static function setTallyOnline(bool $online, array $user): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $flag = $online ? 1 : 0;

        $cnt = (int) $pdo->query('SELECT COUNT(*) FROM site_settings')->fetchColumn();
        if ($cnt > 0) {
            $pdo->prepare('UPDATE site_settings SET tally_online = ?, updated_by_id = ?, updated_at = ?')
                ->execute([$flag, (int) ($user['id'] ?? 1), date('Y-m-d H:i:s')]);
        } else {
            $pdo->prepare('INSERT INTO site_settings (tally_online, updated_by_id) VALUES (?, ?)')
                ->execute([$flag, (int) ($user['id'] ?? 1)]);
        }

        AuditLog::log(
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'Admin'),
            (string) ($user['role'] ?? 'admin'),
            'TOGGLE_TALLY_CONNECTOR',
            'SiteSettings',
            'tally_online',
            null,
            ['tally_online' => $online]
        );

        return ['tally_online' => $online];
    }

    public static function flushTallyOutbox(array $user): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $online = self::isTallyOnline($pdo);

        $pendingStmt = $pdo->query("SELECT * FROM so_tally_sync_queue WHERE sync_status IN ('queued', 'retrying', 'failed') ORDER BY id ASC");
        $pending = $pendingStmt->fetchAll(PDO::FETCH_ASSOC);
        $now = date('Y-m-d H:i:s');

        if (empty($pending)) {
            return [
                'tally_online' => $online,
                'processed_count' => 0,
                'synced_count' => 0,
                'retried_count' => 0,
                'message' => 'Tally transactional outbox is empty — all vouchers are already synced.',
            ];
        }

        if (!$online) {
            $retried = 0;
            foreach ($pending as $row) {
                $nextRetry = (int) $row['retry_count'] + 1;
                $backoffMins = (int) pow(2, min($nextRetry, 5));
                $nextAt = date('Y-m-d H:i:s', time() + ($backoffMins * 60));

                $pdo->prepare(
                    "UPDATE so_tally_sync_queue
                     SET sync_status = 'retrying', retry_count = ?, next_retry_at = ?,
                         last_error = ?, updated_at = ?
                     WHERE id = ?"
                )->execute([
                    $nextRetry,
                    $nextAt,
                    "Tally Prime endpoint offline (Attempt #{$nextRetry}). Exponential backoff +{$backoffMins}m scheduled.",
                    $now,
                    $row['id'],
                ]);

                $pdo->prepare("UPDATE orders SET tally_sync_status = 'retrying' WHERE id = ?")
                    ->execute([$row['order_id']]);
                $retried++;
            }

            return [
                'tally_online' => false,
                'processed_count' => $retried,
                'synced_count' => 0,
                'retried_count' => $retried,
                'message' => "Tally Offline Outage Active: {$retried} voucher(s) incremented with exponential backoff and preserved safely in outbox.",
            ];
        }

        $synced = 0;
        foreach ($pending as $row) {
            $ref = 'TLY-' . date('Ymd') . '-' . str_pad((string) $row['id'], 4, '0', STR_PAD_LEFT);
            $pdo->prepare(
                "UPDATE so_tally_sync_queue
                 SET sync_status = 'synced', tally_voucher_ref = ?, synced_at = ?, last_error = NULL, next_retry_at = NULL, updated_at = ?
                 WHERE id = ?"
            )->execute([$ref, $now, $now, $row['id']]);

            $pdo->prepare("UPDATE orders SET tally_sync_status = 'synced' WHERE id = ?")
                ->execute([$row['order_id']]);
            $synced++;
        }

        AuditLog::log(
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'System'),
            (string) ($user['role'] ?? 'admin'),
            'FLUSH_TALLY_OUTBOX',
            'TallyQueue',
            'batch',
            null,
            ['synced_count' => $synced]
        );

        return [
            'tally_online' => true,
            'processed_count' => $synced,
            'synced_count' => $synced,
            'retried_count' => 0,
            'message' => "Tally Online Flush Complete: {$synced} voucher XML payload(s) committed to Tally Prime.",
        ];
    }

    /**
     * SO-13: Zero-Value & Opex Accounting Asset Allocation Ledger.
     */
    public static function getZeroValueOpexLedger(int $page = 1, int $limit = 20, string $supplyType = ''): array
    {
        self::ensureSchema();
        $pdo = Database::getConnection();
        $limit = max(1, min(20, $limit));
        $page = max(1, $page);
        $offset = ($page - 1) * $limit;

        $where = '1=1';
        $params = [];
        if ($supplyType !== '') {
            $where = 'a.supply_type = ?';
            $params[] = $supplyType;
        }

        $cntStmt = $pdo->prepare("SELECT COUNT(*) FROM so_asset_allocations a WHERE {$where}");
        $cntStmt->execute($params);
        $total = (int) $cntStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT a.*, o.status AS order_status, o.grand_total AS commercial_invoice_value
             FROM so_asset_allocations a
             LEFT JOIN orders o ON o.id = a.order_id
             WHERE {$where}
             ORDER BY a.id DESC
             LIMIT {$limit} OFFSET {$offset}"
        );
        $stmt->execute($params);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        return [
            'data' => $rows,
            'pagination' => [
                'total' => $total,
                'page' => $page,
                'limit' => $limit,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    // -------------------------------------------------------------------------
    // Internal Helper Functions (Modular, Zero Duplication)
    // -------------------------------------------------------------------------

    private static function commitOrderReleaseEffects(PDO $pdo, int $orderId, array $user): void
    {
        $order = Order::findWithItems($orderId);
        if (!$order) {
            return;
        }

        $isZeroValue = !empty($order['is_zero_value_opex']);
        $supplyType = (string) ($order['supply_type'] ?? 'New_Equipment');
        $treatment = self::SUPPLY_TYPES[$supplyType]['accounting_treatment'] ?? 'COMMERCIAL_GST_REVENUE';

        foreach ($order['items'] as $item) {
            $product = Product::find((int) $item['product_id']);
            if (!$product) {
                continue;
            }
            $beforeStock = (int) $product['stock_quantity'];
            $afterStock = $beforeStock - (int) $item['quantity'];

            Product::update($product['id'], [
                'stock_quantity' => $afterStock,
                'updated_at' => date('Y-m-d H:i:s'),
            ]);

            InventoryAuditService::recordMovement($pdo, [
                'product_id' => (int) $product['id'],
                'product_sku' => $product['sku'],
                'product_name' => $product['name'],
                'warehouse_id' => null,
                'movement_type' => $isZeroValue ? 'OPEX_ZERO_VALUE_ALLOCATION' : 'SALES_ORDER_ALLOCATION',
                'direction' => 'OUT',
                'moved_qty' => (int) $item['quantity'],
                'quantity_delta' => -(int) $item['quantity'],
                'stock_before' => $beforeStock,
                'stock_after' => $afterStock,
                'source_location' => 'Product Catalog Fulfillment Pool',
                'destination_location' => "Sales Order {$order['order_number']} ({$order['customer_name']})",
                'reference_type' => 'SalesOrder',
                'reference_id' => $order['order_number'],
                'reason' => $isZeroValue
                    ? "SO-13 {$supplyType} zero-value stock allocation ({$order['order_number']})"
                    : "Approved Sales Order {$order['order_number']} stock deduction",
                'unit_cost_snapshot' => (float) ($product['cost_price'] ?? 0),
                'performed_by_id' => (int) ($user['id'] ?? 1),
                'performed_by_name' => (string) ($user['name'] ?? 'System'),
                'performed_by_role' => (string) ($user['role'] ?? 'sales'),
            ]);

            if ($isZeroValue) {
                $unitCost = (float) ($product['cost_price'] ?? 0) > 0
                    ? (float) $product['cost_price']
                    : (float) ($product['selling_price'] ?? 0);

                $allocStmt = $pdo->prepare(
                    "INSERT INTO so_asset_allocations
                     (order_id, order_number, customer_id, customer_name, supply_type, product_id, product_name, sku, quantity, unit_cost_value, accounting_treatment, target_site_code, target_site_name, allocation_status, allocated_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?)"
                );
                $allocStmt->execute([
                    $orderId,
                    $order['order_number'],
                    (int) $order['customer_id'],
                    $order['customer_name'],
                    $supplyType,
                    (int) $product['id'],
                    $product['name'],
                    $product['sku'],
                    (int) $item['quantity'],
                    $unitCost,
                    $treatment,
                    $item['target_site_code'] ?? null,
                    $item['target_site_name'] ?? null,
                    date('Y-m-d H:i:s'),
                ]);
            }
        }

        if (!$isZeroValue && (float) $order['grand_total'] > 0) {
            $customer = Customer::find((int) $order['customer_id']);
            if ($customer) {
                Customer::update($customer['id'], [
                    'outstanding_balance' => round((float) $customer['outstanding_balance'] + (float) $order['grand_total'], 2),
                ]);
            }
        }

        CacheManager::delete('products:all');
        self::enqueueTallyVoucher($pdo, $order);
    }

    private static function enqueueTallyVoucher(PDO $pdo, array $order): void
    {
        $supplyType = (string) ($order['supply_type'] ?? 'New_Equipment');
        $voucherType = self::SUPPLY_TYPES[$supplyType]['voucher_type'] ?? 'Sales_Voucher';
        $xmlPayload = self::buildTallyXml($order, $voucherType);
        $online = self::isTallyOnline($pdo);
        $now = date('Y-m-d H:i:s');

        $stmt = $pdo->prepare(
            "INSERT INTO so_tally_sync_queue
             (order_id, order_number, voucher_type, xml_payload, sync_status, retry_count, next_retry_at, last_error, tally_voucher_ref, synced_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        );

        if ($online) {
            $tmpRef = 'TLY-' . date('Ymd') . '-' . strtoupper(substr(md5((string) $order['id'] . $now), 0, 5));
            $stmt->execute([
                (int) $order['id'],
                $order['order_number'],
                $voucherType,
                $xmlPayload,
                'synced',
                0,
                null,
                null,
                $tmpRef,
                $now,
                $now,
                $now,
            ]);
            $pdo->prepare("UPDATE orders SET tally_sync_status = 'synced' WHERE id = ?")->execute([$order['id']]);
        } else {
            $stmt->execute([
                (int) $order['id'],
                $order['order_number'],
                $voucherType,
                $xmlPayload,
                'queued',
                0,
                date('Y-m-d H:i:s', time() + 120),
                'Tally ERP Prime endpoint unreachable (Simulated Network Outage). Queued in durable outbox.',
                null,
                null,
                $now,
                $now,
            ]);
            $pdo->prepare("UPDATE orders SET tally_sync_status = 'queued' WHERE id = ?")->execute([$order['id']]);
        }
    }

    private static function buildTallyXml(array $order, string $voucherType): string
    {
        $esc = static fn(string $v): string => htmlspecialchars($v, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $tallyDate = date('Ymd', strtotime((string) ($order['created_at'] ?? 'now')));
        $amount = number_format((float) ($order['grand_total'] ?? 0), 2, '.', '');
        $voucherLabel = $voucherType === 'Opex_Asset_Transfer' ? 'Stock Journal' : 'Sales';

        $invNodes = '';
        foreach ($order['items'] ?? [] as $it) {
            $qty = (int) ($it['quantity'] ?? 0);
            $rate = number_format((float) ($it['unit_price'] ?? 0), 2, '.', '');
            $lineTot = number_format((float) ($it['line_total'] ?? 0), 2, '.', '');
            $itemName = $esc((string) ($it['product_name'] ?? 'Equipment'));
            $siteCode = $esc((string) ($it['target_site_code'] ?? 'MAIN-GODOWN'));
            $invNodes .= "      <ALLINVENTORYENTRIES.LIST>\n"
                . "        <STOCKITEMNAME>{$itemName}</STOCKITEMNAME>\n"
                . "        <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>\n"
                . "        <RATE>{$rate}</RATE>\n"
                . "        <AMOUNT>{$lineTot}</AMOUNT>\n"
                . "        <ACTUALQTY>{$qty} Nos</ACTUALQTY>\n"
                . "        <BILLEDQTY>{$qty} Nos</BILLEDQTY>\n"
                . "        <GODOWNNAME>{$siteCode}</GODOWNNAME>\n"
                . "      </ALLINVENTORYENTRIES.LIST>\n";
        }

        return "<ENVELOPE>\n"
            . "  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>\n"
            . "  <BODY><IMPORTDATA><REQUESTDATA><TALLYMESSAGE>\n"
            . "    <VOUCHER VCHTYPE=\"{$voucherLabel}\" ACTION=\"Create\">\n"
            . "      <DATE>{$tallyDate}</DATE>\n"
            . "      <VOUCHERNUMBER>" . $esc((string) $order['order_number']) . "</VOUCHERNUMBER>\n"
            . "      <REFERENCE>" . $esc((string) ($order['customer_po_number'] ?? $order['order_number'])) . "</REFERENCE>\n"
            . "      <PARTYLEDGERNAME>" . $esc((string) $order['customer_name']) . "</PARTYLEDGERNAME>\n"
            . "      <BASICBUYERNAME>" . $esc((string) ($order['consignee_name'] ?? $order['customer_name'])) . "</BASICBUYERNAME>\n"
            . "      <PARTYGSTIN>" . $esc((string) ($order['buyer_gstin'] ?? 'URP')) . "</PARTYGSTIN>\n"
            . "      <PLACEOFSUPPLY>" . $esc((string) ($order['place_of_supply_state'] ?? 'Maharashtra')) . "</PLACEOFSUPPLY>\n"
            . "      <ALLLEDGERENTRIES.LIST>\n"
            . "        <LEDGERNAME>" . $esc((string) $order['customer_name']) . "</LEDGERNAME>\n"
            . "        <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>\n"
            . "        <AMOUNT>-{$amount}</AMOUNT>\n"
            . "      </ALLLEDGERENTRIES.LIST>\n"
            . $invNodes
            . "    </VOUCHER>\n"
            . "  </TALLYMESSAGE></REQUESTDATA></IMPORTDATA></BODY>\n"
            . "</ENVELOPE>";
    }

    private static function isTallyOnline(PDO $pdo): bool
    {
        try {
            $val = $pdo->query('SELECT tally_online FROM site_settings LIMIT 1')->fetchColumn();
            return $val === false ? true : ((int) $val === 1);
        } catch (\Throwable $e) {
            return true;
        }
    }

    private static function openHoldPeriod(PDO $pdo, int $orderId, string $reason, string $notes, array $user, string $now): void
    {
        $pdo->prepare(
            "INSERT INTO so_hold_periods
             (order_id, hold_reason, hold_notes, started_at, created_by_id, created_by_name)
             VALUES (?, ?, ?, ?, ?, ?)"
        )->execute([
            $orderId,
            $reason,
            $notes ?: null,
            $now,
            (int) ($user['id'] ?? 1),
            (string) ($user['name'] ?? 'System'),
        ]);
    }

    private static function closeOpenHoldPeriods(PDO $pdo, int $orderId, array $user, string $now): int
    {
        $openStmt = $pdo->prepare('SELECT * FROM so_hold_periods WHERE order_id = ? AND released_at IS NULL');
        $openStmt->execute([$orderId]);
        $openRows = $openStmt->fetchAll(PDO::FETCH_ASSOC);

        $closedDays = 0;
        $nowTs = strtotime($now);
        foreach ($openRows as $row) {
            $startTs = strtotime((string) $row['started_at']) ?: $nowTs;
            $closedDays += max(0, (int) floor(($nowTs - $startTs) / 86400));
            $pdo->prepare('UPDATE so_hold_periods SET released_at = ?, released_by_id = ?, released_by_name = ? WHERE id = ?')
                ->execute([
                    $now,
                    (int) ($user['id'] ?? 1),
                    (string) ($user['name'] ?? 'System'),
                    $row['id'],
                ]);
        }

        return $closedDays;
    }

    private static function computeSlaMetrics(array $order, array $holdPeriods): array
    {
        $nowTs = time();
        $createdTs = strtotime((string) ($order['created_at'] ?? 'now')) ?: $nowTs;
        $grossSeconds = max(0, $nowTs - $createdTs);
        $grossAgeDays = round($grossSeconds / 86400, 1);

        $totalHoldSeconds = 0;
        $activeHoldSeconds = 0;
        foreach ($holdPeriods as $hp) {
            $startTs = strtotime((string) $hp['started_at']) ?: $nowTs;
            $endTs = !empty($hp['released_at']) ? (strtotime((string) $hp['released_at']) ?: $nowTs) : $nowTs;
            $dur = max(0, $endTs - $startTs);
            $totalHoldSeconds += $dur;
            if (empty($hp['released_at'])) {
                $activeHoldSeconds += $dur;
            }
        }

        if (empty($holdPeriods) && !empty($order['is_on_hold']) && !empty($order['hold_started_at'])) {
            $startTs = strtotime((string) $order['hold_started_at']) ?: $nowTs;
            $activeHoldSeconds = max(0, $nowTs - $startTs);
            $totalHoldSeconds = $activeHoldSeconds;
        }

        $holdDays = round($totalHoldSeconds / 86400, 1);
        $activeHoldDays = round($activeHoldSeconds / 86400, 1);
        $netOperatingAgingDays = max(0.0, round($grossAgeDays - $holdDays, 1));
        $slaWatchlist = (!empty($order['is_on_hold']) || ($order['status'] ?? '') === 'on_hold') && ($activeHoldDays > 7.0);

        return [
            'gross_age_days' => $grossAgeDays,
            'hold_days' => $holdDays,
            'active_hold_days' => $activeHoldDays,
            'net_operating_aging_days' => $netOperatingAgingDays,
            'sla_watchlist' => $slaWatchlist,
        ];
    }

    private static function fetchHoldPeriodsForOrders(PDO $pdo, array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
        $stmt = $pdo->prepare("SELECT * FROM so_hold_periods WHERE order_id IN ({$placeholders}) ORDER BY id DESC");
        $stmt->execute(array_values($orderIds));
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $map[(int) $row['order_id']][] = $row;
        }
        return $map;
    }

    private static function fetchBuybacksForOrders(PDO $pdo, array $orderIds): array
    {
        if (empty($orderIds)) {
            return [];
        }
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));
        $stmt = $pdo->prepare("SELECT * FROM so_buyback_commitments WHERE order_id IN ({$placeholders})");
        $stmt->execute(array_values($orderIds));
        $map = [];
        foreach ($stmt->fetchAll(PDO::FETCH_ASSOC) as $row) {
            $map[(int) $row['order_id']] = $row;
        }
        return $map;
    }

    private static function normalizeEpcMilestones(array $milestones): array
    {
        if (empty($milestones)) {
            return [
                ['stage' => 'Advance & Design Freeze', 'percent' => 30, 'trigger_event' => 'PO Receipt & CFO Sign-off'],
                ['stage' => 'Supply Dispatch (Inverter & PV Modules)', 'percent' => 40, 'trigger_event' => 'Waybill & Serial Scan'],
                ['stage' => 'Site Installation & Earthing', 'percent' => 20, 'trigger_event' => 'Field Site Completion Certificate'],
                ['stage' => 'Net-Metering & PG Test Handover', 'percent' => 10, 'trigger_event' => 'Final Commissioning Sign-off'],
            ];
        }

        $totalPct = 0.0;
        $cleaned = [];
        foreach ($milestones as $m) {
            $pct = round((float) ($m['percent'] ?? 0), 2);
            $stage = trim((string) ($m['stage'] ?? ''));
            if ($stage === '' || $pct <= 0) {
                continue;
            }
            $totalPct += $pct;
            $cleaned[] = [
                'stage' => $stage,
                'percent' => $pct,
                'trigger_event' => trim((string) ($m['trigger_event'] ?? 'Milestone Sign-off')),
            ];
        }

        if (empty($cleaned) || abs($totalPct - 100.0) > 0.5) {
            throw new InvalidArgumentException("Solar EPC milestone percentages must sum to 100% (currently {$totalPct}%).");
        }

        return $cleaned;
    }
}
