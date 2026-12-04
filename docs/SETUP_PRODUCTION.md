# Production setup (login, one free analysis, $24.99)

The app refuses to start in production unless `APP_SECRET`, `PUBLIC_URL` and `DATABASE_URL` are set, so the free-trial record cannot silently reset on a redeploy.

## 1. Database (Kuberns Datastore)
Create a Postgres datastore in Kuberns and copy its connection string into `DATABASE_URL`. Tables are created automatically on first start.

## 2. Secrets
`APP_SECRET`: 40+ random characters (`node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`). It signs the email codes. Changing it invalidates pending codes only.

## 3. Google login
Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
Authorized JavaScript origins: your `PUBLIC_URL`. Put the Client ID in `GOOGLE_CLIENT_ID`. (No client secret is needed.)
Configure the OAuth consent screen (app name, support email) and publish it, otherwise only test users can sign in.

## 4. Email codes
Any SMTP account: set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Use a domain you control with SPF/DKIM set up, or codes may land in spam. Without SMTP, email sign-up is switched off and only Google works.

## 5. Stripe ($24.99)
1. Stripe dashboard → Developers → API keys → copy the **secret key** into `STRIPE_SECRET_KEY`.
2. Developers → Webhooks → Add endpoint: `PUBLIC_URL/api/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created`. Copy the **signing secret** into `STRIPE_WEBHOOK_SECRET`.
3. Test with Stripe test keys and card 4242 4242 4242 4242 first.
Access is granted only by the signed webhook, never by the browser redirect.

## 6. Claude key
Set `ANTHROPIC_API_KEY` on the server: users then never enter a key, and every analysis (including the free one) costs you API usage. `PAID_DAILY_CAP` limits paid users per day.

## What is enforced where
| Rule | Enforcement |
|---|---|
| Login required | Every API route except config, health and auth returns 401 without a valid session |
| One free analysis per person | Atomic database update on the user record; same account on any device; Gmail dots/+aliases map to one account; failed runs refund the trial |
| Email codes | 6 digits, HMAC-stored, 10-minute expiry, 5 attempts, single use, 60 s resend cooldown, 5 per hour |
| Passwords | scrypt (N=32768) with per-user salt; 10+ chars; 5 failures locks the account for 15 minutes |
| Sessions | random 256-bit token (only its hash is stored), HttpOnly + Secure + SameSite=Lax, `__Host-` prefix, 14-day expiry, killed on logout and password reset |
| Payment | Stripe Checkout hosted page; webhook signature + 5-minute replay window + idempotency; amount and currency checked; refund or dispute revokes access |
| Files | Per-user folders, owner-only download, path traversal blocked, deleted after 24 hours |
| Web hardening | CSP, HSTS, X-Frame-Options DENY, nosniff, origin check on every POST, per-IP and per-user rate limits, upload size and content-type checks |

## Known limits
- Rate limits are in memory per instance; run one instance, or add a shared limiter before scaling out.
- People can make several accounts with different real email addresses. Per-network sign-up limits slow this down but cannot stop it. This is a business trade-off, not a bug.
- The source is public on GitHub, so anyone can run the engine themselves. The paywall protects the hosted service only. Make the repo private if that matters.
- Payment is a one-time $24.99. A monthly subscription would need extra Stripe subscription handling.

## Domain and UPI
- `PUBLIC_URL=https://novrantatsstudio.com` (login cookies, origin checks, links in emails). The `www` twin is allowed automatically; list any extra domains in `ALLOWED_ORIGINS`.
- Google sign-in: add the domain to the OAuth client's authorized JavaScript origins.
- UPI (manual approval): `UPI_ID`, `UPI_AMOUNT_INR`, `UPI_PAYEE`, `UPI_NOTIFY_EMAIL` (defaults to `ADMIN_EMAILS`). Access lasts 365 days from approval.
- Emergencies and backups: see `PLAN_B.md`.

## SEO (novrantatsstudio.com)
- Public pages live at `/`, `/ats-resume-checker`, `/resume-templates`, `/resume-format-by-country`, `/guides/*`; the app is at `/app` (noindex). Regenerate pages with `node scripts/build-site.js` after editing copy.
- `/robots.txt` and `/sitemap.xml` are generated from `PUBLIC_URL`. `www` redirects to the apex.
- Optional env `GOOGLE_SITE_VERIFICATION` (the token only) adds the Search Console meta tag.
- After deploy: verify the domain in Google Search Console (DNS TXT at GoDaddy is best), submit `https://novrantatsstudio.com/sitemap.xml`, request indexing for `/`, then repeat in Bing Webmaster Tools.
