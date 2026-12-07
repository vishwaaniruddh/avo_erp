<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use InvalidArgumentException;
use PDO;

/**
 * Module 05 Shared Service 3 (SS3) Business Service:
 * - Polymorphic Approval Envelope Submission (SS-10)
 * - Dynamic FRS §26 Chain Configuration (SS-11, SS-12, SS-13)
 * - Unified Filterable Inbox & Override Analytics (SS-14, SS-15, AP-04)
 * - HR-Gated Dynamic Delegation (AP-01)
 * - Never-Auto-Approve Escalation Engine (AP-02, AP-03)
 * - Maker-Checker Master Diff Application (MA-05)
 */
class ApprovalService
{
    private const MAX_LIMIT = 20;

    public static function listChains(): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $chains = $pdo->query("SELECT * FROM approval_chains ORDER BY source_module ASC, chain_code ASC")->fetchAll(PDO::FETCH_ASSOC);
        $tiersStmt = $pdo->prepare("SELECT * FROM approval_chain_tiers WHERE chain_code = ? ORDER BY tier_order ASC");
        foreach ($chains as &$c) {
            $tiersStmt->execute([$c['chain_code']]);
            $c['tiers'] = $tiersStmt->fetchAll(PDO::FETCH_ASSOC);
            $c['is_active'] = (int) $c['is_active'] === 1;
            $c['is_terminal_no_escalation'] = (int) $c['is_terminal_no_escalation'] === 1;
        }
        return $chains;
    }

    public static function updateChainConfig(string $chainCode, array $data, array $actor): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $chk = $pdo->prepare("SELECT * FROM approval_chains WHERE chain_code = ? LIMIT 1");
        $chk->execute([$chainCode]);
        $existing = $chk->fetch(PDO::FETCH_ASSOC);
        if (!$existing) {
            throw new InvalidArgumentException("Approval chain '{$chainCode}' not found.");
        }

        $sla = max(1, (int) ($data['escalation_sla_hours'] ?? $existing['escalation_sla_hours']));
        $breachDays = max(1, (int) ($data['hard_breach_days'] ?? $existing['hard_breach_days']));
        $isActive = isset($data['is_active']) ? ((bool) $data['is_active'] ? 1 : 0) : (int) $existing['is_active'];

        $upd = $pdo->prepare("
            UPDATE approval_chains
            SET escalation_sla_hours = ?, hard_breach_days = ?, is_active = ?
            WHERE chain_code = ?
        ");
        $upd->execute([$sla, $breachDays, $isActive, $chainCode]);

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'Admin'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'admin'),
            'UPDATE_APPROVAL_CHAIN',
            'ApprovalChain',
            $chainCode,
            ['sla_hours' => (int) $existing['escalation_sla_hours'], 'hard_breach_days' => (int) $existing['hard_breach_days']],
            ['sla_hours' => $sla, 'hard_breach_days' => $breachDays, 'is_active' => $isActive],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        $chk->execute([$chainCode]);
        return $chk->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public static function listLeaves(): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        return $pdo->query("SELECT * FROM user_leave_calendar ORDER BY leave_from DESC, id DESC LIMIT 50")->fetchAll(PDO::FETCH_ASSOC);
    }

    public static function saveLeave(array $data, array $actor): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $userId = (int) ($data['user_id'] ?? 0);
        $delegateId = !empty($data['delegate_user_id']) ? (int) $data['delegate_user_id'] : null;
        $from = trim((string) ($data['leave_from'] ?? ''));
        $to = trim((string) ($data['leave_to'] ?? ''));
        if ($userId <= 0 || $from === '' || $to === '') {
            throw new InvalidArgumentException('Approver user, leave_from, and leave_to are required.');
        }

        $uSt = $pdo->prepare("SELECT id, name FROM users WHERE id = ? LIMIT 1");
        $uSt->execute([$userId]);
        $u = $uSt->fetch(PDO::FETCH_ASSOC);
        if (!$u) {
            throw new InvalidArgumentException('Selected user not found.');
        }

        $delName = null;
        if ($delegateId) {
            $uSt->execute([$delegateId]);
            $delName = $uSt->fetchColumn() ?: null;
        }

        $ins = $pdo->prepare("
            INSERT INTO user_leave_calendar (
                user_id, user_name, leave_from, leave_to, leave_type,
                delegate_user_id, delegate_user_name, hr_sync_status, created_by_id
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?)
        ");
        $ins->execute([
            $userId,
            $u['name'],
            $from,
            $to,
            trim((string) ($data['leave_type'] ?? 'Planned')),
            $delegateId,
            $delName,
            (int) ($actor['id'] ?? 1),
        ]);

        $id = (int) $pdo->lastInsertId();
        $res = $pdo->prepare("SELECT * FROM user_leave_calendar WHERE id = ?");
        $res->execute([$id]);
        return $res->fetch(PDO::FETCH_ASSOC) ?: [];
    }

    public static function submitRequest(array $data, array $actor): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();

        $chainCode = strtoupper(trim((string) ($data['chain_code'] ?? '')));
        $subject = trim((string) ($data['subject'] ?? ''));
        if ($chainCode === '' || $subject === '') {
            throw new InvalidArgumentException('chain_code and subject are mandatory.');
        }

        $chSt = $pdo->prepare("SELECT * FROM approval_chains WHERE chain_code = ? LIMIT 1");
        $chSt->execute([$chainCode]);
        $chain = $chSt->fetch(PDO::FETCH_ASSOC);
        if (!$chain) {
            throw new InvalidArgumentException("Unknown approval chain '{$chainCode}'.");
        }

        $tiersSt = $pdo->prepare("SELECT * FROM approval_chain_tiers WHERE chain_code = ? ORDER BY tier_order ASC");
        $tiersSt->execute([$chainCode]);
        $tiers = $tiersSt->fetchAll(PDO::FETCH_ASSOC);
        $maxTier = max(1, count($tiers));
        $tier1Sla = (int) ($tiers[0]['tier_sla_hours'] ?? $chain['escalation_sla_hours'] ?? 24);
        $dueAt = date('Y-m-d H:i:s', strtotime("+{$tier1Sla} hours"));

        $reqId = 'APR-' . date('Ymd') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $diff = is_array($data['diff_payload'] ?? null) ? $data['diff_payload'] : [];

        $ins = $pdo->prepare("
            INSERT INTO approval_requests (
                request_id, chain_code, entity_type, entity_id, entity_ref, subject,
                monetary_value_inr, requester_id, requester_name, current_tier_order,
                max_tier_order, diff_payload_json, status, tier_due_at, is_overdue, is_red_breach_7d
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'PENDING', ?, 0, 0)
        ");
        $ins->execute([
            $reqId,
            $chainCode,
            trim((string) ($data['entity_type'] ?? 'Generic')),
            (string) ($data['entity_id'] ?? $reqId),
            trim((string) ($data['entity_ref'] ?? $reqId)),
            $subject,
            (float) ($data['monetary_value_inr'] ?? 0),
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? $actor['username'] ?? 'Requester'),
            $maxTier,
            json_encode($diff, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            $dueAt,
        ]);

        // Flag pending_checker_status on target master if MA-05 Asset Warranty edit
        if (($data['entity_type'] ?? '') === 'SiteAsset' && !empty($data['entity_id'])) {
            $pdo->prepare("UPDATE site_assets SET pending_checker_status = 'PENDING' WHERE id = ?")->execute([(int) $data['entity_id']]);
        }

        $act = $pdo->prepare("
            INSERT INTO approval_actions (request_id, tier_order, actor_id, actor_name, acted_via_delegation, decision, remarks, ip_address)
            VALUES (?, 1, ?, ?, 0, 'SUBMIT', ?, ?)
        ");
        $act->execute([
            $reqId,
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'Requester'),
            trim((string) ($data['remarks'] ?? 'Submitted into SS3 approval workflow')),
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'),
        ]);

        AuditLog::log(
            (int) ($actor['id'] ?? 1),
            (string) ($actor['name'] ?? 'User'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            'SUBMIT_SS3_APPROVAL',
            'ApprovalRequest',
            $reqId,
            $diff['old'] ?? null,
            $diff['new'] ?? ['subject' => $subject],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return self::getRequest($reqId);
    }

    public static function decideRequest(string $requestId, string $decision, string $remarks, array $actor): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $decision = strtoupper(trim($decision));
        if (!in_array($decision, ['APPROVE', 'REJECT'], true)) {
            throw new InvalidArgumentException("Decision must be APPROVE or REJECT.");
        }

        $req = self::getRequest($requestId);
        if (!in_array($req['status'], ['PENDING', 'ESCALATED'], true)) {
            throw new InvalidArgumentException("Approval {$requestId} is already {$req['status']}.");
        }

        // Evaluate AP-01 HR-Gated Delegation Authority
        $tierStmt = $pdo->prepare("
            SELECT * FROM approval_chain_tiers WHERE chain_code = ? AND tier_order = ? LIMIT 1
        ");
        $tierStmt->execute([$req['chain_code'], $req['current_tier_order']]);
        $tier = $tierStmt->fetch(PDO::FETCH_ASSOC);

        $actorRole = (string) ($actor['role_type'] ?? '');
        $actorLevel = (string) ($actor['level'] ?? 'L1');
        $actorId = (int) ($actor['id'] ?? 0);
        $isSuperExec = ($actor['role'] ?? '') === 'admin' || $actorRole === 'Admin' || ($actorRole === 'Executive' && $actorLevel === 'L3');

        $actedViaDelegation = 0;
        if (!$isSuperExec && $tier) {
            $matchesPrimaryRole = ($actorRole === $tier['primary_role_type']);
            if (!$matchesPrimaryRole) {
                $matchesDelegateRole = !empty($tier['delegate_role_type']) && $actorRole === $tier['delegate_role_type'];
                if ($matchesDelegateRole) {
                    $today = date('Y-m-d');
                    $lvStmt = $pdo->prepare("
                        SELECT COUNT(*) FROM user_leave_calendar l
                        JOIN users u ON u.id = l.user_id
                        WHERE u.role_type = ? AND l.hr_sync_status = 'CONFIRMED'
                          AND l.leave_from <= ? AND l.leave_to >= ?
                          AND (l.delegate_user_id IS NULL OR l.delegate_user_id = ?)
                    ");
                    $lvStmt->execute([$tier['primary_role_type'], $today, $today, $actorId]);
                    if ((int) $lvStmt->fetchColumn() === 0) {
                        throw new InvalidArgumentException("AP-01 HR Delegation Lock: Primary approver ({$tier['primary_role_type']}) is currently on duty; proxy approval is disabled until confirmed on leave in HR calendar.");
                    }
                    $actedViaDelegation = 1;
                } else {
                    throw new InvalidArgumentException("Insufficient authority for Tier {$req['current_tier_order']} ({$tier['tier_label']}).");
                }
            }
        }

        $nextStatus = $req['status'];
        $nextTier = (int) $req['current_tier_order'];
        $decidedAt = null;

        if ($decision === 'REJECT') {
            $nextStatus = 'REJECTED';
            $decidedAt = date('Y-m-d H:i:s');
            if ($req['entity_type'] === 'SiteAsset') {
                $pdo->prepare("UPDATE site_assets SET pending_checker_status = NULL WHERE id = ?")->execute([(int) $req['entity_id']]);
            }
        } else {
            if ($nextTier < (int) $req['max_tier_order']) {
                $nextTier++;
                $nextStatus = 'PENDING';
            } else {
                $nextStatus = 'APPROVED';
                $decidedAt = date('Y-m-d H:i:s');
                self::applyApprovedDiff($pdo, $req);
            }
        }

        $upd = $pdo->prepare("
            UPDATE approval_requests
            SET status = ?, current_tier_order = ?, decided_at = COALESCE(?, decided_at)
            WHERE request_id = ?
        ");
        $upd->execute([$nextStatus, $nextTier, $decidedAt, $requestId]);

        $pdo->prepare("
            INSERT INTO approval_actions (request_id, tier_order, actor_id, actor_name, acted_via_delegation, decision, remarks, ip_address)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ")->execute([
            $requestId,
            $req['current_tier_order'],
            $actorId ?: null,
            (string) ($actor['name'] ?? 'Approver'),
            $actedViaDelegation,
            $decision,
            $remarks !== '' ? $remarks : ($decision === 'APPROVE' ? 'Approved' : 'Rejected'),
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'),
        ]);

        AuditLog::log(
            $actorId ?: null,
            (string) ($actor['name'] ?? 'Approver'),
            (string) ($actor['role_type'] ?? $actor['role'] ?? 'user'),
            "SS3_{$decision}",
            'ApprovalRequest',
            $requestId,
            ['status' => $req['status'], 'tier' => $req['current_tier_order']],
            ['status' => $nextStatus, 'tier' => $nextTier, 'delegated' => $actedViaDelegation, 'remarks' => $remarks],
            (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1')
        );

        return self::getRequest($requestId);
    }

    /**
     * AP-02 Never Auto-Approve + AP-03 7-Day Hard Breach Escalator.
     */
    public static function escalateTimeouts(): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $now = date('Y-m-d H:i:s');

        $dueRows = $pdo->prepare("
            SELECT ar.*, ac.hard_breach_days, ac.is_terminal_no_escalation
            FROM approval_requests ar
            JOIN approval_chains ac ON ac.chain_code = ar.chain_code
            WHERE ar.status IN ('PENDING','ESCALATED') AND ar.tier_due_at <= ?
        ");
        $dueRows->execute([$now]);
        $expired = $dueRows->fetchAll(PDO::FETCH_ASSOC);

        $escalatedCount = 0;
        $breach7dCount = 0;

        foreach ($expired as $r) {
            $nextTier = (int) $r['current_tier_order'];
            if (!(bool) $r['is_terminal_no_escalation'] && $nextTier < (int) $r['max_tier_order']) {
                $nextTier++;
            }
            $newDue = date('Y-m-d H:i:s', strtotime('+24 hours'));
            $ageDays = (time() - strtotime((string) $r['created_at'])) / 86400;
            $is7d = ($ageDays >= (int) ($r['hard_breach_days'] ?? 7)) ? 1 : (int) $r['is_red_breach_7d'];
            if ($is7d === 1) {
                $breach7dCount++;
            }

            $pdo->prepare("
                UPDATE approval_requests
                SET status = 'ESCALATED', current_tier_order = ?, tier_due_at = ?, is_overdue = 1, is_red_breach_7d = ?
                WHERE request_id = ?
            ")->execute([$nextTier, $newDue, $is7d, $r['request_id']]);

            $pdo->prepare("
                INSERT INTO approval_actions (request_id, tier_order, actor_id, actor_name, acted_via_delegation, decision, remarks, ip_address)
                VALUES (?, ?, NULL, 'SS3 Escalation Engine (AP-02)', 0, 'ESCALATE_TIMEOUT', ?, '127.0.0.1')
            ")->execute([
                $r['request_id'],
                $nextTier,
                "Timeout expired — escalated cleanly per AP-02 (Never Auto-Approve). Red breach 7d={$is7d}.",
            ]);

            $escalatedCount++;
        }

        // Also promote any open request older than 7 days cleanly
        $pdo->exec("
            UPDATE approval_requests
            SET is_red_breach_7d = 1
            WHERE status IN ('PENDING','ESCALATED')
              AND DATEDIFF(NOW(), created_at) >= 7
        ");

        return [
            'escalated_count' => $escalatedCount,
            'red_breach_7d_flagged' => $breach7dCount,
            'evaluated_at' => $now,
        ];
    }

    public static function listInbox(array $query, array $actor): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $page = max(1, (int) ($query['page'] ?? 1));
        $limit = max(1, min(self::MAX_LIMIT, (int) ($query['limit'] ?? 20)));
        $offset = ($page - 1) * $limit;

        $where = ['1=1'];
        $p = [];
        $chain = strtoupper(trim((string) ($query['chain_code'] ?? '')));
        $status = strtoupper(trim((string) ($query['status'] ?? '')));
        $search = trim((string) ($query['search'] ?? ''));
        $sortBy = trim((string) ($query['sort_by'] ?? 'ageing_desc'));

        if ($chain !== '' && $chain !== 'ALL') {
            $where[] = 'ar.chain_code = ?';
            $p[] = $chain;
        }
        if ($status !== '' && $status !== 'ALL') {
            $where[] = 'ar.status = ?';
            $p[] = $status;
        }
        if ($search !== '') {
            $where[] = '(ar.request_id LIKE ? OR ar.subject LIKE ? OR ar.requester_name LIKE ? OR COALESCE(ar.entity_ref,\'\') LIKE ?)';
            array_push($p, "%{$search}%", "%{$search}%", "%{$search}%", "%{$search}%");
        }

        $orderSql = match ($sortBy) {
            'value_desc' => 'ar.monetary_value_inr DESC, ar.created_at ASC',
            'newest' => 'ar.created_at DESC',
            default => '(ar.status IN (\'PENDING\',\'ESCALATED\')) DESC, ar.is_red_breach_7d DESC, ar.created_at ASC',
        };

        $wSql = implode(' AND ', $where);
        $cnt = $pdo->prepare("SELECT COUNT(*) FROM approval_requests ar WHERE {$wSql}");
        $cnt->execute($p);
        $total = (int) $cnt->fetchColumn();

        $st = $pdo->prepare("
            SELECT ar.*, ac.display_name AS chain_name, ac.source_module,
                   t.tier_label AS current_tier_label, t.primary_role_type, t.delegate_role_type,
                   GREATEST(DATEDIFF(NOW(), ar.created_at), 0) AS ageing_days
            FROM approval_requests ar
            JOIN approval_chains ac ON ac.chain_code = ar.chain_code
            LEFT JOIN approval_chain_tiers t ON t.chain_code = ar.chain_code AND t.tier_order = ar.current_tier_order
            WHERE {$wSql}
            ORDER BY {$orderSql}
            LIMIT {$limit} OFFSET {$offset}
        ");
        $st->execute($p);
        $rows = $st->fetchAll(PDO::FETCH_ASSOC);

        foreach ($rows as &$r) {
            $r['diff_payload'] = json_decode((string) ($r['diff_payload_json'] ?? '{}'), true) ?: [];
        }

        $stats = $pdo->query("
            SELECT
              SUM(CASE WHEN status IN ('PENDING','ESCALATED') THEN 1 ELSE 0 END) AS open_count,
              SUM(CASE WHEN status IN ('PENDING','ESCALATED') AND is_red_breach_7d = 1 THEN 1 ELSE 0 END) AS breach_7d_count,
              SUM(CASE WHEN status = 'ESCALATED' THEN 1 ELSE 0 END) AS escalated_count,
              SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS approved_count
            FROM approval_requests
        ")->fetch(PDO::FETCH_ASSOC) ?: [];

        $today = date('Y-m-d');
        $activeLeavesCount = (int) $pdo->query("
            SELECT COUNT(*) FROM user_leave_calendar WHERE hr_sync_status = 'CONFIRMED' AND leave_from <= '{$today}' AND leave_to >= '{$today}'
        ")->fetchColumn();

        return [
            'data' => $rows,
            'stats' => [
                'open_count' => (int) ($stats['open_count'] ?? 0),
                'breach_7d_count' => (int) ($stats['breach_7d_count'] ?? 0),
                'escalated_count' => (int) ($stats['escalated_count'] ?? 0),
                'approved_count' => (int) ($stats['approved_count'] ?? 0),
                'active_hr_leaves_today' => $activeLeavesCount,
            ],
            'pagination' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'total_pages' => max(1, (int) ceil($total / $limit)),
            ],
        ];
    }

    public static function getRequest(string $requestId): array
    {
        ApprovalSchemaService::ensureSchema();
        $pdo = Database::getConnection();
        $st = $pdo->prepare("
            SELECT ar.*, ac.display_name AS chain_name, t.tier_label AS current_tier_label
            FROM approval_requests ar
            JOIN approval_chains ac ON ac.chain_code = ar.chain_code
            LEFT JOIN approval_chain_tiers t ON t.chain_code = ar.chain_code AND t.tier_order = ar.current_tier_order
            WHERE ar.request_id = ? LIMIT 1
        ");
        $st->execute([$requestId]);
        $row = $st->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            throw new InvalidArgumentException("Approval request '{$requestId}' not found.");
        }
        $row['diff_payload'] = json_decode((string) ($row['diff_payload_json'] ?? '{}'), true) ?: [];

        $actSt = $pdo->prepare("SELECT * FROM approval_actions WHERE request_id = ? ORDER BY id ASC");
        $actSt->execute([$requestId]);
        $row['actions'] = $actSt->fetchAll(PDO::FETCH_ASSOC);
        return $row;
    }

    private static function applyApprovedDiff(PDO $pdo, array $req): void
    {
        $diff = json_decode((string) ($req['diff_payload_json'] ?? '{}'), true) ?: [];
        $newVals = $diff['new'] ?? [];

        if ($req['entity_type'] === 'SiteAsset' && !empty($req['entity_id'])) {
            $assetId = (int) $req['entity_id'];
            $pdo->prepare("
                UPDATE site_assets
                SET coverage_status = COALESCE(?, coverage_status),
                    warranty_end = COALESCE(?, warranty_end),
                    amc_end = COALESCE(?, amc_end),
                    pending_checker_status = NULL,
                    updated_at = NOW()
                WHERE id = ?
            ")->execute([
                $newVals['coverage_status'] ?? null,
                $newVals['warranty_end'] ?? null,
                $newVals['amc_end'] ?? null,
                $assetId,
            ]);
        } elseif ($req['entity_type'] === 'Customer' && !empty($req['entity_id']) && isset($newVals['credit_limit'])) {
            $pdo->prepare("UPDATE customers SET credit_limit = ? WHERE id = ?")
                ->execute([(float) $newVals['credit_limit'], (int) $req['entity_id']]);
        } elseif ($req['entity_type'] === 'Product' && !empty($req['entity_id']) && isset($newVals['selling_price'])) {
            $pdo->prepare("UPDATE products SET selling_price = ?, updated_at = NOW() WHERE id = ?")
                ->execute([(float) $newVals['selling_price'], (int) $req['entity_id']]);
        }
    }
}
