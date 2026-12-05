<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\SiteSettingsService;
use Exception;
use InvalidArgumentException;

class SiteSettingsController extends BaseController
{
    private SiteSettingsService $service;

    public function __construct()
    {
        $this->service = new SiteSettingsService();
    }

    public function show(Request $request): void
    {
        try {
            $settings = $this->service->getSettings();
            $this->ok($settings, 'Site settings retrieved');
        } catch (Exception $e) {
            $this->serverError('Failed to fetch site settings', $e->getMessage());
        }
    }

    public function update(Request $request): void
    {
        $actor = $request->getUser() ?? [];
        try {
            $updated = $this->service->updateSettings($request->input(), $actor);
            $this->ok($updated, 'Site settings updated');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (Exception $e) {
            $this->serverError('Failed to update site settings', $e->getMessage());
        }
    }
}
