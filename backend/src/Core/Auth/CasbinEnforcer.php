<?php

namespace App\Core\Auth;

use Casbin\Enforcer;

class CasbinEnforcer
{
    private static ?Enforcer $instance = null;

    public static function getInstance(): Enforcer
    {
        if (self::$instance === null) {
            $baseDir = dirname(__DIR__, 3);
            $modelPath = $baseDir . '/config/rbac_model.conf';
            $policyPath = $baseDir . '/config/rbac_policy.csv';

            self::$instance = new Enforcer($modelPath, $policyPath);
        }

        return self::$instance;
    }

    public static function setInstance(?Enforcer $enforcer): void
    {
        self::$instance = $enforcer;
    }

    /**
     * Enforce Decoupled 3D User Model:
     * Access = Role Type + Scope + Level (SS-23, SS-33, SS-24)
     */
    public static function enforceUser(array $user, string $path, string $method): bool
    {
        $role = $user['role'] ?? 'sales_rep';
        $roleType = $user['role_type'] ?? 'Sales';
        $level = $user['level'] ?? 'L1';
        $scope = $user['scope'] ?? 'own';
        $method = strtoupper($method);

        // System Admin or Executive L3 has full authorization
        if ($role === 'admin' || ($roleType === 'Executive' && $level === 'L3') || $roleType === 'Admin') {
            return true;
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Warehouse Scrap Blind-Entry & Anti-Collusion (RA-07, RA-08)
        // =========================================================================
        if (preg_match('#^/api/scrap#', $path)) {
            // Write / Submit physical scrap discharge
            if ($method === 'POST') {
                // Warehouse operators, Operations Manager, and Executive can submit
                return in_array($roleType, ['Operations/Warehouse', 'Executive', 'Admin', 'Finance']);
            }

            // Read / View past scrap ledger
            if ($method === 'GET') {
                // STRICT BLIND ENTRY GATE (RA-07):
                // Warehouse Operators (Operations/Warehouse at L1) are FORBIDDEN from viewing past scrap records!
                if ($roleType === 'Operations/Warehouse' && $level === 'L1') {
                    return false; // Returns HTTP 403 Forbidden
                }

                // RA-08: Scrap ledger visible ONLY to Owner / CFO / COO (Executive, L3 Finance, Admin)
                return in_array($roleType, ['Executive', 'Admin']) || ($roleType === 'Finance' && in_array($level, ['L2', 'L3']));
            }
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Chinese-Wall Bidding & RFP (RA-04, RA-05)
        // =========================================================================
        if (preg_match('#^/api/rfp-bids#', $path)) {
            if ($method === 'POST') {
                return in_array($roleType, ['Sales', 'Executive', 'Admin']);
            }
            if ($method === 'GET') {
                return in_array($roleType, ['Sales', 'Executive', 'Admin', 'Finance']);
            }
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: User & Identity Module Access (RA-02, SS-25)
        // Authenticated users can browse the directory; creation & editing requires Admin/Executive/L2+
        // =========================================================================
        if (preg_match('#^/api/identity#', $path) || preg_match('#^/api/users#', $path)) {
            if ($method === 'GET') {
                return true;
            }
            return $role === 'admin' || in_array($roleType, ['Admin', 'Executive']) || in_array($level, ['L2', 'L3']);
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Superadmin Site & System Settings
        // =========================================================================
        if (preg_match('#^/api/site-settings#', $path)) {
            if ($method === 'GET') {
                return true;
            }
            return $role === 'admin' || in_array($roleType, ['Admin', 'Executive'], true) || $level === 'L3';
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Superadmin Masters, Customers & Email Settings
        // =========================================================================
        if (preg_match('#^/api/email#', $path) || preg_match('#^/api/masters#', $path) || preg_match('#^/api/customers#', $path)) {
            if ($method === 'GET') {
                return true;
            }
            if (preg_match('#^/api/customers#', $path) && in_array($roleType, ['Sales'])) {
                return true;
            }
            return $role === 'admin' || in_array($roleType, ['Admin', 'Executive']) || in_array($level, ['L2', 'L3']);
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Sales, Marketing, Tender & Bid Platform (06/09)
        // =========================================================================
        if (preg_match('#^/api/sales#', $path)) {
            // M4 CFO Cryptographic Credit Override & Solar EPC Release Gate: Admin / Executive / L3 Finance
            if (preg_match('#^/api/sales/orders/\d+/(cfo-override|cfo-epc-approve)$#', $path)) {
                return ($roleType === 'Finance' && $level === 'L3') || in_array($roleType, ['Executive', 'Admin'], true);
            }
            // Below-MSP approval gate: requires VP / Director (L3) or Executive / Admin
            if (preg_match('#^/api/sales/quotes/\d+/approve#', $path)) {
                return in_array($roleType, ['Executive', 'Admin']) || $level === 'L3';
            }
            // Operations/Warehouse read-only visibility on Sales Orders register
            if ($method === 'GET' && preg_match('#^/api/sales/orders#', $path) && $roleType === 'Operations/Warehouse') {
                return true;
            }
            // General Sales access: Sales, Executive, Admin, Finance, Project
            return in_array($roleType, ['Sales', 'Executive', 'Admin', 'Finance', 'Project']);
        }

        // =========================================================================
        // SPECIAL SECURITY GATE: Warehouse, Inventory, Dispatch & Freight (Module 11)
        // =========================================================================
        if (preg_match('#^/api/products/\d+/audit$#', $path) && $method === 'GET') {
            return in_array($roleType, ['Operations/Warehouse', 'Executive', 'Admin', 'Finance', 'Service Field', 'Service Desk', 'Repair', 'Project', 'Sales'], true);
        }

        if (preg_match('#^/api/inventory#', $path)) {
            // FR-11 Mandatory CFO Write-Off Gate: strictly Admin / Executive / L3 Finance
            if (preg_match('#^/api/inventory/claims/\d+/write-off$#', $path)) {
                return ($roleType === 'Finance' && $level === 'L3') || in_array($roleType, ['Executive', 'Admin'], true);
            }
            // Manager / L2+ approval gates for stock discrepancy, reconciliation & warehouse expenses
            if (preg_match('#^/api/inventory/(requests|expenses)/\d+/decide$#', $path) || preg_match('#^/api/inventory/audit/reconcile$#', $path)) {
                return in_array($level, ['L2', 'L3'], true) || in_array($roleType, ['Executive', 'Admin'], true);
            }
            if ($method === 'GET') {
                return in_array($roleType, ['Operations/Warehouse', 'Executive', 'Admin', 'Finance', 'Service Field', 'Service Desk', 'Repair', 'Project', 'Sales'], true);
            }
            return in_array($roleType, ['Operations/Warehouse', 'Executive', 'Admin', 'Finance', 'Service Field', 'Repair', 'Project'], true);
        }

        if (preg_match('#^/api/ss8#', $path)) {
            // SS-28 Metric definition edits & SS-32 Cockpit Layout mutations require L2+ / Executive / Admin
            if (preg_match('#^/api/ss8/(metrics|layouts)#', $path) && $method !== 'GET') {
                return in_array($level, ['L2', 'L3'], true) || in_array($roleType, ['Executive', 'Admin'], true);
            }
            return in_array($roleType, ['Executive', 'Admin', 'Finance', 'Operations/Warehouse', 'Sales', 'Service Desk', 'Service Field', 'Project', 'Repair'], true);
        }

        if (preg_match('#^/api/(telemetry|audit-logs)#', $path)) {
            if ($method === 'POST' && preg_match('#^/api/telemetry/(events|downloads)$#', $path)) {
                return true;
            }
            return $roleType === 'Admin' || ($roleType === 'Executive' && $level === 'L3');
        }

        if (preg_match('#^/api/(sites|temp-sites)#', $path)) {
            if ($method === 'GET') {
                return in_array($roleType, ['Executive', 'Admin', 'Sales', 'Service Desk', 'Service Field', 'Operations/Warehouse', 'Project', 'Finance'], true);
            }
            return in_array($roleType, ['Executive', 'Admin', 'Sales', 'Service Desk', 'Operations/Warehouse', 'Project'], true);
        }

        if (preg_match('#^/api/approvals#', $path)) {
            if (preg_match('#^/api/approvals/(chains|escalate-timeouts)#', $path) && $method !== 'GET') {
                return $roleType === 'Admin' || ($roleType === 'Executive' && $level === 'L3');
            }
            return in_array($roleType, ['Executive', 'Admin', 'Finance', 'Sales', 'Service Desk', 'Operations/Warehouse', 'Project'], true);
        }

        // =========================================================================
        // Service Desk & Multi-Channel Service Tickets (/api/service-tickets & /api/v1/service-tickets)
        // =========================================================================
        if (preg_match('#^/api/(v1/)?service-categories#', $path)) {
            if ($method === 'GET') {
                return in_array($roleType, ['Executive', 'Admin', 'Service Desk', 'Service Field', 'Repair', 'Sales', 'Operations/Warehouse', 'Project', 'Finance'], true);
            }
            return $role === 'admin' || in_array($roleType, ['Admin', 'Executive'], true) || ($roleType === 'Service Desk' && in_array($level, ['L2', 'L3'], true));
        }

        if (preg_match('#^/api/(v1/)?service-tickets#', $path)) {
            if ($method === 'GET') {
                return in_array($roleType, ['Executive', 'Admin', 'Service Desk', 'Service Field', 'Repair', 'Sales', 'Operations/Warehouse', 'Project', 'Finance'], true);
            }
            return in_array($roleType, ['Executive', 'Admin', 'Service Desk', 'Service Field', 'Repair', 'Sales', 'Operations/Warehouse', 'Project'], true);
        }

        // Standard role enforcement fallback via Casbin policy engine
        $mappedRole = self::mapRoleTypeToLegacy($roleType, $role);
        return self::getInstance()->enforce($mappedRole, $path, $method);
    }

    public static function enforce(string $role, string $path, string $method): bool
    {
        if ($role === 'admin') {
            return true;
        }

        return self::getInstance()->enforce($role, $path, strtoupper($method));
    }

    private static function mapRoleTypeToLegacy(string $roleType, string $fallback): string
    {
        return match ($roleType) {
            'Admin' => 'admin',
            'Executive' => 'admin',
            'Finance' => 'accountant',
            'Sales' => ($fallback === 'manager' || $fallback === 'admin') ? $fallback : 'sales_rep',
            'Operations/Warehouse' => 'inventory_clerk',
            default => $fallback,
        };
    }
}
