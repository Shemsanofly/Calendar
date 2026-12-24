<?php
declare(strict_types=1);

final class Db
{
    public static function open(string $path): PDO
    {
        $db = new PDO('sqlite:' . $path, null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
        $db->exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON');
        if ((int)$db->query('PRAGMA user_version')->fetchColumn() < 1) {
            self::write($db, fn() => self::createTables($db));
        }
        return $db;
    }

    /**
     * Runs $fn while holding the database's write lock from the start, so what it
     * reads can't change before it writes. This is what prevents double bookings.
     */
    public static function write(PDO $db, callable $fn): mixed
    {
        $db->exec('BEGIN IMMEDIATE');
        try {
            $result = $fn();
            $db->exec('COMMIT');
            return $result;
        } catch (Throwable $e) {
            $db->exec('ROLLBACK');
            throw $e;
        }
    }

    public static function run(PDO $db, string $sql, array $args = []): PDOStatement
    {
        $q = $db->prepare($sql);
        $q->execute($args);
        return $q;
    }

    private static function createTables(PDO $db): void
    {
        $db->exec(<<<'SQL'
        CREATE TABLE IF NOT EXISTS villas (
            id INTEGER PRIMARY KEY,
            slug TEXT NOT NULL UNIQUE,
            domain TEXT UNIQUE,
            name TEXT NOT NULL,
            place TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL,
            currency TEXT NOT NULL DEFAULT '$',
            deposit_pct INTEGER NOT NULL DEFAULT 30,
            password_hash TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS rooms (
            id INTEGER PRIMARY KEY,
            villa_id INTEGER NOT NULL REFERENCES villas(id),
            name TEXT NOT NULL,
            price INTEGER NOT NULL,
            active INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS rooms_villa ON rooms(villa_id);
        CREATE TABLE IF NOT EXISTS bookings (
            id INTEGER PRIMARY KEY,
            villa_id INTEGER NOT NULL REFERENCES villas(id),
            room_id INTEGER NOT NULL REFERENCES rooms(id),
            ref TEXT NOT NULL,
            check_in TEXT NOT NULL,
            check_out TEXT NOT NULL,
            status TEXT NOT NULL CHECK (status IN ('held','booked','blocked','released')),
            guest TEXT NOT NULL,
            total INTEGER NOT NULL DEFAULT 0,
            deposit INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            expires_at INTEGER
        );
        CREATE INDEX IF NOT EXISTS bookings_room ON bookings(room_id, check_out);
        CREATE INDEX IF NOT EXISTS bookings_villa ON bookings(villa_id, check_out);
        CREATE TABLE IF NOT EXISTS tries (who TEXT NOT NULL, at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS tries_who ON tries(who, at);
        PRAGMA user_version = 1;
        SQL);
    }
}
