# Security test report

Automated attacker-style tests: `tests/10-security.test.js` (27 tests) plus auth tests in `07-auth.test.js`. Run with `npm test`.

| Area | Attacks tried | Result |
|---|---|---|
| Injection | SQL injection strings in every auth field; mass assignment (paid/admin/verified flags); prototype pollution; CRLF header injection in email, name, company | Blocked. No DB errors or stack traces, no data changed |
| Account takeover | Forged, tampered, truncated and other-user session cookies; session fixation; credential stuffing with spoofed X-Forwarded-For; password guessing from many networks; reset-code reuse across accounts; account-existence probing (body and timing) | Blocked. Account locks, attacker throttled, identical responses |
| CSRF / CORS | Cross-site origins, form-encoded posts, GET logout, preflights | Refused. No cross-origin access ever granted |
| Authorisation | Reading or re-rendering another user's files, path traversal in run ids, admin endpoints as user/anon, paywall bypass via body/header/cookie/query/array/unicode tricks, forged Stripe events | Blocked |
| Hostile files | 300 MB zip bomb (300 KB on the wire), 20,000-entry zips, truncated/junk DOCX, PDF and EXE, PDF with JavaScript, pixel-bomb and polyglot photos, EXIF/GPS and PNG text chunks | Refused cleanly, fast, bounded memory. Photo metadata stripped |
| Parser / regex bombs | 10 adversarial resume and job-description payloads | All finish in seconds |
| Network | Oversized and deeply nested bodies, request smuggling probe, slowloris settings | 413/4xx, timeouts set (15 s headers, 120 s request) |
| Exposure | 28 path tricks for .env, .git, source, tests, dependencies (encoded, double-encoded, backslash, null byte); malformed URLs; stack traces; secrets in responses; security headers on every response type | Nothing reachable or leaked |
| XSS | Hostile name, company, role and job description rendered in the app and in the CEO dashboard, in a real browser | Shown as text; nothing executed |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |

## Fixed because of these tests
1. Zip bomb: a tiny DOCX could make the server use 600+ MB. Now capped (20 MB per part, 60 MB total, 3,000 parts) while inflating.
2. Slow-client attacks: header timeout lowered from 60 s to 15 s.
3. Logout accepted form posts: now JSON only.
4. Bad uploads returned a server error (500): now a clear 400 and no free trial used.
5. A `null` or array JSON body caused a 500: now 400.
6. Oversized bodies reset the connection: now a proper 413.
7. Container ran as root: now runs as the unprivileged `node` user.
8. Defence in depth: numbers shown from the parser are coerced before display.

## Not covered by automated tests
Gmail, Google and Stripe against the real services; the hosting provider's own network and TLS; DDoS at network level (needs the host or a CDN); a professional third-party penetration test before large-scale launch.
