# Villa calendar

A small booking calendar for villas that don't need a whole website. Made with HTML, CSS and JavaScript, and runs on Cloudflare's free plan.

- **Guests** open the villa's address, tap a day, see at once whether it's free, and book on WhatsApp.
- **Owners** open the same address with `/admin` at the end and log in. The guest page never mentions it.
- **You** run every villa from one place.

| | Before you have a domain | With your own domain |
|---|---|---|
| Guests | `yoursite.workers.dev/bahari` | `bahari.yourdomain.com` |
| Villa owner | `yoursite.workers.dev/bahari/admin` | `bahari.yourdomain.com/admin` |
| You | `yoursite.workers.dev/admin` | `yourdomain.com/admin` |

A villa can also use its own domain, such as `baharivillas.com` and `baharivillas.com/admin`.

## How booking works

1. The guest picks dates and a room, then taps **Book on WhatsApp**. The dates turn yellow for everyone for 24 hours.
2. WhatsApp opens with the message already written: name, room, dates, total, deposit and a reference.
3. When the deposit arrives, the owner taps **Deposit received** and the dates stay booked.
4. If nothing arrives in 24 hours, the dates open again by themselves.

No payment is taken on the page. If the guest never sends the WhatsApp message, the owner still sees the request, but not the guest's number.

## Put it online (free, no domain needed)

1. Make a free account at [cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Go to **Workers & Pages**, choose **Create application**, then **GitHub**, and pick this repository.
3. Keep the name `villa-calendar`. Leave the build command empty and the deploy command as `npx wrangler deploy`. Check that the production branch is the one with this code.
4. Choose **Save and Deploy**. Cloudflare shows your address, ending in `workers.dev`.
5. Open the new Worker's **Settings > Variables and Secrets**. Add a **Secret** named `MAIN_PASSWORD` with a long password of your own (at least 10 characters).
6. Open your address with `/admin` at the end, log in and add a villa. Then log in at the villa's own `/admin` to add its rooms.

Every change pushed to that branch goes online by itself. Bookings are kept.

## Add your own domain

1. In Cloudflare, add your domain (**Domains > Onboard a domain**, free plan). Cloudflare gives you two nameservers. Enter them where you bought the domain, then wait until Cloudflare says it's active.
2. Under the domain's **DNS**, add these two records. Both must be **Proxied** (orange cloud):

   | Type | Name | Content |
   |---|---|---|
   | AAAA | `@` | `100::` |
   | AAAA | `*` | `100::` |

3. In the Worker's **Settings > Domains & Routes**, add two routes: `yourdomain.com/*` and `*.yourdomain.com/*`.
4. In **Settings > Variables and Secrets**, add a text variable `MAIN_DOMAIN` with the value `yourdomain.com`.

After that, every villa you add works at once at `name.yourdomain.com`, with a secure address included.

**A villa with its own domain:** add that domain to the same Cloudflare account, then choose **Domains & Routes > Add > Custom domain** in the Worker. Last, enter it for the villa on your `/admin` page.

## Good to know

- **Free limits:** Cloudflare's free plan allows 100,000 requests a day for all villas together. If you go over, the calendar stops until midnight UTC. The paid plan is $5 a month.
- **Backups:** choose **Backup** on your `/admin` page to download every villa, room and booking. Do it regularly. There is no button to load a backup again, so keep it as your record. Passwords aren't in it.
- **Time zone:** Tanzania is the default. For another, add a text variable `TIMEZONE`, such as `Africa/Nairobi`.
- **Limits for guests:** up to 30 nights, 18 months ahead, and 10 holds an hour per internet connection.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
cp .dev.vars.example .dev.vars
```

```bash
npm start
```

Then, in a second window, add a sample villa. It prints the addresses and passwords.

```bash
npm run demo
```

## Where things are

| Folder | What's in it |
|---|---|
| `public/` | The pages (HTML), their style (CSS) and browser scripts |
| `src/` | The booking rules, logins and shared store on Cloudflare |
| `test/` | Checks for all of it: `npm test` |
