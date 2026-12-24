<?php
declare(strict_types=1);

/** Something the person asked for can't be done. The message is written for them. */
final class Refused extends RuntimeException
{
    /** @param string $reason invalid | taken | changed | gone */
    public function __construct(public readonly string $reason, string $message)
    {
        parent::__construct($message);
    }
}

function h(string|int|null $s): string
{
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

const CURRENCIES = ['$' => 'US dollar ($)', 'TSh' => 'Tanzanian shilling (TSh)', 'KSh' => 'Kenyan shilling (KSh)', '€' => 'Euro (€)', '£' => 'British pound (£)'];

function money(string $currency, int $amount): string
{
    return $currency . (strlen($currency) > 1 && ctype_alpha($currency) ? ' ' : '') . number_format($amount);
}

function niceDate(string $date, string $format = 'j M Y'): string
{
    return (new DateTimeImmutable($date))->format($format);
}

function nights(string $in, string $out): int
{
    return (int)(new DateTimeImmutable($in))->diff(new DateTimeImmutable($out))->format('%r%a');
}

function countNights(int $n): string
{
    return $n . ($n === 1 ? ' night' : ' nights');
}

/** One line of plain text: no control characters, single spaces, limited length. */
function cleanLine(mixed $s, int $max): string
{
    $s = is_string($s) ? mb_scrub($s, 'UTF-8') : '';
    return mb_substr(trim((string)preg_replace('/[\p{C}\s]+/u', ' ', $s)), 0, $max);
}

function whatsappLink(array $villa, array $b): string
{
    $money = fn(int $n) => money($villa['currency'], $n);
    $text = "Hi, I'm {$b['guest']}. I'd like to book {$b['room']} at {$villa['name']}, "
        . niceDate($b['check_in']) . ' to ' . niceDate($b['check_out'])
        . ' (' . countNights(nights($b['check_in'], $b['check_out'])) . "), total {$money($b['total'])}."
        . ($b['deposit'] > 0 ? " I'll send the {$money($b['deposit'])} deposit." : '')
        . " Ref {$b['ref']}.";
    return 'https://wa.me/' . $villa['phone'] . '?text=' . rawurlencode($text);
}
