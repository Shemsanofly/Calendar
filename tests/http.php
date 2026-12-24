<?php
declare(strict_types=1);

// Starts the real app on a spare port with a throwaway database, and talks to it like a browser.
$dir = sys_get_temp_dir() . '/villa-test-' . bin2hex(random_bytes(4));
mkdir($dir);
$port = random_int(20000, 40000);
file_put_contents("$dir/config.php", '<?php return ' . var_export([
    'main_domain' => 'example.test', 'main_password' => 'main-password-1', 'timezone' => 'Africa/Dar_es_Salaam', 'data_dir' => $dir,
], true) . ';');
$server = proc_open([PHP_BINARY, '-S', "127.0.0.1:$port", '-t', __DIR__ . '/../public', __DIR__ . '/../public/index.php'],
    [1 => ['file', "$dir/log", 'w'], 2 => ['file', "$dir/log", 'a']], $pipes, null,
    ['VILLA_CONFIG' => "$dir/config.php", 'PHP_CLI_SERVER_WORKERS' => '6'] + getenv());
register_shutdown_function(function () use ($server, $dir) {
    proc_terminate($server);
    exec('rm -rf ' . escapeshellarg($dir));
});
for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) {
    usleep(100_000);
}

/** One visitor with their own cookies. */
final class Visitor
{
    public int $status = 0;
    public string $body = '';
    public string $headers = '';
    public array $cookies = [];

    public function __construct(private int $port, private string $host)
    {
    }

    public function handle(string $path, array|string|null $post = null, ?string $host = null): CurlHandle
    {
        $c = curl_init("http://127.0.0.1:{$this->port}$path");
        $head = ['Host: ' . ($host ?? $this->host)];
        if (is_string($post)) {
            $head[] = 'Content-Type: application/json';
        }
        curl_setopt_array($c, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_PROXY => '', CURLOPT_HTTPHEADER => $head,
            CURLOPT_COOKIE => http_build_query($this->cookies, '', '; ')]);
        if ($post !== null) {
            curl_setopt($c, CURLOPT_POSTFIELDS, is_array($post) ? http_build_query($post) : $post);
        }
        return $c;
    }

    public function read(CurlHandle $c, string $raw): static
    {
        $this->status = curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        $size = curl_getinfo($c, CURLINFO_HEADER_SIZE);
        [$this->headers, $this->body] = [substr($raw, 0, $size), substr($raw, $size)];
        preg_match_all('/^set-cookie: ([^=]+)=([^;\r\n]*)/mi', $this->headers, $m, PREG_SET_ORDER);
        foreach ($m as [, $k, $v]) {
            $this->cookies[$k] = $v;
        }
        return $this;
    }

    public function get(string $path, ?string $host = null): static
    {
        $c = $this->handle($path, null, $host);
        return $this->read($c, (string)curl_exec($c));
    }

    public function post(string $path, array|string $data, ?string $host = null): static
    {
        $c = $this->handle($path, $data, $host);
        return $this->read($c, (string)curl_exec($c));
    }

    /** Posts an owner form with the page's own token, then follows back to the page. */
    public function form(string $path, array $data): static
    {
        preg_match('/name="token" value="([^"]+)"/', $this->get('/admin')->body, $m);
        $this->post($path, $data + ['token' => $m[1] ?? '']);
        return $this->get('/admin');
    }

    public function json(): array
    {
        return json_decode($this->body, true) ?? [];
    }
}

$main = new Visitor($port, 'example.test');
$owner = new Visitor($port, 'bahari.example.test');
$guest = new Visitor($port, 'bahari.example.test');
$day = fn(int $n) => date('Y-m-d', strtotime("+$n days"));
$has = fn(string $needle, Visitor $v) => str_contains($v->body, $needle) ?: throw new Exception("page (status {$v->status}) lacks “{$needle}”");
$hasNot = fn(string $needle, Visitor $v) => str_contains($v->body, $needle) ? throw new Exception("page should not contain “{$needle}”") : true;
$want = fn(int $room, int $a, int $z, string $name = 'Asha') => json_encode(['room' => $room, 'in' => $day($a), 'out' => $day($z), 'name' => $name]);

test('the main /admin needs its password, then adds a villa', function () use ($main, $has, $hasNot) {
    $hasNot('Add a villa', $main->get('/admin'));
    $has('Wrong password', $main->form('/admin/login', ['password' => 'nope']));
    $has('Add a villa', $main->form('/admin/login', ['password' => 'main-password-1']));
    $has('bahari.example.test', $main->form('/admin/villa', ['name' => 'Bahari <Villas>', 'slug' => 'bahari', 'phone' => '255712345678', 'password' => 'karibu-sana']));
    $has('kusi.example.test', $main->form('/admin/villa', ['name' => 'Kusi', 'slug' => 'kusi', 'phone' => '255700000000', 'password' => 'kusi-password']));
});
test('the owner logs in and adds rooms', function () use ($owner, $has, $hasNot) {
    $hasNot('Add a room', $owner->get('/admin'));
    $has('Add a room', $owner->form('/admin/login', ['password' => 'karibu-sana']));
    $owner->form('/admin/room', ['name' => 'Garden room', 'price' => '60']);
    $has('Sea view', $owner->form('/admin/room', ['name' => 'Sea view', 'price' => '120']));
});
test('the guest page never mentions the owner page', function () use ($guest, $has) {
    $has('Sea view', $guest->get('/'));
    $has('Bahari &lt;Villas&gt;', $guest);
    foreach (['admin', 'owner view', 'log in', 'login', 'password'] as $word) {
        same(false, stripos($guest->body, $word), "“{$word}” in the guest page");
        same(false, stripos((string)file_get_contents(__DIR__ . '/../public/assets/guest.js'), $word), "“{$word}” in guest.js");
    }
    same([], $guest->cookies, 'guest cookies');
});
test('a guest request shows for everyone, without the name', function () use ($guest, $owner, $want, $day, $has, $hasNot, $port) {
    $guest->post('/api/hold', $want(2, 4, 7));
    same(201, $guest->status);
    same(true, str_starts_with($guest->json()['link'], 'https://wa.me/255712345678?text='));
    $other = (new Visitor($port, 'bahari.example.test'))->get('/api/state');
    same([['room' => 2, 'in' => $day(4), 'out' => $day(7), 'status' => 'held']], $other->json()['busy']);
    $hasNot('Asha', $other);
    $has('Asha', $owner->get('/admin'));
});
test('eight guests at the same moment: one gets the dates', function () use ($guest, $want, $port) {
    $multi = curl_multi_init();
    $all = [];
    for ($i = 0; $i < 8; $i++) {
        $v = new Visitor($port, 'bahari.example.test');
        $all[] = [$v, $c = $v->handle('/api/hold', $want(1, 40, 43, "Guest $i"))];
        curl_multi_add_handle($multi, $c);
    }
    do {
        curl_multi_exec($multi, $running);
        curl_multi_select($multi, 0.1);
    } while ($running);
    $codes = array_map(fn($p) => $p[0]->read($p[1], (string)curl_multi_getcontent($p[1]))->status, $all);
    sort($codes);
    same([201, 409, 409, 409, 409, 409, 409, 409], $codes);
});
test('a refused request comes back with fresh dates', function () use ($guest, $want) {
    $guest->post('/api/hold', $want(2, 5, 6));
    same([409, 'taken', 2], [$guest->status, $guest->json()['reason'], count($guest->json()['state']['busy'])]);
    same(422, $guest->post('/api/hold', $want(2, 50, 51, ''))->status);
    same(422, $guest->post('/api/hold', '{"room":[],"in":{},"out":7,"name":[]}')->status);
    same(422, $guest->post('/api/hold', 'not json')->status);
});
test('the owner confirms, blocks and releases', function () use ($owner, $guest, $day, $has) {
    preg_match('~/admin/confirm.*?name="id" value="(\d+)"~s', $owner->get('/admin')->body, $m);
    $owner->form('/admin/confirm', ['id' => $m[1]]);
    same('booked', $guest->get('/api/state')->json()['busy'][0]['status']);
    $has('Repairs', $owner->form('/admin/block', ['room' => '1', 'in' => $day(10), 'out' => $day(12), 'note' => 'Repairs']));
    same(3, count($guest->get('/api/state')->json()['busy']));
    $owner->form('/admin/release', ['id' => $m[1]]);
    same(2, count($guest->get('/api/state')->json()['busy']));
});
test('owner actions need a login and the page\'s own token', function () use ($owner, $guest, $day, $port) {
    $block = ['room' => '1', 'in' => $day(20), 'out' => $day(21)];
    (new Visitor($port, 'bahari.example.test'))->post('/admin/block', $block);
    $owner->post('/admin/block', $block);
    $owner->post('/admin/block', $block + ['token' => 'guess']);
    same(2, count($guest->get('/api/state')->json()['busy']));
});
test('a login works for its own villa only', function () use ($owner, $has, $hasNot) {
    $has('Add a room', $owner->get('/admin'));
    $hasNot('Add a room', $owner->get('/admin', 'kusi.example.test'));
    $hasNot('Add a villa', $owner->get('/admin', 'example.test'));
});
test('changing the password logs out other devices', function () use ($owner, $port, $has, $hasNot) {
    $phone = new Visitor($port, 'bahari.example.test');
    $has('Add a room', $phone->form('/admin/login', ['password' => 'karibu-sana']));
    $has('current password is wrong', $owner->form('/admin/password', ['current' => 'x', 'new' => 'mpya-kabisa']));
    $has('Password changed', $owner->form('/admin/password', ['current' => 'karibu-sana', 'new' => 'mpya-kabisa']));
    $hasNot('Add a room', $phone->get('/admin'));
    $has('Add a room', $phone->form('/admin/login', ['password' => 'mpya-kabisa']));
    $hasNot('Add a room', $phone->form('/admin/logout', []));
});
test('password guessing is slowed down', function () use ($port, $has) {
    $v = new Visitor($port, 'kusi.example.test');
    for ($i = 0; $i < 10; $i++) {
        $v->form('/admin/login', ['password' => "guess$i"]);
    }
    $has('Too many tries', $v->form('/admin/login', ['password' => 'kusi-password']));
});
test('one visitor cannot fill the calendar', function () use ($port, $want) {
    $v = new Visitor($port, 'bahari.example.test');
    for ($i = 0; $i < 12; $i++) {
        $v->post('/api/hold', $want(2, 100 + $i, 101 + $i));
    }
    same(429, $v->status);
});
test('unknown addresses and pages say so', function () use ($guest) {
    same(404, $guest->get('/', 'nobody.example.test')->status);
    same(404, $guest->get('/nothing')->status);
    same(404, $guest->get('/../config.php')->status);
    same(200, $guest->get('/', 'example.test')->status);
});
