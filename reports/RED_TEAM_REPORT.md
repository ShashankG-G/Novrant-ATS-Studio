# Red-team report (devil's-advocate pass)

Method: read every auth/paywall/upload path as an attacker, then confirmed each suspicion with live attacks against a running server. Regression tests: `tests/11-redteam.test.js`. Full suite: 214 passing.

| # | Flaw found | Proof | Fix |
|---|---|---|---|
| 1 | A malformed cookie (`Cookie: sid=%`) crashed request handling with HTTP 500 on every route | live | safe cookie decoding |
| 2 | Account-lock DoS: 5 wrong guesses locked the real owner for 15 min, repeatable forever | live | lock after 8 failures for 10 min; email-code reset always lifts it |
| 3 | Lock message differed from the normal failure, revealing which accounts exist | live | one identical message for unknown / wrong / locked |
| 4 | Failed-login counter was a read-modify-write: 30 parallel guesses counted as 1 | live | atomic `failed_logins = failed_logins + 1` |
| 5 | `+tag` aliases normalised to the admin / unlimited address, so a distinct mailbox such as `boss+x@domain` could inherit admin rights | code | allow-lists compare the exact verified address |
| 6 | Stripe webhook treated ANY database error as a duplicate and answered 200, so a paid customer could be dropped without Stripe retrying | code + test | only a unique-violation counts as duplicate; anything else returns 500 so Stripe retries |
| 7 | Unlimited progress (SSE) streams per user | live (40 open) | max 3 per user, 300 total |
| 8 | Failed runs are refunded, so crafted inputs could burn AI spend without limit | code | cap on raw attempts per 24h (6 free, 3x daily cap paid) |
| 9 | Unlimited users only got access on their second request | test | granted at sign-in |
| 10 | Unbounded sessions per account | code | newest 10 kept |
| 11 | Client IP taken from the last X-Forwarded-For entry only | code | `TRUSTED_PROXY_HOPS` (default 1) |
| 12 | Missing hardening | code | CORP header; process-level handlers log without leaking; `PG_SSL_STRICT=1` option for verified DB TLS |

Upgrades: pdfjs-dist 4.10 to 6.5, docx 9.16.2, nodemailer 10.6.3. Production audit: 0 vulnerabilities.

Not covered: real Gmail / Google / Stripe traffic, a real phone browser, and prompt-injection against the live Claude API.
