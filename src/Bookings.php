<?php
declare(strict_types=1);

/** One villa's bookings. Dates are nights: the check-out day is free for the next guest. */
final class Bookings
{
    public const HOLD_HOURS = 24;
    public const MAX_NIGHTS = 30;
    public const MAX_MONTHS = 18;

    /** SQL for "this booking still takes up its dates". Takes the current time as its one argument. */
    public const ACTIVE = "(status IN ('booked','blocked') OR (status = 'held' AND expires_at > ?))";

    private int $now;

    public function __construct(private PDO $db, private array $villa, ?int $now = null)
    {
        $this->now = $now ?? time();
    }

    public function now(): int
    {
        return $this->now;
    }

    public function today(): string
    {
        return date('Y-m-d', $this->now);
    }

    public function lastDay(): string
    {
        return date('Y-m-d', strtotime('+' . self::MAX_MONTHS . ' months', $this->now));
    }

    /** What guests may know: which nights are taken, never by whom. */
    public function busy(): array
    {
        return Db::run($this->db, "SELECT b.room_id AS room, b.check_in AS 'in', b.check_out AS 'out',
                CASE status WHEN 'held' THEN 'held' ELSE 'booked' END AS status
            FROM bookings b WHERE b.villa_id = ? AND b.check_out > ? AND " . self::ACTIVE . ' ORDER BY b.check_in, b.id',
            [$this->villa['id'], $this->today(), $this->now])->fetchAll();
    }

    /** A guest's request. $expected is the total the guest was shown. */
    public function hold(int $room, string $in, string $out, string $guest, ?int $expected = null): array
    {
        $guest = cleanLine($guest, 60);
        if ($guest === '') {
            throw new Refused('invalid', 'Please write your name.');
        }
        $nights = $this->checkDates($in, $out, self::MAX_NIGHTS);
        return Db::write($this->db, function () use ($room, $in, $out, $guest, $expected, $nights) {
            $r = $this->room($room);
            $this->mustBeFree($room, $in, $out);
            $total = $nights * $r['price'];
            if ($expected !== null && $expected !== $total) {
                throw new Refused('changed', 'The price has just changed. Please check the new total.');
            }
            $deposit = (int)round($total * $this->villa['deposit_pct'] / 100);
            return $this->insert($room, $in, $out, 'held', $guest, $total, $deposit, $this->now + self::HOLD_HOURS * 3600);
        });
    }

    /** The owner closes dates: a booking from elsewhere, repairs, family. */
    public function block(int $room, string $in, string $out, string $note = ''): array
    {
        $this->checkDates($in, $out, 366);
        return Db::write($this->db, function () use ($room, $in, $out, $note) {
            $this->room($room);
            $this->mustBeFree($room, $in, $out);
            return $this->insert($room, $in, $out, 'blocked', cleanLine($note, 60) ?: 'Blocked by you', 0, 0, null);
        });
    }

    /** Deposit received. Also works for an expired hold, if nobody took the dates since. */
    public function confirm(int $id): void
    {
        Db::write($this->db, function () use ($id) {
            $b = $this->find($id);
            if ($b['status'] === 'released') {
                throw new Refused('gone', 'Those dates were already released.');
            }
            if ($b['status'] !== 'held') {
                return;
            }
            $this->mustBeFree($b['room_id'], $b['check_in'], $b['check_out'], $id);
            Db::run($this->db, "UPDATE bookings SET status = 'booked', expires_at = NULL WHERE id = ?", [$id]);
        });
    }

    public function release(int $id): void
    {
        $this->find($id);
        Db::run($this->db, "UPDATE bookings SET status = 'released' WHERE id = ?", [$id]);
    }

    /** Everything still taking up dates, soonest first. */
    public function upcoming(): array
    {
        return $this->listing('b.check_out > ? AND ' . self::ACTIVE, [$this->today(), $this->now]);
    }

    /** Requests from the last week that ran out before a deposit came. */
    public function expired(): array
    {
        return $this->listing("b.check_in >= ? AND b.status = 'held' AND b.expires_at <= ? AND b.expires_at > ?",
            [$this->today(), $this->now, $this->now - 7 * 86400]);
    }

    private function listing(string $where, array $args): array
    {
        return Db::run($this->db, "SELECT b.*, r.name AS room FROM bookings b JOIN rooms r ON r.id = b.room_id
            WHERE b.villa_id = ? AND $where ORDER BY b.check_in, b.id", [$this->villa['id'], ...$args])->fetchAll();
    }

    private function find(int $id): array
    {
        return $this->listing('b.id = ?', [$id])[0] ?? throw new Refused('gone', 'That booking no longer exists.');
    }

    private function room(int $id): array
    {
        return Db::run($this->db, 'SELECT * FROM rooms WHERE id = ? AND villa_id = ? AND active = 1', [$id, $this->villa['id']])->fetch()
            ?: throw new Refused('invalid', 'That room is not available any more. Please choose again.');
    }

    private function mustBeFree(int $room, string $in, string $out, int $except = 0): void
    {
        $clash = Db::run($this->db, 'SELECT 1 FROM bookings WHERE room_id = ? AND id <> ? AND check_in < ? AND check_out > ? AND ' . self::ACTIVE,
            [$room, $except, $out, $in, $this->now])->fetch();
        if ($clash) {
            throw new Refused('taken', 'Those dates have just been taken. Please choose others.');
        }
    }

    private function insert(int $room, string $in, string $out, string $status, string $guest, int $total, int $deposit, ?int $expires): array
    {
        // No 0/O or 1/I, so a reference can be read out over the phone.
        $letters = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
        $ref = '';
        for ($i = 0; $i < 5; $i++) {
            $ref .= $letters[random_int(0, 31)];
        }
        Db::run($this->db, 'INSERT INTO bookings (villa_id, room_id, ref, check_in, check_out, status, guest, total, deposit, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [$this->villa['id'], $room, $ref, $in, $out, $status, $guest, $total, $deposit, $this->now, $expires]);
        return $this->find((int)$this->db->lastInsertId());
    }

    private function checkDates(string $in, string $out, int $maxNights): int
    {
        foreach ([$in, $out] as $d) {
            if (!preg_match('/\A(\d{4})-(\d\d)-(\d\d)\z/', $d, $m) || !checkdate((int)$m[2], (int)$m[3], (int)$m[1])) {
                throw new Refused('invalid', 'Please choose your dates on the calendar.');
            }
        }
        if ($in < $this->today()) {
            throw new Refused('invalid', 'That day has already passed. Please choose a later one.');
        }
        if ($out > $this->lastDay()) {
            throw new Refused('invalid', 'Those dates are too far ahead.');
        }
        $nights = nights($in, $out);
        if ($nights < 1) {
            throw new Refused('invalid', 'The check-out day must be after the check-in day.');
        }
        if ($nights > $maxNights) {
            throw new Refused('invalid', "Please choose up to $maxNights nights.");
        }
        return $nights;
    }
}
