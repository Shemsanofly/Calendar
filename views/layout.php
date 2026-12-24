<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title><?= h($title) ?></title>
<?php if ($view === 'guest'): ?>
<meta name="description" content="See which nights are free at <?= h($title) ?> and book on WhatsApp.">
<meta property="og:title" content="<?= h($title) ?>: free dates and prices">
<meta property="og:description" content="See which nights are free and book on WhatsApp.">
<?php else: ?>
<meta name="robots" content="noindex">
<?php endif ?>
<meta name="theme-color" content="#eef6f5" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0a242a" media="(prefers-color-scheme: dark)">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23087f8c'/%3E%3Cpath d='M6 19q5-6 10 0t10 0' fill='none' stroke='%23fff' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="stylesheet" href="<?= h($asset('style.css')) ?>">
</head>
<body class="<?= h($view) ?>-page">
<?= $content ?>
</body>
</html>
