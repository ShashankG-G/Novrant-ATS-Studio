'use strict';
/** Sends the 6-digit codes. SMTP via nodemailer (SMTP_URL or SMTP_HOST/PORT/USER/PASS). In dev without SMTP the code is printed to the console. */
function createMailer(env = process.env) {
  const configured = !!(env.SMTP_URL || env.SMTP_HOST);
  let transport;
  if (configured) { const nm = require('nodemailer'); transport = env.SMTP_URL ? nm.createTransport(env.SMTP_URL) : nm.createTransport({ host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 587), secure: Number(env.SMTP_PORT) === 465, auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined, requireTLS: Number(env.SMTP_PORT) !== 465 }); }
  return { configured, async send({ to, subject, text }) {
    if (!transport) { if (env.NODE_ENV === 'production') throw new Error('email_not_configured'); console.log(`[dev mail] to=${to} subject="${subject}"\n${text}`); return; }
    await transport.sendMail({ from: env.MAIL_FROM || env.SMTP_USER, to, subject, text });
  } };
}
module.exports = { createMailer };
