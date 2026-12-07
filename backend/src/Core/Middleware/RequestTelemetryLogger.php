<?php

namespace App\Core\Middleware;

use App\Core\Auth\JwtService;
use App\Core\Request;
use App\Services\TelemetryService;

/**
 * Global HTTP API Request/Response Interceptor.
 * Registered at dispatch start and flushed via register_shutdown_function so even Response::exit()
 * (200/201/401/403/404/422/500) is reliably recorded with elapsed latency and user context.
 */
class RequestTelemetryLogger
{
    private static ?Request $activeRequest = null;
    private static ?string $routePattern = null;
    private static float $startedAt = 0.0;
    private static bool $registered = false;
    private static bool $flushed = false;

    public static function begin(Request $request): void
    {
        if (self::$flushed) {
            return;
        }
        self::$activeRequest = $request;
        self::$startedAt = microtime(true);

        if (!self::$registered) {
            self::$registered = true;
            register_shutdown_function([self::class, 'flush']);
        }
    }

    public static function setRoutePattern(string $pattern): void
    {
        self::$routePattern = $pattern;
    }

    public static function flush(): void
    {
        if (self::$flushed || self::$activeRequest === null) {
            return;
        }
        self::$flushed = true;

        $req = self::$activeRequest;
        $method = $req->getMethod();
        $path = $req->getPath();

        // Skip CORS preflight and telemetry self-ingestion loops
        if ($method === 'OPTIONS' || $path === '/api/telemetry/events') {
            return;
        }

        $user = $req->getUser();
        if (!$user) {
            $token = $req->getBearerToken();
            if ($token) {
                $user = JwtService::decode($token);
            }
        }

        $durationMs = self::$startedAt > 0 ? (microtime(true) - self::$startedAt) * 1000.0 : 0.0;
        $status = http_response_code();
        if (!is_int($status) || $status <= 0) {
            $status = 200;
        }

        $sanitizedBody = null;
        if ($method !== 'GET') {
            $body = $req->getBody();
            if (!empty($body)) {
                $sanitizedBody = self::sanitizePayload($body);
            }
        }

        $queryParams = $req->getQueryParams();
        $queryJson = !empty($queryParams)
            ? json_encode($queryParams, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
            : null;

        TelemetryService::recordApiCall([
            'trace_id' => bin2hex(random_bytes(8)),
            'user_id' => isset($user['id']) ? (int) $user['id'] : null,
            'user_name' => $user['name'] ?? $user['username'] ?? null,
            'user_role' => $user['role_type'] ?? $user['role'] ?? null,
            'method' => $method,
            'path' => $path,
            'route_pattern' => self::$routePattern,
            'query_params_json' => $queryJson,
            'request_summary' => $sanitizedBody ? substr($sanitizedBody, 0, 1000) : null,
            'http_status' => $status,
            'duration_ms' => $durationMs,
            'ip_address' => $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1',
            'user_agent' => $_SERVER['HTTP_USER_AGENT'] ?? '',
        ]);
    }

    private static function sanitizePayload(array $data): string
    {
        $redactKeys = ['password', 'temp_password', 'password_hash', 'smtp_password', 'token', 'secret'];
        $clean = [];
        foreach ($data as $k => $v) {
            $lower = strtolower((string) $k);
            if (in_array($lower, $redactKeys, true)) {
                $clean[$k] = '[REDACTED]';
            } elseif (is_string($v) && strlen($v) > 220) {
                $clean[$k] = '[BLOB len=' . strlen($v) . ' sha256=' . substr(hash('sha256', $v), 0, 12) . ']';
            } elseif (is_array($v)) {
                $clean[$k] = count($v) > 20 ? '[ARRAY count=' . count($v) . ']' : $v;
            } else {
                $clean[$k] = $v;
            }
        }
        return (string) json_encode($clean, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
}
