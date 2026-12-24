<?php
$cur = $villa['currency'];
$field = fn(string $k) => h(is_string($old['settings'][$k] ?? null) ? $old['settings'][$k] : $villa[$k]);
$hidden = fn(string|int $id = '') => '<input type="hidden" name="token" value="' . h($token) . '"><input type="hidden" name="id" value="' . h($id) . '">';
$held = array_filter($upcoming, fn($b) => $b['status'] === 'held');
$firm = array_filter($upcoming, fn($b) => $b['status'] !== 'held');
$when = fn(array $b) => niceDate($b['check_in'], 'D j M') . ' to ' . niceDate($b['check_out'], 'D j M Y') . ', ' . countNights(nights($b['check_in'], $b['check_out']));
$confirmLabel = fn(array $b) => $b['deposit'] > 0 ? 'Deposit received' : 'Confirm booking';
?>
<main class="owner">
<header class="bar">
<h1><?= h($villa['name']) ?></h1>
<a class="plain" href="/">Guest page</a>
<form method="post" action="/admin/logout"><?= $hidden() ?><button class="plain">Log out</button></form>
</header>
<?php require __DIR__ . '/say.php' ?>
<?php if (!$state['rooms']): ?>
<p class="say">Add your first room below. Guests see your calendar as soon as it has one.</p>
<?php else: ?>
<div class="columns">
<div>
<section>
<h2>Waiting for deposit</h2>
<?php if (!$held): ?><p>No requests waiting. New ones show up here.</p><?php endif ?>
<?php foreach ($held as $b): ?>
<article class="booking held">
<h3><?= h($b['guest']) ?></h3>
<p><?= h($b['room']) ?>, ref <?= h($b['ref']) ?><br><?= h($when($b)) ?></p>
<p><?php if ($b['deposit'] > 0): ?><b><?= h(money($cur, $b['deposit'])) ?> deposit</b> of <?= h(money($cur, $b['total'])) ?><?php else: ?><b><?= h(money($cur, $b['total'])) ?></b> total<?php endif ?><br>Opens again <?= h(date('D j M, H:i', $b['expires_at'])) ?></p>
<div class="actions">
<form method="post" action="/admin/confirm"><?= $hidden($b['id']) ?><button class="go"><?= $confirmLabel($b) ?></button></form>
<form method="post" action="/admin/release" data-ask="Release <?= h($when($b)) ?> (<?= h($b['guest']) ?>)? Other guests can then book these dates."><?= $hidden($b['id']) ?><button>Release dates</button></form>
</div>
</article>
<?php endforeach ?>
</section>
<section>
<h2>Booked and blocked</h2>
<?php if (!$firm): ?><p>Nothing booked yet.</p><?php endif ?>
<?php foreach ($firm as $b): ?>
<article class="booking">
<h3><?= h($b['guest']) ?></h3>
<p><?= h($b['room']) ?><?= $b['status'] === 'booked' ? ', ref ' . h($b['ref']) : ', blocked by you' ?><br><?= h($when($b)) ?></p>
<?php if ($b['status'] === 'booked'): ?><p><?= h(money($cur, $b['total'])) ?> total<?= $b['deposit'] > 0 ? ', ' . h(money($cur, $b['total'] - $b['deposit'])) . ' left to pay' : '' ?></p><?php endif ?>
<form method="post" action="/admin/release" data-ask="Release <?= h($when($b)) ?> (<?= h($b['guest']) ?>)? Other guests can then book these dates."><?= $hidden($b['id']) ?><button>Release dates</button></form>
</article>
<?php endforeach ?>
</section>
<?php if ($expired): ?>
<section>
<h2>Ran out this week</h2>
<p>No deposit came within <?= Bookings::HOLD_HOURS ?> hours, so these dates are open again. If the deposit arrives late, you can still book them while they're free.</p>
<?php foreach ($expired as $b): ?>
<article class="booking">
<h3><?= h($b['guest']) ?></h3>
<p><?= h($b['room']) ?>, ref <?= h($b['ref']) ?><br><?= h($when($b)) ?></p>
<div class="actions">
<form method="post" action="/admin/confirm"><?= $hidden($b['id']) ?><button><?= $confirmLabel($b) ?></button></form>
<form method="post" action="/admin/release"><?= $hidden($b['id']) ?><button>Remove from list</button></form>
</div>
</article>
<?php endforeach ?>
</section>
<?php endif ?>
</div>
<section class="calendar" id="block">
<h2>Block dates</h2>
<p>For bookings from elsewhere, repairs or family.</p>
<div class="chips" id="rooms" role="group" aria-label="Room"></div>
<?php require __DIR__ . '/calendar.php' ?>
<ul class="legend"><li><i class="held"></i>Waiting for deposit</li><li><i class="booked"></i>Booked or blocked</li></ul>
<p id="hint" aria-live="polite">Tap the first day, then the day it's free again.</p>
<form method="post" action="/admin/block" class="stack" id="block-form" hidden>
<?= $hidden() ?>
<input type="hidden" name="room"><input type="hidden" name="in"><input type="hidden" name="out">
<label>Note, only you see it<input name="note" maxlength="60" placeholder="Airbnb, Lucy"></label>
<button class="go"></button>
</form>
</section>
</div>
<?php endif ?>
<section class="settings">
<h2>Rooms and prices</h2>
<?php foreach ($state['rooms'] as $r): ?>
<div class="room-row">
<form method="post" action="/admin/room"><?= $hidden($r['id']) ?>
<label>Room<input name="name" value="<?= h($r['name']) ?>" maxlength="40" required></label>
<label>Night (<?= h($cur) ?>)<input name="price" value="<?= h($r['price']) ?>" inputmode="numeric" required></label>
<button>Save</button></form>
<?php if (count($state['rooms']) > 1): ?>
<form method="post" action="/admin/room-remove" data-ask="Remove <?= h($r['name']) ?>? Guests will no longer see it."><?= $hidden($r['id']) ?><button class="plain remove" aria-label="Remove <?= h($r['name']) ?>">Remove</button></form>
<?php endif ?>
</div>
<?php endforeach ?>
<div class="room-row">
<form method="post" action="/admin/room"><?= $hidden() ?>
<label>New room<input name="name" maxlength="40" placeholder="Garden room" required></label>
<label>Night (<?= h($cur) ?>)<input name="price" inputmode="numeric" placeholder="60" required></label>
<button>Add a room</button></form>
</div>
</section>
<section class="settings">
<details class="fold"<?= isset($old['settings']) ? ' open' : '' ?>>
<summary><b>Villa details and deposit</b></summary>
<form method="post" action="/admin/settings" class="stack"><?= $hidden() ?>
<label>Villa name<input name="name" value="<?= $field('name') ?>" maxlength="60" required></label>
<label>Where it is<input name="place" value="<?= $field('place') ?>" maxlength="80" placeholder="Paje, Zanzibar"></label>
<label>WhatsApp number, with country code<input name="phone" type="tel" value="<?= $field('phone') ?>" required></label>
<label>Currency<select name="currency"><?php foreach (CURRENCIES as $c => $label): ?><option value="<?= h($c) ?>"<?= h($c) === $field('currency') ? ' selected' : '' ?>><?= h($label) ?></option><?php endforeach ?></select></label>
<label>Deposit, % of the total<input name="deposit_pct" type="number" min="0" max="100" value="<?= $field('deposit_pct') ?>" required></label>
<button class="go">Save details</button>
</form>
</details>
<details class="fold">
<summary><b>Change password</b></summary>
<form method="post" action="/admin/password" class="stack"><?= $hidden() ?>
<label>Current password<input type="password" name="current" autocomplete="current-password" required></label>
<label>New password, at least 8 characters<input type="password" name="new" minlength="8" autocomplete="new-password" required></label>
<button class="go">Change password</button>
</form>
</details>
</section>
<script type="application/json" id="state"><?= $embed($state) ?></script>
<script src="<?= h($asset('calendar.js')) ?>"></script>
<script src="<?= h($asset('admin.js')) ?>"></script>
</main>
