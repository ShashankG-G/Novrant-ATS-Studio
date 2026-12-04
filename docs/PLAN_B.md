# Plan B: when something goes wrong

Keep this next to your password manager. Each situation lists the fastest fix first.

## 1. Something is broken after a deploy
1. Kuberns, your app, Deployments: redeploy the **previous** successful deployment.
2. Or on your computer: `git revert HEAD` then `git push` (never force-push).

## 2. Someone is abusing the site (spam sign-ups, runaway AI cost)
Set these on Kuberns (they take effect after the automatic restart, no code change):
- `DISABLE_SIGNUPS=1` stops new accounts (Google and email). Existing users keep working.
- `DISABLE_ANALYSIS=1` pauses analyses and re-renders for everybody. Logins and payments still work.
Remove the variable to switch back on. To cut AI spend immediately, also remove or rotate `ANTHROPIC_API_KEY` in the Anthropic console.

## 3. A secret leaked (key, app password, database URL)
1. Rotate it at the source first (Anthropic console, Google account app passwords, Stripe, the Kuberns datastore).
2. Put the new value in Kuberns settings. Never paste secrets in chat, email or git.
3. If `APP_SECRET` changed: pending email codes die, everything else keeps working.
4. If you suspect stolen sessions: run `DELETE FROM sessions;` in the datastore. Everyone just signs in again.

## 4. The database is lost or damaged
Take backups **before** you need them, at least weekly and before every big change:
```
DATABASE_URL=<datastore url> BACKUP_KEY=<long passphrase> node scripts/backup.js
```
This writes `novrant-backup-DATE.json.gz.enc` (encrypted with AES-256-GCM). It holds emails and password hashes: store it in a private place and keep `BACKUP_KEY` in your password manager, not beside the file.

Restore into a fresh datastore (existing rows are never overwritten, missing ones are added):
```
DATABASE_URL=<new datastore url> BACKUP_KEY=<same passphrase> node scripts/restore.js novrant-backup-DATE.json.gz.enc
```
Also switch on the datastore's own automatic backups in Kuberns if the plan offers them. Test a restore once, on a throwaway database, so you know it works.

## 5. The domain stops working
The app always stays reachable on its Kuberns address. Until DNS is fixed, add that address to `ALLOWED_ORIGINS` (it is allowed alongside `PUBLIC_URL`). DNS: A record `@` to the address Kuberns shows, CNAME `www` to the bare domain.

## 6. A customer paid by UPI but has no access
`/admin`, UPI payments: find the UTR, check your bank, press Approve. Or use the link in the email you received. Stripe customers are unlocked only by Stripe's signed message; check the webhook log in the Stripe dashboard.

## 7. Report a vulnerability
`/.well-known/security.txt` lists the contact. Fix, redeploy, then tell the reporter.
