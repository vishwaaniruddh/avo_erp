<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\InventoryAuditService;
use App\Services\InventoryService;
use InvalidArgumentException;
use RuntimeException;

class InventoryController extends BaseController
{
    private InventoryService $service;

    public function __construct()
    {
        $this->service = new InventoryService();
    }

    public function getOverview(Request $request): void
    {
        $this->ok($this->service->getOverview($request->getUser() ?? []), 'Inventory overview fetched');
    }

    public function getWarehouses(Request $request): void
    {
        $this->ok($this->service->getWarehouses($request->getUser() ?? []), 'Warehouses fetched');
    }

    public function createWarehouse(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createWarehouse($request->input(), $request->getUser() ?? []), true, 'Warehouse created');
    }

    public function getBinStock(Request $request): void
    {
        $this->ok($this->service->getBinStock($request->getQueryParams(), $request->getUser() ?? []), 'Bin stock fetched');
    }

    public function adjustBinStock(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->adjustBinStock($request->input(), $request->getUser() ?? []), false, 'Bin stock adjusted');
    }

    public function getStockRequests(Request $request): void
    {
        $this->ok($this->service->getStockRequests($request->getQueryParams(), $request->getUser() ?? []), 'Stock requests fetched');
    }

    public function createStockRequest(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createStockRequest($request->input(), $request->getUser() ?? []), true, 'Stock request submitted');
    }

    public function decideStockRequest(Request $request): void
    {
        $id = (int)$request->param('id');
        $decision = (string)($request->input('decision') ?? 'APPROVE');
        $this->handleMutation(fn() => $this->service->decideStockRequest($id, $decision, $request->getUser() ?? []), false, 'Stock request processed');
    }

    public function getSparesCustody(Request $request): void
    {
        $this->ok($this->service->getSparesCustody($request->getQueryParams(), $request->getUser() ?? []), 'Engineer spares custody fetched');
    }

    public function issueSparesToEngineer(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->issueSparesToEngineer($request->input(), $request->getUser() ?? []), true, 'Spares issued to engineer');
    }

    public function settleEngineerSpares(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->settleEngineerSpares($id, $request->input(), $request->getUser() ?? []), false, 'Engineer spares custody settled');
    }

    public function getFatInspections(Request $request): void
    {
        $this->ok($this->service->getFatInspections($request->getQueryParams(), $request->getUser() ?? []), 'FAT inspections fetched');
    }

    public function submitFatDecision(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->submitFatDecision($id, $request->input(), $request->getUser() ?? []), false, 'FAT inspection decision recorded');
    }

    public function getDispatches(Request $request): void
    {
        $this->ok($this->service->getDispatches($request->getQueryParams(), $request->getUser() ?? []), 'Dispatches fetched');
    }

    public function createDispatch(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createOrImportDispatch($request->input(), $request->getUser() ?? []), true, 'Dispatch order queued');
    }

    public function scanSerialAndPack(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->scanSerialAndPack($id, $request->input(), $request->getUser() ?? []), false, 'Serial verified and Delivery Challan ready');
    }

    public function assignCourierDispatch(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->assignCourierDispatch($id, $request->input(), $request->getUser() ?? []), false, 'Shipment dispatched and LR bound');
    }

    public function updateTrackingOrPod(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->updateTrackingOrPod($id, $request->input(), $request->getUser() ?? []), false, 'Tracking / POD updated');
    }

    public function getRateCards(Request $request): void
    {
        $this->ok($this->service->getRateCards(), 'Freight rate cards fetched');
    }

    public function saveRateCard(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->saveRateCard($request->input(), $request->getUser() ?? []), true, 'Rate card saved');
    }

    public function getFreightLedger(Request $request): void
    {
        $this->ok($this->service->getFreightLedger($request->getQueryParams(), $request->getUser() ?? []), 'Freight ledger fetched');
    }

    public function saveFreightEntry(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createOrReconcileFreight($request->input(), $request->getUser() ?? []), false, 'Freight entry reconciled');
    }

    public function getClaims(Request $request): void
    {
        $this->ok($this->service->getClaims($request->getUser() ?? []), 'Transit loss claims fetched');
    }

    public function getCarrierScorecards(Request $request): void
    {
        $this->ok($this->service->getCarrierScorecards(), 'Carrier scorecards fetched');
    }

    public function createClaim(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createClaim($request->input(), $request->getUser() ?? []), true, 'Transit claim filed');
    }

    public function cfoWriteOffClaim(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->cfoWriteOffClaim($id, $request->input(), $request->getUser() ?? []), false, 'CFO cryptographic write-off authorized');
    }

    public function getExpenses(Request $request): void
    {
        $this->ok($this->service->getExpenses($request->getUser() ?? []), 'Warehouse expenses fetched');
    }

    public function createExpense(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createExpense($request->input(), $request->getUser() ?? []), true, 'Warehouse expense submitted');
    }

    public function decideExpense(Request $request): void
    {
        $id = (int)$request->param('id');
        $decision = (string)($request->input('decision') ?? 'APPROVE');
        $this->handleMutation(fn() => $this->service->decideExpense($id, $decision, $request->getUser() ?? []), false, 'Expense claim processed');
    }

    public function getAuditLedger(Request $request): void
    {
        $this->ok(InventoryAuditService::getLedger($request->getQueryParams(), $request->getUser() ?? []), 'Inventory audit ledger fetched');
    }

    public function getAuditReconciliation(Request $request): void
    {
        $this->ok(InventoryAuditService::getReconciliationReport($request->getUser() ?? []), 'Inventory reconciliation report fetched');
    }

    public function reconcileAuditVariance(Request $request): void
    {
        $productId = (int)$request->input('product_id', 0);
        $warehouseId = !empty($request->input('warehouse_id')) ? (int)$request->input('warehouse_id') : null;
        $mode = (string)($request->input('mode') ?? 'SYNC_CATALOG_FROM_BINS');
        $reason = (string)($request->input('reason') ?? '');

        $this->handleMutation(
            fn() => InventoryAuditService::reconcileProduct($productId, $warehouseId, $mode, $reason, $request->getUser() ?? []),
            false,
            'Inventory variance reconciled'
        );
    }

    public function getProductCategories(Request $request): void
    {
        $this->ok($this->service->getProductCategories($request->getQueryParams()), 'Product categories fetched');
    }

    public function createProductCategory(Request $request): void
    {
        $this->handleMutation(fn() => $this->service->createProductCategory($request->input(), $request->getUser() ?? []), true, 'Product category created');
    }

    public function updateProductCategory(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(fn() => $this->service->updateProductCategory($id, $request->input(), $request->getUser() ?? []), false, 'Product category updated');
    }

    public function deleteProductCategory(Request $request): void
    {
        $id = (int)$request->param('id');
        $this->handleMutation(function () use ($id, $request) {
            $this->service->deleteProductCategory($id, $request->getUser() ?? []);
            return null;
        }, false, 'Product category deleted');
    }

    private function handleMutation(callable $fn, bool $isCreated, string $message): void
    {
        try {
            $result = $fn();
            if ($isCreated) {
                $this->created($result, $message);
                return;
            }
            $this->ok($result, $message);
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            $code = (int)$e->getCode();
            if ($code === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            if ($code === 422) {
                $this->unprocessable($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (\Throwable $e) {
            $this->serverError($e->getMessage());
        }
    }
}
