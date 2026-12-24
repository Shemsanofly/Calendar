<?php
// Runs every test: php tests/run.php
declare(strict_types=1);
require __DIR__ . '/../src/load.php';

$GLOBALS['pass'] = 0;
$GLOBALS['fail'] = 0;

function test(string $name, callable $fn): void
{
    try {
        $fn();
        $GLOBALS['pass']++;
        echo "  ok    $name\n";
    } catch (Throwable $e) {
        $GLOBALS['fail']++;
        echo "  FAIL  $name\n        {$e->getMessage()} (" . basename($e->getFile()) . ":{$e->getLine()})\n";
    }
}

function same(mixed $want, mixed $got, string $what = 'value'): void
{
    if ($want !== $got) {
        throw new Exception("$what: wanted " . json_encode($want) . ', got ' . json_encode($got));
    }
}

function refused(string $reason, callable $fn): void
{
    try {
        $fn();
    } catch (Refused $e) {
        same($reason, $e->reason, 'reason');
        return;
    }
    throw new Exception("wanted a refusal ($reason), but it was allowed");
}

foreach (['rules', 'http'] as $suite) {
    echo "$suite\n";
    require __DIR__ . "/$suite.php";
}
echo "\n{$GLOBALS['pass']} passed, {$GLOBALS['fail']} failed\n";
exit($GLOBALS['fail'] ? 1 : 0);
