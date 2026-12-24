<?php $keep = fn(string $form, string $k) => h(is_string($old[$form][$k] ?? null) ? $old[$form][$k] : '') ?>
<main class="narrow wide">
<header class="bar">
<h1>Villas</h1>
<form method="post" action="/admin/logout"><input type="hidden" name="token" value="<?= h($token) ?>"><button class="plain">Log out</button></form>
</header>
<?php require __DIR__ . '/say.php' ?>
<?php if (!$villas): ?><p>No villas yet. Add the first one below.</p><?php endif ?>
<?php foreach ($villas as $v): ?>
<details class="fold">
<summary><b><?= h($v['name']) ?></b><span><?= h($address($v)) ?></span></summary>
<form method="post" action="/admin/address" class="stack">
<input type="hidden" name="token" value="<?= h($token) ?>"><input type="hidden" name="id" value="<?= h($v['id']) ?>">
<label>Short address<span class="suffix"><input name="slug" value="<?= h($v['slug']) ?>" autocapitalize="none" required><span>.<?= h($mainDomain) ?></span></span></label>
<label>Its own domain, if it has one<input name="domain" value="<?= h($v['domain']) ?>" autocapitalize="none" placeholder="baharivillas.com"></label>
<button>Save address</button>
</form>
<form method="post" action="/admin/password" class="stack">
<input type="hidden" name="token" value="<?= h($token) ?>"><input type="hidden" name="id" value="<?= h($v['id']) ?>">
<label>New password for the owner<input name="new" minlength="8" autocomplete="off" autocapitalize="none" required></label>
<button>Set password</button>
</form>
</details>
<?php endforeach ?>
<h2>Add a villa</h2>
<form method="post" action="/admin/villa" class="stack">
<input type="hidden" name="token" value="<?= h($token) ?>">
<label>Villa name<input name="name" value="<?= $keep('villa', 'name') ?>" maxlength="60" required></label>
<label>Short address<span class="suffix"><input name="slug" value="<?= $keep('villa', 'slug') ?>" autocapitalize="none" placeholder="bahari" required><span>.<?= h($mainDomain) ?></span></span></label>
<label>Its own domain, if it has one<input name="domain" value="<?= $keep('villa', 'domain') ?>" autocapitalize="none" placeholder="baharivillas.com"></label>
<label>Owner's WhatsApp number, with country code<input name="phone" type="tel" value="<?= $keep('villa', 'phone') ?>" placeholder="255712345678" required></label>
<label>First password for the owner<input name="password" minlength="8" autocomplete="off" autocapitalize="none" required></label>
<button class="go">Add villa</button>
</form>
</main>
