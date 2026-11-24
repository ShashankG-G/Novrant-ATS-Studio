'use strict';
const test = require('node:test'); const assert = require('node:assert/strict');
const { findSkills, countSkill, SKILLS, termRegex } = require('../engine/util');
const { resolveATS, detectFromUrl, detectFromHtml } = require('../engine/detect');
const { parseResume, totalYears, toYM } = require('../engine/parse');
const { analyzeJD } = require('../engine/jd');
const { matchResume, recruiterSearches } = require('../engine/match');
const { checkText, stuffing } = require('../engine/integrity');
const { redFlags } = require('../engine/redflags');
const P = require('../engine/data/ats-profiles');
const sk = (n) => SKILLS.find((s) => s.canonical === n);
const names = (t) => findSkills(t).map((s) => s.canonical);

test('skill taxonomy: tricky tokens', () => {
  assert.ok(names('Built services in C++ and C#').includes('c++'));
  assert.ok(names('Built services in C++ and C#').includes('c#'));
  assert.ok(names('uses Node.js and Express.js').includes('node.js'));
  assert.ok(names('CI/CD pipelines').includes('ci/cd'));
  assert.ok(names('Amazon Web Services (AWS)').includes('aws'));
  assert.ok(names('ASP.NET and .NET Core').includes('c#'));
  assert.ok(!names('I like to go home and rest').includes('go'), 'lowercase go must not match the language');
  assert.ok(names('Backend in Go and Rust').includes('go'));
  assert.ok(!names('javascripty things').includes('javascript'), 'word boundary');
  assert.ok(!names('Pythonic').includes('python'));
  assert.ok(names('K8s, k8s and Kubernetes').includes('kubernetes'));
  assert.equal(countSkill('Python python PYTHON', sk('python')).count, 3);
  assert.ok(!names('cloud rest assured').includes('rest api'), 'plain lowercase "rest" is not REST');
  assert.ok(names('Designed REST APIs').includes('rest api'));
});
test('skill taxonomy: no regex catastrophic backtracking on 1MB input', () => {
  const big = 'a'.repeat(1_000_000) + ' python'; const t0 = Date.now(); findSkills(big);
  assert.ok(Date.now() - t0 < 8000, 'took ' + (Date.now() - t0) + 'ms');
});
test('ATS detection by URL for every supported vendor', () => {
  const cases = { workday: 'https://nvidia.wd5.myworkdayjobs.com/en-US/x/job/1', taleo: 'https://acme.taleo.net/careersection/2/jobdetail.ftl', successfactors: 'https://career5.successfactors.eu/career?company=x', icims: 'https://careers-acme.icims.com/jobs/1/job', greenhouse: 'https://boards.greenhouse.io/anthropic/jobs/123', lever: 'https://jobs.lever.co/spotify/abc', smartrecruiters: 'https://jobs.smartrecruiters.com/Acme/1', ashby: 'https://jobs.ashbyhq.com/openai/1', brassring: 'https://sjobs.brassring.com/TGnewUI', jobvite: 'https://jobs.jobvite.com/acme/job/1', workable: 'https://apply.workable.com/acme/j/1', oraclecloud: 'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX/job/1' };
  for (const [ats, url] of Object.entries(cases)) assert.equal(detectFromUrl(url).ats, ats, url);
  assert.equal(detectFromUrl('https://example.com/careers'), null);
});
test('ATS detection by HTML + fallbacks', () => {
  assert.equal(detectFromHtml('<script src="https://boards.greenhouse.io/embed/job_board/js"></script>', '').ats, 'greenhouse');
  assert.equal(resolveATS({ company: 'NVIDIA' }).ats, 'workday');
  assert.equal(resolveATS({ company: 'Totally Unknown Co' }).ats, 'inhouse');
  assert.equal(resolveATS({ company: 'NVIDIA', applyUrl: 'https://jobs.lever.co/x/1' }).ats, 'lever', 'URL beats seed table');
  assert.equal(resolveATS({ company: 'NVIDIA', forceAts: 'taleo' }).ats, 'taleo', 'user override wins');
  assert.equal(resolveATS({ company: 'Infosys' }).confidence, 'unverified', 'low-confidence seed is labelled');
  for (const p of Object.values(P)) assert.ok(Math.abs(Object.values(p.weights).reduce((a, b) => a + b, 0) - 1) < 0.011, p.id + ' weights sum to 1');
});
test('date parsing: all common formats', () => {
  const t = `Jane Roe\njane@x.com\nEXPERIENCE\nEngineer | Acme\nJan 2020 - Dec 2021\n- did a thing\nDev | Beta  03/2018 – 12/2019\n- other\nAnalyst, Gamma  2015 to 2017\n- more\nLead, Delta   September 2022 – Present\n- x`;
  const p = parseResume(t); assert.equal(p.experience.length, 4);
  assert.deepEqual(p.experience.map((e) => e.start.y), [2020, 2018, 2015, 2022]);
  assert.ok(p.experience[3].end.present);
  assert.equal(toYM('Sept 2020').m, 9);
});
test('wrapped bullets are joined, not split', () => {
  const t = `A B\na@b.co\nEXPERIENCE\nEngineer | Acme  Jan 2020 – Dec 2021\nBuilt a very long pipeline that moved data between the warehouse\nand the dashboards every night without failing once.\nSecond bullet that is complete.`;
  const p = parseResume(t); assert.equal(p.experience[0].bullets.length, 2);
  assert.match(p.experience[0].bullets[0], /warehouse and the dashboards/);
});
test('strict vs lenient headings', () => {
  const t = `A B\na@b.co\nMY JOURNEY\nEngineer | Acme  Jan 2020 – Dec 2021\n- x\nSKILLS\nPython, SQL, Go, AWS, Docker`;
  assert.equal(parseResume(t, { strictHeadings: true }).experience.length, 0, 'strict ATS loses it');
  assert.equal(parseResume(t, { strictHeadings: false }).experience.length, 1, 'lenient ATS infers it');
});
test('total years: merges overlaps and ignores gaps', () => {
  const p = parseResume(`A B\na@b.co\nEXPERIENCE\nX | A  Jan 2018 – Dec 2019\n- a\nY | B  Jun 2019 – Dec 2020\n- b`); assert.ok(Math.abs(totalYears(p.experience) - 3) < 0.2);
});
const JDT = `Senior Python Developer\nResponsibilities\n- Build FastAPI services on AWS\nRequirements\n- 5+ years Python, SQL\n- Bachelor's degree\nNice to have\n- Kafka, Playwright`;
test('JD analysis buckets required vs preferred and extracts constraints', () => {
  const j = analyzeJD(JDT, { role: 'Senior Python Developer' });
  const by = Object.fromEntries(j.skills.map((s) => [s.canonical, s]));
  assert.ok(by.python.required && by.sql.required && by.kafka && !by.kafka.required && !by.playwright.required);
  assert.equal(j.yearsRequired, 5); assert.equal(j.degreeReq, 'bachelors'); assert.equal(j.seniority, 'senior');
  assert.ok(j.knockouts.some((k) => /years/.test(k)));
});
test('JD analysis: inline "preferred" cue and empty input', () => {
  assert.ok(!analyzeJD('We use Python. Kubernetes is a plus.').skills.find((s) => s.canonical === 'kubernetes').required);
  const e = analyzeJD(''); assert.equal(e.skills.length, 0);
});
test('match credit ladder: proven > listed > adjacent > missing', () => {
  const resume = `A B\na@b.co\n+1 202 555 0100\nSUMMARY\nI know Terraform and Python well.\nEXPERIENCE\nEngineer | Acme  Jan 2018 – Dec 2022\n- Built FastAPI services with PostgreSQL on Azure\nSKILLS\nPython, Terraform, SQL`;
  const j = analyzeJD('Senior Engineer\nRequirements\n- FastAPI, Python, Terraform, AWS, Kafka', { role: 'Senior Engineer' });
  const m = matchResume(parseResume(resume), j, P.workday, resume); const st = Object.fromEntries(m.items.map((i) => [i.canonical, i.ev.status]));
  assert.equal(st.fastapi, 'proven'); assert.ok(['listed', 'mentioned'].includes(st.terraform)); assert.equal(st.aws, 'adjacent'); assert.equal(st.kafka, 'missing');
});
test('recruiter searches use ATS-indexed text', () => {
  const j = analyzeJD('Engineer\nRequirements\n- Python, SQL, AWS, Docker, Kafka', { role: 'Engineer' });
  const full = recruiterSearches(j, 'Engineer Python SQL AWS Docker Kafka'); assert.equal(full.passed, full.total);
  assert.ok(recruiterSearches(j, 'nothing relevant').passed < 2);
});
test('integrity: fabricated skills and numbers are caught', () => {
  const orig = 'Built APIs in Python serving 2M users. Cut latency by 30%.';
  assert.ok(checkText(orig, 'Built Python APIs serving 2M users and cut latency 30%').ok);
  assert.ok(!checkText(orig, 'Built Python APIs on Kubernetes').ok);
  assert.ok(!checkText(orig, 'Cut latency by 45%').ok);
  assert.ok(!checkText(orig, 'Led a team of 12').ok);
  assert.ok(!stuffing('python '.repeat(10)).ok); assert.ok(stuffing('python sql').ok);
});
test('red flags: overlap, gap, open-ended degree, headline, metrics', () => {
  const t = `A B\nSoftware & Data Engineer · Support · AI\na@b.co | +91 99 | +44 78\nEXPERIENCE\nEngineer | Alpha  Jan 2020 – Dec 2022\n- supported the platform\n- helped users\nAnalyst | Beta  Jun 2021 – Dec 2022\n- worked on reports\nTeam Leader | Gamma  Jul 2023 – Present\n- led the team\nEDUCATION\nMSc, Data Science  2023 – Present\nUniversity X`;
  const f = redFlags(parseResume(t), analyzeJD('Engineer\nRequirements\n- Python, SQL'), new Date('2026-11-24')).map((x) => x.code);
  for (const c of ['OVERLAP', 'GAP', 'EDU_PRESENT', 'HEADLINE_MULTI', 'NO_METRICS', 'WORK_RIGHTS_UNCLEAR', 'NO_LINKEDIN', 'CURRENT_ROLE_OFFTOPIC']) assert.ok(f.includes(c), 'missing ' + c + ' in ' + f);
  const clean = redFlags(parseResume(`A B\nBackend Engineer\na@b.co | +91 99 | linkedin.com/in/ab\nEXPERIENCE\nEngineer | Alpha  Jan 2020 – Present\n- cut latency 40% using Python\nEDUCATION\nBTech CS  2016 – 2020`), analyzeJD('Engineer\nRequirements\n- Python'), new Date('2026-11-24')).map((x) => x.code);
  assert.deepEqual(clean.filter((c) => ['OVERLAP', 'GAP', 'EDU_PRESENT', 'HEADLINE_MULTI', 'NO_METRICS'].includes(c)), [], 'no false positives on a clean resume');
});
