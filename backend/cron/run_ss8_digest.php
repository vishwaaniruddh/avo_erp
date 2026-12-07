<?php

/**
 * CLI Runner for RP-01 (Scheduled Saved Reports) & RP-02 (08:30 AM Daily WhatsApp Operations Briefing).
 * Usage:
 *   php backend/cron/run_ss8_digest.php [--mode=all|whatsapp|reports] [--branch=Maharashtra]
 */

spl_autoload_register(function ($class) {
    $prefix = 'App\\';
    $baseDir = __DIR__ . '/../src/';
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) {
        return;
    }
    $file = $baseDir . str_replace('\\', '/', substr($class, $len)) . '.php';
    if (file_exists($file)) {
        require_once $file;
    }
});

use App\Core\Database;
use App\Services\Ss8MetricService;
use App\Services\Ss8ReportService;
use App\Services\Ss8SchemaService;

$mode = 'all';
$branch = null;
foreach ($argv as $arg) {
    if (str_starts_with($arg, '--mode=')) {
        $mode = substr($arg, 7);
    } elseif (str_starts_with($arg, '--branch=')) {
        $branch = trim(substr($arg, 9)) ?: null;
    }
}

Ss8SchemaService::ensureSchema();
$pdo = Database::getConnection();
$systemActor = ['id' => 1, 'role' => 'admin', 'role_type' => 'Executive', 'level' => 'L3'];

if ($mode === 'all' || $mode === 'whatsapp') {
    $brief = Ss8MetricService::buildWhatsAppBriefing($branch);
    $ins = $pdo->prepare("
        INSERT INTO report_dispatch_logs (
            view_id, report_code, channel, recipient_summary, row_count, status, payload_preview, triggered_by_id
        ) VALUES (NULL, 'RP-02_WHATSAPP_BRIEFING', 'whatsapp', ?, 1, 'dry_run_logged', ?, 1)
    ");
    $ins->execute(['08:30 AM Scheduled Digest (' . $brief['scope'] . ')', $brief['message_text']]);
    echo "[RP-02] WhatsApp Morning Briefing logged:\n" . $brief['message_text'] . "\n\n";
}

if ($mode === 'all' || $mode === 'reports') {
    $views = $pdo->query("
        SELECT * FROM report_saved_views
        WHERE COALESCE(export_schedule_cron, '') <> '' AND notification_channel <> 'none'
    ")->fetchAll(PDO::FETCH_ASSOC);

    foreach ($views as $v) {
        $res = Ss8ReportService::dispatchReport([
            'view_id' => $v['view_id'],
            'report_code' => $v['report_code'],
            'channel' => $v['notification_channel'],
            'recipients' => $v['recipients_json'] ?: 'Management Group',
        ], $systemActor);
        echo "[RP-01] Dispatched {$res['report_code']} ({$res['row_count']} rows) via {$res['channel']} [{$res['status']}]\n";
    }
    if (empty($views)) {
        echo "[RP-01] No custom scheduled report views configured yet.\n";
    }
}
