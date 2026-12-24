<?php if ($say): ?>
<p class="say<?= $say['bad'] ? ' bad' : '' ?>" role="<?= $say['bad'] ? 'alert' : 'status' ?>"><?= h($say['text']) ?></p>
<?php endif ?>
