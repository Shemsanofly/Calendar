<?php
declare(strict_types=1);
foreach (['helpers', 'Db', 'Throttle', 'Villas', 'Bookings', 'Web'] as $file) {
    require_once __DIR__ . "/$file.php";
}
