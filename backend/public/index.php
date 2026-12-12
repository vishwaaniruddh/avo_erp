<?php

// 1. Fallback PSR-4 Autoloader for App\ namespace (guarantees core classes load even without Composer)
spl_autoload_register(function ($class) {
    $prefix = 'App\\';
    $baseDir = __DIR__ . '/../src/';
    $len = strlen($prefix);
    if (strncmp($prefix, $class, $len) !== 0) {
        return;
    }
    $relativeClass = substr($class, $len);
    $file = $baseDir . str_replace('\\', '/', $relativeClass) . '.php';
    if (file_exists($file)) {
        require_once $file;
    }
});

// 2. Load Composer autoloader if present
if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}

use App\Controllers\ApprovalController;
use App\Controllers\AuditLogController;
use App\Controllers\AuthController;
use App\Controllers\BiddingController;
use App\Controllers\CustomerController;
use App\Controllers\DashboardController;
use App\Controllers\EmailController;
use App\Controllers\IdentityController;
use App\Controllers\InventoryController;
use App\Controllers\InvoiceController;
use App\Controllers\MasterController;
use App\Controllers\OrderController;
use App\Controllers\ProductController;
use App\Controllers\SalesController;
use App\Controllers\SalesOrderM4Controller;
use App\Controllers\ScrapController;
use App\Controllers\ServiceTicketController;
use App\Controllers\SiteAssetController;
use App\Controllers\SiteSettingsController;
use App\Controllers\Ss8Controller;
use App\Controllers\TablePreferenceController;
use App\Controllers\TelemetryController;
use App\Core\Middleware\AuthMiddleware;
use App\Core\Middleware\CasbinMiddleware;
use App\Core\Middleware\CorsMiddleware;
use App\Core\Request;
use App\Core\Response;
use App\Core\Router;

// 3. Catch all uncaught exceptions with JSON 500 response
set_exception_handler(function (\Throwable $e) {
    if (!headers_sent()) {
        header('Content-Type: application/json; charset=utf-8');
        header('Access-Control-Allow-Origin: *');
        http_response_code(500);
    }
    echo json_encode([
        'success' => false,
        'message' => $e->getMessage(),
        'file' => basename($e->getFile()),
        'line' => $e->getLine(),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
});

// 4. Catch fatal PHP errors with JSON response
register_shutdown_function(function () {
    $error = error_get_last();
    if ($error !== null && in_array($error['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        if (!headers_sent()) {
            header('Content-Type: application/json; charset=utf-8');
            header('Access-Control-Allow-Origin: *');
            http_response_code(500);
        }
        echo json_encode([
            'success' => false,
            'message' => 'Fatal Error: ' . $error['message'],
            'file' => basename($error['file']),
            'line' => $error['line'],
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
});

$request = new Request();

// Run CORS middleware immediately
CorsMiddleware::handle($request);

$router = new Router();

// --- Public Auth Routes ---
$router->post('/api/auth/login', [AuthController::class, 'login']);

// --- Protected Routes (Require JWT Auth + Casbin RBAC) ---
$authAndRbac = [AuthMiddleware::class, CasbinMiddleware::class];

// Public Site Branding & Currency Settings (consumed on Login & App Shell)
$router->get('/api/site-settings', [SiteSettingsController::class, 'show']);

// Auth profile & per-user UI preferences
$router->get('/api/auth/me', [AuthController::class, 'me'], [AuthMiddleware::class]);
$router->get('/api/user/table-preferences', [TablePreferenceController::class, 'index'], [AuthMiddleware::class]);
$router->put('/api/user/table-preferences', [TablePreferenceController::class, 'upsert'], [AuthMiddleware::class]);

// Superadmin: Update Site & System Settings (Admin / Executive / L3 only)
$router->put('/api/site-settings', [SiteSettingsController::class, 'update'], $authAndRbac);

// Identity, Roles & Access Control (SS6)
$router->get('/api/identity/roles', [IdentityController::class, 'getRoles'], $authAndRbac);
$router->get('/api/identity/matrix', [IdentityController::class, 'getMatrix'], $authAndRbac);
$router->put('/api/identity/matrix/role/{role}', [IdentityController::class, 'bulkUpdateRole'], $authAndRbac);
$router->put('/api/identity/matrix/{id}', [IdentityController::class, 'updateMatrix'], $authAndRbac);
$router->get('/api/identity/my-scope', [IdentityController::class, 'getMyScope'], $authAndRbac);
$router->get('/api/identity/scopes', [IdentityController::class, 'getScopeSummaries'], $authAndRbac);
$router->get('/api/identity/users/{id}/scope', [IdentityController::class, 'getUserScope'], $authAndRbac);
$router->put('/api/identity/users/{id}/scope', [IdentityController::class, 'updateUserScope'], $authAndRbac);
$router->get('/api/users', [IdentityController::class, 'getUsers'], $authAndRbac);
$router->post('/api/users', [IdentityController::class, 'createUser'], $authAndRbac);
$router->put('/api/users/{id}', [IdentityController::class, 'updateUser'], $authAndRbac);
$router->delete('/api/users/{id}', [IdentityController::class, 'deleteUser'], $authAndRbac);

// Superadmin: Email Credentials & Template Management
$router->get('/api/email/settings', [EmailController::class, 'getSettings'], $authAndRbac);
$router->post('/api/email/settings', [EmailController::class, 'createSetting'], $authAndRbac);
$router->put('/api/email/settings/{id}', [EmailController::class, 'updateSetting'], $authAndRbac);
$router->delete('/api/email/settings/{id}', [EmailController::class, 'deleteSetting'], $authAndRbac);
$router->post('/api/email/settings/test', [EmailController::class, 'testConnection'], $authAndRbac);

$router->get('/api/email/templates', [EmailController::class, 'getTemplates'], $authAndRbac);
$router->get('/api/email/templates/{id}', [EmailController::class, 'showTemplate'], $authAndRbac);
$router->post('/api/email/templates', [EmailController::class, 'createTemplate'], $authAndRbac);
$router->put('/api/email/templates/{id}', [EmailController::class, 'updateTemplate'], $authAndRbac);
$router->delete('/api/email/templates/{id}', [EmailController::class, 'deleteTemplate'], $authAndRbac);

// Superadmin: Masters (Country, State, City, Zone, Courier)
$router->get('/api/masters/countries', [MasterController::class, 'getCountries'], $authAndRbac);
$router->post('/api/masters/countries', [MasterController::class, 'createCountry'], $authAndRbac);
$router->put('/api/masters/countries/{id}', [MasterController::class, 'updateCountry'], $authAndRbac);
$router->delete('/api/masters/countries/{id}', [MasterController::class, 'deleteCountry'], $authAndRbac);

$router->get('/api/masters/states', [MasterController::class, 'getStates'], $authAndRbac);
$router->post('/api/masters/states', [MasterController::class, 'createState'], $authAndRbac);
$router->put('/api/masters/states/{id}', [MasterController::class, 'updateState'], $authAndRbac);
$router->delete('/api/masters/states/{id}', [MasterController::class, 'deleteState'], $authAndRbac);

$router->get('/api/masters/cities', [MasterController::class, 'getCities'], $authAndRbac);
$router->post('/api/masters/cities', [MasterController::class, 'createCity'], $authAndRbac);
$router->put('/api/masters/cities/{id}', [MasterController::class, 'updateCity'], $authAndRbac);
$router->delete('/api/masters/cities/{id}', [MasterController::class, 'deleteCity'], $authAndRbac);

$router->get('/api/masters/zones', [MasterController::class, 'getZones'], $authAndRbac);
$router->post('/api/masters/zones', [MasterController::class, 'createZone'], $authAndRbac);
$router->put('/api/masters/zones/{id}', [MasterController::class, 'updateZone'], $authAndRbac);
$router->delete('/api/masters/zones/{id}', [MasterController::class, 'deleteZone'], $authAndRbac);

$router->get('/api/masters/couriers', [MasterController::class, 'getCouriers'], $authAndRbac);
$router->post('/api/masters/couriers', [MasterController::class, 'createCourier'], $authAndRbac);
$router->put('/api/masters/couriers/{id}', [MasterController::class, 'updateCourier'], $authAndRbac);
$router->delete('/api/masters/couriers/{id}', [MasterController::class, 'deleteCourier'], $authAndRbac);

// Postal Divisions, Pincodes Lookup & Post Offices (165k+ Geo Master Directory)
$router->get('/api/masters/divisions', [MasterController::class, 'getDivisions'], $authAndRbac);
$router->post('/api/masters/divisions', [MasterController::class, 'createDivision'], $authAndRbac);
$router->put('/api/masters/divisions/{id}', [MasterController::class, 'updateDivision'], $authAndRbac);
$router->delete('/api/masters/divisions/{id}', [MasterController::class, 'deleteDivision'], $authAndRbac);

$router->get('/api/masters/pincodes/lookup', [MasterController::class, 'lookupPincode'], $authAndRbac);
$router->get('/api/masters/pincodes', [MasterController::class, 'getPincodes'], $authAndRbac);
$router->post('/api/masters/pincodes', [MasterController::class, 'createPincode'], $authAndRbac);
$router->put('/api/masters/pincodes/{id}', [MasterController::class, 'updatePincode'], $authAndRbac);
$router->delete('/api/masters/pincodes/{id}', [MasterController::class, 'deletePincode'], $authAndRbac);

$router->get('/api/masters/post-offices', [MasterController::class, 'getPostOffices'], $authAndRbac);
$router->post('/api/masters/post-offices', [MasterController::class, 'createPostOffice'], $authAndRbac);
$router->put('/api/masters/post-offices/{id}', [MasterController::class, 'updatePostOffice'], $authAndRbac);
$router->delete('/api/masters/post-offices/{id}', [MasterController::class, 'deletePostOffice'], $authAndRbac);

// Module 06 / 09: Sales, Marketing, Tender & Bid Platform
$router->get('/api/sales/leads', [SalesController::class, 'getLeads'], $authAndRbac);
$router->post('/api/sales/leads', [SalesController::class, 'createLead'], $authAndRbac);
$router->put('/api/sales/leads/{id}/status', [SalesController::class, 'updateLeadStatus'], $authAndRbac);
$router->get('/api/sales/visits', [SalesController::class, 'getVisits'], $authAndRbac);
$router->post('/api/sales/visits', [SalesController::class, 'createVisit'], $authAndRbac);
$router->get('/api/sales/quotes', [SalesController::class, 'getQuotes'], $authAndRbac);
$router->get('/api/sales/quotes/{id}', [SalesController::class, 'getQuote'], $authAndRbac);
$router->post('/api/sales/quotes', [SalesController::class, 'createQuote'], $authAndRbac);
$router->put('/api/sales/quotes/{id}', [SalesController::class, 'updateQuote'], $authAndRbac);
$router->post('/api/sales/quotes/{id}/approve', [SalesController::class, 'approveQuote'], $authAndRbac);
$router->post('/api/sales/quotes/{id}/convert-so', [SalesController::class, 'convertQuoteToSO'], $authAndRbac);
$router->get('/api/sales/tenders', [SalesController::class, 'getTenders'], $authAndRbac);
$router->post('/api/sales/tenders', [SalesController::class, 'createTender'], $authAndRbac);
$router->put('/api/sales/tenders/{id}/outcome', [SalesController::class, 'updateTenderOutcome'], $authAndRbac);
$router->get('/api/sales/tenders/guarantees', [SalesController::class, 'getGuarantees'], $authAndRbac);
$router->get('/api/sales/rfp-clusters', [SalesController::class, 'getClusters'], $authAndRbac);
$router->post('/api/sales/rfp-clusters', [SalesController::class, 'createCluster'], $authAndRbac);
$router->put('/api/sales/rfp-clusters/{id}/outcome', [SalesController::class, 'updateClusterOutcome'], $authAndRbac);
$router->delete('/api/sales/rfp-clusters/{id}', [SalesController::class, 'deleteCluster'], $authAndRbac);
$router->get('/api/sales/orders/milestones', [SalesController::class, 'getOrderMilestones'], $authAndRbac);
// Module 10: Sales Order & Credit Control Engine (M4) routes
$router->get('/api/sales/orders/m4', [SalesOrderM4Controller::class, 'index'], $authAndRbac);
$router->get('/api/sales/orders/m4/metadata', [SalesOrderM4Controller::class, 'metadata'], $authAndRbac);
$router->post('/api/sales/orders/m4', [SalesOrderM4Controller::class, 'store'], $authAndRbac);
$router->post('/api/sales/orders/m4/recurring/generate', [SalesOrderM4Controller::class, 'generateRecurring'], $authAndRbac);
$router->get('/api/sales/orders/m4/{id}', [SalesOrderM4Controller::class, 'show'], $authAndRbac);
$router->post('/api/sales/orders/credit-screen', [SalesOrderM4Controller::class, 'screenCredit'], $authAndRbac);
$router->get('/api/sales/orders/sla-watchlist', [SalesOrderM4Controller::class, 'slaWatchlist'], $authAndRbac);
$router->get('/api/sales/orders/tally-outbox', [SalesOrderM4Controller::class, 'tallyOutbox'], $authAndRbac);
$router->post('/api/sales/orders/tally-outbox/toggle', [SalesOrderM4Controller::class, 'toggleTallyOnline'], $authAndRbac);
$router->post('/api/sales/orders/tally-outbox/flush', [SalesOrderM4Controller::class, 'flushTallyOutbox'], $authAndRbac);
$router->get('/api/sales/orders/opex-allocations', [SalesOrderM4Controller::class, 'opexAllocations'], $authAndRbac);
$router->get('/api/sales/customers/{id}/state-gstins', [SalesOrderM4Controller::class, 'getStateGstins'], $authAndRbac);
$router->post('/api/sales/customers/{id}/state-gstins', [SalesOrderM4Controller::class, 'saveStateGstin'], $authAndRbac);
$router->post('/api/sales/orders/{id}/cfo-override', [SalesOrderM4Controller::class, 'cfoOverride'], $authAndRbac);
$router->post('/api/sales/orders/{id}/hold', [SalesOrderM4Controller::class, 'placeHold'], $authAndRbac);
$router->post('/api/sales/orders/{id}/release-hold', [SalesOrderM4Controller::class, 'releaseHold'], $authAndRbac);
$router->get('/api/sales/orders/{id}/audit-package', [SalesController::class, 'getAuditPackage'], $authAndRbac);

// Chinese-Wall Bidding & Silent Deduplication (RA-04, RA-05)
$router->get('/api/rfp-bids', [BiddingController::class, 'index'], $authAndRbac);
$router->post('/api/rfp-bids', [BiddingController::class, 'store'], $authAndRbac);

// Warehouse Scrap Blind-Entry & Anti-Collusion Gate (RA-07, RA-08)
$router->get('/api/scrap', [ScrapController::class, 'index'], $authAndRbac);
$router->post('/api/scrap', [ScrapController::class, 'store'], $authAndRbac);

// Dashboard
$router->get('/api/dashboard', [DashboardController::class, 'index'], $authAndRbac);

// Shared Service 8 (SS8): Metrics Catalogue, Cockpits, 35 Reports Engine & RP-01/RP-02 Briefings
$router->get('/api/ss8/metrics', [Ss8Controller::class, 'getMetrics'], $authAndRbac);
$router->post('/api/ss8/metrics', [Ss8Controller::class, 'upsertMetric'], $authAndRbac);
$router->get('/api/ss8/cockpits/{roleType}', [Ss8Controller::class, 'getCockpit'], $authAndRbac);
$router->put('/api/ss8/layouts/{layoutId}', [Ss8Controller::class, 'saveLayoutPanel'], $authAndRbac);
$router->post('/api/ss8/layouts', [Ss8Controller::class, 'saveLayoutPanel'], $authAndRbac);
$router->get('/api/ss8/reports/views', [Ss8Controller::class, 'listReportViews'], $authAndRbac);
$router->post('/api/ss8/reports/views', [Ss8Controller::class, 'saveReportView'], $authAndRbac);
$router->delete('/api/ss8/reports/views/{viewId}', [Ss8Controller::class, 'deleteReportView'], $authAndRbac);
$router->get('/api/ss8/reports/run', [Ss8Controller::class, 'runReport'], $authAndRbac);
$router->post('/api/ss8/reports/run', [Ss8Controller::class, 'runReport'], $authAndRbac);
$router->post('/api/ss8/reports/dispatch', [Ss8Controller::class, 'dispatchReport'], $authAndRbac);
$router->get('/api/ss8/dispatch-logs', [Ss8Controller::class, 'getDispatchLogs'], $authAndRbac);
$router->get('/api/ss8/whatsapp-briefing', [Ss8Controller::class, 'getWhatsAppBriefing'], $authAndRbac);
$router->post('/api/ss8/whatsapp-briefing/send', [Ss8Controller::class, 'sendWhatsAppBriefing'], $authAndRbac);

// Module 01: Customer Sites, Multi-Asset Matrix, Engineer Mapping, Bulk Import & Temp Sites
$router->get('/api/sites/form-metadata', [SiteAssetController::class, 'formMetadata'], $authAndRbac);
$router->get('/api/sites/lookup-atm', [SiteAssetController::class, 'lookupAtm'], $authAndRbac);
$router->get('/api/sites', [SiteAssetController::class, 'listSites'], $authAndRbac);
$router->post('/api/sites', [SiteAssetController::class, 'createSite'], $authAndRbac);
$router->post('/api/sites/bulk-import', [SiteAssetController::class, 'bulkImport'], $authAndRbac);
$router->get('/api/sites/{id}', [SiteAssetController::class, 'getSite'], $authAndRbac);
$router->post('/api/sites/{id}/toggle-active', [SiteAssetController::class, 'toggleSiteStatus'], $authAndRbac);
$router->post('/api/sites/{id}/assets', [SiteAssetController::class, 'addAsset'], $authAndRbac);
$router->post('/api/sites/{id}/engineers', [SiteAssetController::class, 'assignEngineer'], $authAndRbac);
$router->get('/api/temp-sites', [SiteAssetController::class, 'listTempSites'], $authAndRbac);
$router->post('/api/temp-sites', [SiteAssetController::class, 'createTempSite'], $authAndRbac);
$router->post('/api/temp-sites/{id}/convert', [SiteAssetController::class, 'convertTempSite'], $authAndRbac);
$router->post('/api/temp-sites/{id}/close', [SiteAssetController::class, 'closeTempSite'], $authAndRbac);

// Module 05 (SS3): Universal Approval Engine, 12 Delegation Chains, HR Leave Gate & Escalation
$router->get('/api/approvals', [ApprovalController::class, 'listInbox'], $authAndRbac);
$router->post('/api/approvals', [ApprovalController::class, 'submitRequest'], $authAndRbac);
$router->post('/api/approvals/escalate-timeouts', [ApprovalController::class, 'escalateTimeouts'], $authAndRbac);
$router->get('/api/approvals/chains', [ApprovalController::class, 'listChains'], $authAndRbac);
$router->put('/api/approvals/chains/{chainCode}', [ApprovalController::class, 'updateChain'], $authAndRbac);
$router->get('/api/approvals/leaves', [ApprovalController::class, 'listLeaves'], $authAndRbac);
$router->post('/api/approvals/leaves', [ApprovalController::class, 'saveLeave'], $authAndRbac);
$router->get('/api/approvals/{requestId}', [ApprovalController::class, 'showRequest'], $authAndRbac);
$router->post('/api/approvals/{requestId}/decide', [ApprovalController::class, 'decideRequest'], $authAndRbac);

// Products
$router->get('/api/products', [ProductController::class, 'index'], $authAndRbac);
$router->get('/api/products/{id}', [ProductController::class, 'show'], $authAndRbac);
$router->get('/api/products/{id}/audit', [ProductController::class, 'auditTimeline'], $authAndRbac);
$router->get('/api/products/{id}/price-history', [ProductController::class, 'priceHistory'], $authAndRbac);
$router->post('/api/products', [ProductController::class, 'store'], $authAndRbac);
$router->put('/api/products/{id}', [ProductController::class, 'update'], $authAndRbac);
$router->patch('/api/products/{id}/stock', [ProductController::class, 'adjustStock'], $authAndRbac);
$router->delete('/api/products/{id}', [ProductController::class, 'destroy'], $authAndRbac);

// Customers
$router->get('/api/customers', [CustomerController::class, 'index'], $authAndRbac);
$router->get('/api/customers/{id}', [CustomerController::class, 'show'], $authAndRbac);
$router->post('/api/customers', [CustomerController::class, 'store'], $authAndRbac);
$router->put('/api/customers/{id}', [CustomerController::class, 'update'], $authAndRbac);
$router->delete('/api/customers/{id}', [CustomerController::class, 'destroy'], $authAndRbac);

// Orders
$router->get('/api/orders', [OrderController::class, 'index'], $authAndRbac);
$router->get('/api/orders/{id}', [OrderController::class, 'show'], $authAndRbac);
$router->post('/api/orders', [OrderController::class, 'store'], $authAndRbac);
$router->post('/api/orders/{id}/approve', [OrderController::class, 'approve'], $authAndRbac);
$router->post('/api/orders/{id}/reject', [OrderController::class, 'reject'], $authAndRbac);

// Invoices
$router->get('/api/invoices', [InvoiceController::class, 'index'], $authAndRbac);
$router->get('/api/invoices/{id}', [InvoiceController::class, 'show'], $authAndRbac);
$router->post('/api/invoices', [InvoiceController::class, 'generate'], $authAndRbac);
$router->post('/api/invoices/{id}/pay', [InvoiceController::class, 'pay'], $authAndRbac);

// Audit Logs & Full-Stack Observability / Download Telemetry
$router->get('/api/audit-logs', [AuditLogController::class, 'index'], $authAndRbac);
$router->get('/api/audit-logs/verify', [TelemetryController::class, 'verifyAuditChain'], $authAndRbac);
$router->post('/api/telemetry/events', [TelemetryController::class, 'ingestEvents'], [AuthMiddleware::class]);
$router->post('/api/telemetry/downloads', [TelemetryController::class, 'logDownload'], [AuthMiddleware::class]);
$router->get('/api/telemetry/overview', [TelemetryController::class, 'overview'], $authAndRbac);
$router->get('/api/telemetry/api-logs', [TelemetryController::class, 'apiLogs'], $authAndRbac);
$router->get('/api/telemetry/ui-events', [TelemetryController::class, 'uiEvents'], $authAndRbac);
$router->get('/api/telemetry/downloads', [TelemetryController::class, 'downloadLogs'], $authAndRbac);

// Module 11: Inventory, Warehouse, Dispatch, Logistics & Freight (M5 + FR)
$router->get('/api/inventory/overview', [InventoryController::class, 'getOverview'], $authAndRbac);
$router->get('/api/inventory/warehouses', [InventoryController::class, 'getWarehouses'], $authAndRbac);
$router->post('/api/inventory/warehouses', [InventoryController::class, 'createWarehouse'], $authAndRbac);
$router->get('/api/inventory/bins', [InventoryController::class, 'getBinStock'], $authAndRbac);
$router->post('/api/inventory/bins/adjust', [InventoryController::class, 'adjustBinStock'], $authAndRbac);
$router->get('/api/inventory/requests', [InventoryController::class, 'getStockRequests'], $authAndRbac);
$router->post('/api/inventory/requests', [InventoryController::class, 'createStockRequest'], $authAndRbac);
$router->post('/api/inventory/requests/{id}/decide', [InventoryController::class, 'decideStockRequest'], $authAndRbac);
$router->get('/api/inventory/spares-custody', [InventoryController::class, 'getSparesCustody'], $authAndRbac);
$router->post('/api/inventory/spares-custody', [InventoryController::class, 'issueSparesToEngineer'], $authAndRbac);
$router->post('/api/inventory/spares-custody/{id}/settle', [InventoryController::class, 'settleEngineerSpares'], $authAndRbac);
$router->get('/api/inventory/fat', [InventoryController::class, 'getFatInspections'], $authAndRbac);
$router->post('/api/inventory/fat/{id}/decide', [InventoryController::class, 'submitFatDecision'], $authAndRbac);
$router->get('/api/inventory/dispatches', [InventoryController::class, 'getDispatches'], $authAndRbac);
$router->post('/api/inventory/dispatches', [InventoryController::class, 'createDispatch'], $authAndRbac);
$router->post('/api/inventory/dispatches/{id}/scan', [InventoryController::class, 'scanSerialAndPack'], $authAndRbac);
$router->post('/api/inventory/dispatches/{id}/dispatch', [InventoryController::class, 'assignCourierDispatch'], $authAndRbac);
$router->post('/api/inventory/dispatches/{id}/tracking', [InventoryController::class, 'updateTrackingOrPod'], $authAndRbac);
$router->get('/api/inventory/rate-cards', [InventoryController::class, 'getRateCards'], $authAndRbac);
$router->post('/api/inventory/rate-cards', [InventoryController::class, 'saveRateCard'], $authAndRbac);
$router->get('/api/inventory/freight', [InventoryController::class, 'getFreightLedger'], $authAndRbac);
$router->post('/api/inventory/freight', [InventoryController::class, 'saveFreightEntry'], $authAndRbac);
$router->get('/api/inventory/claims', [InventoryController::class, 'getClaims'], $authAndRbac);
$router->get('/api/inventory/claims/scorecard', [InventoryController::class, 'getCarrierScorecards'], $authAndRbac);
$router->post('/api/inventory/claims', [InventoryController::class, 'createClaim'], $authAndRbac);
$router->post('/api/inventory/claims/{id}/write-off', [InventoryController::class, 'cfoWriteOffClaim'], $authAndRbac);
$router->get('/api/inventory/expenses', [InventoryController::class, 'getExpenses'], $authAndRbac);
$router->post('/api/inventory/expenses', [InventoryController::class, 'createExpense'], $authAndRbac);
$router->post('/api/inventory/expenses/{id}/decide', [InventoryController::class, 'decideExpense'], $authAndRbac);
$router->get('/api/inventory/audit', [InventoryController::class, 'getAuditLedger'], $authAndRbac);
$router->get('/api/inventory/audit/reconciliation', [InventoryController::class, 'getAuditReconciliation'], $authAndRbac);
$router->post('/api/inventory/audit/reconcile', [InventoryController::class, 'reconcileAuditVariance'], $authAndRbac);
$router->get('/api/inventory/categories', [InventoryController::class, 'getProductCategories'], $authAndRbac);
$router->post('/api/inventory/categories', [InventoryController::class, 'createProductCategory'], $authAndRbac);
$router->put('/api/inventory/categories/{id}', [InventoryController::class, 'updateProductCategory'], $authAndRbac);
$router->delete('/api/inventory/categories/{id}', [InventoryController::class, 'deleteProductCategory'], $authAndRbac);

// Multi-Channel Service Tickets & Service Categories
foreach (['/api/service-tickets', '/api/v1/service-tickets'] as $stBase) {
    $router->get($stBase, [ServiceTicketController::class, 'index'], $authAndRbac);
    $router->get($stBase . '/unresolved', [ServiceTicketController::class, 'unresolved'], $authAndRbac);
    $router->post($stBase, [ServiceTicketController::class, 'store'], $authAndRbac);
    $router->get($stBase . '/{id}', [ServiceTicketController::class, 'show'], $authAndRbac);
    $router->get($stBase . '/{id}/history', [ServiceTicketController::class, 'history'], $authAndRbac);
    $router->post($stBase . '/{id}/link-customer', [ServiceTicketController::class, 'linkCustomer'], $authAndRbac);
    $router->post($stBase . '/{id}/assign', [ServiceTicketController::class, 'assign'], $authAndRbac);
    $router->post($stBase . '/{id}/status', [ServiceTicketController::class, 'updateStatus'], $authAndRbac);
    $router->patch($stBase . '/{id}/status', [ServiceTicketController::class, 'updateStatus'], $authAndRbac);
    $router->post($stBase . '/{id}/notes', [ServiceTicketController::class, 'addNote'], $authAndRbac);
    $router->post($stBase . '/{id}/attachments', [ServiceTicketController::class, 'uploadAttachment'], $authAndRbac);
    $router->get($stBase . '/{id}/attachments/{attachmentId}/download', [ServiceTicketController::class, 'downloadAttachment'], $authAndRbac);
}
foreach (['/api/service-categories', '/api/v1/service-categories'] as $scBase) {
    $router->get($scBase, [ServiceTicketController::class, 'listCategories'], $authAndRbac);
    $router->post($scBase, [ServiceTicketController::class, 'createCategory'], $authAndRbac);
    $router->put($scBase . '/{id}', [ServiceTicketController::class, 'updateCategory'], $authAndRbac);
}

$router->dispatch($request);
