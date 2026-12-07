<?php

/**
 * CLI Escalation Sweep for Module 05 (SS3):
 * Enforces AP-02 (Never Auto-Approve on Timeout) and AP-03 (7-Day Owner Red Breach Panel).
 * Usage:
 *   php backend/cron/run_ss3_escalations.php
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

use App\Services\ApprovalService;

$res = ApprovalService::escalateTimeouts();
echo "[SS3 AP-02/AP-03] Escalated: {$res['escalated_count']} | 7-Day Red Breaches: {$res['red_breach_7d_flagged']} | At: {$res['evaluated_at']}\n";
