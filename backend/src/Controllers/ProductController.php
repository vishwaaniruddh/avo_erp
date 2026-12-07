<?php

namespace App\Controllers;

use App\Core\Request;
use App\Models\Product;
use App\Services\InventoryAuditService;
use App\Services\ProductService;
use InvalidArgumentException;
use RuntimeException;

class ProductController extends BaseController
{
    public function index(Request $request): void
    {
        $page = max(1, (int) $request->query('page', 1));
        $limit = max(1, min(20, (int) $request->query('limit', 10)));
        $search = trim((string) $request->query('search', ''));
        $filters = [
            'category' => trim((string) $request->query('category', '')),
            'stock_status' => trim((string) $request->query('stock_status', '')),
            'unit' => trim((string) $request->query('unit', '')),
            'sort' => trim((string) $request->query('sort', 'id_asc')),
        ];

        // If client specifically asks for all products (e.g. for dropdowns or filtered export)
        if ($request->query('all') === 'true') {
            $hasFilters = $search !== ''
                || ($filters['category'] !== '' && strtoupper($filters['category']) !== 'ALL')
                || $filters['stock_status'] !== ''
                || ($filters['unit'] !== '' && strtoupper($filters['unit']) !== 'ALL')
                || ($filters['sort'] !== '' && $filters['sort'] !== 'id_asc');

            $rows = $hasFilters
                ? ProductService::getFilteredAll($search, $filters)
                : ProductService::getAll();
            $this->ok($rows, 'Products fetched successfully');
            return;
        }

        $paginated = ProductService::getPaginated($page, $limit, $search, $filters);
        $this->ok($paginated, 'Products fetched successfully');
    }

    public function show(Request $request): void
    {
        $id = (int) $request->param('id');
        $product = ProductService::getById($id);
        if (!$product) {
            $this->notFound("Product with ID {$id} not found");
            return;
        }

        $this->ok($product, 'Product details fetched');
    }

    public function store(Request $request): void
    {
        $user = $request->getUser();
        $input = $request->input();

        try {
            $product = ProductService::create($input, $user);
            $this->created($product, 'Product created successfully');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Could not create product', $e->getMessage());
        }
    }

    public function update(Request $request): void
    {
        $id = (int) $request->param('id');
        $user = $request->getUser();
        $input = $request->input();

        try {
            $product = ProductService::update($id, $input, $user);
            $this->ok($product, 'Product updated successfully');
        } catch (RuntimeException $e) {
            $this->notFound($e->getMessage());
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Could not update product', $e->getMessage());
        }
    }

    public function adjustStock(Request $request): void
    {
        $id = (int) $request->param('id');
        $user = $request->getUser();
        $delta = (int) $request->input('delta', 0);
        $reason = (string) $request->input('reason', 'Manual Adjustment');
        $meta = [
            'warehouse_id' => $request->input('warehouse_id'),
            'movement_type' => $request->input('movement_type'),
            'reference_id' => $request->input('reference_id'),
            'source_location' => $request->input('source_location'),
            'destination_location' => $request->input('destination_location'),
            'new_cost_price' => $request->input('new_cost_price'),
            'new_selling_price' => $request->input('new_selling_price'),
            'price_mode' => $request->input('price_mode', 'latest_batch'),
        ];

        if ($delta === 0) {
            $this->badRequest('Stock adjustment delta cannot be 0');
            return;
        }

        try {
            $product = ProductService::updateStock($id, $delta, $user, $reason, $meta);
            $this->ok($product, 'Product stock updated successfully');
        } catch (RuntimeException $e) {
            if ((int) $e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->notFound($e->getMessage());
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        }
    }

    public function auditTimeline(Request $request): void
    {
        $id = (int) $request->param('id');
        try {
            $timeline = InventoryAuditService::getProductTimeline($id, $request->getUser() ?? []);
            $this->ok($timeline, 'Product stock audit timeline fetched');
        } catch (RuntimeException $e) {
            $this->notFound($e->getMessage());
        }
    }

    public function priceHistory(Request $request): void
    {
        $id = (int) $request->param('id');
        try {
            $rows = ProductService::getPriceHistory($id);
            $this->ok($rows, 'Product price history fetched');
        } catch (RuntimeException $e) {
            $this->notFound($e->getMessage());
        }
    }

    public function destroy(Request $request): void
    {
        $id = (int) $request->param('id');
        $product = Product::find($id);
        if (!$product) {
            $this->notFound("Product with ID {$id} not found");
            return;
        }

        Product::delete($id);
        $this->ok(null, 'Product deleted successfully');
    }
}

