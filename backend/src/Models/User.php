<?php

namespace App\Models;

class User extends BaseModel
{
    protected static string $table = 'users';

    public static function findByEmail(string $email): ?array
    {
        $stmt = self::getPdo()->prepare("SELECT * FROM users WHERE email = :email LIMIT 1");
        $stmt->execute(['email' => $email]);
        $row = $stmt->fetch();
        return $row ?: null;
    }

    /**
     * Find an account by email OR legacy username (UserId).
     */
    public static function findByIdentifier(string $identifier): ?array
    {
        $clean = trim($identifier);
        $stmt = self::getPdo()->prepare(
            "SELECT * FROM users WHERE LOWER(email) = LOWER(:email_id) OR LOWER(username) = LOWER(:user_id) LIMIT 1"
        );
        $stmt->execute([
            'email_id' => $clean,
            'user_id' => $clean,
        ]);
        $row = $stmt->fetch();
        return $row ?: null;
    }
}
