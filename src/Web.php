<?php
declare(strict_types=1);

/** Turns a web request into a page: which villa, which page, who is asking. */
final class Web
{
    private array $config;
    private PDO $db;
    private Villas $villas;
    private ?array $villa = null;
    private bool $main = false;

    public function __construct(private string $configFile)
    {
    }

    public function run(): void
    {
        ini_set('display_errors', '0');
        try {
            $this->start();
            $path = rtrim((string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/') ?: '/';
            $post = $_SERVER['REQUEST_METHOD'] === 'POST';
            $host = (string)($_SERVER['HTTP_HOST'] ?? '');
            $this->main = $this->villas->isMain($host);
            $this->villa = $this->main ? null : $this->villas->byHost($host);

            if (!$this->main && !$this->villa) {
                $this->message(404, 'No villa here', 'Please check the address you were given.');
            } elseif ($path === '/admin' || str_starts_with($path, '/admin/')) {
                $this->admin($path, $post);
            } elseif ($this->main) {
                $path === '/' ? $this->message(200, 'Villa calendars', 'Open the address your villa gave you to see its free dates.') : $this->notFound();
            } elseif ($path === '/' && !$post) {
                $this->page('guest', ['title' => $this->villa['name'], 'villa' => $this->villa, 'state' => $this->guestState($this->bookings())]);
            } elseif ($path === '/api/state' && !$post) {
                $this->json(200, $this->guestState($this->bookings()));
            } elseif ($path === '/api/hold' && $post) {
                $this->hold();
            } else {
                $this->notFound();
            }
        } catch (Throwable $e) {
            error_log((string)$e);
            if (!headers_sent()) {
                $this->message(500, 'Something went wrong', 'Please try again in a minute.');
            }
        }
    }

    private function start(): void
    {
        if (!is_file($this->configFile)) {
            $this->message(500, 'Almost there', 'Copy config.sample.php to config.php and fill it in.');
            exit;
        }
        $this->config = require $this->configFile;
        date_default_timezone_set($this->config['timezone']);
        $this->db = Db::open($this->config['data_dir'] . '/villas.sqlite');
        $this->villas = new Villas($this->db, Villas::cleanHost($this->config['main_domain']));
    }

    private function bookings(): Bookings
    {
        return new Bookings($this->db, $this->villa);
    }

    // ---- Guests ----

    private function guestState(Bookings $b): array
    {
        return [
            'today' => $b->today(),
            'lastDay' => $b->lastDay(),
            'maxNights' => Bookings::MAX_NIGHTS,
            'holdHours' => Bookings::HOLD_HOURS,
            'currency' => $this->villa['currency'],
            'depositPct' => $this->villa['deposit_pct'],
            'rooms' => $this->villas->rooms($this->villa['id']),
            'busy' => $b->busy(),
        ];
    }

    private function hold(): void
    {
        $in = json_decode((string)file_get_contents('php://input', length: 10_000), true);
        $text = fn(string $k) => is_string($in[$k] ?? null) ? $in[$k] : '';
        $bookings = $this->bookings();
        try {
            // Only dates actually held count. Many phones can share one connection.
            if ((new Throttle($this->db))->full($this->visitor('hold'), 10, 3600)) {
                $this->json(429, ['reason' => 'slow', 'error' => 'That\'s a lot of requests. Please try again in an hour, or message us on WhatsApp.']);
                return;
            }
            $b = $bookings->hold(is_int($in['room'] ?? null) ? $in['room'] : 0, $text('in'), $text('out'), $text('name'),
                is_int($in['total'] ?? null) ? $in['total'] : null);
            $this->allow('hold', 10, 3600);
            $this->json(201, [
                'ref' => $b['ref'],
                'until' => date('D j M, H:i', $b['expires_at']),
                'expires' => $b['expires_at'],
                'link' => whatsappLink($this->villa, $b),
                'state' => $this->guestState($bookings),
            ]);
        } catch (Refused $e) {
            $this->json($e->reason === 'invalid' ? 422 : 409, ['reason' => $e->reason, 'error' => $e->getMessage(), 'state' => $this->guestState($bookings)]);
        }
    }

    // ---- Owners (on a villa's address) and whoever runs the system (on the main domain) ----

    private function admin(string $path, bool $post): void
    {
        $this->session();
        $in = $this->loggedIn();
        if (!$post) {
            if ($path !== '/admin') {
                $this->back();
            } elseif (!$in) {
                $this->page('login', ['title' => 'Log in', 'name' => $this->villa['name'] ?? 'Villa calendars'] + $this->flash());
            } elseif ($this->main) {
                $this->page('main', ['title' => 'Villas', 'villas' => $this->villas->all(), 'address' => $this->villas->address(...),
                    'mainDomain' => Villas::cleanHost($this->config['main_domain'])] + $this->flash());
            } else {
                $b = $this->bookings();
                $this->page('owner', ['title' => $this->villa['name'], 'villa' => $this->villa, 'state' => $this->guestState($b),
                    'upcoming' => $b->upcoming(), 'expired' => $b->expired()] + $this->flash());
            }
            return;
        }
        $token = $_POST['token'] ?? '';
        if (!is_string($token) || !hash_equals($_SESSION['token'], $token)) {
            $this->say('The page was open too long. Please try again.', true);
        } else {
            $action = substr($path, strlen('/admin/'));
            try {
                if ($action === 'login') {
                    $this->login();
                } elseif ($in) {
                    $done = $this->main ? $this->mainAction($action) : $this->ownerAction($action);
                    if ($done !== '') {
                        $this->say($done);
                    }
                }
            } catch (Refused $e) {
                $this->say($e->getMessage(), true);
                // Give back what they typed, except passwords.
                $_SESSION['old'] = [$action => array_diff_key($_POST, array_flip(['token', 'password', 'current', 'new']))];
            }
        }
        $this->back();
    }

    private function ownerAction(string $action): string
    {
        $id = $this->villa['id'];
        $b = $this->bookings();
        $text = fn(string $k) => is_string($_POST[$k] ?? null) ? $_POST[$k] : '';
        switch ($action) {
            case 'confirm':
                $b->confirm((int)$text('id'));
                return 'Booked. The dates are closed for other guests.';
            case 'release':
                $b->release((int)$text('id'));
                return 'Released. The dates are open again.';
            case 'block':
                $b->block((int)$text('room'), $text('in'), $text('out'), $text('note'));
                return 'Blocked. Guests can\'t book those dates.';
            case 'settings':
                $this->villas->updateSettings($id, $_POST);
                return 'Saved.';
            case 'room':
                $this->villas->saveRoom($id, $text('id') === '' ? null : (int)$text('id'), $text('name'), $text('price'));
                return 'Room saved.';
            case 'room-remove':
                $this->villas->removeRoom($id, (int)$text('id'), $b->today(), $b->now());
                return 'Room removed.';
            case 'password':
                if (!$this->allow('login', 10, 900)) {
                    throw new Refused('invalid', 'Too many tries. Please wait 15 minutes.');
                }
                if (!password_verify($text('current'), $this->villa['password_hash'])) {
                    throw new Refused('invalid', 'The current password is wrong.');
                }
                $this->villas->setPassword($id, $text('new'));
                $this->villa = $this->villas->find($id);
                $this->remember();
                return 'Password changed. Other devices are logged out.';
            case 'logout':
                $this->logout();
        }
        return '';
    }

    private function mainAction(string $action): string
    {
        switch ($action) {
            case 'villa':
                $villa = $this->villas->find($this->villas->create($_POST));
                return "{$villa['name']} is ready. Next, log in at {$this->villas->address($villa)}/admin and add its rooms.";
            case 'address':
                $this->villas->updateAddress((int)($_POST['id'] ?? 0), $_POST['slug'] ?? '', $_POST['domain'] ?? '');
                return 'Address saved.';
            case 'password':
                $villa = $this->villas->find((int)($_POST['id'] ?? 0));
                $this->villas->setPassword($villa['id'], $_POST['new'] ?? '');
                return "New password set for {$villa['name']}. Its owner has to log in again.";
            case 'logout':
                $this->logout();
        }
        return '';
    }

    // ---- Login ----

    private function session(): void
    {
        $dir = $this->config['data_dir'] . '/sessions';
        if (!is_dir($dir)) {
            @mkdir($dir, 0700);
        }
        $days30 = 30 * 86400;
        session_name('villa');
        session_start([
            'save_path' => $dir,
            'gc_maxlifetime' => $days30,
            'gc_probability' => 1,
            'gc_divisor' => 100,
            'cookie_lifetime' => $days30,
            'cookie_path' => '/admin',
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
            'cookie_secure' => ($_SERVER['HTTPS'] ?? 'off') !== 'off' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https',
            'use_strict_mode' => true,
        ]);
        $_SESSION['token'] ??= bin2hex(random_bytes(32));
    }

    /** Ties a login to this one villa and to its current password. */
    private function badge(): string
    {
        return $this->main
            ? 'main:' . hash('sha256', $this->config['main_password'])
            : "villa:{$this->villa['id']}:" . hash('sha256', $this->villa['password_hash']);
    }

    private function loggedIn(): bool
    {
        return hash_equals($this->badge(), $_SESSION['badge'] ?? '');
    }

    private function remember(): void
    {
        session_regenerate_id(true);
        $_SESSION['badge'] = $this->badge();
        $_SESSION['token'] = bin2hex(random_bytes(32));
    }

    private function logout(): void
    {
        $_SESSION = [];
        session_regenerate_id(true);
    }

    private function login(): void
    {
        $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        if ($this->main && strlen($this->config['main_password']) < 10) {
            throw new Refused('invalid', 'First set main_password in config.php, with at least 10 characters.');
        }
        if (!$this->allow('login', 10, 900)) {
            throw new Refused('invalid', 'Too many tries. Please wait 15 minutes.');
        }
        $ok = $this->main ? hash_equals($this->config['main_password'], $password) : password_verify($password, $this->villa['password_hash']);
        if (!$ok) {
            throw new Refused('invalid', 'Wrong password. Please try again.');
        }
        (new Throttle($this->db))->clear($this->visitor('login'));
        $this->remember();
    }

    private function visitor(string $what): string
    {
        return $what . ':' . ($this->villa['id'] ?? 'main') . ':' . ($_SERVER['REMOTE_ADDR'] ?? '');
    }

    private function allow(string $what, int $max, int $seconds): bool
    {
        return (new Throttle($this->db))->allow($this->visitor($what), $max, $seconds);
    }

    // ---- Answers ----

    private function say(string $text, bool $bad = false): void
    {
        $_SESSION['say'] = ['text' => $text, 'bad' => $bad];
    }

    private function flash(): array
    {
        $out = ['say' => $_SESSION['say'] ?? null, 'old' => $_SESSION['old'] ?? [], 'token' => $_SESSION['token']];
        unset($_SESSION['say'], $_SESSION['old']);
        return $out;
    }

    private function back(): void
    {
        header('Location: /admin', true, 303);
    }

    private function notFound(): void
    {
        $this->message(404, 'Page not found', 'Please check the address.');
    }

    private function message(int $status, string $title, string $text): void
    {
        http_response_code($status);
        $this->page('message', ['title' => $title, 'text' => $text]);
    }

    private function json(int $status, array $data): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    }

    private function page(string $view, array $vars): void
    {
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-store');
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: same-origin');
        header("Content-Security-Policy: default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'"
            . ($view === 'guest' ? '' : "; frame-ancestors 'none'"));
        $asset = fn(string $f) => "/assets/$f?v=" . filemtime(__DIR__ . "/../public/assets/$f");
        $embed = fn(array $data) => json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
        extract($vars);
        ob_start();
        require __DIR__ . "/../views/$view.php";
        $content = ob_get_clean();
        require __DIR__ . '/../views/layout.php';
    }
}
