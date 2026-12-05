<?php

namespace App\Controllers;

use App\Core\Request;
use App\Models\Customer;
use App\Services\CustomerService;
use InvalidArgumentException;

class CustomerController extends BaseController
{
    public function index(Request $request): void
    {
        $user = $request->getUser() ?? [];
        $page = max(1, (int) $request->query('page', 1));
        $limit = max(1, min(100, (int) $request->query('limit', 10)));
        $search = trim((string) $request->query('search', ''));

        if ($request->query('all') === 'true') {
            $this->ok(CustomerService::getAll($user), 'Customers fetched successfully');
            return;
        }

        $paginated = CustomerService::getPaginated($page, $limit, $search, $user);
        $this->ok($paginated, 'Customers fetched successfully');
    }

    public function show(Request $request): void
    {
        $id = (int) $request->param('id');
        $user = $request->getUser() ?? [];
        try {
            $customer = CustomerService::getById($id, $user);
            if (!$customer) {
                $this->notFound("Customer with ID {$id} not found");
                return;
            }
            $this->ok($customer, 'Customer details fetched');
        } catch (\RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->serverError('Could not fetch customer', $e->getMessage());
        }
    }

    public function store(Request $request): void
    {
        $user = $request->getUser() ?? [];
        $input = $request->input();

        try {
            $customer = CustomerService::create($input, $user);
            $this->created($customer, 'Customer created successfully');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->serverError('Could not create customer', $e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Could not create customer', $e->getMessage());
        }
    }

    public function update(Request $request): void
    {
        $id = (int) $request->param('id');
        $user = $request->getUser() ?? [];
        $input = $request->input();

        try {
            $customer = CustomerService::update($id, $input, $user);
            $this->ok($customer, 'Customer updated successfully');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->serverError('Could not update customer', $e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Could not update customer', $e->getMessage());
        }
    }

    public function destroy(Request $request): void
    {
        $id = (int) $request->param('id');
        $user = $request->getUser() ?? [];

        try {
            CustomerService::delete($id, $user);
            $this->ok(null, 'Customer deleted successfully');
        } catch (InvalidArgumentException $e) {
            $this->notFound($e->getMessage());
        } catch (\RuntimeException $e) {
            if ($e->getCode() === 403) {
                $this->forbidden($e->getMessage());
                return;
            }
            $this->serverError('Could not delete customer', $e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Could not delete customer', $e->getMessage());
        }
    }
}

