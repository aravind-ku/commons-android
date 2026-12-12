// Six-digit email codes (verify email, reset password): stored hashed, expire in 15 minutes, 5 tries each
const crypto = require('crypto');
const db = require('./db');
const { hash } = require('./crypto');
const { sendMail } = require('./mailer');

// A code only works for the exact email address it was sent to, so an old address can never confirm a new one
function issue(userId, purpose, email) {
  const row = db.prepare('SELECT sent_at, email FROM email_codes WHERE user_id = ? AND purpose = ?').get(userId, purpose);
  if (row && row.email === email && Date.now() - row.sent_at < 60e3) { const e = new Error('Please wait a minute before asking for another code.'); e.status = 429; throw e; }
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  db.prepare('INSERT OR REPLACE INTO email_codes (user_id, purpose, email, code_hash, expires_at, attempts, sent_at) VALUES (?,?,?,?,?,0,?)')
    .run(userId, purpose, email, hash(code), Date.now() + 15 * 60e3, Date.now());
  return code;
}

function check(userId, purpose, code, email) {
  const row = db.prepare('SELECT * FROM email_codes WHERE user_id = ? AND purpose = ?').get(userId, purpose);
  if (!row || row.email !== email || row.expires_at < Date.now()) return false;
  const drop = () => db.prepare('DELETE FROM email_codes WHERE user_id = ? AND purpose = ?').run(userId, purpose);
  if (row.attempts >= 5) { drop(); return false; }
  const ok = crypto.timingSafeEqual(Buffer.from(hash(String(code || '').trim())), Buffer.from(row.code_hash));
  if (!ok) { db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ? AND purpose = ?').run(userId, purpose); return false; }
  drop();
  return true;
}

const sendVerification = async (u) => sendMail({ to: u.email, subject: 'Your Commons verification code',
  text: `Your verification code is ${issue(u.id, 'verify', u.email)}.\nIt expires in 15 minutes. If you did not ask for this, you can ignore this email.` });
const sendReset = async (u) => sendMail({ to: u.email, subject: 'Reset your Commons password',
  text: `Your password reset code is ${issue(u.id, 'reset', u.email)}.\nIt expires in 15 minutes. If you did not ask for this, ignore this email — your password has not changed.` });

module.exports = { issue, check, sendVerification, sendReset };
