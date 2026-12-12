const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { parse, serialize } = require('cookie');
const db = require('./db');
const { randomToken, hash } = require('./crypto');
const { sendVerification } = require('./codes');
const tf = require('./twofa');

const COOKIE = 'sid';
const DAYS = Number(process.env.SESSION_DAYS) || 7;
// HTTPS_ONLY=1 adds Secure cookies and HSTS. It defaults to on in production; set HTTPS_ONLY=0 to test over plain http (e.g. Docker on localhost).
const prod = process.env.HTTPS_ONLY ? process.env.HTTPS_ONLY === '1' : process.env.NODE_ENV === 'production';
const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: prod, path: '/' };

function createSession(res, userId) {
  const token = randomToken(); // only a hash of this is stored in the database
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)')
    .run(hash(token), userId, Date.now() + DAYS * 864e5);
  res.setHeader('Set-Cookie', serialize(COOKIE, token, { ...cookieOpts, maxAge: DAYS * 86400 }));
}

function userFromCookieHeader(header) {
  const token = parse(header || '')[COOKIE];
  if (!token) return null;
  const h = hash(token);
  const row = db.prepare(`SELECT u.id, u.username, u.display_name, u.bio, u.email, u.email_verified AS emailVerified, u.role, u.company_id AS companyId, u.totp_enabled AS totpEnabled, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(h);
  if (!row) return null;
  if (row.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h);
    return null;
  }
  return { ...row, sessionHash: h };
}

function requireAuth(req, res, next) {
  const user = userFromCookieHeader(req.headers.cookie);
  if (!user) return res.status(401).json({ error: 'Please sign in.' });
  req.user = user;
  next();
}

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' },
});

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12); // keeps login timing the same for unknown users
const publicUser = (u) => ({ id: u.id, username: u.username, displayName: u.display_name, email: u.email || null,
  emailVerified: !!(u.emailVerified ?? u.email_verified), role: u.role, totpEnabled: !!(u.totpEnabled ?? u.totp_enabled) });
const router = express.Router();

router.post('/register', limiter, async (req, res) => {
  const { username, password, displayName, inviteCode } = req.body || {};
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  if (process.env.INVITE_CODE && inviteCode !== process.env.INVITE_CODE)
    return res.status(403).json({ error: 'That invite code is not valid.' });
  if (typeof username !== 'string' || !/^[a-z0-9_]{3,24}$/i.test(username))
    return res.status(400).json({ error: 'Username must be 3–24 letters, numbers or underscores.' });
  if (typeof password !== 'string' || password.length < 10 || password.length > 128)
    return res.status(400).json({ error: 'Password must be 10–128 characters.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) return res.status(400).json({ error: 'Enter a valid email address.' });
  const name = String(displayName || username).trim().slice(0, 40) || username;
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const id = db.prepare('INSERT INTO users (username, password_hash, display_name, email) VALUES (?,?,?,?)')
      .run(username, passwordHash, name, email).lastInsertRowid;
    createSession(res, id);
    sendVerification({ id, email }).catch((e) => console.error(e)); // 6-digit code to confirm the email
    res.json({ id, username, displayName: name, email, emailVerified: false, role: 'member', totpEnabled: false });
  } catch (e) {
    if (String(e.code).startsWith('SQLITE_CONSTRAINT'))
      return res.status(409).json({ error: /email/i.test(String(e.message)) ? 'That email is already registered.' : 'That username is taken.' });
    throw e;
  }
});

router.post('/login', limiter, async (req, res) => {
  const { username, password } = req.body || {};
  const user = typeof username === 'string'
    ? db.prepare('SELECT * FROM users WHERE username = ?').get(username) : null;
  const ok = await bcrypt.compare(typeof password === 'string' ? password : '', user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return res.status(401).json({ error: 'Username or password is incorrect.' });
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  if (user.totp_enabled) { // password was right, now ask for the 6-digit code from the authenticator app
    const ticket = randomToken();
    db.prepare('INSERT INTO login_tickets (token_hash, user_id, expires_at) VALUES (?,?,?)').run(hash(ticket), user.id, Date.now() + 5 * 60e3);
    return res.json({ needs2fa: true, ticket });
  }
  createSession(res, user.id); // always a brand-new session on sign-in
  res.json(publicUser(user));
});

router.post('/2fa/login', limiter, (req, res) => {
  const { ticket, code } = req.body || {};
  const row = typeof ticket === 'string' && db.prepare('SELECT * FROM login_tickets WHERE token_hash = ?').get(hash(ticket));
  if (!row || row.expires_at < Date.now()) return res.status(401).json({ error: 'Your sign-in timed out. Please sign in again.' });
  const drop = () => db.prepare('DELETE FROM login_tickets WHERE token_hash = ?').run(row.token_hash);
  if (row.attempts >= 5) { drop(); return res.status(429).json({ error: 'Too many wrong codes. Please sign in again.' }); }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
  if (!user || !tf.verifySecondFactor(user, code)) {
    db.prepare('UPDATE login_tickets SET attempts = attempts + 1 WHERE token_hash = ?').run(row.token_hash);
    return res.status(401).json({ error: 'That code is not correct.' });
  }
  drop();
  createSession(res, user.id);
  res.json(publicUser(user));
});

router.post('/logout', (req, res) => {
  const token = parse(req.headers.cookie || '')[COOKIE];
  if (token) {
    const h = hash(token);
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h);
    req.app.get('io').in(`sess:${h}`).disconnectSockets(true); // close this session's live connections
  }
  res.setHeader('Set-Cookie', serialize(COOKIE, '', { ...cookieOpts, maxAge: 0 }));
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json(publicUser(req.user)));

module.exports = { router, requireAuth, userFromCookieHeader, createSession };
