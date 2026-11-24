'use strict';
/**
 * Seed firm -> ATS map. HONESTY NOTE: this is a *seed*, not a verified 10,000-firm database.
 * Confidence: 'high' = the careers/apply URL domain is a well-known vendor domain;
 *             'medium' = widely reported;  'low' = single third-party listing, verify.
 * The app always prefers live URL fingerprinting (engine/detect.js) and the batch scanner
 * (scripts/scan-firms.js) which can grow this table to any size from public careers pages.
 */
const C = (name, ats, confidence, note, aliases = []) => ({ name, ats, confidence, note, aliases });
module.exports = [
  C('SAP', 'successfactors', 'high', 'jobs.sap.com runs on SAP SuccessFactors'),
  C('Oracle', 'oraclecloud', 'high', 'Oracle Recruiting Cloud'),
  C('NVIDIA', 'workday', 'high', 'nvidia.wd5.myworkdayjobs.com', ['Nvidia']),
  C('Intel', 'workday', 'high', 'intel.wd1.myworkdayjobs.com'),
  C('HP', 'workday', 'high', 'HP Inc careers on Workday', ['HP Inc', 'Hewlett Packard']),
  C('Salesforce', 'workday', 'medium', 'Salesforce careers on Workday'),
  C('Adobe', 'workday', 'medium', 'Adobe careers on Workday'),
  C('Dell Technologies', 'workday', 'medium', 'Dell careers on Workday', ['Dell']),
  C('Qualcomm', 'workday', 'medium', 'Qualcomm careers on Workday'),
  C('Infosys', 'successfactors', 'low', 'Third-party listing; verify via apply URL'),
  C('HCLTech', 'icims', 'low', 'Third-party listing says iCIMS (lateral); verify via apply URL', ['HCL', 'HCL Technologies']),
  C('TCS', 'inhouse', 'low', 'Reported in-house portal (TCS iON/Next Step); verify', ['Tata Consultancy Services']),
  C('IBM', 'brassring', 'low', 'Historically Kenexa BrassRing; current portal may be in-house; verify'),
  C('Google', 'inhouse', 'high', 'Proprietary internal ATS', ['Alphabet']),
  C('Amazon', 'inhouse', 'high', 'Proprietary internal ATS (amazon.jobs)', ['AWS']),
  C('Microsoft', 'inhouse', 'high', 'Proprietary internal ATS'),
  C('Meta', 'inhouse', 'high', 'Proprietary internal ATS', ['Facebook']),
  C('Apple', 'inhouse', 'high', 'Proprietary internal ATS'),
  C('Anthropic', 'greenhouse', 'high', 'boards.greenhouse.io/anthropic'),
  C('Airbnb', 'greenhouse', 'high', 'Greenhouse job board'),
  C('Coinbase', 'greenhouse', 'high', 'Greenhouse job board'),
  C('Cloudflare', 'greenhouse', 'high', 'Greenhouse job board'),
  C('Datadog', 'greenhouse', 'high', 'Greenhouse job board'),
  C('Dropbox', 'greenhouse', 'high', 'Greenhouse job board'),
  C('MongoDB', 'greenhouse', 'medium', 'Greenhouse job board'),
  C('Okta', 'greenhouse', 'medium', 'Greenhouse job board'),
  C('Twilio', 'greenhouse', 'medium', 'Greenhouse job board'),
  C('Stripe', 'greenhouse', 'medium', 'Greenhouse job board'),
  C('Spotify', 'lever', 'high', 'jobs.lever.co/spotify'),
  C('Palantir', 'lever', 'high', 'jobs.lever.co/palantir'),
  C('OpenAI', 'ashby', 'high', 'jobs.ashbyhq.com/openai'),
  C('Notion', 'ashby', 'high', 'jobs.ashbyhq.com/notion'),
  C('Ramp', 'ashby', 'medium', 'Ashby job board'),
];
