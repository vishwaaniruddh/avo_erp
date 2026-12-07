<?php

namespace App\Services;

use App\Core\Database;
use PDO;

/**
 * Module 01 Foundation Schema Manager (MA-02..06, TS-01..04):
 * customer_sites, site_assets, site_engineer_mappings, temp_sites, site_bulk_import_batches.
 * Idempotently upgrades columns to match legacy avo_old_project site registration & temp site forms.
 */
class SiteAssetSchemaService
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
            CREATE TABLE IF NOT EXISTS customer_sites (
                id {$pk},
                site_code VARCHAR(64) NOT NULL,
                customer_id INT NOT NULL,
                customer_name VARCHAR(160) NOT NULL,
                site_name VARCHAR(160) NOT NULL,
                vertical VARCHAR(64) NOT NULL DEFAULT 'Enterprise',
                coverage_type VARCHAR(32) NOT NULL DEFAULT 'Warranty',
                address TEXT NULL,
                zone_id INT NULL,
                state_id INT NULL,
                city_id INT NULL,
                state_name VARCHAR(100) NULL,
                city_name VARCHAR(100) NULL,
                pincode VARCHAR(12) NULL,
                latitude DECIMAL(10, 7) NULL,
                longitude DECIMAL(10, 7) NULL,
                spoc_name VARCHAR(120) NULL,
                spoc_phone VARCHAR(40) NULL,
                spoc_email VARCHAR(120) NULL,
                po_number VARCHAR(80) NULL,
                po_date DATE NULL,
                coverage_start DATE NULL,
                coverage_end DATE NULL,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                created_by_id INT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS site_assets (
                id {$pk},
                site_id INT NULL,
                temp_site_id INT NULL,
                customer_id INT NULL,
                product_id INT NULL,
                sku VARCHAR(80) NULL,
                product_name VARCHAR(180) NOT NULL,
                serial_number VARCHAR(100) NOT NULL,
                capacity_kva VARCHAR(40) NULL,
                battery_bank_details VARCHAR(160) NULL,
                installation_date DATE NULL,
                coverage_status VARCHAR(32) NOT NULL DEFAULT 'IN_WARRANTY',
                warranty_start DATE NULL,
                warranty_end DATE NULL,
                amc_start DATE NULL,
                amc_end DATE NULL,
                rate_card_per_visit_inr DECIMAL(12, 2) NOT NULL DEFAULT 2500.00,
                source_order_id INT NULL,
                pending_checker_status VARCHAR(24) NULL,
                created_by_id INT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS site_engineer_mappings (
                id {$pk},
                site_id INT NOT NULL,
                engineer_user_id INT NOT NULL,
                engineer_name VARCHAR(120) NOT NULL,
                role_tag VARCHAR(24) NOT NULL DEFAULT 'Primary',
                distance_km DECIMAL(8, 2) NOT NULL DEFAULT 0.00,
                is_active TINYINT(1) NOT NULL DEFAULT 1,
                assigned_by_id INT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS temp_sites (
                id {$pk},
                temp_site_code VARCHAR(40) NOT NULL,
                customer_name VARCHAR(160) NOT NULL,
                contact_person VARCHAR(120) NULL,
                contact_phone VARCHAR(40) NULL,
                address TEXT NULL,
                pincode VARCHAR(12) NULL,
                state_id INT NULL,
                city_id INT NULL,
                branch_name VARCHAR(100) NULL,
                reported_asset_model VARCHAR(160) NULL,
                reported_serial VARCHAR(100) NULL,
                reported_issue TEXT NOT NULL,
                assigned_salesperson_id INT NULL,
                assigned_salesperson_name VARCHAR(120) NULL,
                assigned_engineer_id INT NULL,
                assigned_engineer_name VARCHAR(120) NULL,
                status VARCHAR(40) NOT NULL DEFAULT 'OPEN',
                converted_site_id INT NULL,
                closure_reason_code VARCHAR(64) NULL,
                closure_notes TEXT NULL,
                dues_collected_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                estimated_cost_to_serve_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
                tickets_served_count INT NOT NULL DEFAULT 1,
                created_by_id INT NULL,
                opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                closed_at DATETIME NULL
            )
        ");

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS site_bulk_import_batches (
                id {$pk},
                filename VARCHAR(255) NOT NULL,
                total_rows INT NOT NULL DEFAULT 0,
                inserted_rows INT NOT NULL DEFAULT 0,
                failed_rows INT NOT NULL DEFAULT 0,
                error_report_json TEXT NULL,
                status VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
                uploaded_by_id INT NULL,
                uploaded_by_name VARCHAR(120) NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        ");

        // Legacy avo_old_project extended columns for Permanent Sites
        self::col($pdo, $driver, 'customer_sites', 'do_number', 'VARCHAR(80) NULL');
        self::col($pdo, $driver, 'customer_sites', 'do_date', 'DATE NULL');
        self::col($pdo, $driver, 'customer_sites', 'delivery_mode', "VARCHAR(32) DEFAULT 'site_del'");
        self::col($pdo, $driver, 'customer_sites', 'site_category', "VARCHAR(24) DEFAULT 'sales'");
        self::col($pdo, $driver, 'customer_sites', 'pm_interval_months', 'INT DEFAULT 3');
        self::col($pdo, $driver, 'customer_sites', 'buyer_address', 'TEXT NULL');
        self::col($pdo, $driver, 'customer_sites', 'buyer_gstin', 'VARCHAR(32) NULL');
        self::col($pdo, $driver, 'customer_sites', 'salesperson_name', 'VARCHAR(120) NULL');
        self::col($pdo, $driver, 'customer_sites', 'sites_batch_count', 'INT DEFAULT 1');
        self::col($pdo, $driver, 'customer_sites', 'bank_end_user', 'VARCHAR(160) NULL');
        self::col($pdo, $driver, 'customer_sites', 'area_landmark', 'VARCHAR(160) NULL');
        self::col($pdo, $driver, 'customer_sites', 'branch_id', 'INT NULL');
        self::col($pdo, $driver, 'customer_sites', 'branch_name', 'VARCHAR(100) NULL');
        self::col($pdo, $driver, 'customer_sites', 'others_description', 'TEXT NULL');
        self::col($pdo, $driver, 'customer_sites', 'others_rate', 'DECIMAL(12, 2) DEFAULT 0.00');
        self::col($pdo, $driver, 'customer_sites', 'has_buyback', 'TINYINT(1) DEFAULT 0');
        self::col($pdo, $driver, 'customer_sites', 'buyback_details', 'TEXT NULL');
        self::col($pdo, $driver, 'customer_sites', 'buyback_amount_inr', 'DECIMAL(12, 2) DEFAULT 0.00');

        // Extended multi-component asset columns
        self::col($pdo, $driver, 'site_assets', 'asset_category', "VARCHAR(64) DEFAULT 'UPS'");
        self::col($pdo, $driver, 'site_assets', 'model_spec_id', 'INT NULL');
        self::col($pdo, $driver, 'site_assets', 'quantity', 'INT DEFAULT 1');
        self::col($pdo, $driver, 'site_assets', 'warranty_months', 'INT DEFAULT 12');
        self::col($pdo, $driver, 'site_assets', 'unit_rate_inr', 'DECIMAL(12, 2) DEFAULT 0.00');
        self::col($pdo, $driver, 'site_assets', 'buyback_rate_inr', 'DECIMAL(12, 2) DEFAULT 0.00');

        // Legacy newtempsite.php extended columns
        self::col($pdo, $driver, 'temp_sites', 'subject', 'VARCHAR(200) NULL');
        self::col($pdo, $driver, 'temp_sites', 'po_number', 'VARCHAR(80) NULL');
        self::col($pdo, $driver, 'temp_sites', 'atm_site_id', 'VARCHAR(80) NULL');
        self::col($pdo, $driver, 'temp_sites', 'bank_end_user', 'VARCHAR(160) NULL');
        self::col($pdo, $driver, 'temp_sites', 'area_landmark', 'VARCHAR(160) NULL');
        self::col($pdo, $driver, 'temp_sites', 'city_name', 'VARCHAR(100) NULL');
        self::col($pdo, $driver, 'temp_sites', 'state_name', 'VARCHAR(100) NULL');
        self::col($pdo, $driver, 'temp_sites', 'branch_id', 'INT NULL');
        self::col($pdo, $driver, 'temp_sites', 'site_classification', "VARCHAR(40) DEFAULT 'goodwill'");
        self::col($pdo, $driver, 'temp_sites', 'call_type', "VARCHAR(32) DEFAULT 'service'");
        self::col($pdo, $driver, 'temp_sites', 'problem_category', 'VARCHAR(100) NULL');
        self::col($pdo, $driver, 'temp_sites', 'contact_email', 'VARCHAR(120) NULL');
        self::col($pdo, $driver, 'temp_sites', 'whatsapp_numbers', 'TEXT NULL');
        self::col($pdo, $driver, 'temp_sites', 'cc_emails', 'TEXT NULL');
        self::col($pdo, $driver, 'temp_sites', 'approved_by', 'VARCHAR(120) NULL');
        self::col($pdo, $driver, 'temp_sites', 'temp_reason', 'TEXT NULL');

        if ($driver === 'mysql') {
            self::idx($pdo, 'customer_sites', 'idx_cs_code', 'site_code');
            self::idx($pdo, 'customer_sites', 'idx_cs_customer', 'customer_id');
            self::idx($pdo, 'site_assets', 'idx_sa_site', 'site_id');
            self::idx($pdo, 'site_assets', 'idx_sa_serial', 'serial_number');
            self::idx($pdo, 'temp_sites', 'idx_ts_status', 'status, opened_at');
        }

        self::$ensured = true;
    }

    private static function col(PDO $pdo, string $driver, string $table, string $col, string $def): void
    {
        try {
            $cols = ($driver === 'sqlite')
                ? array_column($pdo->query("PRAGMA table_info({$table})")->fetchAll(PDO::FETCH_ASSOC), 'name')
                : array_column($pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_ASSOC), 'Field');
            if (!in_array($col, $cols, true)) {
                $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$col}` {$def}");
            }
        } catch (\Throwable $e) {
            // Non-fatal
        }
    }

    private static function idx(PDO $pdo, string $table, string $name, string $cols): void
    {
        try {
            $st = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = ?");
            $st->execute([$name]);
            if (!$st->fetch()) {
                $pdo->exec("CREATE INDEX `{$name}` ON `{$table}` ({$cols})");
            }
        } catch (\Throwable $e) {
            // Non-fatal
        }
    }
}
