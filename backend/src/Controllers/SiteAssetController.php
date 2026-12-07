<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\SiteAssetService;

class SiteAssetController extends BaseController
{
    public function listSites(Request $request): void
    {
        $this->ok(SiteAssetService::listSites($request->getQueryParams()), 'Customer sites retrieved');
    }

    public function formMetadata(Request $request): void
    {
        $this->ok(SiteAssetService::getFormMetadata(), 'Site & asset form metadata retrieved');
    }

    public function lookupAtm(Request $request): void
    {
        $code = (string) $request->query('code', '');
        $this->ok(SiteAssetService::lookupAtmSite($code), 'Site/ATM lookup completed');
    }

    public function getSite(Request $request): void
    {
        $id = (int) $request->param('id');
        $this->ok(SiteAssetService::getSiteDetail($id), 'Site & Multi-Asset matrix retrieved');
    }

    public function createSite(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->created(SiteAssetService::createSite($request->getBody(), $actor), 'Customer site created');
    }

    public function toggleSiteStatus(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->ok(SiteAssetService::toggleSiteActive($id, $actor), 'Site status updated');
    }

    public function addAsset(Request $request): void
    {
        $siteId = (int) $request->param('id');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->created(SiteAssetService::addAsset($siteId, $request->getBody(), $actor), 'Asset registered to site');
    }

    public function assignEngineer(Request $request): void
    {
        $siteId = (int) $request->param('id');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->ok(SiteAssetService::assignEngineer($siteId, $request->getBody(), $actor), 'Engineer assigned to site');
    }

    public function bulkImport(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $body = $request->getBody();
        $rows = is_array($body['rows'] ?? null) ? $body['rows'] : [];
        $filename = trim((string) ($body['filename'] ?? 'bulk_sites_import.csv'));
        $atomic = !isset($body['atomic_rollback']) || (bool) $body['atomic_rollback'];
        $this->ok(SiteAssetService::bulkImportSites($rows, $filename, $actor, $atomic), 'Bulk site import processed');
    }

    public function listTempSites(Request $request): void
    {
        $this->ok(SiteAssetService::listTempSites($request->getQueryParams()), 'Temp sites & ageing retrieved');
    }

    public function createTempSite(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->created(SiteAssetService::createTempSite($request->getBody(), $actor), 'Emergency Temp Site created');
    }

    public function convertTempSite(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->ok(SiteAssetService::convertTempSite($id, $request->getBody(), $actor), 'Temp Site converted to permanent site');
    }

    public function closeTempSite(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->ok(SiteAssetService::closeTempSite($id, $request->getBody(), $actor), 'Temp Site closed with business justification');
    }
}
