<?php
declare(strict_types=1);

/** Limits how often one visitor can try something (log in, request dates). */
final class Throttle
{
    private int $now;

    public function __construct(private PDO $db, ?int $now = null)
    {
        $this->now = $now ?? time();
    }

    /** True when $max tries were already made in the last $seconds. Doesn't count as a try. */
    public function full(string $who, int $max, int $seconds): bool
    {
        return (int)Db::run($this->db, 'SELECT COUNT(*) FROM tries WHERE who = ? AND at > ?', [$who, $this->now - $seconds])->fetchColumn() >= $max;
    }

    /** Counts this try. False when $max tries were already made in the last $seconds. */
    public function allow(string $who, int $max, int $seconds): bool
    {
        return Db::write($this->db, function () use ($who, $max, $seconds) {
            Db::run($this->db, 'DELETE FROM tries WHERE at < ?', [$this->now - 86400]);
            if ($this->full($who, $max, $seconds)) {
                return false;
            }
            Db::run($this->db, 'INSERT INTO tries (who, at) VALUES (?, ?)', [$who, $this->now]);
            return true;
        });
    }

    public function clear(string $who): void
    {
        Db::run($this->db, 'DELETE FROM tries WHERE who = ?', [$who]);
    }
}
