# Villa calendar

A small booking calendar for villas that don't need a whole website.

- **Guests** open the villa's address, tap a day, see at once whether it's free, and book on WhatsApp.
- **Owners** open the same address with `/admin` at the end and log in. The guest page never mentions it.
- **You** run every villa from one place, at `yourdomain.com/admin`.

| Address | Who | What |
|---|---|---|
| `bahari.yourdomain.com` | Guests | Free dates, prices, booking |
| `bahari.yourdomain.com/admin` | Villa owner | Deposits, blocking dates, rooms, prices, password |
| `yourdomain.com/admin` | You | Add villas, change addresses, reset passwords |

A villa can also use its own domain, such as `baharivillas.com` and `baharivillas.com/admin`.

## How booking works

1. The guest picks dates and a room, then taps **Book on WhatsApp**. The dates turn yellow for everyone for 24 hours.
2. WhatsApp opens with the message already written: name, room, dates, total, deposit and a reference.
3. When the deposit arrives, the owner taps **Deposit received** and the dates stay booked.
4. If nothing arrives in 24 hours, the dates open again by themselves.

No payment is taken on the page. If the guest never sends the WhatsApp message, the owner still sees the request, but not the guest's number.

## Try it on your computer

You need PHP 8.1 or newer with SQLite.

```bash
php bin/demo.php
```

```bash
php -S localhost:8000 -t public public/index.php
```

Open <http://bahari.localhost:8000>. The first command prints the addresses and sample passwords. (Safari may not open `.localhost` addresses. Use Chrome or Firefox.)

## Put it online (cPanel or similar)

1. Upload this folder **outside** `public_html`, for example to `/home/you/calendar`.
2. Copy `config.sample.php` to `config.php`. Fill in your domain and a long password.
3. Point your main domain at `calendar/public`. If your host can't change that folder, put the files in `public_html` instead. The included `.htaccess` files keep the private folders closed.
4. For each villa, create its subdomain (`bahari.yourdomain.com`) or add its domain, pointing at the **same** `calendar/public` folder.
5. Turn on SSL and "Force HTTPS" for every address, because owners type passwords there.
6. Open `yourdomain.com/admin`, log in and add the villa. Then log in at the villa's own `/admin` to add its rooms.

Check that `yourdomain.com/data/villas.sqlite` shows "Page not found" or "Forbidden". If it downloads a file, stop and move the folder out of `public_html`.

If a page says "Something went wrong", first check that the web server can write to `data/`.

**Backups:** everything is in `data/villas.sqlite`. Copy that file regularly.

**Cloudflare or another proxy:** guests are limited to 10 holds an hour per connection. Behind a proxy, make sure your host restores visitors' real IP addresses, or everyone shares one limit.

## Tests

```bash
php tests/run.php
```
