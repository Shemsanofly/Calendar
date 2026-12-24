<?php
// Copy this file to config.php and fill it in. Never put config.php on GitHub.
return [
    // Your own domain. Villas live under it: bahari.yourdomain.com
    'main_domain' => 'yourdomain.com',

    // Your password for yourdomain.com/admin, where you add villas. At least 10 characters.
    'main_password' => '',

    // Used for "today" and for when a request runs out.
    'timezone' => 'Africa/Dar_es_Salaam',

    // Where the database is kept. The web server must be able to write here.
    'data_dir' => __DIR__ . '/data',
];
