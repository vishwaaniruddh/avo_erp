<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\DashboardService;

class DashboardController extends BaseController
{
    public function index(Request $request): void
    {
        $forceRefresh = ($request->query('refresh') ?? '') === '1';
        $metrics = DashboardService::getMetrics($forceRefresh);
        $this->ok($metrics, 'Dashboard metrics retrieved');
    }
}

