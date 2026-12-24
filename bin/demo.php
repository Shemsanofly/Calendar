<?php
// Fills an empty system with one sample villa, to try things out: php bin/demo.php
declare(strict_types=1);
require __DIR__ . '/../src/load.php';

$file = __DIR__ . '/../config.php';
if (!is_file($file)) {
    file_put_contents($file, str_replace(["'yourdomain.com'", "'main_password' => ''"], ["'localhost'", "'main_password' => 'demo-main-password'"],
        (string)file_get_contents(__DIR__ . '/../config.sample.php')));
}
$config = require $file;
if ($config['main_domain'] !== 'localhost') {
    exit("config.php is set up for {$config['main_domain']}, so no sample villa was added.\n");
}
date_default_timezone_set($config['timezone']);
$db = Db::open($config['data_dir'] . '/villas.sqlite');
$villas = new Villas($db, 'localhost');
if ($villas->all()) {
    exit("There are villas here already, so nothing was added.\n");
}
$id = $villas->create(['name' => 'Bahari Villas', 'slug' => 'bahari', 'phone' => '255712345678', 'password' => 'demo-owner']);
$villas->updateSettings($id, ['name' => 'Bahari Villas', 'place' => 'Paje, Zanzibar', 'phone' => '255712345678', 'currency' => '$', 'deposit_pct' => 30]);
foreach (['Garden room' => 60, 'Sea view' => 120, 'Family villa' => 200] as $name => $price) {
    $villas->saveRoom($id, null, $name, $price);
}
[$garden, $sea, $family] = array_column($villas->rooms($id), 'id');
$day = fn(int $n) => date('Y-m-d', strtotime("+$n days"));
$b = new Bookings($db, $villas->find($id));
$b->confirm($b->hold($garden, $day(2), $day(5), 'Sample guest')['id']);
$b->hold($sea, $day(4), $day(8), 'Asha');
$b->block($family, $day(3), $day(6), 'Repairs');
echo <<<'TXT'
Sample villa added. Start it with:

  php -S localhost:8000 -t public public/index.php

Guest page:   http://bahari.localhost:8000
Owner page:   http://bahari.localhost:8000/admin   (password: demo-owner)
Your page:    http://localhost:8000/admin          (password: demo-main-password)

TXT;
