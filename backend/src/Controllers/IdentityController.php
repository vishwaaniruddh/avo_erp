<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\IdentityService;
use InvalidArgumentException;

class IdentityController extends BaseController
{
    public function getRoles(Request $request): void
    {
        $this->ok([
            'role_types' => array_values(IdentityService::ROLE_TYPES),
            'archetypes' => IdentityService::ARCHETYPES,
            'formula' => 'User Access = Role Type + Scope + Level (SS-23, SS-33)',
        ], 'Identity role definitions retrieved');
    }

    public function getUsers(Request $request): void
    {
        $users = IdentityService::getAllUsers($request->getUser());
        $this->ok($users, 'User directory retrieved');
    }

    public function createUser(Request $request): void
    {
        $actor = $request->getUser();
        try {
            $user = IdentityService::createUser($request->input(), $actor);
            $this->created($user, 'User provisioned with 3-attribute tuple');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Failed to create user', $e->getMessage());
        }
    }

    public function updateUser(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser();
        try {
            $user = IdentityService::updateUser($id, $request->input(), $actor);
            $this->ok($user, 'User attributes updated');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Failed to update user', $e->getMessage());
        }
    }

    public function deleteUser(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser();
        try {
            IdentityService::deleteUser($id, $actor);
            $this->ok(null, 'User successfully deleted');
        } catch (InvalidArgumentException $e) {
            $this->unprocessable($e->getMessage());
        } catch (\Exception $e) {
            $this->serverError('Failed to delete user', $e->getMessage());
        }
    }

    public function getMatrix(Request $request): void
    {
        $matrix = IdentityService::getPermissionMatrix();
        $this->ok($matrix, 'Permission matrix retrieved');
    }

    public function updateMatrix(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser();
        $res = IdentityService::updatePermissionMatrixRow($id, $request->input(), $actor);
        $this->ok($res, 'Permission matrix updated');
    }

    public function bulkUpdateRole(Request $request): void
    {
        $role = $request->param('role');
        $preset = $request->input('preset') ?? 'read_only';
        $actor = $request->getUser();
        $res = IdentityService::bulkUpdateRole($role, $preset, $actor);
        $this->ok($res, "Permissions for role '{$role}' updated to preset '{$preset}'");
    }

    public function getMyScope(Request $request): void
    {
        $user = $request->getUser();
        if (!$user) {
            $this->unauthorized('Unauthenticated');
            return;
        }
        $moduleKey = (string) ($request->query('module_key', 'ALL') ?? 'ALL');
        $scope = \App\Services\DataScopeService::resolveEffectiveScope($user, $moduleKey);
        $this->ok($scope, 'Effective data scope retrieved');
    }

    public function getScopeSummaries(Request $request): void
    {
        $summaries = \App\Services\DataScopeService::getAllUsersScopeSummaries();
        $this->ok($summaries, 'User data scope summaries retrieved');
    }

    public function getUserScope(Request $request): void
    {
        $id = (int) $request->param('id');
        $moduleKey = (string) ($request->query('module_key', 'ALL') ?? 'ALL');
        try {
            $config = \App\Services\DataScopeService::getUserScopeConfig($id, $moduleKey);
            $this->ok($config, 'User data scope retrieved');
        } catch (\InvalidArgumentException $e) {
            $this->notFound($e->getMessage());
        }
    }

    public function updateUserScope(Request $request): void
    {
        $id = (int) $request->param('id');
        $actor = $request->getUser() ?? [];
        try {
            $config = \App\Services\DataScopeService::saveUserScopeConfig($id, $request->input(), $actor);
            $this->ok($config, 'User data scope updated');
        } catch (\InvalidArgumentException $e) {
            if (str_contains($e->getMessage(), 'not found')) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        }
    }
}

