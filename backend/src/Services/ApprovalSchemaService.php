<?php

namespace App\Services;

use App\Core\Database;
use PDO;

/**
 * Module 05 Shared Service 3 (SS3) Schema & Seed Manager:
 * Ensures approval_chains (12 FRS §26 + MA-05 Maker-Checker), approval_chain_tiers,
 * user_leave_calendar (AP-01), approval_requests (SS-10), and approval_actions (SS-15).
 */
class ApprovalSchemaService
{
    private static bool $ensured = false;

    public static function ensureSchema(): void
    {
        if (self::$ensured) {
            return;
        }
        $pdo = Database::getConnection();
        $driver = (string) $pdo->getAttribute(PDO::ATTR_DRIVER_NAME);
        $pk = ($driver === 'mysql') ? 'INT NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS approval_chains (
                chain_code VARCHAR(48) PRIMARY KEY,
                display_name VARCHAR(128) NOT NULL,
                source_module VARCHAR(64) NOT NULL,
                escalation_sla_hours INT NOT NULL DEFAULT 24,
                hard_breach_days INT NOT NULL DEFAULT 7,
                is_terminal_no_escalation TINYINT(1) NOT NULL DEFAULT 0,
                threshold_rule_json TEXT NULL,
                description TEXT NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS approval_chain_tiers (
                id {$pk},
                chain_code VARCHAR(48) NOT NULL,
                tier_order INT NOT NULL DEFAULT 1,
                tier_label VARCHAR(80) NOT NULL,
                primary_role_type VARCHAR(48) NOT NULL,
                primary_level VARCHAR(16) NULL,
                delegate_role_type VARCHAR(48) NULL,
                tier_sla_hours INT NOT NULL DEFAULT 24
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS user_leave_calendar (
                id {$pk},
                user_id INT NOT NULL,
                user_name VARCHAR(120) NOT NULL,
                leave_from DATE NOT NULL,
                leave_to DATE NOT NULL,
                leave_type VARCHAR(40) NOT NULL DEFAULT 'Annual',
                delegate_user_id INT NULL,
                delegate_user_name VARCHAR(120) NULL,
                hr_sync_status VARCHAR(24) NOT NULL DEFAULT 'CONFIRMED',
                created_by_id INT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS approval_requests (
                request_id VARCHAR(36) PRIMARY KEY,
                chain_code VARCHAR(48) NOT NULL,
                entity_type VARCHAR(48) NOT NULL,
                entity_id VARCHAR(64) NOT NULL,
                entity_ref VARCHAR(80) NULL,
                subject VARCHAR(255) NOT NULL,
                monetary_value_inr DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
                requester_id INT NOT NULL,
                requester_name VARCHAR(120) NOT NULL,
                current_tier_order INT NOT NULL DEFAULT 1,
                max_tier_order INT NOT NULL DEFAULT 1,
                diff_payload_json TEXT NULL,
                status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
                tier_due_at DATETIME NOT NULL,
                is_overdue TINYINT(1) NOT NULL DEFAULT 0,
                is_red_breach_7d TINYINT(1) NOT NULL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                decided_at DATETIME NULL
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS approval_actions (
                id {$pk},
                request_id VARCHAR(36) NOT NULL,
                tier_order INT NOT NULL DEFAULT 1,
                actor_id INT NULL,
                actor_name VARCHAR(120) NOT NULL,
                acted_via_delegation TINYINT(1) NOT NULL DEFAULT 0,
                decision VARCHAR(32) NOT NULL,
                remarks TEXT NULL,
                ip_address VARCHAR(64) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        self::seedDelegationMatrix($pdo);
        self::$ensured = true;
    }

    private static function seedDelegationMatrix(PDO $pdo): void
    {
        $chains = [
            // 12 FRS §26 Enterprise Chains
            ['BELOW_MSP', 'Below-MSP Discount Approval', 'M2 Quotations', 24, 7, 0, 'Quotation price below MSP floor; VP Commercial -> Owner', [
                [1, 'VP Commercial', 'Sales', 'L3', 'Executive', 24],
                [2, 'Executive Owner', 'Executive', 'L3', 'Admin', 48],
            ]],
            ['CREDIT_OVERRUN', 'Credit Terms / Limit Overrun', 'M4 Sales Orders', 72, 7, 0, 'Customer order exceeds credit days or approved limit; CFO -> Owner', [
                [1, 'CFO / Finance Head', 'Finance', 'L3', 'Executive', 72],
                [2, 'Executive Owner', 'Executive', 'L3', 'Admin', 72],
            ]],
            ['CALL_THROTTLE_RELEASE', 'Call-Throttle Service Release', 'M7 Service', 24, 7, 1, 'Releases commercial service hold on overdue site; Owner Direct Terminal Authority', [
                [1, 'Owner (Direct Terminal)', 'Executive', 'L3', null, 24],
            ]],
            ['BUYBACK_DISPUTE', 'Buyback Scrap Valuation Dispute', 'M11 Reverse Logistics', 48, 7, 0, 'Old battery/UPS trade-in scrap price variance', [
                [1, 'Finance / CFO', 'Finance', 'L3', 'Executive', 48],
                [2, 'Executive Owner', 'Executive', 'L3', null, 48],
            ]],
            ['EPC_BUDGET_MINOR', 'Solar EPC Variance (<= 5L / 2%)', 'M14 Solar EPC', 24, 7, 0, 'Minor solar EPC budget variance within 5L or 2%', [
                [1, 'CFO Approval', 'Finance', 'L3', 'Executive', 24],
                [2, 'Owner Escalation', 'Executive', 'L3', null, 48],
            ]],
            ['EPC_BUDGET_MAJOR', 'Solar EPC Overrun (> 5L / 2%)', 'M14 Solar EPC', 12, 7, 1, 'Major capital overrun requiring direct Owner sign-off', [
                [1, 'Owner Direct Sign-Off', 'Executive', 'L3', null, 12],
            ]],
            ['GOODWILL_FREE_CALL', 'Goodwill Free Service Call', 'M7 Service', 24, 7, 0, 'Zero-billing visit on out-of-warranty asset; Service Mgr -> COO', [
                [1, 'Service Manager', 'Service Desk', 'L2', 'Service Desk', 24],
                [2, 'COO / Executive', 'Executive', 'L3', 'Admin', 24],
            ]],
            ['ENG_FIELD_EXPENSE', 'Engineer Field Travel Expense', 'M16 Expenses', 48, 7, 0, 'Technician daily travel, lodging & carriage claims', [
                [1, 'Regional Coordinator', 'Operations/Warehouse', 'L2', 'Service Desk', 48],
                [2, 'Admin Head', 'Admin', 'L3', 'Executive', 48],
            ]],
            ['BRANCH_EXPENSE', 'Branch Office Expense Claim', 'M16 Expenses', 48, 7, 0, 'Branch utility, courier & depot facility bills', [
                [1, 'Admin Executive', 'Operations/Warehouse', 'L2', 'Finance', 48],
                [2, 'Admin Head', 'Admin', 'L3', 'Executive', 48],
            ]],
            ['SALES_TA_EXPENSE', 'Sales Travel Allowance (TA)', 'M16 Expenses', 168, 7, 0, 'Sales client visits & inter-state travel claims', [
                [1, 'Reporting Manager', 'Sales', 'L2', 'Sales', 168],
                [2, 'Admin Head', 'Admin', 'L3', 'Executive', 72],
            ]],
            ['SOLAR_GRN', 'Solar Material Site GRN Receipt', 'M14 Solar EPC', 72, 7, 0, '4-level Solar project physical inspection & receipt', [
                [1, 'Project Manager', 'Project', 'L2', null, 24],
                [2, 'Purchase Head', 'Operations/Warehouse', 'L3', null, 24],
                [3, 'CFO Financial Gate', 'Finance', 'L3', null, 24],
                [4, 'Solar Accountant Posting', 'Finance', 'L2', null, 24],
            ]],
            ['SOLAR_RA_BILL', 'Solar Running Account (RA) Bill', 'M14 Solar EPC', 24, 7, 0, 'Civil & electrical milestone billing sign-off', [
                [1, 'Business Unit Head', 'Project', 'L3', 'Executive', 24],
                [2, 'CFO Verification', 'Finance', 'L3', 'Admin', 24],
            ]],

            // MA-05 Maker-Checker Master Governance Chains
            ['MC_WARRANTY_DATES', 'Maker-Checker: Warranty / AMC Dates', 'M01 Foundation', 24, 7, 0, 'Dual control on asset warranty & AMC validity edits', [
                [1, 'Service Manager Checker', 'Service Desk', 'L2', 'Executive', 24],
            ]],
            ['MC_CREDIT_LIMIT', 'Maker-Checker: Customer Credit Limit', 'M01 Foundation', 24, 7, 0, 'Dual control on customer authorized credit limit changes', [
                [1, 'Finance Controller Checker', 'Finance', 'L3', 'Executive', 24],
            ]],
            ['MC_MSP_PRICE', 'Maker-Checker: Product MSP Update', 'M01 Foundation', 24, 7, 0, 'Dual control on SKU floor Minimum Selling Price changes', [
                [1, 'Commercial Head Checker', 'Executive', 'L3', 'Sales', 24],
            ]],
            ['MC_SCRAP_ENTRY', 'Maker-Checker: Scrap Weight Override', 'M12 Scrap', 24, 7, 0, 'Dual control on blind scrap verification & write-offs', [
                [1, 'Warehouse / Finance Checker', 'Finance', 'L3', 'Executive', 24],
            ]],
        ];

        $chk = $pdo->prepare("SELECT COUNT(*) FROM approval_chains WHERE chain_code = ?");
        $insChain = $pdo->prepare("
            INSERT INTO approval_chains (
                chain_code, display_name, source_module, escalation_sla_hours,
                hard_breach_days, is_terminal_no_escalation, description, is_active
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        ");
        $insTier = $pdo->prepare("
            INSERT INTO approval_chain_tiers (
                chain_code, tier_order, tier_label, primary_role_type,
                primary_level, delegate_role_type, tier_sla_hours
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ");

        foreach ($chains as $c) {
            $chk->execute([$c[0]]);
            if ((int) $chk->fetchColumn() === 0) {
                $insChain->execute([$c[0], $c[1], $c[2], $c[3], $c[4], $c[5], $c[6]]);
                foreach ($c[7] as $t) {
                    $insTier->execute([$c[0], $t[0], $t[1], $t[2], $t[3], $t[4], $t[5]]);
                }
            }
        }
    }
}
