<?php

namespace App\Core;

use PDO;
use PDOException;

class Database
{
    private static ?PDO $instance = null;
    private static ?string $driver = null;

    /**
     * Determines whether the current environment is production.
     * Checks APP_ENV, HTTP_HOST (e.g. avo.sarsspl.com), and server user paths.
     */
    public static function isProduction(): bool
    {
        // 1. Explicit env variable (from .env or server environment)
        $appEnv = getenv('APP_ENV') ?: ($_ENV['APP_ENV'] ?? $_SERVER['APP_ENV'] ?? null);
        if ($appEnv !== null) {
            $appEnv = strtolower(trim((string)$appEnv));
            if ($appEnv === 'production' || $appEnv === 'prod') {
                return true;
            }
            if ($appEnv === 'local' || $appEnv === 'development' || $appEnv === 'dev') {
                return false;
            }
        }

        // 2. HTTP Host / Domain detection
        $host = $_SERVER['HTTP_HOST'] ?? $_SERVER['SERVER_NAME'] ?? '';
        if (!empty($host)) {
            $host = strtolower(explode(':', (string)$host)[0]);
            if ($host === 'avo.sarsspl.com' || str_ends_with($host, 'sarsspl.com')) {
                return true;
            }
            if ($host === 'localhost' || $host === '127.0.0.1' || $host === '::1') {
                return false;
            }
        }

        // 3. Document Root / File Path detection (Hostinger cPanel path contains u444388293)
        $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
        $dir = __DIR__;
        if (str_contains((string)$docRoot, 'u444388293') || str_contains((string)$dir, 'u444388293')) {
            return true;
        }

        // 4. On Windows local development machine, it is local
        if (PHP_OS_FAMILY === 'Windows') {
            return false;
        }

        return false;
    }

    public static function getConnection(): PDO
    {
        if (self::$instance === null) {
            self::loadEnv();

            $isProd = self::isProduction();

            // Dynamic defaults: local XAMPP vs production Hostinger (avo.sarsspl.com)
            $defaultHost = '127.0.0.1';
            $defaultPort = '3306';
            $defaultDb   = $isProd ? 'u444388293_avo_erp' : 'avo_erp';
            $defaultUser = $isProd ? 'u444388293_avo_erp' : 'root';
            $defaultPass = $isProd ? 'AVav@@2026' : '';

            $driver = getenv('DB_CONNECTION') ?: 'mysql';

            if ($driver === 'mysql') {
                $host   = getenv('DB_HOST') ?: $defaultHost;
                $port   = getenv('DB_PORT') ?: $defaultPort;
                $dbName = getenv('DB_DATABASE') ?: (getenv('DB_NAME') ?: $defaultDb);
                $user   = getenv('DB_USERNAME') ?: (getenv('DB_USER') ?: $defaultUser);
                $pass   = getenv('DB_PASSWORD') !== false 
                    ? getenv('DB_PASSWORD') 
                    : (getenv('DB_PASS') !== false ? getenv('DB_PASS') : $defaultPass);

                $dsn = "mysql:host={$host};port={$port};dbname={$dbName};charset=utf8mb4";

                try {
                    // Direct connection to the specific database
                    self::$instance = new PDO($dsn, $user, $pass, [
                        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                        PDO::ATTR_EMULATE_PREPARES => false,
                    ]);
                    self::$driver = 'mysql';
                } catch (PDOException $e) {
                    // On Linux / Hostinger, if 127.0.0.1 failed, try localhost socket
                    if ($isProd && $host === '127.0.0.1') {
                        try {
                            $sockDsn = "mysql:host=localhost;dbname={$dbName};charset=utf8mb4";
                            self::$instance = new PDO($sockDsn, $user, $pass, [
                                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                                PDO::ATTR_EMULATE_PREPARES => false,
                            ]);
                            self::$driver = 'mysql';
                            $e = null; // Successfully connected via socket
                        } catch (PDOException $sockErr) {
                            // keep original $e
                        }
                    }

                    if (self::$instance === null) {
                        // If local and database doesn't exist yet, attempt auto-creation
                        if (!$isProd && ($e->getCode() == 1049 || str_contains($e->getMessage(), 'Unknown database'))) {
                            try {
                                $adminPdo = new PDO("mysql:host={$host};port={$port}", $user, $pass, [
                                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                                ]);
                                $adminPdo->exec("CREATE DATABASE IF NOT EXISTS `{$dbName}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;");

                                self::$instance = new PDO($dsn, $user, $pass, [
                                    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                                    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                                    PDO::ATTR_EMULATE_PREPARES => false,
                                ]);
                                self::$driver = 'mysql';
                            } catch (PDOException $e2) {
                                self::$instance = self::createSqliteConnection();
                                self::$driver = 'sqlite';
                            }
                        } elseif (!$isProd) {
                            // Fallback to SQLite only in local dev if local MySQL is down
                            self::$instance = self::createSqliteConnection();
                            self::$driver = 'sqlite';
                        } else {
                            // On production, throw exception with clear details
                            throw new PDOException("Production Database connection failed [{$host} / {$dbName}]: " . $e->getMessage(), (int)$e->getCode());
                        }
                    }
                }
            } else {
                self::$instance = self::createSqliteConnection();
                self::$driver = 'sqlite';
            }

            self::initializeSchema(self::$instance, self::$driver);

            // Auto-seed default archetype users if users table is empty
            try {
                $userCount = (int) self::$instance->query("SELECT COUNT(*) FROM users")->fetchColumn();
                if ($userCount === 0) {
                    \App\Database\DatabaseSeeder::run();
                }
            } catch (\Throwable $t) {
                // Table might still be initializing
            }
        }

        return self::$instance;
    }

    public static function getDriver(): string
    {
        if (self::$driver === null) {
            self::getConnection();
        }
        return self::$driver ?? 'mysql';
    }

    public static function setConnection(?PDO $pdo): void
    {
        self::$instance = $pdo;
    }

    private static function loadEnv(): void
    {
        $envFile = dirname(__DIR__, 2) . '/.env';
        if (file_exists($envFile)) {
            $lines = file($envFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            foreach ($lines as $line) {
                $line = trim($line);
                if (str_starts_with($line, '#') || empty($line)) {
                    continue;
                }
                if (strpos($line, '=') !== false) {
                    [$k, $v] = explode('=', $line, 2);
                    $k = trim($k);
                    $v = trim($v);
                    putenv("{$k}={$v}");
                    $_ENV[$k] = $v;
                    $_SERVER[$k] = $v;
                }
            }
        }
    }

    private static function createSqliteConnection(): PDO
    {
        $dbDir = dirname(__DIR__, 2) . '/database';
        if (!is_dir($dbDir)) {
            mkdir($dbDir, 0777, true);
        }
        $dbPath = $dbDir . '/erp.sqlite';
        $pdo = new PDO("sqlite:{$dbPath}", null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON;');
        return $pdo;
    }

    public static function initializeSchema(PDO $pdo, string $driver = 'mysql'): void
    {
        $pk = ($driver === 'mysql') ? 'INT NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
        $timeUpdated = ($driver === 'mysql') 
            ? 'DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' 
            : 'DATETIME DEFAULT CURRENT_TIMESTAMP';

        $schema = <<<SQL
CREATE TABLE IF NOT EXISTS users (
    id {$pk},
    name VARCHAR(100) NOT NULL,
    username VARCHAR(80) DEFAULT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    temp_password VARCHAR(100) DEFAULT NULL,
    role VARCHAR(50) NOT NULL DEFAULT 'sales_rep',
    role_type VARCHAR(50) NOT NULL DEFAULT 'Sales',
    scope VARCHAR(20) NOT NULL DEFAULT 'own',
    level VARCHAR(10) NOT NULL DEFAULT 'L1',
    designation VARCHAR(100) DEFAULT 'Sales Executive',
    region VARCHAR(50) DEFAULT 'North',
    branch VARCHAR(100) DEFAULT 'HQ Hub',
    department VARCHAR(100) DEFAULT 'Commercial Sales',
    reporting_manager_id INT DEFAULT NULL,
    phone VARCHAR(30) DEFAULT NULL,
    emp_code VARCHAR(30) DEFAULT NULL,
    legacy_login_id INT DEFAULT NULL,
    legacy_engg_id INT DEFAULT NULL,
    legacy_designation VARCHAR(20) DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    avatar VARCHAR(255) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS products (
    id {$pk},
    sku VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    description TEXT DEFAULT NULL,
    category VARCHAR(100) NOT NULL,
    cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    tax_rate DECIMAL(5, 2) NOT NULL DEFAULT 10.00,
    stock_quantity INT NOT NULL DEFAULT 0,
    reorder_level INT NOT NULL DEFAULT 10,
    unit VARCHAR(20) NOT NULL DEFAULT 'pcs',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS customers (
    id {$pk},
    name VARCHAR(150) NOT NULL,
    company VARCHAR(150) DEFAULT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    phone VARCHAR(50) DEFAULT NULL,
    tax_number VARCHAR(50) DEFAULT NULL,
    credit_limit DECIMAL(12, 2) NOT NULL DEFAULT 5000.00,
    outstanding_balance DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    address TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id {$pk},
    order_number VARCHAR(50) NOT NULL UNIQUE,
    customer_id INT NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'draft',
    subtotal DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    tax_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    discount_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    grand_total DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    created_by_id INT NOT NULL,
    created_by_name VARCHAR(100) NOT NULL,
    approved_by_id INT DEFAULT NULL,
    approved_by_name VARCHAR(100) DEFAULT NULL,
    notes TEXT DEFAULT NULL,
    rejection_reason TEXT DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS order_items (
    id {$pk},
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    product_name VARCHAR(150) NOT NULL,
    sku VARCHAR(50) NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(12, 2) NOT NULL,
    tax_rate DECIMAL(5, 2) NOT NULL,
    tax_amount DECIMAL(12, 2) NOT NULL,
    line_total DECIMAL(12, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
    id {$pk},
    invoice_number VARCHAR(50) NOT NULL UNIQUE,
    order_id INT NOT NULL UNIQUE,
    customer_id INT NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    subtotal DECIMAL(12, 2) NOT NULL,
    tax_amount DECIMAL(12, 2) NOT NULL,
    discount_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    additional_charges DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    total_amount DECIMAL(12, 2) NOT NULL,
    paid_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(50) NOT NULL DEFAULT 'unpaid',
    due_date DATE NOT NULL,
    checksum VARCHAR(64) NOT NULL,
    billing_address TEXT DEFAULT NULL,
    customer_tax_id VARCHAR(80) DEFAULT NULL,
    po_reference VARCHAR(100) DEFAULT NULL,
    payment_terms VARCHAR(100) DEFAULT NULL,
    items_json LONGTEXT DEFAULT NULL,
    last_payment_method VARCHAR(50) DEFAULT NULL,
    last_payment_reference VARCHAR(100) DEFAULT NULL,
    issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    paid_at DATETIME DEFAULT NULL,
    notes TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS invoice_payments (
    id {$pk},
    receipt_number VARCHAR(50) NOT NULL UNIQUE,
    invoice_id INT NOT NULL,
    customer_id INT NOT NULL,
    amount DECIMAL(12, 2) NOT NULL,
    payment_type VARCHAR(20) NOT NULL DEFAULT 'FULL',
    payment_method VARCHAR(50) NOT NULL DEFAULT 'NEFT',
    reference_number VARCHAR(100) DEFAULT NULL,
    payment_date DATE NOT NULL,
    notes TEXT DEFAULT NULL,
    recorded_by_id INT DEFAULT NULL,
    recorded_by_name VARCHAR(100) NOT NULL DEFAULT 'System',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id {$pk},
    user_id INT DEFAULT NULL,
    user_name VARCHAR(100) DEFAULT 'System',
    user_role VARCHAR(50) DEFAULT 'system',
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id VARCHAR(50) NOT NULL,
    old_values TEXT DEFAULT NULL,
    new_values TEXT DEFAULT NULL,
    ip_address VARCHAR(50) DEFAULT '127.0.0.1',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rfp_bids (
    id {$pk},
    rfp_number VARCHAR(100) NOT NULL,
    normalized_rfp VARCHAR(100) NOT NULL,
    rfp_title VARCHAR(200) NOT NULL,
    end_client VARCHAR(150) NOT NULL,
    integrator_name VARCHAR(150) NOT NULL,
    salesperson_id INT NOT NULL,
    salesperson_name VARCHAR(100) NOT NULL,
    quote_amount DECIMAL(12, 2) NOT NULL,
    cost_amount DECIMAL(12, 2) NOT NULL,
    est_margin_pct DECIMAL(5, 2) NOT NULL,
    status VARCHAR(50) NOT NULL DEFAULT 'submitted',
    silent_link_id VARCHAR(64) DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS scrap_ledger (
    id {$pk},
    material_type VARCHAR(100) NOT NULL,
    weight_kg DECIMAL(10, 2) NOT NULL,
    serial_number VARCHAR(100) DEFAULT NULL,
    defect_reason TEXT NOT NULL,
    warehouse_branch VARCHAR(100) NOT NULL DEFAULT 'Central Storage Hub',
    operator_id INT NOT NULL,
    operator_name VARCHAR(100) NOT NULL,
    est_recovery_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS permission_matrix (
    id {$pk},
    role_type VARCHAR(50) NOT NULL,
    min_level VARCHAR(10) NOT NULL DEFAULT 'L1',
    module_key VARCHAR(50) NOT NULL,
    module_name VARCHAR(100) NOT NULL,
    can_view INT NOT NULL DEFAULT 1,
    can_create INT NOT NULL DEFAULT 0,
    can_edit INT NOT NULL DEFAULT 0,
    can_approve INT NOT NULL DEFAULT 0,
    can_delete INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales_leads (
    id {$pk},
    lead_number VARCHAR(30) NOT NULL UNIQUE,
    company_name VARCHAR(150) NOT NULL,
    contact_person VARCHAR(100) NOT NULL,
    contact_email VARCHAR(120),
    contact_phone VARCHAR(25) NOT NULL,
    city VARCHAR(50),
    state VARCHAR(50),
    region VARCHAR(50) DEFAULT 'North',
    sale_type VARCHAR(50) NOT NULL DEFAULT 'End_Customer',
    product_class VARCHAR(100),
    estimated_value DECIMAL(14,2) DEFAULT 0.00,
    source VARCHAR(50) DEFAULT 'Direct Inquiry',
    assigned_to_user_id INT NOT NULL,
    status VARCHAR(50) DEFAULT 'New',
    lost_reason VARCHAR(255) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS sales_visits (
    id {$pk},
    lead_id INT NULL,
    customer_name VARCHAR(150) NOT NULL,
    salesperson_id INT NOT NULL,
    visit_date DATE NOT NULL,
    check_in_time DATETIME NOT NULL,
    check_out_time DATETIME NULL,
    latitude DECIMAL(10,8) NULL,
    longitude DECIMAL(11,8) NULL,
    location_name VARCHAR(150) NULL,
    contact_person_met VARCHAR(100) NOT NULL,
    discussion_notes TEXT,
    next_follow_up DATE NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales_quotations (
    id {$pk},
    quote_number VARCHAR(35) NOT NULL UNIQUE,
    lead_id INT NULL,
    customer_name VARCHAR(150) NOT NULL,
    sale_type VARCHAR(50) NOT NULL DEFAULT 'End_Customer',
    salesperson_id INT NOT NULL,
    version VARCHAR(10) DEFAULT 'v1.0',
    subtotal_amount DECIMAL(14,2) NOT NULL,
    discount_amount DECIMAL(14,2) DEFAULT 0.00,
    total_cost_price DECIMAL(14,2) NOT NULL,
    total_msp_floor DECIMAL(14,2) NOT NULL,
    final_quote_amount DECIMAL(14,2) NOT NULL,
    gross_margin_percent DECIMAL(6,2) NOT NULL,
    is_below_msp TINYINT(1) DEFAULT 0,
    msp_shortfall_amount DECIMAL(14,2) DEFAULT 0.00,
    approval_status VARCHAR(50) DEFAULT 'Draft',
    approved_by_user_id INT NULL,
    approval_remarks TEXT NULL,
    valid_until DATE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS quotation_items (
    id {$pk},
    quotation_id INT NOT NULL,
    product_id INT NULL,
    product_name VARCHAR(150) NOT NULL,
    product_sku VARCHAR(60),
    quantity INT NOT NULL DEFAULT 1,
    unit_cost_price DECIMAL(12,2) NOT NULL,
    unit_msp_floor DECIMAL(12,2) NOT NULL,
    quoted_unit_price DECIMAL(12,2) NOT NULL,
    total_price DECIMAL(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS tender_register (
    id {$pk},
    tender_ref_no VARCHAR(80) NOT NULL UNIQUE,
    issuing_authority VARCHAR(150) NOT NULL,
    authority_type VARCHAR(50) NOT NULL DEFAULT 'PSU',
    tender_title VARCHAR(255) NOT NULL,
    estimated_value DECIMAL(15,2) NOT NULL,
    published_date DATE NOT NULL,
    bid_submission_deadline DATETIME NOT NULL,
    quote_strategy VARCHAR(50) NOT NULL DEFAULT 'Direct_AVO',
    allocated_dealer_name VARCHAR(150) NULL,
    assigned_officer_id INT NOT NULL,
    status VARCHAR(50) DEFAULT 'Identified',
    l1_vendor_name VARCHAR(150) NULL,
    l1_price DECIMAL(15,2) NULL,
    avo_quoted_price DECIMAL(15,2) NULL,
    outcome_remarks TEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tender_guarantees (
    id {$pk},
    tender_id INT NOT NULL,
    guarantee_type VARCHAR(50) NOT NULL DEFAULT 'EMD_BG',
    amount DECIMAL(14,2) NOT NULL,
    issuing_bank VARCHAR(100) NOT NULL,
    bg_number VARCHAR(80),
    effective_date DATE NOT NULL,
    expiry_date DATE NOT NULL,
    claim_expiry_date DATE NOT NULL,
    status VARCHAR(50) DEFAULT 'Active',
    release_date DATE NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS si_rfp_clusters (
    id {$pk},
    cluster_code VARCHAR(40) NOT NULL UNIQUE,
    end_client_name VARCHAR(150) NOT NULL,
    project_scope VARCHAR(255) NOT NULL,
    est_total_deal_value DECIMAL(15,2) NOT NULL,
    cluster_status VARCHAR(50) DEFAULT 'Active_Bidding',
    winning_si_name VARCHAR(150) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS si_rfp_bids (
    id {$pk},
    cluster_id INT NOT NULL,
    si_company_name VARCHAR(150) NOT NULL,
    quotation_id INT NULL,
    salesperson_name VARCHAR(100) NOT NULL,
    quoted_amount DECIMAL(14,2) NOT NULL,
    bid_status VARCHAR(50) DEFAULT 'Submitted'
);

CREATE TABLE IF NOT EXISTS email_settings (
    id {$pk},
    mail_driver VARCHAR(50) NOT NULL DEFAULT 'smtp',
    mail_host VARCHAR(255) NOT NULL,
    mail_port INT NOT NULL DEFAULT 587,
    mail_username VARCHAR(255) NOT NULL,
    mail_password VARCHAR(255) NOT NULL,
    mail_encryption VARCHAR(20) NOT NULL DEFAULT 'tls',
    mail_from_address VARCHAR(255) NOT NULL,
    mail_from_name VARCHAR(255) NOT NULL DEFAULT 'AVO Industrial ERP',
    reply_to_address VARCHAR(255) NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS email_templates (
    id {$pk},
    template_key VARCHAR(100) NOT NULL UNIQUE,
    template_name VARCHAR(150) NOT NULL,
    subject VARCHAR(255) NOT NULL,
    body_html LONGTEXT NOT NULL,
    available_variables VARCHAR(255) NOT NULL,
    category VARCHAR(50) NOT NULL DEFAULT 'General',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS countries (
    id {$pk},
    country_name VARCHAR(100) NOT NULL UNIQUE,
    country_code VARCHAR(10) NOT NULL UNIQUE,
    phone_code VARCHAR(10) NOT NULL,
    currency_code VARCHAR(10) NOT NULL DEFAULT 'INR',
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS states (
    id {$pk},
    country_id INT NOT NULL,
    state_name VARCHAR(100) NOT NULL,
    state_code VARCHAR(10) NULL,
    zone_id INT NULL,
    postal_circle VARCHAR(100) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated},
    UNIQUE (country_id, state_name)
);

CREATE TABLE IF NOT EXISTS cities (
    id {$pk},
    state_id INT NOT NULL,
    city_name VARCHAR(100) NOT NULL,
    pincode_prefix VARCHAR(10) NULL,
    tier VARCHAR(20) NOT NULL DEFAULT 'Tier-2',
    postal_region VARCHAR(100) NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    is_district TINYINT(1) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated},
    UNIQUE (state_id, city_name)
);

CREATE TABLE IF NOT EXISTS zones (
    id {$pk},
    zone_name VARCHAR(100) NOT NULL UNIQUE,
    zone_code VARCHAR(20) NOT NULL UNIQUE,
    regional_hub VARCHAR(150) NULL,
    description VARCHAR(255) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS postal_divisions (
    id {$pk},
    country_id INT NOT NULL,
    state_id INT NULL,
    zone_id INT NULL,
    circle_name VARCHAR(100) NOT NULL,
    region_name VARCHAR(100) NULL,
    division_name VARCHAR(120) NOT NULL,
    is_aps_defense TINYINT(1) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated},
    UNIQUE (circle_name, division_name)
);

CREATE TABLE IF NOT EXISTS pincode_masters (
    id {$pk},
    pincode VARCHAR(10) NOT NULL UNIQUE,
    country_id INT NOT NULL,
    state_id INT NULL,
    city_id INT NULL,
    zone_id INT NULL,
    division_id INT NULL,
    circle_name VARCHAR(100) NOT NULL,
    region_name VARCHAR(100) NULL,
    division_name VARCHAR(120) NULL,
    district_name VARCHAR(120) NULL,
    state_name VARCHAR(100) NULL,
    primary_office VARCHAR(150) NULL,
    primary_office_type VARCHAR(10) NULL,
    delivery_available TINYINT(1) NOT NULL DEFAULT 1,
    office_count INT NOT NULL DEFAULT 1,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    is_geo_verified TINYINT(1) NOT NULL DEFAULT 0,
    is_aps_defense TINYINT(1) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS post_offices (
    id {$pk},
    pincode_id INT NULL,
    pincode VARCHAR(10) NOT NULL,
    office_name VARCHAR(150) NOT NULL,
    office_type VARCHAR(10) NOT NULL DEFAULT 'BO',
    delivery_status VARCHAR(20) NOT NULL DEFAULT 'Delivery',
    division_id INT NULL,
    division_name VARCHAR(120) NOT NULL,
    region_name VARCHAR(100) NULL,
    circle_name VARCHAR(100) NOT NULL,
    district_name VARCHAR(120) NULL,
    state_name VARCHAR(100) NULL,
    state_id INT NULL,
    city_id INT NULL,
    zone_id INT NULL,
    latitude DECIMAL(10,7) NULL,
    longitude DECIMAL(10,7) NULL,
    raw_latitude VARCHAR(30) NULL,
    raw_longitude VARCHAR(30) NULL,
    is_geo_verified TINYINT(1) NOT NULL DEFAULT 0,
    is_aps_defense TINYINT(1) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS couriers (
    id {$pk},
    courier_name VARCHAR(100) NOT NULL UNIQUE,
    courier_code VARCHAR(50) NOT NULL UNIQUE,
    tracking_url_template VARCHAR(255) NULL,
    contact_person VARCHAR(100) NULL,
    contact_phone VARCHAR(50) NULL,
    contact_email VARCHAR(100) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS user_data_scopes (
    id {$pk},
    user_id INT NOT NULL,
    module_key VARCHAR(40) NOT NULL DEFAULT 'ALL',
    scope_mode VARCHAR(30) NOT NULL DEFAULT 'global',
    zone_id INT NULL,
    state_id INT NULL,
    city_id INT NULL,
    created_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

-- Module 11: Inventory, Warehouse, Dispatch & Freight (M5 + FR)
CREATE TABLE IF NOT EXISTS warehouses (
    id {$pk},
    code VARCHAR(30) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    hub_type VARCHAR(40) NOT NULL DEFAULT 'Regional_Hub',
    zone_id INT NULL,
    state_id INT NULL,
    city_id INT NULL,
    pincode VARCHAR(10) NULL,
    address TEXT NULL,
    manager_user_id INT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS inventory_bin_stock (
    id {$pk},
    warehouse_id INT NOT NULL,
    product_id INT NOT NULL,
    bin_type VARCHAR(30) NOT NULL DEFAULT 'GOOD_STOCK',
    quantity INT NOT NULL DEFAULT 0,
    reserved_quantity INT NOT NULL DEFAULT 0,
    reorder_level INT NOT NULL DEFAULT 5,
    weight_kg DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    remarks VARCHAR(255) NULL,
    updated_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS inventory_stock_requests (
    id {$pk},
    request_number VARCHAR(40) NOT NULL UNIQUE,
    warehouse_id INT NOT NULL,
    product_id INT NOT NULL,
    from_bin VARCHAR(30) NOT NULL,
    to_bin VARCHAR(30) NULL,
    request_type VARCHAR(30) NOT NULL DEFAULT 'DISCREPANCY',
    quantity_delta INT NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    requested_by_id INT NOT NULL,
    requested_by_name VARCHAR(100) NOT NULL,
    approved_by_id INT NULL,
    approved_by_name VARCHAR(100) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS engineer_spares_custody (
    id {$pk},
    custody_number VARCHAR(40) NOT NULL UNIQUE,
    warehouse_id INT NOT NULL,
    product_id INT NOT NULL,
    engineer_id INT NOT NULL,
    engineer_name VARCHAR(100) NOT NULL,
    ticket_ref VARCHAR(60) NULL,
    issued_qty INT NOT NULL DEFAULT 1,
    consumed_qty INT NOT NULL DEFAULT 0,
    returned_good_qty INT NOT NULL DEFAULT 0,
    returned_repair_qty INT NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'Issued',
    issued_by_id INT NULL,
    notes TEXT NULL,
    issued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS warehouse_fat_inspections (
    id {$pk},
    fat_number VARCHAR(40) NOT NULL UNIQUE,
    dispatch_id INT NULL,
    order_id INT NULL,
    warehouse_id INT NOT NULL,
    product_id INT NULL,
    equipment_category VARCHAR(30) NOT NULL DEFAULT 'IN_HOUSE',
    serial_number VARCHAR(100) NULL,
    sampling_policy VARCHAR(40) NOT NULL DEFAULT '100_MANDATORY',
    sample_selected INT NOT NULL DEFAULT 1,
    thd_pct DECIMAL(5, 2) NULL,
    load_voltage VARCHAR(50) NULL,
    discharge_test_notes TEXT NULL,
    certificate_ref VARCHAR(150) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    inspected_by_id INT NULL,
    inspected_by_name VARCHAR(100) NULL,
    inspected_at DATETIME NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS warehouse_dispatches (
    id {$pk},
    dispatch_number VARCHAR(40) NOT NULL UNIQUE,
    order_id INT NULL,
    order_number VARCHAR(50) NULL,
    invoice_number VARCHAR(50) NULL,
    tally_voucher_ref VARCHAR(60) NULL,
    source_system VARCHAR(20) NOT NULL DEFAULT 'ERP_SO',
    warehouse_id INT NOT NULL,
    customer_id INT NULL,
    customer_name VARCHAR(150) NOT NULL,
    destination_city VARCHAR(100) NULL,
    destination_state VARCHAR(100) NULL,
    destination_zone_id INT NULL,
    equipment_category VARCHAR(30) NOT NULL DEFAULT 'IN_HOUSE',
    credit_hold_days INT NOT NULL DEFAULT 0,
    so_created_date DATE NULL,
    net_so_aging_days INT NOT NULL DEFAULT 0,
    fat_status VARCHAR(30) NOT NULL DEFAULT 'Pending',
    fat_certificate_ref VARCHAR(150) NULL,
    serial_number VARCHAR(100) NULL,
    scan_mode VARCHAR(20) NOT NULL DEFAULT 'SCAN',
    manual_entry_flag INT NOT NULL DEFAULT 0,
    dc_number VARCHAR(50) NULL,
    courier_id INT NULL,
    courier_name VARCHAR(120) NULL,
    docket_lr_number VARCHAR(80) NULL,
    vehicle_number VARCHAR(40) NULL,
    staging_dock VARCHAR(40) NULL,
    etd_date DATE NULL,
    eta_date DATE NULL,
    pod_file_ref VARCHAR(200) NULL,
    pod_uploaded_at DATETIME NULL,
    tracking_events_json TEXT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Ready_For_FAT',
    dispatched_at DATETIME NULL,
    delivered_at DATETIME NULL,
    created_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS freight_rate_cards (
    id {$pk},
    courier_id INT NULL,
    courier_name VARCHAR(120) NOT NULL,
    origin_warehouse_id INT NOT NULL,
    origin_name VARCHAR(100) NOT NULL,
    destination_zone_id INT NULL,
    destination_zone_name VARCHAR(80) NOT NULL,
    base_weight_kg DECIMAL(10, 2) NOT NULL DEFAULT 50.00,
    base_rate_inr DECIMAL(12, 2) NOT NULL DEFAULT 1500.00,
    per_kg_rate_inr DECIMAL(10, 2) NOT NULL DEFAULT 12.00,
    volumetric_divisor INT NOT NULL DEFAULT 5000,
    sla_days INT NOT NULL DEFAULT 5,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS freight_ledger (
    id {$pk},
    lr_number VARCHAR(80) NOT NULL UNIQUE,
    dispatch_id INT NULL,
    courier_id INT NULL,
    courier_name VARCHAR(120) NOT NULL,
    transport_mode VARCHAR(30) NOT NULL DEFAULT 'Courier_Contract',
    origin_warehouse_id INT NULL,
    destination_zone_id INT NULL,
    chargeable_weight_kg DECIMAL(10, 2) NOT NULL DEFAULT 50.00,
    expected_cost_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    billed_amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    variance_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    allocation_method VARCHAR(20) NOT NULL DEFAULT 'EQUAL',
    linked_invoices_json TEXT NULL,
    recon_status VARCHAR(30) NOT NULL DEFAULT 'Pending_Bill',
    debit_note_ref VARCHAR(50) NULL,
    days_open INT NOT NULL DEFAULT 0,
    notes TEXT NULL,
    created_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS transit_loss_claims (
    id {$pk},
    claim_number VARCHAR(40) NOT NULL UNIQUE,
    lr_number VARCHAR(80) NOT NULL,
    dispatch_id INT NULL,
    invoice_number VARCHAR(50) NULL,
    courier_id INT NULL,
    transporter_name VARCHAR(120) NOT NULL,
    damaged_equipment VARCHAR(200) NOT NULL,
    claim_value_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    recovered_amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    shortfall_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    claim_date DATE NOT NULL,
    recovery_days INT NOT NULL DEFAULT 0,
    surveyor_notes TEXT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'Filed',
    cfo_approved_by_id INT NULL,
    cfo_approved_by_name VARCHAR(100) NULL,
    cfo_justification TEXT NULL,
    cfo_signed_hash VARCHAR(64) NULL,
    cfo_signed_at DATETIME NULL,
    created_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS warehouse_expenses (
    id {$pk},
    expense_number VARCHAR(40) NOT NULL UNIQUE,
    warehouse_id INT NOT NULL,
    expense_type VARCHAR(40) NOT NULL DEFAULT 'Delivery_Expense',
    linked_ref VARCHAR(60) NULL,
    description VARCHAR(255) NOT NULL,
    amount_inr DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    status VARCHAR(30) NOT NULL DEFAULT 'Submitted',
    submitted_by_id INT NOT NULL,
    submitted_by_name VARCHAR(100) NOT NULL,
    approved_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS product_categories (
    id {$pk},
    name VARCHAR(100) NOT NULL UNIQUE,
    code VARCHAR(30) NULL,
    description VARCHAR(255) NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS site_settings (
    id {$pk},
    site_title VARCHAR(150) NOT NULL DEFAULT 'AVO ERP',
    site_tagline VARCHAR(150) NOT NULL DEFAULT 'Enterprise Core',
    app_version VARCHAR(30) NOT NULL DEFAULT 'v2.0',
    company_name VARCHAR(180) NOT NULL DEFAULT 'AVO Electro Power',
    company_email VARCHAR(150) NULL,
    company_phone VARCHAR(40) NULL,
    company_address TEXT NULL,
    tax_id_label VARCHAR(30) NOT NULL DEFAULT 'GSTIN',
    tax_id_value VARCHAR(80) NULL,
    currency_code VARCHAR(10) NOT NULL DEFAULT 'INR',
    currency_symbol VARCHAR(10) NOT NULL DEFAULT '₹',
    currency_locale VARCHAR(20) NOT NULL DEFAULT 'en-IN',
    date_format VARCHAR(30) NOT NULL DEFAULT 'dd MMM yyyy',
    timezone VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata',
    fiscal_year_start_month INT NOT NULL DEFAULT 4,
    default_tax_rate DECIMAL(5, 2) NOT NULL DEFAULT 18.00,
    high_value_order_threshold DECIMAL(14, 2) NOT NULL DEFAULT 1000.00,
    support_email VARCHAR(150) NULL,
    footer_text VARCHAR(255) NULL,
    updated_by_id INT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS inventory_stock_movements (
    id {$pk},
    movement_number VARCHAR(40) NOT NULL UNIQUE,
    product_id INT NOT NULL,
    product_sku VARCHAR(60) NOT NULL,
    product_name VARCHAR(200) NOT NULL,
    warehouse_id INT NULL,
    warehouse_name VARCHAR(150) NULL,
    movement_type VARCHAR(50) NOT NULL,
    direction VARCHAR(15) NOT NULL,
    moved_qty INT NOT NULL DEFAULT 0,
    quantity_delta INT NOT NULL DEFAULT 0,
    stock_before INT NOT NULL DEFAULT 0,
    stock_after INT NOT NULL DEFAULT 0,
    bin_before INT NULL,
    bin_after INT NULL,
    source_location VARCHAR(160) NOT NULL,
    destination_location VARCHAR(160) NOT NULL,
    source_bin VARCHAR(30) NULL,
    destination_bin VARCHAR(30) NULL,
    reference_type VARCHAR(50) NULL,
    reference_id VARCHAR(60) NULL,
    reason TEXT NOT NULL,
    unit_cost_snapshot DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    total_value_impact DECIMAL(14, 2) NOT NULL DEFAULT 0.00,
    performed_by_id INT NULL,
    performed_by_name VARCHAR(100) NOT NULL DEFAULT 'System',
    performed_by_role VARCHAR(50) NOT NULL DEFAULT 'system',
    ip_address VARCHAR(50) DEFAULT '127.0.0.1',
    backfill_key VARCHAR(120) NULL UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_table_preferences (
    id {$pk},
    user_id INT NOT NULL,
    table_key VARCHAR(160) NOT NULL,
    hidden_columns TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated},
    UNIQUE (user_id, table_key)
);

CREATE TABLE IF NOT EXISTS customer_state_gstins (
    id {$pk},
    customer_id INT NOT NULL,
    state_code VARCHAR(10) NOT NULL,
    state_name VARCHAR(120) NOT NULL,
    gstin VARCHAR(20) NOT NULL,
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated},
    UNIQUE (customer_id, state_code)
);

CREATE TABLE IF NOT EXISTS so_buyback_commitments (
    id {$pk},
    order_id INT NOT NULL UNIQUE,
    old_equipment_model VARCHAR(150) NOT NULL,
    buyback_qty INT NOT NULL DEFAULT 1,
    scrap_credit_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    custody_status VARCHAR(40) NOT NULL DEFAULT 'Pending_Pickup',
    pickup_notes TEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS so_hold_periods (
    id {$pk},
    order_id INT NOT NULL,
    hold_reason VARCHAR(60) NOT NULL,
    hold_notes TEXT NULL,
    started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    released_at DATETIME NULL,
    released_by_id INT NULL,
    released_by_name VARCHAR(100) NULL,
    created_by_id INT NULL,
    created_by_name VARCHAR(100) NULL
);

CREATE TABLE IF NOT EXISTS so_tally_sync_queue (
    id {$pk},
    order_id INT NOT NULL,
    order_number VARCHAR(50) NOT NULL,
    voucher_type VARCHAR(60) NOT NULL DEFAULT 'Sales_Voucher',
    xml_payload LONGTEXT NOT NULL,
    sync_status VARCHAR(30) NOT NULL DEFAULT 'queued',
    retry_count INT NOT NULL DEFAULT 0,
    next_retry_at DATETIME NULL,
    last_error TEXT NULL,
    tally_voucher_ref VARCHAR(80) NULL,
    synced_at DATETIME NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at {$timeUpdated}
);

CREATE TABLE IF NOT EXISTS so_asset_allocations (
    id {$pk},
    order_id INT NOT NULL,
    order_number VARCHAR(50) NOT NULL,
    customer_id INT NOT NULL,
    customer_name VARCHAR(150) NOT NULL,
    supply_type VARCHAR(40) NOT NULL,
    product_id INT NOT NULL,
    product_name VARCHAR(150) NOT NULL,
    sku VARCHAR(50) NOT NULL,
    quantity INT NOT NULL,
    unit_cost_value DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    accounting_treatment VARCHAR(80) NOT NULL,
    target_site_code VARCHAR(80) NULL,
    target_site_name VARCHAR(150) NULL,
    allocation_status VARCHAR(40) NOT NULL DEFAULT 'Active',
    allocated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS metric_catalogue (
    metric_code VARCHAR(64) PRIMARY KEY,
    display_name VARCHAR(128) NOT NULL,
    source_entity VARCHAR(64) NOT NULL,
    formula_sql TEXT NOT NULL,
    temporal_grain VARCHAR(32) NOT NULL,
    unit_type VARCHAR(16) NOT NULL,
    peer_comparator VARCHAR(64) NULL,
    target_threshold DECIMAL(14, 2) NULL,
    alert_breach_direction VARCHAR(8) NULL,
    drill_route VARCHAR(160) NULL,
    description TEXT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS role_dashboard_layouts (
    layout_id VARCHAR(36) PRIMARY KEY,
    role_type VARCHAR(32) NOT NULL,
    panel_code VARCHAR(32) NOT NULL,
    panel_title VARCHAR(128) NOT NULL,
    widget_type VARCHAR(32) NOT NULL,
    bound_metric_code VARCHAR(64) NOT NULL,
    grid_position_json TEXT NOT NULL,
    config_json TEXT NULL,
    refresh_interval_sec INT DEFAULT 300,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS report_saved_views (
    view_id VARCHAR(36) PRIMARY KEY,
    report_code VARCHAR(64) NOT NULL,
    base_query_id VARCHAR(32) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    view_name VARCHAR(128) NOT NULL,
    description TEXT NULL,
    filter_criteria_json TEXT NOT NULL,
    grouping_columns_json TEXT NOT NULL,
    export_schedule_cron VARCHAR(64) NULL,
    notification_channel VARCHAR(16) DEFAULT 'none',
    recipients_json TEXT NULL,
    is_system_default TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS report_dispatch_logs (
    id {$pk},
    view_id VARCHAR(36) NULL,
    report_code VARCHAR(64) NOT NULL,
    channel VARCHAR(24) NOT NULL,
    recipient_summary VARCHAR(255) NULL,
    row_count INT NOT NULL DEFAULT 0,
    status VARCHAR(24) NOT NULL DEFAULT 'sent',
    payload_preview TEXT NULL,
    error_message TEXT NULL,
    triggered_by_id INT NULL,
    dispatched_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS product_price_history (
    id {$pk},
    product_id INT NOT NULL,
    change_source VARCHAR(40) NOT NULL DEFAULT 'STOCK_INWARD',
    pricing_strategy VARCHAR(30) NOT NULL DEFAULT 'latest_batch',
    qty_before INT NOT NULL DEFAULT 0,
    qty_delta INT NOT NULL DEFAULT 0,
    qty_after INT NOT NULL DEFAULT 0,
    old_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    new_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    applied_cost_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    old_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    new_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    applied_selling_price DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    weighted_avg_cost DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    weighted_avg_selling DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
    reference_id VARCHAR(100) NULL,
    reason TEXT NULL,
    changed_by_id INT NULL,
    changed_by_name VARCHAR(120) NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
SQL;

        // Split by statement and execute safely
        $statements = array_filter(array_map('trim', explode(';', $schema)));
        foreach ($statements as $stmt) {
            if (!empty($stmt)) {
                $pdo->exec($stmt);
            }
        }

        self::ensureGeoMasterColumnsAndIndexes($pdo, $driver);
        self::ensureSalesOrderM4ColumnsAndIndexes($pdo, $driver);
        self::ensureIdentityExtensionColumnsAndIndexes($pdo, $driver);
    }

    private static function getTableColumns(PDO $pdo, string $driver, string $table): array
    {
        if ($driver === 'sqlite') {
            $rows = $pdo->query("PRAGMA table_info({$table})")->fetchAll(PDO::FETCH_ASSOC);
            return array_column($rows, 'name');
        }
        $rows = $pdo->query("SHOW COLUMNS FROM `{$table}`")->fetchAll(PDO::FETCH_ASSOC);
        return array_column($rows, 'Field');
    }

    private static function ensureColumn(PDO $pdo, string $driver, string $table, string $column, string $definition): void
    {
        $cols = self::getTableColumns($pdo, $driver, $table);
        if (!in_array($column, $cols, true)) {
            $pdo->exec("ALTER TABLE `{$table}` ADD COLUMN `{$column}` {$definition}");
        }
    }

    private static function ensureIndex(PDO $pdo, string $driver, string $table, string $indexName, string $columns): void
    {
        if ($driver === 'sqlite') {
            $pdo->exec("CREATE INDEX IF NOT EXISTS {$indexName} ON {$table} ({$columns})");
            return;
        }
        $stmt = $pdo->prepare("SHOW INDEX FROM `{$table}` WHERE Key_name = ?");
        $stmt->execute([$indexName]);
        if (!$stmt->fetch()) {
            $pdo->exec("CREATE INDEX `{$indexName}` ON `{$table}` ({$columns})");
        }
    }

    private static function ensureGeoMasterColumnsAndIndexes(PDO $pdo, string $driver): void
    {
        self::ensureColumn($pdo, $driver, 'states', 'zone_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'states', 'postal_circle', 'VARCHAR(100) NULL');

        self::ensureColumn($pdo, $driver, 'cities', 'postal_region', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'cities', 'latitude', 'DECIMAL(10,7) NULL');
        self::ensureColumn($pdo, $driver, 'cities', 'longitude', 'DECIMAL(10,7) NULL');
        self::ensureColumn($pdo, $driver, 'cities', 'is_district', 'TINYINT(1) NOT NULL DEFAULT 0');

        self::ensureIndex($pdo, $driver, 'pincode_masters', 'idx_pm_state', 'state_id');
        self::ensureIndex($pdo, $driver, 'pincode_masters', 'idx_pm_city', 'city_id');
        self::ensureIndex($pdo, $driver, 'pincode_masters', 'idx_pm_zone', 'zone_id');
        self::ensureIndex($pdo, $driver, 'pincode_masters', 'idx_pm_division', 'division_id');
        self::ensureIndex($pdo, $driver, 'pincode_masters', 'idx_pm_district', 'district_name');

        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_pincode', 'pincode');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_pincode_id', 'pincode_id');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_state', 'state_id');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_city', 'city_id');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_division', 'division_id');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_office_name', 'office_name');
        self::ensureIndex($pdo, $driver, 'post_offices', 'idx_po_type_delivery', 'office_type, delivery_status');

        self::ensureColumn($pdo, $driver, 'customers', 'pincode', 'VARCHAR(10) NULL');
        self::ensureColumn($pdo, $driver, 'customers', 'zone_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'customers', 'state_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'customers', 'city_id', 'INT NULL');

        self::ensureColumn($pdo, $driver, 'sales_leads', 'zone_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'sales_leads', 'state_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'sales_leads', 'city_id', 'INT NULL');

        self::ensureIndex($pdo, $driver, 'user_data_scopes', 'idx_uds_user_module', 'user_id, module_key');
        self::ensureIndex($pdo, $driver, 'user_data_scopes', 'idx_uds_zone', 'zone_id');
        self::ensureIndex($pdo, $driver, 'user_data_scopes', 'idx_uds_state', 'state_id');
        self::ensureIndex($pdo, $driver, 'user_data_scopes', 'idx_uds_city', 'city_id');

        // Inventory & Logistics module indexes
        self::ensureIndex($pdo, $driver, 'inventory_bin_stock', 'idx_ibs_wh_prod_bin', 'warehouse_id, product_id, bin_type');
        self::ensureIndex($pdo, $driver, 'inventory_stock_requests', 'idx_isr_status_wh', 'status, warehouse_id');
        self::ensureIndex($pdo, $driver, 'engineer_spares_custody', 'idx_esc_eng_status', 'engineer_id, status');
        self::ensureIndex($pdo, $driver, 'warehouse_fat_inspections', 'idx_wfi_dispatch_status', 'dispatch_id, status');
        self::ensureIndex($pdo, $driver, 'warehouse_dispatches', 'idx_wd_status_wh', 'status, warehouse_id');
        self::ensureIndex($pdo, $driver, 'freight_ledger', 'idx_fl_recon_courier', 'recon_status, courier_id');
        self::ensureIndex($pdo, $driver, 'transit_loss_claims', 'idx_tlc_courier_status', 'courier_id, status');
        self::ensureIndex($pdo, $driver, 'warehouse_expenses', 'idx_we_wh_status', 'warehouse_id, status');
        self::ensureIndex($pdo, $driver, 'inventory_stock_movements', 'idx_ism_prod_created', 'product_id, created_at');
        self::ensureIndex($pdo, $driver, 'inventory_stock_movements', 'idx_ism_wh_created', 'warehouse_id, created_at');
        self::ensureIndex($pdo, $driver, 'inventory_stock_movements', 'idx_ism_type_dir', 'movement_type, direction');
        self::ensureIndex($pdo, $driver, 'inventory_stock_movements', 'idx_ism_ref', 'reference_type, reference_id');

        // Invoice Partial/Full Payment Ledger & Customizable Bill columns/indexes
        self::ensureColumn($pdo, $driver, 'invoices', 'discount_amount', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'invoices', 'additional_charges', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'invoices', 'billing_address', 'TEXT NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'customer_tax_id', 'VARCHAR(80) NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'po_reference', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'payment_terms', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'items_json', 'LONGTEXT NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'paid_amount', 'DECIMAL(12, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'invoices', 'last_payment_method', 'VARCHAR(50) NULL');
        self::ensureColumn($pdo, $driver, 'invoices', 'last_payment_reference', 'VARCHAR(100) NULL');
        self::ensureIndex($pdo, $driver, 'invoice_payments', 'idx_ip_invoice_id', 'invoice_id');
        self::ensureIndex($pdo, $driver, 'invoice_payments', 'idx_ip_customer_id', 'customer_id');
        self::ensureIndex($pdo, $driver, 'product_categories', 'idx_pc_status', 'status');
        self::ensureIndex($pdo, $driver, 'product_price_history', 'idx_pph_product', 'product_id, id');
    }

    public static function ensureSalesOrderM4ColumnsAndIndexes(PDO $pdo, string $driver): void
    {
        self::ensureColumn($pdo, $driver, 'site_settings', 'tally_online', 'TINYINT(1) NOT NULL DEFAULT 1');

        self::ensureColumn($pdo, $driver, 'orders', 'supply_type', "VARCHAR(40) NOT NULL DEFAULT 'New_Equipment'");
        self::ensureColumn($pdo, $driver, 'orders', 'is_zero_value_opex', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'source_quotation_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'source_quotation_number', 'VARCHAR(50) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'place_of_supply_state_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'place_of_supply_state', 'VARCHAR(120) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'place_of_supply_code', 'VARCHAR(10) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'buyer_gstin', 'VARCHAR(20) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_name', 'VARCHAR(150) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_address', 'TEXT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_city', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_state', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_pincode', 'VARCHAR(15) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_contact', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'consignee_phone', 'VARCHAR(30) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'payment_terms', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'customer_po_number', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'customer_po_date', 'VARCHAR(30) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'customer_po_file_name', 'VARCHAR(255) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'customer_po_file_data', 'LONGTEXT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'po_verified', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'delivery_mode', "VARCHAR(40) NOT NULL DEFAULT 'Site_Delivery'");
        self::ensureColumn($pdo, $driver, 'orders', 'installation_scope', "VARCHAR(40) NOT NULL DEFAULT 'AVO_Scope'");
        self::ensureColumn($pdo, $driver, 'orders', 'has_buyback', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'is_solar_epc', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'epc_milestones_json', 'LONGTEXT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_epc_approved_by', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_epc_approved_at', 'DATETIME NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'credit_check_status', "VARCHAR(40) NOT NULL DEFAULT 'Cleared'");
        self::ensureColumn($pdo, $driver, 'orders', 'credit_limit_snapshot', 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'orders', 'outstanding_snapshot', 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'orders', 'overdue_amount_snapshot', 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'orders', 'projected_exposure', 'DECIMAL(14, 2) NOT NULL DEFAULT 0.00');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_override_by_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_override_by_name', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_override_reason', 'TEXT NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_override_hash', 'VARCHAR(64) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'cfo_override_at', 'DATETIME NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'is_on_hold', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'hold_reason', 'VARCHAR(60) NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'hold_started_at', 'DATETIME NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'total_hold_days', 'INT NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'tally_sync_status', "VARCHAR(30) NOT NULL DEFAULT 'pending'");
        self::ensureColumn($pdo, $driver, 'orders', 'released_for_dispatch', 'TINYINT(1) NOT NULL DEFAULT 0');
        self::ensureColumn($pdo, $driver, 'orders', 'released_at', 'DATETIME NULL');
        self::ensureColumn($pdo, $driver, 'orders', 'recurring_source_ref', 'VARCHAR(80) NULL');

        self::ensureColumn($pdo, $driver, 'order_items', 'target_site_code', 'VARCHAR(80) NULL');
        self::ensureColumn($pdo, $driver, 'order_items', 'target_site_name', 'VARCHAR(150) NULL');

        self::ensureIndex($pdo, $driver, 'orders', 'idx_orders_m4_supply_hold', 'supply_type, is_on_hold');
        self::ensureIndex($pdo, $driver, 'so_hold_periods', 'idx_shp_order_id', 'order_id');
        self::ensureIndex($pdo, $driver, 'so_tally_sync_queue', 'idx_stsq_status_order', 'sync_status, order_id');
        self::ensureIndex($pdo, $driver, 'so_asset_allocations', 'idx_saa_order_customer', 'order_id, customer_id');
    }

    public static function ensureIdentityExtensionColumnsAndIndexes(PDO $pdo, string $driver): void
    {
        self::ensureColumn($pdo, $driver, 'users', 'username', 'VARCHAR(80) NULL');
        self::ensureColumn($pdo, $driver, 'users', 'temp_password', 'VARCHAR(100) NULL');
        self::ensureColumn($pdo, $driver, 'users', 'phone', 'VARCHAR(30) NULL');
        self::ensureColumn($pdo, $driver, 'users', 'emp_code', 'VARCHAR(30) NULL');
        self::ensureColumn($pdo, $driver, 'users', 'legacy_login_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'users', 'legacy_engg_id', 'INT NULL');
        self::ensureColumn($pdo, $driver, 'users', 'legacy_designation', 'VARCHAR(20) NULL');
        self::ensureColumn($pdo, $driver, 'users', 'is_active', 'TINYINT(1) NOT NULL DEFAULT 1');

        self::ensureIndex($pdo, $driver, 'users', 'idx_users_username', 'username');
        self::ensureIndex($pdo, $driver, 'users', 'idx_users_legacy_login', 'legacy_login_id');
        self::ensureIndex($pdo, $driver, 'users', 'idx_users_legacy_engg', 'legacy_engg_id');
    }
}
