// Email verification, two-step verification, password change and reset
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const QRCode = require('qrcode');
const db = require('./db');
const codes = require('./codes');
const tf = require('./twofa');
const { requireAuth, createSession } = require('./auth');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const domainOf = (e) => String(e).split('@')[1].toLowerCase();
const strongEnough = (p) => typeof p === 'string' && p.length >= 10 && p.length <= 128;
const fail = (res, e) => res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong.' });
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' } });
const getUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);

// ---------- Signed out: forgot password ----------
const publicRouter = express.Router();

publicRouter.post('/password/forgot', limiter, async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const u = EMAIL_RE.test(email) && db.prepare('SELECT * FROM users WHERE email = ? AND email_verified = 1').get(email);
  try { if (u) await codes.sendReset(u); } catch (e) { if (e.status !== 429) console.error(e); }
  res.json({ ok: true }); // same answer whether or not the email exists
});

publicRouter.post('/password/reset', limiter, (req, res) => {
  const { email, code, password } = req.body || {};
  if (!strongEnough(password)) return res.status(400).json({ error: 'Password must be 10–128 characters.' });
  const u = db.prepare('SELECT * FROM users WHERE email = ? AND email_verified = 1').get(String(email || '').trim().toLowerCase());
  if (!u || !codes.check(u.id, 'reset', code, u.email)) return res.status(400).json({ error: 'That code is not correct or has expired.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(password, 12), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); // signs out every device
  res.json({ ok: true });
});

// ---------- Signed in ----------
const privateRouter = express.Router();
privateRouter.use(requireAuth);

privateRouter.get('/security', (req, res) => {
  const u = getUser(req.user.id);
  res.json({ email: u.email, emailVerified: !!u.email_verified, totpEnabled: !!u.totp_enabled, role: u.role,
    backupLeft: JSON.parse(u.backup_codes || '[]').length, requireHr2fa: process.env.REQUIRE_HR_2FA === '1' });
});

privateRouter.post('/email', limiter, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 120) return res.status(400).json({ error: 'Enter a valid email address.' });
  const u = getUser(req.user.id);
  if (!bcrypt.compareSync(String(req.body.password || ''), u.password_hash)) return res.status(401).json({ error: 'Your password is not correct.' });
  if (u.role === 'hr' && u.company_id && domainOf(email) !== db.prepare('SELECT domain FROM companies WHERE id = ?').get(u.company_id).domain)
    return res.status(400).json({ error: 'Recruiter accounts must use an email at the company domain.' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?').get(email, u.id)) return res.status(409).json({ error: 'That email is already used by another account.' });
  db.prepare('UPDATE users SET email = ?, email_verified = 0 WHERE id = ?').run(email, u.id);
  try { await codes.sendVerification({ id: u.id, email }); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

privateRouter.post('/email/send', limiter, async (req, res) => {
  const u = getUser(req.user.id);
  if (!u.email) return res.status(400).json({ error: 'Add your email address first.' });
  if (u.email_verified) return res.json({ ok: true });
  try { await codes.sendVerification(u); res.json({ ok: true }); } catch (e) { fail(res, e); }
});

privateRouter.post('/email/verify', limiter, (req, res) => {
  const u = getUser(req.user.id);
  if (!u.email || !codes.check(u.id, 'verify', req.body.code, u.email)) return res.status(400).json({ error: 'That code is not correct or has expired.' });
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(u.id);
  if (u.role === 'hr' && u.company_id) // a verified email at the company's own domain makes the company "verified"
    db.prepare('UPDATE companies SET verified = 1 WHERE id = ? AND domain = ?').run(u.company_id, domainOf(u.email));
  res.json({ ok: true });
});

privateRouter.post('/2fa/setup', limiter, async (req, res) => {
  const u = getUser(req.user.id);
  if (u.totp_enabled) return res.status(400).json({ error: 'Two-step verification is already on.' });
  const secret = tf.newSecret();
  db.prepare('UPDATE users SET totp_pending = ? WHERE id = ?').run(tf.encrypt(secret), u.id);
  const otpauth = tf.uri(u.email || u.username, secret, 'Commons');
  res.json({ secret, otpauth, qr: await QRCode.toDataURL(otpauth, { margin: 1, width: 220 }) });
});

privateRouter.post('/2fa/enable', limiter, (req, res) => {
  const u = getUser(req.user.id);
  if (!u.totp_pending) return res.status(400).json({ error: 'Start the setup again.' });
  if (!tf.verifyTotp(tf.decrypt(u.totp_pending), req.body.code)) return res.status(400).json({ error: 'That code is not correct. Check the time on your phone and try the next code.' });
  const { shown, stored } = tf.makeBackupCodes();
  db.prepare('UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_enabled = 1, backup_codes = ? WHERE id = ?').run(stored, u.id);
  res.json({ ok: true, backupCodes: shown });
});

privateRouter.post('/2fa/disable', limiter, (req, res) => {
  const u = getUser(req.user.id);
  if (!u.totp_enabled) return res.json({ ok: true });
  if (!bcrypt.compareSync(String(req.body.password || ''), u.password_hash) || !tf.verifySecondFactor(u, req.body.code))
    return res.status(401).json({ error: 'Your password or code is not correct.' });
  db.prepare("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled = 0, backup_codes = '[]' WHERE id = ?").run(u.id);
  res.json({ ok: true });
});

privateRouter.post('/password/change', limiter, (req, res) => {
  const u = getUser(req.user.id);
  if (!bcrypt.compareSync(String(req.body.current || ''), u.password_hash)) return res.status(401).json({ error: 'Your current password is not correct.' });
  if (!strongEnough(req.body.next)) return res.status(400).json({ error: 'New password must be 10–128 characters.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(req.body.next, 12), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); // every other device is signed out
  createSession(res, u.id);
  res.json({ ok: true });
});

module.exports = { publicRouter, privateRouter, EMAIL_RE, domainOf };
