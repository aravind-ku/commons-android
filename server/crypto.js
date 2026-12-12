const crypto = require('crypto');

const hex = process.env.ENCRYPTION_KEY || '';
if (!/^[0-9a-f]{64}$/i.test(hex)) {
  console.error('ENCRYPTION_KEY is missing or invalid. Run "npm run genkey" and put the result in .env');
  process.exit(1);
}
const key = Buffer.from(hex, 'hex');

// AES-256-GCM: output = base64(iv[12] + authTag[16] + ciphertext)
exports.encrypt = (text) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString('base64');
};

exports.decrypt = (b64) => {
  const buf = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
};

exports.randomToken = () => crypto.randomBytes(32).toString('base64url');
exports.hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
