# Villa availability calendar: design

**Why:** small villas need "Is it free on Dec 28?" answered without a DM, and
don't need (or want to pay for) a full website. One person runs the system and
offers it to many villa owners.

## Goals
- Guest page at the villa's address: calendar first, which rooms are free, price,
  deposit, then book on WhatsApp.
- Owner page at `/admin` on the same address, behind a password. The guest page
  never links to it or mentions it.
- Everyone sees the same calendar. Double bookings are impossible.

## Not in this version
Online payments, guest accounts, email/SMS, syncing with Airbnb or Booking.com.

## Approaches
1. **One shared system (chosen by the user).** One install, one database; the web
   address decides which villa is shown. Cheapest to host, fixed once for all.
   Trade-off: an outage affects every villa.
2. A separate copy per villa. Fully independent, but every setup and update repeats.

## Rules
- A guest request holds the dates for 24 hours, shown yellow. Unconfirmed holds
  open again by themselves. "Deposit received" makes the booking firm.
- The check-out day is free for the next guest to check in.
- Total = nights x room price. Deposit = 30% unless the owner changes it.
- Guest names never leave the owner page.
- Owner can confirm, release, block dates, and edit villa name, location line,
  rooms, prices, currency, deposit %, WhatsApp number and password.

## Builder's calls (not discussed with the user)
- PHP 8.1+ with SQLite and no dependencies: runs on ordinary cheap hosting.
- `/admin` on the *main* domain is for whoever runs the system: add a villa, change
  its address, reset an owner's password. Its password lives in `config.php`.
- Guests choose dates first; the page then lists every room for those dates.
- Requests are limited to 30 nights, 18 months ahead, and 10 an hour per
  connection, so one person can't fill a calendar. Login attempts are limited too.
- A late deposit can still be confirmed after a hold expires, if nobody else took
  the dates.
