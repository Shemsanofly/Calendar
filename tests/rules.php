<?php
declare(strict_types=1);

// 24 Dec 2026, 12:00 in Zanzibar.
const NOON = 1798102800;
const HOUR = 3600;

/** A fresh villa with two rooms. Returns [db, villas, villa, garden room id, sea view id]. */
function fresh(): array
{
    date_default_timezone_set('Africa/Dar_es_Salaam');
    $db = Db::open(':memory:');
    $villas = new Villas($db, 'example.test');
    $id = $villas->create(['name' => 'Bahari Villas', 'slug' => 'bahari', 'phone' => '+255 712 345 678', 'password' => 'karibu-sana']);
    $villas->saveRoom($id, null, 'Garden room', 60);
    $villas->saveRoom($id, null, 'Sea view', 120);
    $rooms = $villas->rooms($id);
    return [$db, $villas, $villas->find($id), $rooms[0]['id'], $rooms[1]['id']];
}
function book(PDO $db, array $villa, int $now = NOON): Bookings
{
    return new Bookings($db, $villa, $now);
}

test('a request is priced and held for 24 hours', function () {
    [$db, , $v, , $sea] = fresh();
    $b = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', ' Asha ');
    same('2026-12-24', book($db, $v)->today(), 'today');
    same(360, $b['total'], 'total');
    same(108, $b['deposit'], 'deposit');
    same('Asha', $b['guest'], 'guest');
    same(NOON + 24 * HOUR, $b['expires_at'], 'expires');
    same([['room' => $sea, 'in' => '2026-12-28', 'out' => '2026-12-31', 'status' => 'held']], book($db, $v)->busy());
});
test('overlapping dates are refused, back-to-back stays are fine', function () {
    [$db, , $v, $garden, $sea] = fresh();
    $k = book($db, $v);
    $k->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    foreach ([['2026-12-28', '2026-12-31'], ['2026-12-27', '2026-12-29'], ['2026-12-30', '2027-01-02'], ['2026-12-29', '2026-12-30'], ['2026-12-26', '2027-01-04']] as [$in, $out]) {
        refused('taken', fn() => $k->hold($sea, $in, $out, 'Juma'));
    }
    $k->hold($sea, '2026-12-31', '2027-01-02', 'Juma');
    $k->hold($sea, '2026-12-26', '2026-12-28', 'Neema');
    $k->hold($garden, '2026-12-28', '2026-12-31', 'Omar');
});
test('an unpaid hold opens again after 24 hours', function () {
    [$db, , $v, , $sea] = fresh();
    book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    refused('taken', fn() => book($db, $v, NOON + 24 * HOUR - 1)->hold($sea, '2026-12-28', '2026-12-29', 'Juma'));
    same([], book($db, $v, NOON + 24 * HOUR)->busy());
    book($db, $v, NOON + 24 * HOUR)->hold($sea, '2026-12-28', '2026-12-29', 'Juma');
});
test('deposit received makes it firm for good', function () {
    [$db, , $v, , $sea] = fresh();
    $b = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    book($db, $v)->confirm($b['id']);
    same('booked', book($db, $v, NOON + 48 * HOUR)->busy()[0]['status']);
});
test('a late deposit counts only if the dates are still free', function () {
    [$db, , $v, , $sea] = fresh();
    $late = NOON + 30 * HOUR;
    $a = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    same([], book($db, $v, $late)->upcoming());
    same('Asha', book($db, $v, $late)->expired()[0]['guest']);
    $j = book($db, $v, $late)->hold($sea, '2026-12-30', '2027-01-01', 'Juma');
    refused('taken', fn() => book($db, $v, $late)->confirm($a['id']));
    book($db, $v, $late)->release($j['id']);
    book($db, $v, $late)->confirm($a['id']);
    same('booked', book($db, $v, $late)->busy()[0]['status']);
});
test('released dates open again and cannot be confirmed afterwards', function () {
    [$db, , $v, , $sea] = fresh();
    $b = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    book($db, $v)->release($b['id']);
    same([], book($db, $v)->busy());
    refused('gone', fn() => book($db, $v)->confirm($b['id']));
});
test('blocked dates look booked to guests, with no names', function () {
    [$db, , $v, , $sea] = fresh();
    book($db, $v)->block($sea, '2026-12-28', '2026-12-29', 'Airbnb: Lucy');
    same([['room' => $sea, 'in' => '2026-12-28', 'out' => '2026-12-29', 'status' => 'booked']], book($db, $v)->busy());
    same('Airbnb: Lucy', book($db, $v)->upcoming()[0]['guest']);
});
test('bad dates, names and rooms are refused', function () {
    [$db, , $v, , $sea] = fresh();
    $k = book($db, $v);
    foreach ([['2026-12-23', '2026-12-25'], ['2026-12-28', '2026-12-28'], ['2026-12-29', '2026-12-28'], ['2027-02-30', '2027-03-03'], ['junk', ''], ['2026-12-28', '2027-02-01'], ['2029-01-01', '2029-01-02']] as [$in, $out]) {
        refused('invalid', fn() => $k->hold($sea, $in, $out, 'Asha'));
    }
    refused('invalid', fn() => $k->hold($sea, '2026-12-28', '2026-12-29', "  \n "));
    refused('invalid', fn() => $k->hold(999, '2026-12-28', '2026-12-29', 'Asha'));
});
test('a changed price is reported, not charged silently', function () {
    [$db, $villas, $v, , $sea] = fresh();
    $villas->saveRoom($v['id'], $sea, 'Sea view', 150);
    refused('changed', fn() => book($db, $v)->hold($sea, '2026-12-28', '2026-12-29', 'Asha', 120));
    same(150, book($db, $v)->hold($sea, '2026-12-28', '2026-12-29', 'Asha', 150)['total']);
});
test('one villa cannot touch another villa\'s bookings or rooms', function () {
    [$db, $villas, $v, , $sea] = fresh();
    $other = $villas->find($villas->create(['name' => 'Kusi', 'slug' => 'kusi', 'phone' => '255700000000', 'password' => 'another-one']));
    $b = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    refused('gone', fn() => book($db, $other)->confirm($b['id']));
    refused('gone', fn() => book($db, $other)->release($b['id']));
    refused('invalid', fn() => book($db, $other)->hold($sea, '2027-01-28', '2027-01-29', 'Juma'));
    refused('gone', fn() => $villas->saveRoom($other['id'], $sea, 'Mine now', 1));
    refused('gone', fn() => $villas->removeRoom($other['id'], $sea, '2026-12-24', NOON));
    same([], book($db, $other)->busy());
});
test('the web address picks the villa', function () {
    [, $villas, $v] = fresh();
    $villas->updateAddress($v['id'], 'bahari', 'https://www.BahariVillas.com/');
    foreach (['bahari.example.test', 'BAHARI.example.test:8000', 'baharivillas.com', 'www.baharivillas.com', 'baharivillas.com.'] as $host) {
        same($v['id'], $villas->byHost($host)['id'] ?? null, $host);
    }
    foreach (['example.test', 'kusi.example.test', 'x.bahari.example.test', 'evil.com', '', "bahari.example.test\n"] as $host) {
        same(null, $villas->byHost($host), $host);
    }
    same(true, $villas->isMain('www.example.test:80'));
    same(false, $villas->isMain('bahari.example.test'));
});
test('addresses must be usable and unique', function () {
    [, $villas, $v] = fresh();
    $new = ['name' => 'Kusi', 'phone' => '255700000000', 'password' => 'another-one'];
    foreach (['bahari', 'www', 'admin', 'has space', '-x', ''] as $slug) {
        refused('invalid', fn() => $villas->create($new + ['slug' => $slug]));
    }
    refused('invalid', fn() => $villas->create($new + ['slug' => 'kusi', 'domain' => 'example.test']));
    refused('invalid', fn() => $villas->create($new + ['slug' => 'kusi', 'domain' => 'bahari.example.test']));
});
test('phone numbers need a country code', function () {
    [, $villas, $v] = fresh();
    same('255712345678', $v['phone']);
    $s = ['name' => 'Bahari', 'place' => '', 'currency' => '$', 'deposit_pct' => '30'];
    foreach (['0712 345 678', '', '12', 'call me'] as $p) {
        refused('invalid', fn() => $villas->updateSettings($v['id'], $s + ['phone' => $p]));
    }
    $villas->updateSettings($v['id'], $s + ['phone' => '00255 713 000 111']);
    same('255713000111', $villas->find($v['id'])['phone']);
    refused('invalid', fn() => $villas->updateSettings($v['id'], ['deposit_pct' => '101', 'phone' => '255713000111'] + $s));
});
test('a room with coming guests, or the last room, cannot be removed', function () {
    [$db, $villas, $v, $garden, $sea] = fresh();
    book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha');
    refused('invalid', fn() => $villas->removeRoom($v['id'], $sea, '2026-12-24', NOON));
    $villas->removeRoom($v['id'], $garden, '2026-12-24', NOON);
    same(1, count($villas->rooms($v['id'])));
    refused('invalid', fn() => $villas->removeRoom($v['id'], $sea, '2027-06-01', NOON + 200 * 24 * HOUR));
});
test('too many tries are stopped, then allowed again later', function () {
    [$db] = fresh();
    $t = fn(int $now) => (new Throttle($db, $now))->allow('login:1', 3, 900);
    same([true, true, true, false], [$t(NOON), $t(NOON), $t(NOON), $t(NOON)]);
    same(true, $t(NOON + 901));
});
test('the WhatsApp message says everything the owner needs', function () {
    [$db, , $v, , $sea] = fresh();
    $b = book($db, $v)->hold($sea, '2026-12-28', '2026-12-31', 'Asha & co');
    $url = whatsappLink($v, $b);
    same(true, str_starts_with($url, 'https://wa.me/255712345678?text='));
    same("Hi, I'm Asha & co. I'd like to book Sea view at Bahari Villas, 28 Dec 2026 to 31 Dec 2026 (3 nights), total \$360. I'll send the \$108 deposit. Ref {$b['ref']}.", rawurldecode(explode('text=', $url)[1]));
});
