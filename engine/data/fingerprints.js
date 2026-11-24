'use strict';
/** URL / HTML fingerprints used to identify which ATS powers a careers page. High confidence. */
module.exports = [
  { ats: 'workday', url: [/myworkdayjobs\.com/i, /\.wd\d+\.myworkdayjobs/i, /myworkdaysite\.com/i], html: [/workday\.com\/wday\/asset/i, /wd\d\.myworkday/i, /data-automation-id=/i] },
  { ats: 'taleo', url: [/taleo\.net/i, /\.taleo\./i], html: [/taleo\.net/i, /oracle\.taleo/i] },
  { ats: 'oraclecloud', url: [/oraclecloud\.com\/hcmUI\/CandidateExperience/i, /fa\.[a-z0-9-]+\.oraclecloud\.com/i], html: [/CandidateExperience/i, /oraclecloud\.com\/hcmUI/i] },
  { ats: 'successfactors', url: [/successfactors\.(com|eu)/i, /career\d*\.successfactors/i, /jobs\.sap\.com/i], html: [/successfactors\.(com|eu)/i, /sfsf/i] },
  { ats: 'icims', url: [/icims\.com/i, /careers-[a-z0-9-]+\.icims/i], html: [/icims\.com/i, /icims_content/i] },
  { ats: 'greenhouse', url: [/boards\.greenhouse\.io/i, /job-boards\.greenhouse\.io/i, /greenhouse\.io\/embed/i], html: [/boards\.greenhouse\.io/i, /greenhouse\.io\/embed/i, /gh_jid/i] },
  { ats: 'lever', url: [/jobs\.lever\.co/i, /lever\.co\//i], html: [/jobs\.lever\.co/i, /lever-jobs/i] },
  { ats: 'smartrecruiters', url: [/smartrecruiters\.com/i], html: [/smartrecruiters\.com/i] },
  { ats: 'ashby', url: [/jobs\.ashbyhq\.com/i, /ashbyhq\.com/i], html: [/ashbyhq\.com/i, /ashby_jid/i] },
  { ats: 'brassring', url: [/brassring\.com/i, /kenexa\.com/i], html: [/brassring\.com/i, /kenexa/i] },
  { ats: 'jobvite', url: [/jobs\.jobvite\.com/i, /jobvite\.com/i], html: [/jobvite\.com/i] },
  { ats: 'workable', url: [/apply\.workable\.com/i, /workable\.com/i], html: [/workable\.com/i] },
  { ats: 'phenom', url: [/phenompeople\.com/i, /phenom\.com/i], html: [/phenompeople/i, /phenom-/i] },
  { ats: 'eightfold', url: [/eightfold\.ai/i], html: [/eightfold\.ai/i] },
];
