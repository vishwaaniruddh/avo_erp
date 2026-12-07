<?php

namespace App\Controllers;

use App\Core\Database;
use App\Core\Request;
use App\Services\Ss8CockpitService;
use App\Services\Ss8MetricService;
use App\Services\Ss8ReportService;
use App\Services\Ss8SchemaService;

class Ss8Controller extends BaseController
{
    public function getMetrics(Request $request): void
    {
        $branch = trim((string) $request->query('branch', ''));
        $evaluated = Ss8MetricService::evaluateAll($branch !== '' ? $branch : null);
        $this->ok([
            'metrics' => array_values($evaluated),
            'by_code' => $evaluated,
        ], 'SS8 Metric Catalogue evaluated');
    }

    public function upsertMetric(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $metric = Ss8MetricService::upsertMetric($request->getBody(), $actor);
        $this->ok($metric, 'Metric Catalogue definition saved');
    }

    public function getCockpit(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $roleType = (string) $request->param('roleType', 'owner');
        $data = Ss8CockpitService::getCockpit($roleType, $request->getQueryParams(), $actor);
        $this->ok($data, 'Cockpit layout & metrics retrieved');
    }

    public function saveLayoutPanel(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $body = $request->getBody();
        if (!empty($request->param('layoutId'))) {
            $body['layout_id'] = (string) $request->param('layoutId');
        }
        $panel = Ss8CockpitService::saveLayoutPanel($body, $actor);
        $this->ok($panel, 'Cockpit panel configuration updated');
    }

    public function listReportViews(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $baseQueryId = trim((string) $request->query('base_query_id', ''));
        $data = Ss8ReportService::listViews($actor, $baseQueryId !== '' ? $baseQueryId : null);
        $this->ok($data, '35 Reports Engine views retrieved');
    }

    public function saveReportView(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $view = Ss8ReportService::saveView($request->getBody(), $actor);
        $this->ok($view, 'Saved report view stored');
    }

    public function deleteReportView(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $viewId = (string) $request->param('viewId', '');
        Ss8ReportService::deleteView($viewId, $actor);
        $this->ok(['deleted' => $viewId], 'Saved report view deleted');
    }

    public function runReport(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $params = $request->all();
        $result = Ss8ReportService::runReport($params, $actor);
        $this->ok($result, 'Report executed');
    }

    public function dispatchReport(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $res = Ss8ReportService::dispatchReport($request->getBody(), $actor);
        $this->ok($res, 'Report dispatch logged');
    }

    public function getDispatchLogs(Request $request): void
    {
        $limit = (int) $request->query('limit', 20);
        $logs = Ss8ReportService::listDispatchLogs($limit);
        $this->ok(['logs' => $logs], 'Dispatch audit logs retrieved');
    }

    public function getWhatsAppBriefing(Request $request): void
    {
        $branch = trim((string) $request->query('branch', ''));
        $brief = Ss8MetricService::buildWhatsAppBriefing($branch !== '' ? $branch : null);
        $this->ok($brief, 'Daily 08:30 AM WhatsApp Morning Briefing generated');
    }

    public function sendWhatsAppBriefing(Request $request): void
    {
        Ss8SchemaService::ensureSchema();
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $body = $request->getBody();
        $branch = trim((string) ($body['branch'] ?? ''));
        $recipients = trim((string) ($body['recipients'] ?? 'Service Head & Management Group'));
        $brief = Ss8MetricService::buildWhatsAppBriefing($branch !== '' ? $branch : null);

        $pdo = Database::getConnection();
        $ins = $pdo->prepare("
            INSERT INTO report_dispatch_logs (
                view_id, report_code, channel, recipient_summary, row_count, status, payload_preview, triggered_by_id
            ) VALUES (NULL, 'RP-02_WHATSAPP_BRIEFING', 'whatsapp', ?, 1, 'dry_run_logged', ?, ?)
        ");
        $ins->execute([
            $recipients,
            $brief['message_text'],
            (int) ($actor['id'] ?? 1),
        ]);

        $this->ok([
            'dispatch_id' => (int) $pdo->lastInsertId(),
            'status' => 'dry_run_logged',
            'channel' => 'whatsapp',
            'recipient_summary' => $recipients,
            'briefing' => $brief,
        ], 'WhatsApp Morning Briefing generated and logged to dispatch outbox');
    }
}
