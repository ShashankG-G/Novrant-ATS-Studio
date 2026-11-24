# Novrant ATS Studio — product summary (paste into Novrant chat / website)

**What it is.** A desktop app (Windows/macOS/Linux) and a local web mode. You upload a resume, name the company, role and paste the job description. It then: (1) shows how 15 ATS reading models parse your file, (2) detects the company's likely ATS, (3) finds what's missing against the JD, (4) rebuilds the resume for that ATS, (5) re-tests the rebuilt file and shows the evidence.

**Wizard:** Upload → Company & role → Job description → Analyse → Results (Overview · What's missing · Rewrite · ATS bot scan · Interview · Files & report).

## The four prompt features (built in, via Claude)
1. **Senior recruiter (10 yrs):** match score /100 + top 5 missing keywords, each labelled honestly (real gap vs. evidence you already have).
2. **Experience rewrite, Google XYZ:** "Accomplished [X] as measured by [Y] by doing [Z]", keywords included only where truthful. Numbers you never supplied are blocked by an integrity guard; instead the app asks you for the real figure.
3. **ATS filter scan of the NEW resume:** 14-point checklist + per-ATS section recovery matrix (contact, summary, skills, experience, projects, education).
4. **Hiring manager:** the 3 hardest technical questions for this role, with a perfect answer grounded in your background — and what to say about gaps you really have.

## Resume red flags detected (deterministic, no API needed)
Overlapping jobs, timeline gaps, "present" on a finished degree, three-identity headline, non-technical current role, duty-style bullets with no metrics, project dilution, unclear work rights, missing LinkedIn. Overlaps are **flagged, never auto-merged** — only you know the truth.

## How it was tested
- 115 offline tests across 5 suites: unit, 20+ generated fixture files (tables, text boxes, columns, header contacts, hidden text, icons, image-only PDF, bad dates), **independent third-party oracles** (pdftotext, pdfminer, pypdf, python-docx, LibreOffice), adversarial, and metamorphic tests.
- Live suite with the Claude API: 4 scenarios (Workday/NVIDIA, Greenhouse/Anthropic, Taleo by URL, prompt-injection inside a JD).
- Real resume: original read-quality ~81 on Workday → 100 after rebuild; all 15 ATS models ≥ 96 on the output.
- UI driven end-to-end in headless Chrome; screenshots in reports/ui/.

## Honest limits
- ATS profiles are **behavioural models** from public vendor docs and studies, not vendor source code. "Reverse-engineered" = modelled and tested, not decompiled.
- The company→ATS table is a seed (~32 firms) with confidence labels; a pasted apply link is the reliable detector. It is not a verified 10,000-firm database.
- No tool can guarantee a real ATS outcome. The match score only rises with real evidence: genuine gaps need real projects, not wording.
- No hidden text, keyword stuffing or invented experience — by design (legal edge ≠ deceptive).

## Run it
`npm install` → `npm start` (desktop) · `npm run web` (browser, 127.0.0.1:4173) · `npm test` · `npm run dist` (installers). API key is stored encrypted by the OS in the desktop app, in memory only in web mode.
