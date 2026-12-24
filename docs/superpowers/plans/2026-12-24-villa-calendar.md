# Villa Calendar Implementation Plan

**Goal:** a shared booking calendar: guest page per villa, owner page at `/admin`.

**Architecture:** one PHP front controller resolves the Host header to a villa.
Booking rules live in one class over SQLite; writes run in `BEGIN IMMEDIATE`
transactions. Guest page is JS over a JSON state; owner pages are plain forms.

**Tech Stack:** PHP 8.1+, PDO SQLite, vanilla JS/CSS. No packages.

**Spec:** `docs/superpowers/specs/2026-12-24-villa-calendar-design.md`

## Review Focus
- Two guests submit the same dates at once: exactly one wins, the other is told.
- Owner confirms a hold that expired and was re-taken: refused.
- Owner of villa A reuses their session or a booking id on villa B: refused.
- Price changes while a guest has the page open: guest is told, not overcharged.
- A WhatsApp number typed as `0712…`: rejected with how to write it.

## Tasks
- [x] **1. Booking rules.** `src/Db.php` (`Db::open(string $path): PDO`),
  `src/Bookings.php` (`rooms, busy, hold, block, confirm, release, upcoming, expired`),
  `src/helpers.php`. Test: `tests/rules.php`.
- [x] **2. Villas and login.** `src/Villas.php` (`byHost, create, updateSettings,
  updateAddress, setPassword, saveRoom, removeRoom`), `src/Throttle.php`.
  Test: `tests/rules.php`.
- [x] **3. Web.** `public/index.php`, `src/Web.php`, `views/*`. Test: `tests/http.php`
  against PHP's built-in server, including the simultaneous-booking race.
- [x] **4. Pages.** `public/assets/{style.css,calendar.js,guest.js,admin.js}`.
  Checked in a real browser at phone and desktop size.
- [x] **5. Deploy.** `.htaccess` files checked under Apache, `bin/demo.php`, `README.md`.

Run all tests: `php tests/run.php`
