<?php

namespace App\Controllers;

use App\Core\Request;
use App\Models\AuditLog;
use App\Services\TelemetryService;

class TelemetryController extends BaseController
{
    public function ingestEvents(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => null, 'name' => 'Guest', 'role' => 'guest'];
        $body = $request->getBody();
        $events = isset($body['events']) && is_array($body['events']) ? $body['events'] : [$body];
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');

        $stored = TelemetryService::ingestUiEvents($events, $actor, $ip);
        $this->ok(['recorded' => $stored], 'UI telemetry batch recorded');
    }

    public function logDownload(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => null, 'name' => 'Guest', 'role' => 'guest'];
        $ip = (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1');
        $id = TelemetryService::recordDownload($request->getBody(), $actor, $ip);
        $this->created(['id' => $id], 'Download event audited');
    }

    public function overview(Request $request): void
    {
        $stats = TelemetryService::getOverviewStats();
        $this->ok($stats, 'Observability telemetry overview retrieved');
    }

    public function apiLogs(Request $request): void
    {
        $res = TelemetryService::listApiLogs($request->getQueryParams());
        $this->ok($res, 'API access logs retrieved');
    }

    public function uiEvents(Request $request): void
    {
        $res = TelemetryService::listUiEvents($request->getQueryParams());
        $this->ok($res, 'UI screen and click events retrieved');
    }

    public function downloadLogs(Request $request): void
    {
        $res = TelemetryService::listDownloadLogs($request->getQueryParams());
        $this->ok($res, 'Download audit logs retrieved');
    }

    public function verifyAuditChain(Request $request): void
    {
        $res = AuditLog::verifyChainIntegrity();
        $this->ok($res, 'Audit SHA-256 chain integrity verification completed');
    }
}
