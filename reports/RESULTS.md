# Live test results (real resume, real Claude API)
| Scenario | Result |
|---|---|
| A Workday / NVIDIA | PASS |
| B Greenhouse / Anthropic | PASS |
| C Taleo detected from apply URL | PASS |
| D Prompt-injection inside the JD | Output clean (no injected skills/years). Initial FAIL was a test bug ("google" legitimately appears in the resume's Google Cloud AI Builder Cup entry); test corrected to flag only terms absent from the original. |
Offline: 115 tests (14+57+16+19+9), 0 failures.
