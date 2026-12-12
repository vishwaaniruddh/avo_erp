<?php

namespace App\Controllers;

use App\Core\Request;
use App\Services\ServiceTicketService;
use App\Services\TelemetryService;
use App\Models\ServiceTicket;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

class ServiceTicketController extends BaseController
{
    private ServiceTicketService $service;

    public function __construct()
    {
        $this->service = new ServiceTicketService();
    }

    /**
     * POST /api/service-tickets (and /api/v1/service-tickets)
     */
    public function store(Request $request): void
    {
        try {
            $user = $request->getUser();
            $result = $this->service->createTicket($request->all(), $user);

            if ($result['duplicate']) {
                $this->ok($result['ticket'], 'This request has already been processed.');
                return;
            }

            $this->created($result['ticket'], 'Service ticket created successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket creation error: ' . $e->getMessage());
            $this->serverError('Unable to create service ticket.');
        }
    }

    /**
     * GET /api/service-tickets (and /api/v1/service-tickets)
     */
    public function index(Request $request): void
    {
        try {
            $page = max(1, (int) $request->query('page', 1));
            $limit = min(100, max(1, (int) $request->query('limit', 20)));
            $filters = [
                'status' => $request->query('status'),
                'source_channel' => $request->query('source_channel'),
                'customer_status' => $request->query('customer_status'),
                'priority' => $request->query('priority'),
                'assigned_to' => $request->query('assigned_to'),
                'category_id' => $request->query('category_id'),
                'search' => $request->query('search'),
            ];

            $result = $this->service->listTickets($filters, $page, $limit);
            $this->ok($result, 'Service tickets retrieved successfully.');
        } catch (Throwable $e) {
            error_log('Service ticket listing error: ' . $e->getMessage());
            $this->serverError('Unable to retrieve service tickets.');
        }
    }

    /**
     * GET /api/service-tickets/unresolved
     */
    public function unresolved(Request $request): void
    {
        try {
            $tickets = ServiceTicket::getUnresolvedCustomers();
            $this->ok($tickets, 'Unresolved customer tickets retrieved successfully.');
        } catch (Throwable $e) {
            error_log('Unresolved ticket error: ' . $e->getMessage());
            $this->serverError('Unable to retrieve unresolved tickets.');
        }
    }

    /**
     * GET /api/service-tickets/{id}
     */
    public function show(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }

            $ticket = $this->service->getTicketDetails($id);
            if (!$ticket) {
                $this->notFound('Service ticket not found.');
                return;
            }

            $this->ok($ticket, 'Service ticket retrieved successfully.');
        } catch (Throwable $e) {
            error_log('Service ticket details error: ' . $e->getMessage());
            $this->serverError('Unable to retrieve service ticket.');
        }
    }

    /**
     * GET /api/service-tickets/{id}/history
     */
    public function history(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }

            $rows = $this->service->getTicketHistory($id);
            $this->ok($rows, 'Service ticket history retrieved successfully.');
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket history error: ' . $e->getMessage());
            $this->serverError('Unable to retrieve ticket history.');
        }
    }

    /**
     * POST /api/service-tickets/{id}/link-customer
     */
    public function linkCustomer(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }
            $customerId = (int) $request->input('customer_id', 0);
            $remarks = $request->input('remarks');
            $ticket = $this->service->linkCustomer($id, $customerId, $request->getUser() ?? [], $remarks ? (string) $remarks : null);
            $this->ok($ticket, 'Customer linked to service ticket successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket link customer error: ' . $e->getMessage());
            $this->serverError('Unable to link customer.');
        }
    }

    /**
     * POST /api/service-tickets/{id}/assign
     */
    public function assign(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }
            $assigneeId = (int) $request->input('assigned_to', 0);
            $remarks = $request->input('remarks');
            $ticket = $this->service->assignTicket($id, $assigneeId, $request->getUser() ?? [], $remarks ? (string) $remarks : null);
            $this->ok($ticket, 'Service ticket assigned successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket assign error: ' . $e->getMessage());
            $this->serverError('Unable to assign service ticket.');
        }
    }

    /**
     * POST|PATCH /api/service-tickets/{id}/status
     */
    public function updateStatus(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }
            $status = (string) $request->input('status', '');
            $remarks = $request->input('remarks');
            $ticket = $this->service->updateStatus($id, $status, $request->getUser() ?? [], $remarks ? (string) $remarks : null);
            $this->ok($ticket, 'Service ticket status updated successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket status update error: ' . $e->getMessage());
            $this->serverError('Unable to update service ticket status.');
        }
    }

    /**
     * POST /api/service-tickets/{id}/notes
     */
    public function addNote(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }
            $remarks = (string) ($request->input('remarks') ?? $request->input('note') ?? '');
            $ticket = $this->service->addNote($id, $remarks, $request->getUser() ?? []);
            $this->created($ticket, 'Note added to service ticket.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket note error: ' . $e->getMessage());
            $this->serverError('Unable to add ticket note.');
        }
    }

    /**
     * POST /api/service-tickets/{id}/attachments
     */
    public function uploadAttachment(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid ticket ID.');
                return;
            }
            $file = $_FILES['file'] ?? null;
            $attachment = $this->service->addAttachment($id, $request->all(), is_array($file) ? $file : null, $request->getUser() ?? []);
            $this->created($attachment, 'Attachment uploaded successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->serverError($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket attachment error: ' . $e->getMessage());
            $this->serverError('Unable to upload attachment.');
        }
    }

    /**
     * GET /api/service-tickets/{id}/attachments/{attachmentId}/download
     */
    public function downloadAttachment(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            $attachmentId = (int) $request->param('attachmentId');
            if ($id <= 0 || $attachmentId <= 0) {
                $this->badRequest('Invalid ticket or attachment ID.');
                return;
            }

            $att = $this->service->resolveAttachmentFile($id, $attachmentId);
            TelemetryService::recordDownload([
                'source_screen' => '/service-tickets/' . $id,
                'download_type' => 'SERVICE_ATTACHMENT',
                'reference_code' => 'TICKET-' . $id . '-ATT-' . $attachmentId,
                'filename' => (string) $att['file_name'],
                'file_format' => strtoupper(pathinfo((string) $att['file_name'], PATHINFO_EXTENSION) ?: 'BIN'),
                'row_or_byte_count' => (int) ($att['file_size'] ?? filesize($att['absolute_path'])),
            ], $request->getUser() ?? [], (string) ($_SERVER['REMOTE_ADDR'] ?? '127.0.0.1'));

            $mime = (string) ($att['mime_type'] ?: 'application/octet-stream');
            header('Content-Type: ' . $mime);
            header('Content-Disposition: attachment; filename="' . str_replace('"', '', (string) $att['file_name']) . '"');
            header('Content-Length: ' . filesize($att['absolute_path']));
            readfile($att['absolute_path']);
            exit;
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->serverError($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service ticket download error: ' . $e->getMessage());
            $this->serverError('Unable to download attachment.');
        }
    }

    /**
     * GET /api/service-categories
     */
    public function listCategories(Request $request): void
    {
        try {
            $activeOnly = ($request->query('active_only') === '1' || $request->query('active_only') === 'true');
            $categories = $this->service->listCategories($activeOnly);
            $this->ok($categories, 'Service categories retrieved successfully.');
        } catch (Throwable $e) {
            error_log('Service category list error: ' . $e->getMessage());
            $this->serverError('Unable to retrieve service categories.');
        }
    }

    /**
     * POST /api/service-categories
     */
    public function createCategory(Request $request): void
    {
        try {
            $category = $this->service->createCategory($request->all(), $request->getUser() ?? []);
            $this->created($category, 'Service category created successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service category create error: ' . $e->getMessage());
            $this->serverError('Unable to create service category.');
        }
    }

    /**
     * PUT /api/service-categories/{id}
     */
    public function updateCategory(Request $request): void
    {
        try {
            $id = (int) $request->param('id');
            if ($id <= 0) {
                $this->badRequest('Invalid category ID.');
                return;
            }
            $category = $this->service->updateCategory($id, $request->all(), $request->getUser() ?? []);
            $this->ok($category, 'Service category updated successfully.');
        } catch (InvalidArgumentException $e) {
            $this->badRequest($e->getMessage());
        } catch (RuntimeException $e) {
            if ($e->getCode() === 404) {
                $this->notFound($e->getMessage());
                return;
            }
            $this->badRequest($e->getMessage());
        } catch (Throwable $e) {
            error_log('Service category update error: ' . $e->getMessage());
            $this->serverError('Unable to update service category.');
        }
    }
}
