<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Database;
use App\Core\Request;
use PDO;

/**
 * Manages per-user persistent UI table column visibility preferences stored in the database.
 */
class TablePreferenceController extends BaseController
{
    private static bool $schemaEnsured = false;

    private static function ensureTableExists(PDO $pdo, string $driver): void
    {
        if (self::$schemaEnsured) {
            return;
        }

        $pk = ($driver === 'mysql') ? 'INT NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
        $timeUpdated = ($driver === 'mysql')
            ? 'DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP'
            : 'DATETIME DEFAULT CURRENT_TIMESTAMP';

        $pdo->exec("
            CREATE TABLE IF NOT EXISTS user_table_preferences (
                id {$pk},
                user_id INT NOT NULL,
                table_key VARCHAR(160) NOT NULL,
                hidden_columns TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at {$timeUpdated},
                UNIQUE (user_id, table_key)
            )
        ");

        self::$schemaEnsured = true;
    }

    public function index(Request $request): void
    {
        $user = $request->getUser();
        $userId = (int) ($user['id'] ?? 0);
        if ($userId <= 0) {
            $this->unauthorized('Unauthenticated');
            return;
        }

        $pdo = Database::getConnection();
        $driver = Database::getDriver();
        self::ensureTableExists($pdo, $driver);

        $stmt = $pdo->prepare('SELECT table_key, hidden_columns FROM user_table_preferences WHERE user_id = ?');
        $stmt->execute([$userId]);
        $rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

        $preferences = new \stdClass();
        foreach ($rows as $row) {
            $tableKey = (string) ($row['table_key'] ?? '');
            if ($tableKey === '') {
                continue;
            }
            $decoded = json_decode((string) ($row['hidden_columns'] ?? '[]'), true);
            if (!is_array($decoded)) {
                $decoded = [];
            }
            $cleanCols = array_values(array_unique(array_filter(
                array_map(static fn($v) => trim((string) $v), $decoded),
                static fn($v) => $v !== ''
            )));
            if (!empty($cleanCols)) {
                $preferences->{$tableKey} = $cleanCols;
            }
        }

        $this->ok(['preferences' => $preferences], 'Table preferences fetched successfully');
    }

    public function upsert(Request $request): void
    {
        $user = $request->getUser();
        $userId = (int) ($user['id'] ?? 0);
        if ($userId <= 0) {
            $this->unauthorized('Unauthenticated');
            return;
        }

        $tableKey = trim((string) $request->input('table_key', ''));
        if ($tableKey === '' || strlen($tableKey) > 160) {
            $this->unprocessable('Valid table_key (1-160 characters) is required');
            return;
        }

        $rawHidden = $request->input('hidden_columns', []);
        if (!is_array($rawHidden)) {
            $this->unprocessable('hidden_columns must be an array of column keys');
            return;
        }

        $hiddenColumns = array_slice(
            array_values(array_unique(array_filter(
                array_map(static fn($v) => trim((string) $v), $rawHidden),
                static fn($v) => $v !== '' && strlen($v) <= 100
            ))),
            0,
            100
        );

        $pdo = Database::getConnection();
        $driver = Database::getDriver();
        self::ensureTableExists($pdo, $driver);

        if (empty($hiddenColumns)) {
            $delStmt = $pdo->prepare('DELETE FROM user_table_preferences WHERE user_id = ? AND table_key = ?');
            $delStmt->execute([$userId, $tableKey]);
            $this->ok([
                'table_key' => $tableKey,
                'hidden_columns' => [],
            ], 'All columns restored for table');
            return;
        }

        $encoded = json_encode($hiddenColumns, JSON_UNESCAPED_UNICODE);

        if ($driver === 'mysql') {
            $stmt = $pdo->prepare('
                INSERT INTO user_table_preferences (user_id, table_key, hidden_columns)
                VALUES (?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    hidden_columns = VALUES(hidden_columns),
                    updated_at = CURRENT_TIMESTAMP
            ');
            $stmt->execute([$userId, $tableKey, $encoded]);
        } else {
            $stmt = $pdo->prepare('
                INSERT INTO user_table_preferences (user_id, table_key, hidden_columns, updated_at)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(user_id, table_key) DO UPDATE SET
                    hidden_columns = excluded.hidden_columns,
                    updated_at = CURRENT_TIMESTAMP
            ');
            $stmt->execute([$userId, $tableKey, $encoded]);
        }

        $this->ok([
            'table_key' => $tableKey,
            'hidden_columns' => $hiddenColumns,
        ], 'Table column preferences saved');
    }
}
