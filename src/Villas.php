<?php
declare(strict_types=1);

/** The villas on this system: their addresses, settings and rooms. */
final class Villas
{
    private const RESERVED = ['www', 'admin', 'mail', 'webmail', 'ftp', 'cpanel', 'whm', 'webdisk', 'autodiscover', 'autoconfig', 'cpcontacts', 'cpcalendars', 'api', 'ns1', 'ns2'];

    public function __construct(private PDO $db, private string $mainDomain)
    {
    }

    // ---- Which villa is this address? ----

    /** "WWW.Bahari.com:8000" becomes "bahari.com"; anything that isn't a host name becomes "". */
    public static function cleanHost(string $host): string
    {
        $host = strtolower((string)preg_replace('/(:\d+)?\z/', '', $host));
        $host = (string)preg_replace('/\Awww\./', '', rtrim($host, '.'));
        return preg_match('/\A[a-z0-9]([a-z0-9.-]*[a-z0-9])?\z/', $host) ? $host : '';
    }

    public function isMain(string $host): bool
    {
        return self::cleanHost($host) === $this->mainDomain;
    }

    public function byHost(string $host): ?array
    {
        $host = self::cleanHost($host);
        if ($host === '' || $host === $this->mainDomain) {
            return null;
        }
        $end = '.' . $this->mainDomain;
        $row = str_ends_with($host, $end)
            ? Db::run($this->db, 'SELECT * FROM villas WHERE slug = ?', [substr($host, 0, -strlen($end))])->fetch()
            : Db::run($this->db, 'SELECT * FROM villas WHERE domain = ?', [$host])->fetch();
        return $row ?: null;
    }

    public function address(array $villa): string
    {
        return $villa['domain'] ?? $villa['slug'] . '.' . $this->mainDomain;
    }

    public function find(int $id): array
    {
        return Db::run($this->db, 'SELECT * FROM villas WHERE id = ?', [$id])->fetch()
            ?: throw new Refused('gone', 'That villa no longer exists.');
    }

    public function all(): array
    {
        return Db::run($this->db, 'SELECT * FROM villas ORDER BY name COLLATE NOCASE')->fetchAll();
    }

    // ---- Changes ----

    public function create(array $in): int
    {
        $name = $this->name($in['name'] ?? '');
        $phone = $this->phone($in['phone'] ?? '');
        $hash = $this->hash($in['password'] ?? '');
        return Db::write($this->db, function () use ($in, $name, $phone, $hash) {
            [$slug, $domain] = $this->checkAddress(0, $in['slug'] ?? '', $in['domain'] ?? '');
            Db::run($this->db, 'INSERT INTO villas (slug, domain, name, phone, password_hash) VALUES (?, ?, ?, ?, ?)', [$slug, $domain, $name, $phone, $hash]);
            return (int)$this->db->lastInsertId();
        });
    }

    public function updateAddress(int $id, mixed $slug, mixed $domain): void
    {
        Db::write($this->db, function () use ($id, $slug, $domain) {
            [$slug, $domain] = $this->checkAddress($id, $slug, $domain);
            Db::run($this->db, 'UPDATE villas SET slug = ?, domain = ? WHERE id = ?', [$slug, $domain, $id]);
        });
    }

    public function updateSettings(int $id, array $in): void
    {
        $pct = filter_var($in['deposit_pct'] ?? '', FILTER_VALIDATE_INT, ['options' => ['min_range' => 0, 'max_range' => 100]]);
        if ($pct === false) {
            throw new Refused('invalid', 'The deposit must be a whole number from 0 to 100.');
        }
        $currency = is_string($in['currency'] ?? null) ? $in['currency'] : '';
        if (!isset(CURRENCIES[$currency])) {
            throw new Refused('invalid', 'Choose a currency from the list.');
        }
        Db::run($this->db, 'UPDATE villas SET name = ?, place = ?, phone = ?, currency = ?, deposit_pct = ? WHERE id = ?', [
            $this->name($in['name'] ?? ''), cleanLine($in['place'] ?? '', 80), $this->phone($in['phone'] ?? ''), $currency, $pct, $id,
        ]);
    }

    public function setPassword(int $id, mixed $password): void
    {
        Db::run($this->db, 'UPDATE villas SET password_hash = ? WHERE id = ?', [$this->hash($password), $id]);
    }

    // ---- Rooms ----

    /** @return list<array{id:int,name:string,price:int}> */
    public function rooms(int $villaId): array
    {
        return Db::run($this->db, 'SELECT id, name, price FROM rooms WHERE villa_id = ? AND active = 1 ORDER BY id', [$villaId])->fetchAll();
    }

    public function saveRoom(int $villaId, ?int $roomId, mixed $name, mixed $price): void
    {
        $name = cleanLine($name, 40);
        $price = filter_var(is_string($price) ? str_replace([',', ' '], '', $price) : $price, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 100_000_000]]);
        if ($name === '') {
            throw new Refused('invalid', 'Give the room a name.');
        }
        if ($price === false) {
            throw new Refused('invalid', 'The price must be a whole number, for example 120.');
        }
        if ($roomId === null) {
            if (count($this->rooms($villaId)) >= 30) {
                throw new Refused('invalid', 'A villa can have up to 30 rooms.');
            }
            Db::run($this->db, 'INSERT INTO rooms (villa_id, name, price) VALUES (?, ?, ?)', [$villaId, $name, $price]);
            return;
        }
        $q = Db::run($this->db, 'UPDATE rooms SET name = ?, price = ? WHERE id = ? AND villa_id = ? AND active = 1', [$name, $price, $roomId, $villaId]);
        if ($q->rowCount() === 0) {
            throw new Refused('gone', 'That room was already removed.');
        }
    }

    public function removeRoom(int $villaId, int $roomId, string $today, int $now): void
    {
        Db::write($this->db, function () use ($villaId, $roomId, $today, $now) {
            $ids = array_column($this->rooms($villaId), 'id');
            if (!in_array($roomId, $ids, true)) {
                throw new Refused('gone', 'That room was already removed.');
            }
            if (count($ids) === 1) {
                throw new Refused('invalid', 'Keep at least one room. Add the new one first.');
            }
            if (Db::run($this->db, 'SELECT 1 FROM bookings WHERE room_id = ? AND check_out > ? AND ' . Bookings::ACTIVE, [$roomId, $today, $now])->fetch()) {
                throw new Refused('invalid', 'That room still has bookings. Release them first.');
            }
            Db::run($this->db, 'UPDATE rooms SET active = 0 WHERE id = ?', [$roomId]);
        });
    }

    // ---- Checks ----

    private function name(mixed $name): string
    {
        return cleanLine($name, 60) ?: throw new Refused('invalid', 'Give the villa a name.');
    }

    private function phone(mixed $phone): string
    {
        $digits = (string)preg_replace(['/[\s().+-]/', '/\A00/'], '', is_string($phone) ? $phone : '');
        if (!preg_match('/\A[1-9]\d{8,14}\z/', $digits)) {
            throw new Refused('invalid', 'Write the WhatsApp number with its country code and no leading 0, for example 255712345678.');
        }
        return $digits;
    }

    private function hash(mixed $password): string
    {
        if (!is_string($password) || mb_strlen($password) < 8) {
            throw new Refused('invalid', 'The password needs at least 8 characters.');
        }
        if (strlen($password) > 72) {
            throw new Refused('invalid', 'The password is too long. Use up to 72 characters.');
        }
        return password_hash($password, PASSWORD_BCRYPT);
    }

    /** @return array{string, ?string} */
    private function checkAddress(int $id, mixed $slug, mixed $domain): array
    {
        $slug = strtolower(trim(is_string($slug) ? $slug : ''));
        if (!preg_match('/\A[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?\z/', $slug)) {
            throw new Refused('invalid', 'The short address can use letters, numbers and dashes, for example bahari.');
        }
        if (in_array($slug, self::RESERVED, true)) {
            throw new Refused('invalid', "“{$slug}” is reserved. Choose another short address.");
        }
        $typed = trim(is_string($domain) ? $domain : '');
        $domain = null;
        if ($typed !== '') {
            $domain = self::cleanHost((string)preg_replace('~\Ahttps?://|/.*\z~i', '', $typed));
            if (!str_contains($domain, '.')) {
                throw new Refused('invalid', 'Write the villa\'s own domain like baharivillas.com, or leave it empty.');
            }
            if ($domain === $this->mainDomain || str_ends_with($domain, '.' . $this->mainDomain)) {
                throw new Refused('invalid', 'The villa\'s own domain can\'t be part of your main domain. Use the short address for that.');
            }
        }
        if (Db::run($this->db, 'SELECT 1 FROM villas WHERE slug = ? AND id <> ?', [$slug, $id])->fetch()) {
            throw new Refused('invalid', "Another villa already uses “{$slug}”.");
        }
        if ($domain !== null && Db::run($this->db, 'SELECT 1 FROM villas WHERE domain = ? AND id <> ?', [$domain, $id])->fetch()) {
            throw new Refused('invalid', "Another villa already uses {$domain}.");
        }
        return [$slug, $domain];
    }
}
