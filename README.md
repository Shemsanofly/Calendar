# Villa calendar

A small booking calendar for villas that don't need a whole website. Made with HTML, CSS and JavaScript. It runs on Vercel, with its bookings in a Turso database.

- **Guests** open the villa's address, tap a day, see at once whether it's free, and book on WhatsApp.
- **Owners** open the same address with `/admin` at the end and log in. The guest page never mentions it.
- **You** run every villa from one place.

| | Before you have a domain | With your own domain |
|---|---|---|
| Guests | `yoursite.vercel.app/bahari` | `bahari.yourdomain.com` |
| Villa owner | `yoursite.vercel.app/bahari/admin` | `bahari.yourdomain.com/admin` |
| You | `yoursite.vercel.app/admin` | `yourdomain.com/admin` |

A villa can also use its own domain, such as `baharivillas.com` and `baharivillas.com/admin`.

## How booking works

1. The guest picks dates and a room, then taps **Book on WhatsApp**. The dates turn yellow for everyone for 24 hours.
2. WhatsApp opens with the message already written: name, room, dates, total, deposit and a reference.
3. When the deposit arrives, the owner taps **Deposit received** and the dates stay booked.
4. If nothing arrives in 24 hours, the dates open again by themselves.

No payment is taken on the page. If the guest never sends the WhatsApp message, the owner still sees the request, but not the guest's number.

## Put it online (no domain needed)

1. Make an account at [vercel.com](https://vercel.com/signup) with your GitHub login.
2. Choose **Add New > Project** and import this repository. Leave the build settings as they are.
3. Under **Environment Variables**, add `MAIN_PASSWORD` with a long password of your own (at least 10 characters). Choose **Deploy**. The site now says "Almost ready", because it has no database yet.
4. In the project, open **Storage**, choose **Turso** and create a database. For its location pick **Ireland** (`aws-eu-west-1`), next to where the site runs. Connect it to this project for **Production**. That adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` by itself.
5. Open **Deployments**, then the menu on the newest one, and choose **Redeploy**. Settings only take effect after a redeploy.
6. Open your address with `/admin` at the end, log in and add a villa. Then log in at the villa's own `/admin` to add its rooms.

Every change pushed to the production branch goes online by itself. Check under **Settings > Environments > Production** that it's the branch with this code. Bookings are kept.

## Add your own domain

1. In the project's **Settings > Domains**, add `yourdomain.com`. If Vercel offers to redirect it to `www`, choose not to.
2. Add `*.yourdomain.com` too. That covers every villa's address.
3. Vercel shows two nameservers. Enter them where you bought the domain, then wait until Vercel shows both as valid. If the domain already has email, copy its records to Vercel first.
4. In **Settings > Environment Variables**, add `MAIN_DOMAIN` with the value `yourdomain.com`, then redeploy.

After that, every villa you add works at once at `name.yourdomain.com`, with a secure address included.

**A villa with its own domain:** add that domain under **Settings > Domains** and enter the DNS records Vercel shows where the domain was bought. Then enter it for the villa on your `/admin` page.

## Good to know

- **Cost:** Vercel's free plan is only for [personal or non-commercial use](https://vercel.com/legal/terms). For a business you need Pro, from $20 a month. Turso's free plan is enough to start with.
- **Previews:** if you connect the database for **Preview** as well, test versions of the site change your real bookings.
- **Welcome page:** your main address explains Villa Nights with a sample calendar to try. To show an **Ask on WhatsApp** button there, add an environment variable `CONTACT_PHONE` with your number, such as `255712345678`, then redeploy.
- **Backups:** choose **Backup** on your `/admin` page to download every villa, room and booking. Do it regularly. There is no button to load a backup again, so keep it as your record. Passwords aren't in it.
- **Time zone:** Tanzania is the default. For another, add an environment variable `TIMEZONE`, such as `Africa/Nairobi`, then redeploy.
- **Limits for guests:** up to 30 nights, 18 months ahead, and 10 holds an hour per internet connection.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm start
```

Then, in a second window, add a sample villa. It prints the addresses and passwords.

```bash
npm run demo
```

This uses its own bookings, in the file `local.db`. Delete that file to start again.

## Where things are

| Folder | What's in it |
|---|---|
| `views/` | The pages (HTML) |
| `public/` | Their style (CSS), browser scripts and font |
| `src/` | The booking rules, logins and database |
| `api/` | Where Vercel starts. `vercel.json` has its settings |
| `test/` | Checks for all of it: `npm test` |
