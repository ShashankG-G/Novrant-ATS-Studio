'use strict';
/** Generates the public, crawlable pages into app/renderer/pages/*.html and writes site-pages.json (used for sitemap + tests).
 *  Pages contain the literal token {{ORIGIN}}, replaced at serve time with the configured PUBLIC_URL.  usage: node scripts/build-site.js */
const fs = require('fs'); const path = require('path');
const { COUNTRIES } = require('../engine/countries'); const TPL = require('../engine/templates'); const PROFILES = Object.values(require('../engine/data/ats-profiles'));
const OUT = path.join(__dirname, '..', 'app', 'renderer', 'pages'); fs.mkdirSync(OUT, { recursive: true });
const BRAND = 'Novrant ATS Studio'; const TODAY = process.env.SITE_DATE || new Date().toISOString().slice(0, 10);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NAV = [['/ats-resume-checker', 'ATS checker'], ['/resume-templates', 'Templates'], ['/resume-format-by-country', 'Country formats'], ['/guides/what-is-an-ats', 'Guides']];
const named = PROFILES.filter((p) => !/in-house/i.test(p.name)).map((p) => p.name);
const FAQ = [
  ['What is an ATS and why does it matter for my resume?', 'An applicant tracking system is the software many employers use to collect, parse and sort applications. It reads your file into fields such as name, job titles and dates. If the file layout confuses it, recruiters can see a scrambled profile even when your resume looks perfect on screen.'],
  ['Will this get me interviews?', 'No tool can promise that. Novrant ATS Studio checks how readable your file is to parsers, compares it with a job description, and rebuilds the layout cleanly. Whether you are shortlisted still depends on your experience and the role.'],
  ['Do you invent experience or keywords?', 'No. The rebuilt resume only uses facts that are already in your file. Where the job description asks for something your resume does not show, we flag it as a gap for you to decide on instead of adding it.'],
  ['What does it cost?', 'Your first analysis is free, with five templates and the standard international format. Full access (all 50 templates and 15 country formats) is Rs 2,199 for one year, paid by UPI. There is no subscription to cancel.'],
  ['Who sees my resume and personal details?', 'Your file is processed to produce your result and removed within 24 hours. Personal details such as date of birth or address are placed into the document on our side and are never sent to the AI model.'],
  ['Which file types can I upload?', 'PDF, Word (.docx) and plain text. You download the rebuilt resume as DOCX, PDF and TXT.'],
];
const pages = [];
function page(p) {
  const url = '{{ORIGIN}}' + p.path; const crumbs = p.crumbs || [];
  const ld = [{ '@type': 'Organization', '@id': '{{ORIGIN}}/#org', name: 'Novrant AI', url: '{{ORIGIN}}/', logo: '{{ORIGIN}}/favicon.svg', address: { '@type': 'PostalAddress', addressLocality: 'Bengaluru', addressCountry: 'IN' } },
    { '@type': 'WebSite', '@id': '{{ORIGIN}}/#site', url: '{{ORIGIN}}/', name: BRAND, publisher: { '@id': '{{ORIGIN}}/#org' }, inLanguage: 'en' }];
  if (p.home) {
    ld.push({ '@type': 'SoftwareApplication', name: BRAND, url: '{{ORIGIN}}/', applicationCategory: 'BusinessApplication', operatingSystem: 'Web', description: p.desc, publisher: { '@id': '{{ORIGIN}}/#org' }, offers: { '@type': 'Offer', price: '2199', priceCurrency: 'INR', description: 'One year of full access' } });
    ld.push({ '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
  }
  if (crumbs.length) ld.push({ '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...crumbs].map(([n, h], i, a) => ({ '@type': 'ListItem', position: i + 1, name: n, ...(i < a.length - 1 ? { item: '{{ORIGIN}}' + h } : { item: url }) })) });
  if (p.article) ld.push({ '@type': 'Article', headline: p.h1, description: p.desc, datePublished: p.published || TODAY, dateModified: TODAY, author: { '@id': '{{ORIGIN}}/#org' }, publisher: { '@id': '{{ORIGIN}}/#org' }, mainEntityOfPage: url, image: '{{ORIGIN}}/og.png' });
  const jsonld = JSON.stringify({ '@context': 'https://schema.org', '@graph': ld }).replace(/</g, '\\u003c');
  const nav = NAV.map(([h, t]) => `<a href="${h}"${h === p.path || (p.path.startsWith('/guides') && h === '/guides/what-is-an-ats') ? ' aria-current="page"' : ''}>${t}</a>`).join('');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#4a3fb0">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.desc)}">
<link rel="canonical" href="${url}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta property="og:type" content="${p.article ? 'article' : 'website'}"><meta property="og:site_name" content="${BRAND}"><meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.desc)}"><meta property="og:url" content="${url}"><meta property="og:image" content="{{ORIGIN}}/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${BRAND}: check how an ATS reads your resume">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(p.title)}"><meta name="twitter:description" content="${esc(p.desc)}"><meta name="twitter:image" content="{{ORIGIN}}/og.png">
{{VERIFY}}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/bitter.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/fonts/dmsans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/site.css">
<script type="application/ld+json">${jsonld}</script>
</head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap"><a class="brand" href="/"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>Novrant ATS Studio</a><nav class="nav" aria-label="Main">${nav}<a class="btn sm" href="/app">Open the app</a></nav></div></header>
<main id="main">
${p.body}
</main>
<footer class="foot"><div class="wrap">
<div><a class="brand" href="/"><span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>Novrant ATS Studio</a><p style="margin-top:12px">Check how an ATS reads your resume, then rebuild it cleanly. Made by Novrant AI in Bengaluru, India.</p></div>
<div><h2>Product</h2><ul><li><a href="/app">Open the app</a></li><li><a href="/ats-resume-checker">ATS resume checker</a></li><li><a href="/resume-templates">Resume templates</a></li><li><a href="/resume-format-by-country">Country formats</a></li></ul></div>
<div><h2>Guides</h2><ul><li><a href="/guides/what-is-an-ats">What is an ATS?</a></li><li><a href="/guides/resume-vs-cv">Resume or CV?</a></li><li><a href="/ats-systems">ATS systems</a></li></ul></div>
<div><h2>Company</h2><ul><li><a href="/privacy">Privacy policy</a></li><li><a href="/terms">Terms of use</a></li></ul></div>
<p class="fin" style="grid-column:1/-1">&copy; ${new Date().getFullYear()} Novrant AI. Novrant ATS Studio does not guarantee interviews or job offers.</p>
</div></footer>
</body></html>
`;
  fs.writeFileSync(path.join(OUT, p.file), html); pages.push({ path: p.path, file: p.file, title: p.title, desc: p.desc, priority: p.priority || 0.7, lastmod: TODAY });
}
const cta = (t = 'Check my resume free') => `<a class="btn" href="/app">${t}</a>`;
const FREEN = TPL.FREE_IDS.length; const NT = TPL.TEMPLATES.length; const NC = Object.keys(COUNTRIES).length; const NCC = NC - 1; // NC = formats incl. standard; NCC = country-specific

/* ---------- home ---------- */
page({ file: 'home.html', path: '/', home: true, priority: 1.0, title: 'ATS Resume Checker and Builder | Novrant ATS Studio', desc: 'See how applicant tracking systems read your resume, fix what they miss, and download a clean DOCX and PDF. First analysis free. 50 templates, 15 country formats.', h1: '',
  body: `<section class="hero"><div class="wrap"><div>
<h1>Check how an ATS reads your resume, then fix it.</h1>
<p class="lede">Upload your resume and a job description. Novrant ATS Studio shows what a parser actually pulls out of your file, lists what is missing against the role, and rebuilds the layout so it reads cleanly. It never invents experience.</p>
<div class="cta-row">${cta()}<a href="/ats-resume-checker">How the checker works</a></div>
<p class="fineprint">First analysis is free. No card needed.</p></div>
<figure class="reading" aria-labelledby="rd-cap"><div class="cols">
<div class="seen"><h2>What you see</h2><div class="page-mock" aria-hidden="true"><div class="side"><span class="bar dark w3"></span><span class="bar w2"></span><span class="bar w4"></span><span class="bar w2"></span><span class="bar w3"></span></div><div class="main"><span class="bar dark w1"></span><span class="bar w2"></span><span class="bar w3"></span><span class="bar w1"></span><span class="bar w4"></span><span class="bar w3"></span></div></div><p class="mock-note">A two-column layout with the skills in a side panel. It looks tidy to a person.</p></div>
<div class="read"><h2>What the ATS read</h2><dl class="readout">
<div><dt>Name</dt><dd><span class="hl" style="--i:0">Priya Raman</span></dd></div>
<div><dt>Email</dt><dd><span class="hl" style="--i:1">priya.r@example.com</span></dd></div>
<div><dt>Skills</dt><dd><span class="miss">not found</span></dd></div>
<div><dt>Experience</dt><dd><span class="scramble">Python SQL 2019 &ndash; 2021 Led a team of</span></dd></div></dl>
<p class="mock-note" style="margin-top:12px">Skills and dates got interleaved, so the parsed profile is wrong.</p></div></div>
<figcaption id="rd-cap">Illustrative sample with made-up data. Parsers differ, and some read this layout correctly.</figcaption></figure></div></section>

<section class="sec"><div class="wrap"><h2>From upload to a download in five steps</h2><p class="intro">The app walks you through one decision at a time.</p>
<ol class="steps">
<li><h3>Upload your resume</h3><p>PDF, Word or plain text. We read it the way a parser would and show the result.</p></li>
<li><h3>Pick the company</h3><p>Choose where you are applying. If we recognise the company's applicant system, the check follows how that system parses files.</p></li>
<li><h3>Paste the job description</h3><p>We compare your resume with the role and list the requirements it does not yet show.</p></li>
<li><h3>Choose a design</h3><p>Pick a template and a country format. Paper size, date style and photo rules change with the country.</p></li>
<li><h3>Analyse and download</h3><p>Get a readability score, a gap list and your rebuilt resume as DOCX, PDF and TXT.</p></li></ol></div></section>

<section class="sec"><div class="wrap"><h2>What you get</h2><dl class="feat">
<div><dt>A parser's-eye view</dt><dd>See the fields an ATS extracts from your file, and where a layout, table or text box made it lose content.</dd></div>
<div><dt>Checks against ${named.length} named systems</dt><dd>Readability is scored against profiles of ${named.slice(0, 5).join(', ')} and others, plus a generic in-house portal. <a href="/ats-systems">See how each one reads a resume.</a></dd></div>
<div><dt>Gaps, not made-up keywords</dt><dd>Requirements from the job description that your resume does not show are listed for you to address honestly.</dd></div>
<div><dt>${NT} templates, ${NC} country formats</dt><dd>Every template stays single-column and text-based, so it parses. Country formats set paper size, CV or resume naming, date style and whether a photo is customary.</dd></div>
<div><dt>DOCX, PDF and TXT</dt><dd>Download the same content in each format. Edit the DOCX, send the PDF, paste the TXT into portals.</dd></div></dl>
<div class="cta-row">${cta()}<a href="/resume-templates">See the templates</a></div></div></section>

<section class="sec inverse"><div class="wrap"><h2>Honest by design</h2><p class="intro">Resume tools are tempting to over-promise. These are the rules we build to.</p><ul class="promises">
<li><b>We never invent experience</b>The rebuilt resume only contains facts from your file.</li>
<li><b>No hidden text or keyword stuffing</b>Recruiters and modern systems penalise it, and so do we.</li>
<li><b>Your details stay out of the AI</b>Date of birth, address and similar fields are added to the document on our side.</li>
<li><b>Files are removed within 24 hours</b>We keep your result long enough for you to download it.</li></ul></div></section>

<section class="sec" id="pricing"><div class="wrap"><h2>Pricing</h2><p class="intro">Try it first. Pay only if you want the full set.</p><dl class="price-rows">
<div><dt>Free</dt><dd><span class="amt">Rs 0</span>Your first analysis, ${FREEN} templates and the standard international format.</dd></div>
<div><dt>One year of full access</dt><dd><span class="amt">Rs 2,199</span>All ${NT} templates, all ${NC} country formats and unlimited analyses for 365 days. Paid by UPI, with no subscription to cancel.</dd></div></dl></div></section>

<section class="sec"><div class="wrap"><h2>Questions</h2><p class="intro">Short answers to what people ask first.</p>${FAQ.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>

<section class="sec endcta"><div class="wrap"><h2>See what the ATS sees in your resume</h2><p>It takes a few minutes, and the first analysis is free.</p><div class="cta-row"><a class="btn light" href="/app">Check my resume free</a></div></div></section>` });

/* ---------- ATS checker ---------- */
page({ file: 'ats-resume-checker.html', path: '/ats-resume-checker', crumbs: [['ATS resume checker', '/ats-resume-checker']], priority: 0.9, title: 'ATS Resume Checker: See What Parsers Read | Novrant', desc: 'Upload your resume and see which fields an applicant tracking system can read, what it loses, and how your file matches a job description.', h1: 'ATS resume checker',
  body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / ATS resume checker</p><h1>ATS resume checker</h1>
<p class="lede">Find out what an applicant tracking system reads from your resume before a recruiter does.</p>
<h2>What the checker does</h2><p>It extracts the text from your PDF, Word or text file the way a parser would, then reports what it found: contact details, job titles, employers, dates, education and skills. If a table, text box, header or odd reading order caused text to go missing or jumble, you see it.</p>
<h2>What it checks</h2><ul><li>Whether your name, email and phone are readable as plain text.</li><li>Whether job titles, companies and dates stay together in the right order.</li><li>Whether section headings use names parsers expect, such as Experience and Education.</li><li>Layout features that commonly trip parsers: multiple columns, tables, text boxes, icons and images carrying text.</li><li>How closely your resume matches the requirements in a job description you paste in.</li></ul>
<h2>Systems it models</h2><p>Readability is scored against profiles of these applicant systems, plus a generic in-house portal profile:</p><ul class="pillrow">${named.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
<p class="small">These are models of typical behaviour, not live connections to those products. Individual employers configure their systems differently.</p>
<h2>What it will not do</h2><div class="callout"><p>It will not add skills or experience you do not have, hide keywords in white text, or promise an interview. Where the job description asks for something your resume does not show, it lists the gap and leaves the decision to you.</p></div>
<h2>After the check</h2><p>Choose a template and country format and download a rebuilt resume as DOCX, PDF and TXT. The layouts are single-column and text-based so parsers can read them. See the <a href="/resume-templates">template gallery</a> and <a href="/resume-format-by-country">country formats</a>.</p>
<div class="cta-row">${cta()}<a href="/guides/what-is-an-ats">What is an ATS?</a></div></div></article>` });

/* ---------- templates ---------- */
const LAY = { classic: 'Traditional headings with fine rules. The safe default for most roles.', modern: 'Clean sans-serif with a coloured name and section heads.', banner: 'A tinted band behind the name and contact line.', centered: 'Centred name and contact line, with section headings centred above each block.', sidebar: 'Marker bars beside each heading for quick scanning.', executive: 'Heavy rules and a serif name, suited to senior and leadership roles.', compact: 'Tighter spacing to keep experienced candidates within the page budget.', minimal: 'Plain and quiet, with the most whitespace.', tinted: 'Shaded heading bars that separate sections clearly.', elegant: 'A refined serif style with soft, muted rules.' };
const lays = Object.keys(TPL.LAYOUTS);
page({ file: 'resume-templates.html', path: '/resume-templates', crumbs: [['Resume templates', '/resume-templates']], priority: 0.8, title: 'ATS-Friendly Resume Templates: 10 Layouts, 5 Colours', desc: `${NT} ATS-friendly resume templates: ten single-column layouts in five colours. ${FREEN} are free to use and every one exports to DOCX, PDF and TXT.`, h1: 'ATS-friendly resume templates',
  body: `<article class="doc wide"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / Resume templates</p><h1>ATS-friendly resume templates</h1>
<p class="lede">Ten layouts in five colours gives ${NT} templates. All of them use a single column and real text, so applicant systems can read them.</p>
<h2>The ten layouts</h2><ul class="gallery">${lays.map((l, i) => `<li><figure><img src="/img/tpl-${l}.webp" width="579" height="458" loading="${i < 4 ? 'eager' : 'lazy'}" alt="Preview of the ${TPL.LAYOUTS[l].label} resume layout showing a name, contact line and section headings"><figcaption><b>${esc(TPL.LAYOUTS[l].label)}</b><br>${esc(LAY[l] || '')}</figcaption></figure></li>`).join('')}</ul>
<p class="small">Previews use a made-up sample resume.</p>
<h2>Five colours</h2><p>Each layout comes in ${Object.keys(TPL.PALETTES).length} colour schemes. Colour is applied to headings and rules only, and body text stays dark for print and screen readability.</p>
<ul class="swatches">${Object.entries(TPL.PALETTES).map(([k, v]) => `<li><i style="background:#${String(v.accent).replace('#', '')}"></i>${esc(v.name || k)}</li>`).join('')}</ul>
<h2>Why single-column</h2><p>Parsers read text in the order it sits in the file. Columns, tables and text boxes can reorder or drop content. Every layout here keeps one reading order, so your dates stay next to your jobs.</p>
<h2>Free and paid</h2><p>${FREEN} templates are free. Full access to all ${NT}, and to the country formats, is Rs 2,199 for a year.</p>
<div class="cta-row">${cta('Try a template free')}<a href="/resume-format-by-country">Country formats</a></div></div></article>` });


/* ---------- country + ATS detail pages ---------- */
const CSLUG = { us: 'united-states', ca: 'canada', uk: 'united-kingdom', ie: 'ireland', au: 'australia', nz: 'new-zealand', in: 'india', de: 'germany', fr: 'france', nl: 'netherlands', es: 'spain', it: 'italy', ae: 'uae-gulf', sg: 'singapore' };
const CDISP = { ae: 'the UAE and Gulf', us: 'the United States', uk: 'the United Kingdom', nl: 'the Netherlands' };
const LOCAL = {
  us: ['Most US employers expect a one-page resume early in your career and up to two pages with long experience. Leave off a photo, date of birth, marital status and nationality: employers avoid collecting them because of anti-discrimination rules.', 'Use US Letter paper and US spelling. A "CV" in the US usually means a longer academic or research document, so use "resume" for ordinary job applications.'],
  ca: ['Canadian employers generally want a one to two page resume with no photo and no personal details such as age or marital status.', 'Use US Letter paper. Canadian spelling mixes British and American forms, so follow the spelling used in the job posting. Some roles, especially in Quebec, may ask for a French-language version.'],
  uk: ['In the UK the standard document is called a CV, and most are one to two pages. Start with a short profile, then experience, then education.', 'Do not include a photo or personal details such as date of birth or marital status. Use A4 paper and UK spelling.'],
  ie: ['Irish employers use the word CV and usually expect one to two pages on A4. A short profile at the top, followed by experience and education, is the common order.', 'Leave out a photo and personal details such as age or marital status.'],
  au: ['Australian employers use "resume" and "CV" almost interchangeably. Two to three pages is acceptable for experienced candidates, longer than the US norm.', 'Leave out a photo, date of birth and marital status. If your work rights are not obvious, state them where the application asks. Use A4 paper.'],
  nz: ['New Zealand employers commonly say CV. Keep it to two or three pages on A4, with a short profile first.', 'Leave out a photo and personal details such as age or marital status.'],
  in: ['Indian resumes are usually one to two pages on A4. Freshers with little experience put education first, and experienced candidates lead with a summary, skills and experience.', 'A photo, date of birth, nationality and similar details are sometimes included in India but are not required. Add them only if the employer asks, and for foreign employers leave them off.'],
  de: ['A German CV, often called a Lebenslauf, is typically a tidy reverse-chronological table with numeric dates (MM/YYYY). One to two pages is usual.', 'A photo and personal details such as date of birth and nationality are customary in Germany but optional, and rules differ for international or multinational employers. Add them only if you want to.'],
  fr: ['French CVs are usually one page, or two for senior profiles, on A4. A short headline or profile at the top is common.', 'A photo is customary in France but optional. If you apply to a French company, a CV written in French is normally expected unless the posting is in English.'],
  nl: ['Dutch CVs are usually one to two pages on A4, direct and factual, with a short profile first.', 'A photo is optional. International companies in the Netherlands often accept English CVs, but check the posting.'],
  es: ['Spanish CVs, called currículum vitae, are usually one to two pages on A4. A photo is common but optional.', 'Applying to a Spanish company in Spanish is normally expected unless the job advert is in English.'],
  it: ['Italian CVs are usually one to two pages on A4. Some employers ask for the Europass layout, so follow the posting if it names one.', 'A photo is optional. Employers often ask for a data-processing consent line. If yours does, add the wording they specify, because we do not add legal statements for you.'],
  ae: ['In the UAE and the wider Gulf, a CV on A4 is the norm, usually one to two pages. A photo, nationality and visa status are commonly included and always optional.', 'Visa and residence status often matters to employers there, so stating it clearly can save a round of questions.'],
  sg: ['Singapore employers use "resume" and CV interchangeably. One to two pages on A4 is typical.', 'Nationality or work-pass status is useful to state if you want to, and a photo is optional.'],
};
const DATEFMT = { mon: 'Month and year, for example Mar 2024', num: 'Numeric month and year, for example 03/2024' };
const PERS = require('../engine/countries').PERSONAL_LABELS || {};
const ORDER = (c) => c.order.map((k) => k === 'summary' ? c.summary : k.charAt(0).toUpperCase() + k.slice(1));
for (const [k, c] of Object.entries(COUNTRIES)) {
  if (k === 'standard') continue; const slug = CSLUG[k]; const disp = CDISP[k] || c.name; const thing = c.doc === 'CV' ? 'CV' : 'Resume';
  const others = Object.keys(COUNTRIES).filter((x) => x !== 'standard' && x !== k);
  const persRow = c.personal.length ? `Optional: ${c.personal.map((x) => PERS[x] || x).join(', ').toLowerCase()}. Added only if you provide them.` : 'Leave these off.';
  page({ file: `country-${slug}.html`, path: `/resume-format/${slug}`, crumbs: [['Resume format by country', '/resume-format-by-country'], [c.name, `/resume-format/${slug}`]], priority: 0.7,
    title: `${thing} Format for ${['us', 'uk', 'nl'].includes(k) ? 'the ' : ''}${c.name}: Paper, Dates, Photo`.replace('UAE / Gulf', 'UAE'), desc: `How to format a ${thing.toLowerCase() === 'cv' ? 'CV' : 'resume'} for ${disp}: ${c.paper === 'LETTER' ? 'US Letter' : 'A4'} paper, date style, photo rules, personal details and section order.`, h1: `${thing} format for ${disp}`,
    body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / <a href="/resume-format-by-country">Resume format by country</a> / ${esc(c.name)}</p><h1>${thing} format for ${esc(disp)}</h1>
<p class="lede">${esc(c.note)}</p>
<h2>At a glance</h2><div class="tbl-wrap"><table><tbody>
<tr><th scope="row">Document name</th><td>${thing}</td></tr><tr><th scope="row">Paper size</th><td>${c.paper === 'LETTER' ? 'US Letter (8.5 x 11 in)' : 'A4 (210 x 297 mm)'}</td></tr><tr><th scope="row">Dates</th><td>${DATEFMT[c.dates]}</td></tr>
<tr><th scope="row">Photo</th><td>${c.photo === 'never' ? 'Not used' : 'Optional, customary in some cases'}</td></tr><tr><th scope="row">Personal details</th><td>${esc(persRow)}</td></tr><tr><th scope="row">Section order</th><td>${ORDER(c).join(', ')}</td></tr></tbody></table></div>
<h2>What to know in ${esc(c.name === 'UAE / Gulf' ? 'the Gulf' : c.name)}</h2>${LOCAL[k].map((t) => `<p>${esc(t)}</p>`).join('')}
<div class="callout"><p>These are common conventions, not rules. If the employer's posting gives instructions, follow those.</p></div>
<h2>How Novrant ATS Studio sets this up</h2><p>Choose <b>${esc(c.name)}</b> in the design step and the rebuilt document uses this paper size, date style and section order. ${c.photo === 'never' ? 'No photo area is added.' : 'A photo is only added if you upload one.'} Everything stays in a single column of real text so applicant systems can read it. This format is part of <a href="/#pricing">full access</a>; the standard international format is free.</p>
<h2>Other countries</h2><ul class="pillrow">${others.map((o) => `<li><a href="/resume-format/${CSLUG[o]}">${esc(COUNTRIES[o].name)}</a></li>`).join('')}</ul>
<div class="cta-row">${cta()}<a href="/guides/resume-vs-cv">Resume or CV?</a></div></div></article>` });
}
const ATS_IDS = ['workday', 'taleo', 'successfactors', 'icims', 'greenhouse', 'lever', 'smartrecruiters', 'ashby'];
const BYID = Object.fromEntries(PROFILES.map((p) => [p.id, p]));
const T = {
  columns: { rowmajor: 'Reads text row by row, so a side panel or second column can interleave with the main text.', aware: 'Copes better with columns, but a single column is still the safest.' },
  tables: { scramble: 'Content in tables can come out in the wrong order.', linear: 'Reads table content in order.' },
  textboxes: { drop: 'Text inside text boxes can be dropped.', append: 'Text-box content is pulled in, but often at the end and out of place.' },
  icons: { garble: 'Icons and special symbols can turn into stray characters.', ignore: 'Icons and decorative symbols are ignored.' },
};
for (const id of ATS_IDS) {
  const a = BYID[id]; const short = a.name.replace(/ (Recruiting|Talent Cloud)$/, '');
  const adv = [a.headerFooter === 'drop' ? 'Keep your name and contact details in the main body, not the page header or footer.' : '', a.columns === 'rowmajor' ? 'Use one column. Skip side panels for skills or contact details.' : '', a.tables === 'scramble' ? 'Avoid tables for layout.' : '', a.textboxes === 'drop' ? 'Do not put anything important in a text box.' : '', a.strictHeadings ? 'Use standard headings such as Experience, Education and Skills.' : '', `Send ${a.prefers === 'docx' ? 'a Word (.docx) file if the employer lets you choose, since it is read most reliably' : 'a text-based PDF or Word file, either reads reliably'}.`, `Write dates as ${a.dates}.`].filter(Boolean);
  page({ file: `ats-${id}.html`, path: `/ats/${id}`, crumbs: [['ATS systems', '/ats-systems'], [short, `/ats/${id}`]], priority: 0.6,
    title: `${short} Resume Tips: How It Reads Your Resume`.slice(0, 64), desc: `How ${a.name} typically reads a resume: columns, tables, text boxes, file type, dates, and what to do so your profile parses cleanly.`, h1: `How ${a.name} reads your resume`,
    body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / <a href="/ats-systems">ATS systems</a> / ${esc(short)}</p><h1>How ${esc(a.name)} reads your resume</h1>
<p class="lede">${esc(a.name)} turns the file you upload into a candidate profile. This is how our model of it behaves, and what to do about it.</p>
<h2>How it reads a file</h2><ul><li><b>Columns:</b> ${T.columns[a.columns]}</li><li><b>Tables:</b> ${T.tables[a.tables]}</li><li><b>Text boxes:</b> ${T.textboxes[a.textboxes]}</li><li><b>Headers and footers:</b> Text there is skipped.</li><li><b>Icons:</b> ${T.icons[a.icons]}</li><li><b>Dates:</b> ${esc(a.dates)}.</li></ul>
<h2>What recruiters do with it</h2><p>${esc(a.ranking)}</p>
<h2>Questions it may ask first</h2><p>Employers often add screening questions on top of the resume: ${a.knockouts.map(esc).join(', ')}. Answer these accurately, because they are separate from how your file parses.</p>
<h2>What to do</h2><ul>${adv.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
<div class="callout"><p>This describes Novrant ATS Studio's model of typical behaviour, not a statement from ${esc(a.vendor)}. Each employer configures its own system and vendors change them, so treat it as guidance.</p></div>
<p>Applying to a company that uses ${esc(short)}? Pick the company in the app and the checker scores your file against this profile.</p>
<div class="cta-row">${cta()}<a href="/ats-systems">All ATS systems</a></div></div></article>` });
}
page({ file: 'ats-systems.html', path: '/ats-systems', crumbs: [['ATS systems', '/ats-systems']], priority: 0.7, title: 'ATS Systems: How Workday, Taleo, iCIMS & More Read Resumes', desc: 'How major applicant tracking systems such as Workday, Taleo, SuccessFactors, iCIMS, Greenhouse and Lever read your resume, and how to format for each.', h1: 'How different ATS systems read your resume',
  body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / ATS systems</p><h1>How different ATS systems read your resume</h1>
<p class="lede">Applicant tracking systems do not all behave the same. Older systems are strict about layout, and newer ones are more forgiving. Pick the system your employer uses to see what matters.</p>
<ul class="pillrow">${ATS_IDS.map((id) => `<li><a href="/ats/${id}">${esc(BYID[id].name)}</a></li>`).join('')}</ul>
<h2>What nearly all of them have in common</h2><ul><li>A single column of plain, real text is read most reliably.</li><li>Contact details belong in the main body, not in a header or footer.</li><li>Standard section headings make fields easier to find.</li><li>Text in images, icons and text boxes is the most likely to be lost.</li></ul>
<p>Not sure which system an employer uses? Choose the company in the app, or let the <a href="/ats-resume-checker">checker</a> score your file against all of them.</p>
<div class="cta-row">${cta()}<a href="/guides/what-is-an-ats">What is an ATS?</a></div></div></article>` });

/* ---------- countries ---------- */
const rows = Object.entries(COUNTRIES).filter(([k]) => k !== 'standard').map(([k, c]) => `<tr><th scope="row"><a href="/resume-format/${CSLUG[k]}">${esc(c.name)}</a></th><td>${c.paper === 'LETTER' ? 'US Letter' : 'A4'}</td><td>${c.doc}</td><td>${c.dates === 'num' ? 'MM/YYYY' : 'Month YYYY'}</td><td>${c.photo === 'never' ? 'Not used' : 'Optional'}</td></tr>`).join('');
page({ file: 'resume-format-by-country.html', path: '/resume-format-by-country', crumbs: [['Resume format by country', '/resume-format-by-country']], priority: 0.8, title: 'Resume Format by Country: US, UK, India, Germany & More', desc: `Paper size, resume or CV, date style and photo rules for ${NCC} countries, built into Novrant ATS Studio so your document fits the market you apply to.`, h1: 'Resume format by country',
  body: `<article class="doc wide"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / Resume format by country</p><h1>Resume format by country</h1>
<p class="lede">Hiring norms differ. The format you pick sets paper size, document name, date style and whether a photo is customary.</p>
<div class="tbl-wrap"><table><caption class="small" style="text-align:left;caption-side:bottom;padding-top:8px">Defaults used by Novrant ATS Studio. Check each employer's instructions.</caption><thead><tr><th scope="col">Country</th><th scope="col">Paper</th><th scope="col">Called</th><th scope="col">Dates</th><th scope="col">Photo</th></tr></thead><tbody>${rows}</tbody></table></div>
<h2>How we use these</h2><ul><li><b>Paper:</b> the PDF is sized A4 or US Letter to match.</li><li><b>Photo:</b> where a photo is customary it is optional, and only used if you provide one. Photos are never required.</li><li><b>Personal details:</b> some markets, such as Germany, France and India, commonly include items like date of birth or nationality. They are optional here, and added to the document without being sent to the AI.</li><li><b>Section order:</b> each format orders sections the way local recruiters expect, for example listing education earlier in some markets.</li></ul>
<div class="callout"><p>These are sensible defaults, not legal rules. If an employer gives you specific instructions, follow them.</p></div>
<p>Not sure which name to use? Read <a href="/guides/resume-vs-cv">resume or CV?</a></p>
<p>The <b>standard international</b> format is free. The ${NCC} country-specific formats are part of full access.</p>
<div class="cta-row">${cta()}<a href="/resume-templates">Browse templates</a></div></div></article>` });

/* ---------- guides ---------- */
page({ file: 'guide-what-is-an-ats.html', path: '/guides/what-is-an-ats', crumbs: [['Guides', '/guides/what-is-an-ats'], ['What is an ATS?', '/guides/what-is-an-ats']], article: true, priority: 0.7, title: 'What Is an ATS? How Applicant Tracking Systems Read Resumes', desc: 'A plain-English guide to applicant tracking systems: what they do, how they parse a resume, the layout mistakes that cause errors, and what is myth.', h1: 'What is an ATS and how does it read your resume?',
  body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / Guides / What is an ATS?</p><h1>What is an ATS and how does it read your resume?</h1><p class="meta">Updated ${TODAY} &middot; by Novrant AI</p>
<p class="lede">An applicant tracking system, or ATS, is software employers use to collect applications, store candidate profiles and move people through hiring stages.</p>
<h2>What an ATS does with your resume</h2><p>When you upload a file, the system parses it: it extracts text and tries to sort it into fields such as name, contact details, work history, education and skills. Recruiters then search and filter those fields, or open your original file. If parsing goes wrong, the profile they see can be incomplete or out of order.</p>
<h2>What commonly causes parsing errors</h2><ul><li><b>Multiple columns and tables:</b> text can be read across columns instead of down them, mixing up jobs and dates.</li><li><b>Text boxes, headers and footers:</b> content placed there is sometimes skipped.</li><li><b>Text inside images:</b> icons, logos and scanned pages cannot be read as text.</li><li><b>Unusual headings:</b> a heading like "My journey" may not be recognised as work history.</li><li><b>Unusual fonts or symbols:</b> characters can turn into gibberish.</li></ul>
<h2>Myths worth dropping</h2><div class="callout"><p>An ATS does not usually "reject" you on its own for a nice-looking resume, and hiding keywords in white text does not help. Recruiters and newer systems can detect it, and it can get your application discarded.</p></div>
<p>How systems rank or filter candidates is set by each employer, so no tool can tell you exactly what will happen. What you can control is making your file easy to read and honest about your experience.</p>
<h2>A practical checklist</h2><ol><li>Use one column and standard headings such as Experience, Education and Skills.</li><li>Keep contact details as plain text in the body, not in the page header.</li><li>Put dates next to each role, in a consistent format.</li><li>Use a common font and normal bullet characters.</li><li>Mirror the real requirements in the job description where you truly have the experience.</li><li>Check the result by looking at what a parser extracts, not just how the page looks.</li></ol>
<p>Novrant ATS Studio automates that last step. <a href="/ats-resume-checker">See how the checker works</a>.</p>
<div class="cta-row">${cta()}<a href="/guides/resume-vs-cv">Resume or CV?</a></div></div></article>` });

page({ file: 'guide-resume-vs-cv.html', path: '/guides/resume-vs-cv', crumbs: [['Guides', '/guides/what-is-an-ats'], ['Resume or CV?', '/guides/resume-vs-cv']], article: true, priority: 0.6, title: 'Resume vs CV: Which Should You Send, and Where?', desc: 'The difference between a resume and a CV, which countries use which word, and how to choose the right document for your application.', h1: 'Resume or CV: which should you send?',
  body: `<article class="doc"><div class="wrap"><p class="crumbs"><a href="/">Home</a> / Guides / Resume or CV?</p><h1>Resume or CV: which should you send?</h1><p class="meta">Updated ${TODAY} &middot; by Novrant AI</p>
<p class="lede">The words mean different things in different places. What matters most is matching what the employer asks for.</p>
<h2>The short version</h2><p>In the United States and Canada, a resume is a short summary of your work history, usually one or two pages, and a CV is a longer academic document. In the United Kingdom, Ireland, much of Europe and the Gulf, "CV" is the usual word for the standard job application document. India and Singapore use both words, often interchangeably.</p>
<h2>What each country tends to call it</h2><ul>${Object.entries(COUNTRIES).filter(([k]) => k !== 'standard').map(([, c]) => `<li><b>${esc(c.name)}:</b> ${c.doc}</li>`).join('')}</ul>
<p class="small">These are the defaults Novrant ATS Studio uses. Employers can differ, so read the job posting.</p>
<h2>When a full CV is the right choice</h2><p>Academic, research and some medical roles often expect a longer CV listing publications, grants and teaching. If a posting asks for one, send one.</p>
<h2>How to decide</h2><ol><li>Follow the employer's instructions if they name a document.</li><li>Otherwise use the word and length that are normal in the country you are applying to.</li><li>Keep the layout readable by software, whatever you call it.</li></ol>
<p>Our <a href="/resume-format-by-country">country formats</a> set the document name, paper size and date style for you.</p>
<div class="cta-row">${cta()}<a href="/guides/what-is-an-ats">What is an ATS?</a></div></div></article>` });

/* ---------- 404 ---------- */
page({ file: '404.html', path: '/404', priority: 0, title: 'Page not found | Novrant ATS Studio', desc: 'This page does not exist. Go to the Novrant ATS Studio home page or open the app.', h1: 'Page not found',
  body: `<section class="doc"><div class="wrap"><h1>We could not find that page</h1><p class="lede">The address may be wrong or the page may have moved.</p><div class="cta-row"><a class="btn" href="/">Go to the home page</a><a href="/app">Open the app</a></div></div></section>` });
// 404 must not be indexed or listed
let f404 = fs.readFileSync(path.join(OUT, '404.html'), 'utf8').replace('content="index,follow,max-image-preview:large,max-snippet:-1"', 'content="noindex"').replace(/<link rel="canonical"[^>]*>\n/, ''); fs.writeFileSync(path.join(OUT, '404.html'), f404);
fs.writeFileSync(path.join(OUT, 'site-pages.json'), JSON.stringify(pages.filter((p) => p.path !== '/404'), null, 1));
console.log('built', pages.length, 'pages');
