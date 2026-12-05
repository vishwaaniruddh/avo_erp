<?php

namespace App\Services;

use App\Core\Database;
use App\Models\AuditLog;
use InvalidArgumentException;
use PDO;

class SiteSettingsService
{
    private PDO $pdo;

    public function __construct(?PDO $pdo = null)
    {
        $this->pdo = $pdo ?? Database::getConnection();
    }

    public static function ensureDefaultRow(PDO $pdo): void
    {
        $cnt = (int)$pdo->query("SELECT COUNT(*) FROM site_settings")->fetchColumn();
        if ($cnt > 0) {
            return;
        }
        $stmt = $pdo->prepare("
            INSERT INTO site_settings (
                site_title, site_tagline, app_version, company_name,
                company_email, company_phone, company_address,
                tax_id_label, tax_id_value, currency_code, currency_symbol,
                currency_locale, date_format, timezone, fiscal_year_start_month,
                default_tax_rate, high_value_order_threshold, support_email, footer_text
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        $stmt->execute([
            'AVO ERP',
            'Enterprise Core',
            'v2.0',
            'AVO Electro Power',
            'billing@avoerp.com',
            '+91 22 4000 8000',
            'Plot C-14, Chakan Industrial Area, Pune, Maharashtra',
            'GSTIN',
            '27AABCA1234F1Z5',
            'INR',
            '₹',
            'en-IN',
            'dd MMM yyyy',
            'Asia/Kolkata',
            4,
            18.00,
            1000.00,
            'support@avoerp.com',
            'AVO ERP Enterprise System',
        ]);
    }

    public function getSettings(): array
    {
        self::ensureDefaultRow($this->pdo);

        $row = $this->pdo->query("
            SELECT s.*, u.name AS updated_by_name
            FROM site_settings s
            LEFT JOIN users u ON s.updated_by_id = u.id
            ORDER BY s.id ASC
            LIMIT 1
        ")->fetch(PDO::FETCH_ASSOC);

        return $this->normalizeRow($row ?: []);
    }

    public function updateSettings(array $data, array $actor): array
    {
        $current = $this->getSettings();

        $siteTitle = trim((string)($data['site_title'] ?? $current['site_title']));
        $siteTagline = trim((string)($data['site_tagline'] ?? $current['site_tagline']));
        $appVersion = trim((string)($data['app_version'] ?? $current['app_version']));
        $companyName = trim((string)($data['company_name'] ?? $current['company_name']));
        $companyEmail = $this->nullableTrim($data['company_email'] ?? $current['company_email']);
        $companyPhone = $this->nullableTrim($data['company_phone'] ?? $current['company_phone']);
        $companyAddress = $this->nullableTrim($data['company_address'] ?? $current['company_address']);
        $taxIdLabel = trim((string)($data['tax_id_label'] ?? $current['tax_id_label'])) ?: 'Tax ID';
        $taxIdValue = $this->nullableTrim($data['tax_id_value'] ?? $current['tax_id_value']);

        $currencyCode = strtoupper(trim((string)($data['currency_code'] ?? $current['currency_code'])));
        $currencySymbol = trim((string)($data['currency_symbol'] ?? $current['currency_symbol']));
        $currencyLocale = trim((string)($data['currency_locale'] ?? $current['currency_locale']));
        $dateFormat = trim((string)($data['date_format'] ?? $current['date_format'])) ?: 'dd MMM yyyy';
        $timezone = trim((string)($data['timezone'] ?? $current['timezone'])) ?: 'Asia/Kolkata';

        $fiscalMonth = (int)($data['fiscal_year_start_month'] ?? $current['fiscal_year_start_month']);
        $defaultTaxRate = (float)($data['default_tax_rate'] ?? $current['default_tax_rate']);
        $highValueThreshold = (float)($data['high_value_order_threshold'] ?? $current['high_value_order_threshold']);
        $supportEmail = $this->nullableTrim($data['support_email'] ?? $current['support_email']);
        $footerText = $this->nullableTrim($data['footer_text'] ?? $current['footer_text']);

        if ($siteTitle === '' || $companyName === '') {
            throw new InvalidArgumentException('Site Title and Organization / Company Name are required.');
        }
        if (!preg_match('/^[A-Z]{3,5}$/', $currencyCode)) {
            throw new InvalidArgumentException("Invalid ISO currency code '{$currencyCode}'. Must be 3-5 uppercase letters (e.g. INR, USD, EUR).");
        }
        if ($currencySymbol === '') {
            throw new InvalidArgumentException('Currency symbol is required (e.g. ₹, $, €).');
        }
        if ($currencyLocale === '') {
            $currencyLocale = 'en-IN';
        }
        if ($companyEmail !== null && !filter_var($companyEmail, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException("Invalid Company Email '{$companyEmail}'.");
        }
        if ($supportEmail !== null && !filter_var($supportEmail, FILTER_VALIDATE_EMAIL)) {
            throw new InvalidArgumentException("Invalid Support Email '{$supportEmail}'.");
        }
        if ($fiscalMonth < 1 || $fiscalMonth > 12) {
            throw new InvalidArgumentException('Fiscal year start month must be between 1 and 12.');
        }
        if ($defaultTaxRate < 0 || $defaultTaxRate > 100) {
            throw new InvalidArgumentException('Default tax rate must be between 0 and 100%.');
        }
        if ($highValueThreshold < 0) {
            throw new InvalidArgumentException('High-value order threshold cannot be negative.');
        }

        $actorId = !empty($actor['id']) ? (int)$actor['id'] : null;
        $stmt = $this->pdo->prepare("
            UPDATE site_settings
            SET site_title = ?, site_tagline = ?, app_version = ?, company_name = ?,
                company_email = ?, company_phone = ?, company_address = ?,
                tax_id_label = ?, tax_id_value = ?,
                currency_code = ?, currency_symbol = ?, currency_locale = ?,
                date_format = ?, timezone = ?, fiscal_year_start_month = ?,
                default_tax_rate = ?, high_value_order_threshold = ?,
                support_email = ?, footer_text = ?, updated_by_id = ?, updated_at = ?
            WHERE id = ?
        ");
        $stmt->execute([
            $siteTitle, $siteTagline ?: 'Enterprise Core', $appVersion ?: 'v2.0', $companyName,
            $companyEmail, $companyPhone, $companyAddress,
            $taxIdLabel, $taxIdValue,
            $currencyCode, $currencySymbol, $currencyLocale,
            $dateFormat, $timezone, $fiscalMonth,
            round($defaultTaxRate, 2), round($highValueThreshold, 2),
            $supportEmail, $footerText, $actorId, date('Y-m-d H:i:s'),
            (int)$current['id'],
        ]);

        $updated = $this->getSettings();

        if ($actorId) {
            AuditLog::log(
                $actorId,
                (string)($actor['name'] ?? 'Admin'),
                (string)($actor['role'] ?? 'admin'),
                'UPDATE_SITE_SETTINGS',
                'SiteSettings',
                (string)$current['id'],
                $current,
                $updated
            );
        }

        return $updated;
    }

    private function normalizeRow(array $row): array
    {
        if (empty($row)) {
            return [];
        }
        $row['id'] = (int)$row['id'];
        $row['fiscal_year_start_month'] = (int)$row['fiscal_year_start_month'];
        $row['default_tax_rate'] = (float)$row['default_tax_rate'];
        $row['high_value_order_threshold'] = (float)$row['high_value_order_threshold'];
        $row['updated_by_id'] = isset($row['updated_by_id']) ? (int)$row['updated_by_id'] : null;
        return $row;
    }

    private function nullableTrim(mixed $val): ?string
    {
        $s = trim((string)($val ?? ''));
        return $s === '' ? null : $s;
    }
}
