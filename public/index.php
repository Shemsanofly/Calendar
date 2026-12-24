<?php
declare(strict_types=1);

// PHP's built-in server (used for trying it out and for tests) serves real files itself.
if (PHP_SAPI === 'cli-server') {
    $file = realpath(__DIR__ . rawurldecode((string)parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH)));
    if ($file && is_file($file) && str_starts_with($file, __DIR__ . '/assets/')) {
        return false;
    }
}

require __DIR__ . '/../src/load.php';
(new Web(getenv('VILLA_CONFIG') ?: __DIR__ . '/../config.php'))->run();
