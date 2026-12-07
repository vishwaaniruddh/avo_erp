<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\ApprovalService;

class ApprovalController extends BaseController
{
    public function listInbox(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'role' => 'admin'];
        $this->ok(ApprovalService::listInbox($request->getQueryParams(), $actor), 'SS3 approval inbox retrieved');
    }

    public function showRequest(Request $request): void
    {
        $id = (string) $request->param('requestId', '');
        $this->ok(ApprovalService::getRequest($id), 'Approval request details retrieved');
    }

    public function submitRequest(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Requester', 'role' => 'user'];
        $this->created(ApprovalService::submitRequest($request->getBody(), $actor), 'Approval request submitted into SS3');
    }

    public function decideRequest(Request $request): void
    {
        $id = (string) $request->param('requestId', '');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Approver', 'role' => 'admin'];
        $body = $request->getBody();
        $decision = (string) ($body['decision'] ?? '');
        $remarks = trim((string) ($body['remarks'] ?? ''));
        $this->ok(ApprovalService::decideRequest($id, $decision, $remarks, $actor), 'Approval decision recorded');
    }

    public function escalateTimeouts(Request $request): void
    {
        $this->ok(ApprovalService::escalateTimeouts(), 'AP-02 timeout escalation check completed');
    }

    public function listChains(Request $request): void
    {
        $this->ok(['chains' => ApprovalService::listChains()], '12+ SS3 delegation chains retrieved');
    }

    public function updateChain(Request $request): void
    {
        $code = (string) $request->param('chainCode', '');
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'Admin', 'role' => 'admin'];
        $this->ok(ApprovalService::updateChainConfig($code, $request->getBody(), $actor), 'Approval chain policy updated');
    }

    public function listLeaves(Request $request): void
    {
        $this->ok(['leaves' => ApprovalService::listLeaves()], 'HR leave delegation calendar retrieved');
    }

    public function saveLeave(Request $request): void
    {
        $actor = $request->getUser() ?? ['id' => 1, 'name' => 'HR/Admin', 'role' => 'admin'];
        $this->created(ApprovalService::saveLeave($request->getBody(), $actor), 'HR leave delegation entry recorded');
    }
}
