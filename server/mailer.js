// Sends email through your SMTP server. If SMTP is not set up yet, the email is printed in this terminal instead,
// so you can still copy the verification code while testing.
let transporter;

function transport() {
  if (!process.env.SMTP_HOST) return null;
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 587;
    transporter = require('nodemailer').createTransport({
      host: process.env.SMTP_HOST, port, secure: port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

async function sendMail({ to, subject, text }) {
  const t = transport();
  if (!t) {
    console.log(`\n┌── EMAIL (SMTP not configured, shown here instead) ──\n│ To: ${to}\n│ Subject: ${subject}\n│ ${text.replace(/\n/g, '\n│ ')}\n└────────────────────────────────────────────\n`);
    return;
  }
  await t.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text });
}

module.exports = { sendMail };
