<main class="guest">
<header>
<h1><?= h($villa['name']) ?></h1>
<?php if ($villa['place'] !== ''): ?><p><?= h($villa['place']) ?></p><?php endif ?>
</header>
<?php if (!$state['rooms']): ?>
<p class="answer">Dates coming soon</p>
<p class="contact"><a href="https://wa.me/<?= h($villa['phone']) ?>">Ask us on WhatsApp</a></p>
<?php else: ?>
<div class="answer" id="answer" aria-live="polite"><p>Pick your dates</p></div>
<section class="calendar" aria-label="Free dates">
<div class="chips" id="rooms" role="group" aria-label="Show dates for"></div>
<?php require __DIR__ . '/calendar.php' ?>
<ul class="legend"><li><i class="held"></i>On hold for another guest</li><li><i class="booked"></i>Booked</li></ul>
</section>
<section class="panel" id="panel" aria-label="Your stay"></section>
<p class="contact"><a href="https://wa.me/<?= h($villa['phone']) ?>">Ask a question on WhatsApp</a></p>
<noscript><p>This calendar needs JavaScript. You can also ask us on WhatsApp.</p></noscript>
<script type="application/json" id="state"><?= $embed($state) ?></script>
<script src="<?= h($asset('calendar.js')) ?>"></script>
<script src="<?= h($asset('guest.js')) ?>"></script>
<?php endif ?>
</main>
