import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { DashboardLayout } from '@/layouts/DashboardLayout'
import { Login } from '@/pages/Login'
import { UsersPage } from '@/pages/UsersPage'
import { RolesPage } from '@/pages/RolesPage'
import { PermissionsPage } from '@/pages/PermissionsPage'
import { DataAccessScopePage } from '@/pages/DataAccessScopePage'
import { EmailSettingsPage } from '@/pages/EmailSettingsPage'
import { EmailTemplatesPage } from '@/pages/EmailTemplatesPage'
import { MastersPage } from '@/pages/MastersPage'
import { SiteSettingsPage } from '@/pages/SiteSettingsPage'
import { AuditLogsPage } from '@/pages/AuditLogsPage'
import { SalesPage } from '@/pages/SalesPage'
import { CreateQuotationPage } from '@/pages/CreateQuotationPage'
import { ViewQuotationPage } from '@/pages/ViewQuotationPage'
import { Orders } from '@/pages/Orders'
import { OrderCreate } from '@/pages/OrderCreate'
import { Invoices } from '@/pages/Invoices'
import { Dashboard } from '@/pages/Dashboard'
import { ReportsEnginePage } from '@/pages/ReportsEnginePage'
import { SitesAssetsPage } from '@/pages/SitesAssetsPage'
import { ServiceRequestNewPage } from '@/pages/ServiceRequestNewPage'
import { ServiceTicketsPage } from '@/pages/ServiceTicketsPage'
import { ServiceTicketDetailPage } from '@/pages/ServiceTicketDetailPage'
import { ApprovalsPage } from '@/pages/ApprovalsPage'
import { AccessDeniedPage } from '@/pages/AccessDeniedPage'
import { InventoryBinsFatPage } from '@/pages/inventory/InventoryBinsFatPage'
import { InventoryDispatchPage } from '@/pages/inventory/InventoryDispatchPage'
import { InventoryFreightPage } from '@/pages/inventory/InventoryFreightPage'
import { InventoryClaimsPage } from '@/pages/inventory/InventoryClaimsPage'
import { InventoryAuditPage } from '@/pages/inventory/InventoryAuditPage'
import { InventoryCategoriesPage } from '@/pages/inventory/InventoryCategoriesPage'
import { Products } from '@/pages/Products'
import { useAuthStore } from '@/store/authStore'
import { useSiteSettingsStore } from '@/store/siteSettingsStore'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5000,
    },
  },
})

// RBAC Guard for Superadmin Modules (Users, Roles, Permissions, Email, Masters)
function RequireSuperadmin({ children }: { children: React.ReactNode }) {
  const { canAccessSuperadmin } = useAuthStore()
  if (!canAccessSuperadmin()) {
    return (
      <AccessDeniedPage
        moduleName="Superadmin & System Governance"
        requiredRole="Executive Owner / System Admin (Level 3)"
      />
    )
  }
  return <>{children}</>
}

// RBAC Guard for Commercial & Bidding Modules (Sales, Leads, Quotes, Tenders)
function RequireSales({ children }: { children: React.ReactNode }) {
  const { canAccessSales } = useAuthStore()
  if (!canAccessSales()) {
    return (
      <AccessDeniedPage
        moduleName="Commercial, Quotations & Tender Platform"
        requiredRole="Sales / Executive / Commercial Project Team"
      />
    )
  }
  return <>{children}</>
}

// RBAC Guard for Operations, Warehouse, Dispatch & Freight (Module 11)
function RequireInventory({ children }: { children: React.ReactNode }) {
  const { canAccessInventory } = useAuthStore()
  if (!canAccessInventory()) {
    return (
      <AccessDeniedPage
        moduleName="Inventory, Warehouse, Dispatch & Freight"
        requiredRole="Operations / Warehouse / Finance / Field / Executive"
      />
    )
  }
  return <>{children}</>
}

function RequireOrders({ children }: { children: React.ReactNode }) {
  const { canAccessSales, canAccessInventory } = useAuthStore()
  if (!canAccessSales() && !canAccessInventory()) {
    return (
      <AccessDeniedPage
        moduleName="Sales Orders Pipeline"
        requiredRole="Sales / Finance / Operations / Executive"
      />
    )
  }
  return <>{children}</>
}

function RequireInvoices({ children }: { children: React.ReactNode }) {
  const { canAccessSales, canGenerateInvoices } = useAuthStore()
  if (!canAccessSales() && !canGenerateInvoices()) {
    return (
      <AccessDeniedPage
        moduleName="Invoices & Billing"
        requiredRole="Finance / Sales / Executive"
      />
    )
  }
  return <>{children}</>
}

function RequireServiceRequests({ children }: { children: React.ReactNode }) {
  const { canAccessServiceRequests } = useAuthStore()
  if (!canAccessServiceRequests()) {
    return (
      <AccessDeniedPage
        moduleName="Service Requests & Tickets"
        requiredRole="Service Desk / Service Field / Repair / Sales / Operations / Project / Finance / Executive"
      />
    )
  }
  return <>{children}</>
}

function RequireServiceRequestCreate({ children }: { children: React.ReactNode }) {
  const { canManageServiceRequests } = useAuthStore()
  if (!canManageServiceRequests()) {
    return (
      <AccessDeniedPage
        moduleName="New Service Request"
        requiredRole="Service Desk / Service Field / Repair / Sales / Operations / Project / Executive"
      />
    )
  }
  return <>{children}</>
}

// Landing Redirect to Enterprise Overview Dashboard
function AppIndexRedirect() {
  const { user } = useAuthStore()
  if (!user) return <Navigate to="/login" replace />
  return <Navigate to="/dashboard" replace />
}

function SiteSettingsBoot() {
  const { loadSettings } = useSiteSettingsStore()
  useEffect(() => {
    loadSettings()
  }, [loadSettings])
  return null
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SiteSettingsBoot />
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<DashboardLayout />}>
            <Route index element={<AppIndexRedirect />} />

            {/* Workspace & Analytics */}
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="reports" element={<ReportsEnginePage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="sites" element={<SitesAssetsPage />} />
            <Route path="temp-sites" element={<SitesAssetsPage />} />

            {/* Service Request (New Call Log + Multi-Channel Tickets) */}
            <Route path="service-requests" element={<Navigate to="/service-requests/tickets" replace />} />
            <Route
              path="service-requests/new"
              element={
                <RequireServiceRequestCreate>
                  <ServiceRequestNewPage />
                </RequireServiceRequestCreate>
              }
            />
            <Route
              path="service-requests/tickets"
              element={
                <RequireServiceRequests>
                  <ServiceTicketsPage />
                </RequireServiceRequests>
              }
            />
            <Route
              path="service-requests/tickets/:id"
              element={
                <RequireServiceRequests>
                  <ServiceTicketDetailPage />
                </RequireServiceRequests>
              }
            />

            {/* Superadmin - Users & Access */}
            <Route
              path="users"
              element={
                <RequireSuperadmin>
                  <UsersPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="roles"
              element={
                <RequireSuperadmin>
                  <RolesPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="permissions"
              element={
                <RequireSuperadmin>
                  <PermissionsPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="access-scope"
              element={
                <RequireSuperadmin>
                  <DataAccessScopePage />
                </RequireSuperadmin>
              }
            />

            {/* Superadmin - Emails & Settings */}
            <Route path="email" element={<Navigate to="/email/templates" replace />} />
            <Route
              path="email/settings"
              element={
                <RequireSuperadmin>
                  <EmailSettingsPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="email/templates"
              element={
                <RequireSuperadmin>
                  <EmailTemplatesPage />
                </RequireSuperadmin>
              }
            />

            {/* Superadmin - Masters */}
            <Route path="masters" element={<Navigate to="/masters/cities" replace />} />
            <Route path="masters/location" element={<Navigate to="/masters/cities" replace />} />
            <Route
              path="masters/:entity"
              element={
                <RequireSuperadmin>
                  <MastersPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="site-settings"
              element={
                <RequireSuperadmin>
                  <SiteSettingsPage />
                </RequireSuperadmin>
              }
            />
            <Route
              path="audit-logs"
              element={
                <RequireSuperadmin>
                  <AuditLogsPage />
                </RequireSuperadmin>
              }
            />

            {/* Commercial & Bidding (Strictly Guarded for Sales/Commercial Roles) */}
            <Route path="sales" element={<Navigate to="/sales/leads" replace />} />
            <Route
              path="sales/quotes/new"
              element={
                <RequireSales>
                  <CreateQuotationPage />
                </RequireSales>
              }
            />
            <Route
              path="sales/quotes/:id"
              element={
                <RequireSales>
                  <ViewQuotationPage />
                </RequireSales>
              }
            />
            <Route
              path="sales/quotes/:id/edit"
              element={
                <RequireSales>
                  <CreateQuotationPage />
                </RequireSales>
              }
            />
            <Route
              path="sales/orders"
              element={
                <RequireOrders>
                  <Orders />
                </RequireOrders>
              }
            />
            <Route
              path="sales/:tab"
              element={
                <RequireSales>
                  <SalesPage />
                </RequireSales>
              }
            />

            {/* Sales Orders & Invoices */}
            <Route
              path="orders"
              element={
                <RequireOrders>
                  <Orders />
                </RequireOrders>
              }
            />
            <Route
              path="orders/new"
              element={
                <RequireSales>
                  <OrderCreate />
                </RequireSales>
              }
            />
            <Route
              path="invoices"
              element={
                <RequireInvoices>
                  <Invoices />
                </RequireInvoices>
              }
            />

            {/* Module 11: Inventory, Warehouse, Dispatch & Freight (M5 + FR) */}
            <Route path="inventory" element={<Navigate to="/inventory/bins" replace />} />
            <Route
              path="inventory/bins"
              element={
                <RequireInventory>
                  <InventoryBinsFatPage />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/dispatch"
              element={
                <RequireInventory>
                  <InventoryDispatchPage />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/freight"
              element={
                <RequireInventory>
                  <InventoryFreightPage />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/claims"
              element={
                <RequireInventory>
                  <InventoryClaimsPage />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/catalog"
              element={
                <RequireInventory>
                  <Products />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/audit"
              element={
                <RequireInventory>
                  <InventoryAuditPage />
                </RequireInventory>
              }
            />
            <Route
              path="inventory/categories"
              element={
                <RequireInventory>
                  <InventoryCategoriesPage />
                </RequireInventory>
              }
            />

            {/* 403 Forbidden Error Landing */}
            <Route path="forbidden" element={<AccessDeniedPage />} />
          </Route>
          <Route path="*" element={<AppIndexRedirect />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
