<main class="narrow">
<h1><?= h($name) ?></h1>
<?php require __DIR__ . '/say.php' ?>
<form method="post" action="/admin/login" class="stack">
<input type="hidden" name="token" value="<?= h($token) ?>">
<label>Password<input type="password" name="password" autocomplete="current-password" required autofocus></label>
<button class="go">Log in</button>
</form>
</main>
