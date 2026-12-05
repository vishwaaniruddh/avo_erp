<?php

namespace App\Controllers;

use App\Core\Database;
use App\Core\Request;
use App\Services\SalesOrderM4Service;
use InvalidArgumentException;
use RuntimeException;

/**
 * Module 10: Sales Order & Credit Control Engine (M4) API Controller.
 */
class SalesOrderM4Controller extends BaseController
{
    public function index(Request $request): void
    {
        try {
            $page = max(1, (int) $request->query('page', 1));
            $limit = max(1, min(20, (int) $request->query('limit', 20)));
            $filters = [
                'status' => trim((string) $request->query('status', '')),
                'supply_type' => trim((string) $request->query('supply_type', '')),
                'search' => trim((string) $request->query('search', '')),
            ];
            $result = SalesOrderM4Service::getOrdersM4($page, $limit, $filters);
            $this->ok($result, 'Sales orders (M4) fetched successfully');
        } catch (\Throwable $e) {
            $this->serverError('Failed to fetch M4 sales orders', $e->getMessage());
        }
    }

    public function metadata(Request $request): void
    {
        try {
            SalesOrderM4Service::ensureSchema();
            $pdo = Database::getConnection();
            $states = $pdo->query("SELECT id, state_name AS name, state_code AS code FROM states WHERE status = 'active' ORDER BY state_name ASC")->fetchAll(\PDO::FETCH_ASSOC);
            $tallyOnlineVal = $pdo->query('SELECT tally_online FROM site_settings LIMIT 1')->fetchColumn();
            $this->ok([
                'supply_types' => SalesOrderM4Service::getSupplyTypeCatalog(),
                'states' => $states,
                'tally_online' => $tallyOnlineVal === false ? true : ((int) $tallyOnlineVal === 1),
            ], 'M4 Sales Order metadata loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to load M4 metadata', $e->getMessage());
        }
    }

    public function show(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            $detail = SalesOrderM4Service::getOrderM4Detail($id);
            if (!$detail) {
                $this->notFound("Sales Order with ID {$id} not found");
                return;
            }
            $this->ok($detail, 'Sales Order M4 details loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to load M4 order details', $e->getMessage());
        }
    }

    public function store(Request $request): void
    {
        try {
            $user = $request->getUser() ?? [];
            $order = SalesOrderM4Service::createM4SalesOrder($request->input(), $user);
            $this->created($order, 'Sales Order processed through Module 10 Gate 1 successfully');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->unprocessable($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to create M4 Sales Order', $e->getMessage());
        }
    }

    public function screenCredit(Request $request): void
    {
        try {
            $input = $request->input();
            $customerId = (int) ($input['customer_id'] ?? 0);
            $orderAmount = (float) ($input['order_amount'] ?? 0);
            $supplyType = trim((string) ($input['supply_type'] ?? 'New_Equipment'));
            $isZeroValue = !empty($input['is_zero_value_opex']);
            $res = SalesOrderM4Service::screenCredit($customerId, $orderAmount, $supplyType, $isZeroValue);
            $this->ok($res, 'Credit screening evaluated');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to run credit screening', $e->getMessage());
        }
    }

    public function getStateGstins(Request $request): void
    {
        try {
            $customerId = (int) $request->param('id');
            $gstins = SalesOrderM4Service::getCustomerStateGstins($customerId);
            $this->ok($gstins, 'Customer state GSTINs loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to fetch customer state GSTINs', $e->getMessage());
        }
    }

    public function saveStateGstin(Request $request): void
    {
        try {
            $customerId = (int) $request->param('id');
            $input = $request->input();
            $list = SalesOrderM4Service::saveCustomerStateGstin(
                $customerId,
                (string) ($input['state_code'] ?? ''),
                (string) ($input['state_name'] ?? ''),
                (string) ($input['gstin'] ?? ''),
                !empty($input['is_default'])
            );
            $this->ok($list, 'Buyer GSTIN saved to customer state vault');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to save customer state GSTIN', $e->getMessage());
        }
    }

    public function generateRecurring(Request $request): void
    {
        try {
            $user = $request->getUser() ?? [];
            $res = SalesOrderM4Service::generateRecurringSyntheticSOs($user, $request->input());
            $this->ok($res, $res['message'] ?? 'Recurring SO generation completed');
        } catch (\Throwable $e) {
            $this->serverError('Failed to generate synthetic recurring SOs', $e->getMessage());
        }
    }

    public function cfoOverride(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            $input = $request->input();
            $reason = (string) ($input['reason'] ?? '');
            $user = $request->getUser() ?? [];
            $order = SalesOrderM4Service::cfoOverrideOrder($id, $reason, $user);
            $this->ok($order, 'CFO cryptographic override recorded and Sales Order released');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->notFound($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to process CFO override', $e->getMessage());
        }
    }

    public function placeHold(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            $input = $request->input();
            $user = $request->getUser() ?? [];
            $order = SalesOrderM4Service::placeHold(
                $id,
                (string) ($input['hold_reason'] ?? 'PO_Revision'),
                (string) ($input['hold_notes'] ?? ''),
                $user
            );
            $this->ok($order, 'Sales Order placed on SLA Hold');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (RuntimeException $e) {
            $this->notFound($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to place hold', $e->getMessage());
        }
    }

    public function releaseHold(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            $user = $request->getUser() ?? [];
            $order = SalesOrderM4Service::releaseHold($id, $request->input(), $user);
            $this->ok($order, 'Hold period closed and order re-evaluated');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (RuntimeException $e) {
            $this->notFound($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError('Failed to release hold', $e->getMessage());
        }
    }

    public function slaWatchlist(Request $request): void
    {
        try {
            $page = max(1, (int) $request->query('page', 1));
            $limit = max(1, min(20, (int) $request->query('limit', 20)));
            $this->ok(SalesOrderM4Service::getHoldSlaWatchlist($page, $limit), 'SLA aging & hold watchlist loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to fetch SLA watchlist', $e->getMessage());
        }
    }

    public function tallyOutbox(Request $request): void
    {
        try {
            $page = max(1, (int) $request->query('page', 1));
            $limit = max(1, min(20, (int) $request->query('limit', 20)));
            $syncStatus = trim((string) $request->query('sync_status', ''));
            $this->ok(SalesOrderM4Service::getTallyOutbox($page, $limit, $syncStatus), 'Tally outbox queue loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to fetch Tally outbox', $e->getMessage());
        }
    }

    public function toggleTallyOnline(Request $request): void
    {
        try {
            $input = $request->input();
            $online = !empty($input['tally_online']);
            $user = $request->getUser() ?? [];
            $res = SalesOrderM4Service::setTallyOnline($online, $user);
            $this->ok($res, $online ? 'Tally ERP connector marked ONLINE' : 'Tally ERP connector switched to SIMULATED OFFLINE OUTAGE');
        } catch (\Throwable $e) {
            $this->serverError('Failed to toggle Tally connectivity state', $e->getMessage());
        }
    }

    public function flushTallyOutbox(Request $request): void
    {
        try {
            $user = $request->getUser() ?? [];
            $res = SalesOrderM4Service::flushTallyOutbox($user);
            $this->ok($res, $res['message'] ?? 'Tally outbox processed');
        } catch (\Throwable $e) {
            $this->serverError('Failed to flush Tally outbox', $e->getMessage());
        }
    }

    public function opexAllocations(Request $request): void
    {
        try {
            $page = max(1, (int) $request->query('page', 1));
            $limit = max(1, min(20, (int) $request->query('limit', 20)));
            $supplyType = trim((string) $request->query('supply_type', ''));
            $this->ok(SalesOrderM4Service::getZeroValueOpexLedger($page, $limit, $supplyType), 'Zero-Value & Opex allocations loaded');
        } catch (\Throwable $e) {
            $this->serverError('Failed to fetch Opex asset allocations', $e->getMessage());
        }
    }
}
