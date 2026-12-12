// Two-step verification: time-based one-time codes (works with Google Authenticator, Microsoft Authenticator, Authy, 1Password...)
const crypto = require('crypto');
const db = require('./db');
const { hash, encrypt, decrypt } = require('./crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32encode = (buf) => {
  let bits = '', out = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i < bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  return out;
};
const b32decode = (s) => {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
};

function hotp(key, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const o = h[19] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}

const newSecret = () => b32encode(crypto.randomBytes(20));
const codeAt = (secret, at = Date.now()) => hotp(b32decode(secret), Math.floor(at / 30000));

function verifyTotp(secret, code, at = Date.now()) {
  code = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(code)) return false;
  const key = b32decode(secret), step = Math.floor(at / 30000);
  return [-1, 0, 1].some((d) => crypto.timingSafeEqual(Buffer.from(hotp(key, step + d)), Buffer.from(code))); // allows for clock drift
}

const uri = (label, secret, issuer) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(label)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

function makeBackupCodes() {
  const codes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
  return { shown: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`), stored: JSON.stringify(codes.map(hash)) };
}

// A sign-in code from the app, or one of the one-time backup codes
function verifySecondFactor(user, code) {
  if (verifyTotp(decrypt(user.totp_secret), code)) return true;
  const clean = String(code || '').replace(/[\s-]/g, '').toLowerCase();
  if (!/^[0-9a-f]{10}$/.test(clean)) return false;
  const list = JSON.parse(user.backup_codes || '[]'), h = hash(clean), i = list.indexOf(h);
  if (i < 0) return false;
  list.splice(i, 1); // each backup code works once
  db.prepare('UPDATE users SET backup_codes = ? WHERE id = ?').run(JSON.stringify(list), user.id);
  return true;
}

module.exports = { newSecret, codeAt, verifyTotp, uri, makeBackupCodes, verifySecondFactor, encrypt, decrypt };
