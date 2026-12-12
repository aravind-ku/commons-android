// Status (24-hour stories) and Reels (short videos)
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { requireAuth } = require('./auth');

const UPLOADS = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });
const TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'video/webm': '.webm' };

const upload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (q, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (TYPES[f.mimetype] || '')) }),
  limits: { fileSize: 50 * 1024 * 1024, files: 1 },
  fileFilter: (q, f, cb) => (TYPES[f.mimetype] ? cb(null, true) : cb(new Error('Use a JPG, PNG, GIF or WebP photo, or an MP4 or WebM video.'))),
});

function realType(file) { // check the file's real header, not just what the browser says
  const fd = fs.openSync(file.path, 'r');
  const b = Buffer.alloc(12);
  fs.readSync(fd, b, 0, 12, 0);
  fs.closeSync(fd);
  const s = b.toString('latin1');
  return {
    'image/jpeg': b[0] === 0xff && b[1] === 0xd8, 'image/png': s.startsWith('\x89PNG'), 'image/gif': s.startsWith('GIF8'),
    'image/webp': s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP', 'video/mp4': s.slice(4, 8) === 'ftyp',
    'video/webm': b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  }[file.mimetype];
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);

function dropMedia(id) {
  const m = id && db.prepare('SELECT stored_name FROM social_media WHERE id = ?').get(id);
  if (!m) return;
  db.prepare('DELETE FROM social_media WHERE id = ?').run(id);
  fs.unlink(path.join(UPLOADS, m.stored_name), () => {});
}

function purge() { // expired status posts disappear, and their files are deleted
  for (const s of db.prepare("SELECT id, media_id FROM stories WHERE expires_at <= datetime('now')").all()) {
    db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
    dropMedia(s.media_id);
  }
}

function claim(id, uid, video) { // an uploaded file the user owns and hasn't used yet
  const m = db.prepare('SELECT * FROM social_media WHERE id = ? AND owner_id = ? AND used = 0').get(Number(id), uid);
  return m && m.mime.startsWith('video/') === video ? m : null;
}

const router = express.Router();
const guarded = ['/status', '/reels', '/social'];
router.use(guarded, requireAuth);
const limit = rateLimit({ windowMs: 60e3, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
router.use(guarded, (req, res, next) => (req.method === 'GET' ? next() : limit(req, res, next)));

// ---------- Uploads ----------
router.post('/social/upload', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is over 50 MB. Try a shorter clip.' : err.message });
    const f = req.file;
    if (!f) return res.status(400).json({ error: 'Choose a photo or video.' });
    if (!realType(f)) { fs.unlink(f.path, () => {}); return res.status(400).json({ error: 'That file does not match its type.' }); }
    const id = db.prepare('INSERT INTO social_media (owner_id, stored_name, mime) VALUES (?,?,?)').run(req.user.id, f.filename, f.mimetype).lastInsertRowid;
    res.json({ id: Number(id), kind: f.mimetype.startsWith('video/') ? 'video' : 'image' });
  });
});

router.get('/social/media/:id', (req, res) => {
  const id = Number(req.params.id);
  const m = db.prepare('SELECT * FROM social_media WHERE id = ?').get(id);
  const ok = m && (m.owner_id === req.user.id || db.prepare(`SELECT 1 FROM stories WHERE media_id = @id AND expires_at > datetime('now')
    UNION ALL SELECT 1 FROM reels WHERE media_id = @id
    UNION ALL SELECT 1 FROM ig_media WHERE media_id = @id LIMIT 1`).get({ id }));
  if (!ok) return res.status(404).end();
  res.set({ 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
  res.sendFile(path.join(UPLOADS, m.stored_name)); // supports range requests, so videos can seek
});

// ---------- Status ----------
router.post('/status', (req, res) => {
  const me = req.user.id, kind = req.body.kind, text = clip(req.body.text, 300);
  let mediaId = null, bg = 0;
  if (kind === 'text') {
    if (!text) return res.status(400).json({ error: 'Write something first.' });
    bg = Math.min(5, Math.max(0, Number(req.body.bg) || 0));
  } else if (kind === 'image' || kind === 'video') {
    const m = claim(req.body.mediaId, me, kind === 'video');
    if (!m) return res.status(400).json({ error: 'Upload a photo or video first.' });
    mediaId = m.id;
    db.prepare('UPDATE social_media SET used = 1 WHERE id = ?').run(m.id);
  } else return res.status(400).json({ error: 'Choose photo, video or text.' });
  const id = db.prepare("INSERT INTO stories (user_id, kind, media_id, text, bg, expires_at) VALUES (?,?,?,?,?, datetime('now','+24 hours'))")
    .run(me, kind, mediaId, text, bg).lastInsertRowid;
  res.json({ id: Number(id) });
});

router.get('/status', (req, res) => {
  const me = req.user.id;
  const rows = db.prepare(`SELECT s.id, s.kind, s.media_id AS mediaId, s.text, s.bg, s.created_at AS createdAt,
    u.id AS userId, u.username, u.display_name AS displayName,
    EXISTS(SELECT 1 FROM story_views v WHERE v.story_id = s.id AND v.viewer_id = @me) AS seen,
    (SELECT COUNT(*) FROM story_views v WHERE v.story_id = s.id) AS views
    FROM stories s JOIN users u ON u.id = s.user_id WHERE s.expires_at > datetime('now') ORDER BY s.id`).all({ me });
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.userId)) by.set(r.userId, { user: { id: r.userId, username: r.username, displayName: r.displayName }, stories: [] });
    by.get(r.userId).stories.push({ id: r.id, kind: r.kind, url: r.mediaId ? `/api/social/media/${r.mediaId}` : null, text: r.text, bg: r.bg,
      createdAt: r.createdAt, seen: !!r.seen || r.userId === me, views: r.views });
  }
  const groups = [...by.values()].map((g) => ({ ...g, allSeen: g.stories.every((s) => s.seen) }));
  res.json({
    mine: groups.find((g) => g.user.id === me) || null,
    others: groups.filter((g) => g.user.id !== me).sort((a, b) => a.allSeen - b.allSeen || b.stories.at(-1).id - a.stories.at(-1).id),
  });
});

router.post('/status/:id/view', (req, res) => {
  const s = db.prepare("SELECT id, user_id FROM stories WHERE id = ? AND expires_at > datetime('now')").get(Number(req.params.id));
  if (!s) return res.status(404).json({ error: 'This status has expired.' });
  if (s.user_id !== req.user.id) db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?,?)').run(s.id, req.user.id);
  res.json({ ok: true });
});

router.get('/status/:id/viewers', (req, res) => {
  const s = db.prepare('SELECT id FROM stories WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!s) return res.status(404).json({ error: 'Not found.' });
  res.json(db.prepare(`SELECT u.id, u.display_name AS displayName, v.viewed_at AS viewedAt FROM story_views v
    JOIN users u ON u.id = v.viewer_id WHERE v.story_id = ? ORDER BY v.viewed_at DESC`).all(s.id));
});

router.delete('/status/:id', (req, res) => {
  const s = db.prepare('SELECT id, media_id FROM stories WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!s) return res.status(404).json({ error: 'Not found.' });
  db.prepare('DELETE FROM stories WHERE id = ?').run(s.id);
  dropMedia(s.media_id);
  res.json({ ok: true });
});

// ---------- Reels ----------
const REEL = `SELECT r.id, r.caption, r.views, r.created_at AS createdAt, r.media_id AS mediaId,
  u.id AS userId, u.username, u.display_name AS displayName,
  (SELECT COUNT(*) FROM reel_likes WHERE reel_id = r.id) AS likes,
  (SELECT COUNT(*) FROM reel_comments WHERE reel_id = r.id AND deleted = 0) AS comments,
  EXISTS(SELECT 1 FROM reel_likes WHERE reel_id = r.id AND user_id = @me) AS liked,
  EXISTS(SELECT 1 FROM follows WHERE follower_id = @me AND followee_id = r.user_id) AS following
  FROM reels r JOIN users u ON u.id = r.user_id`;
const shape = (r, me) => ({
  id: r.id, caption: r.caption, views: r.views, createdAt: r.createdAt, url: `/api/social/media/${r.mediaId}`,
  likes: r.likes, comments: r.comments, liked: !!r.liked, following: !!r.following, mine: r.userId === me,
  author: { id: r.userId, username: r.username, displayName: r.displayName },
});

router.post('/reels', (req, res) => {
  const m = claim(req.body.mediaId, req.user.id, true);
  if (!m) return res.status(400).json({ error: 'Upload a video first (MP4 or WebM).' });
  db.prepare('UPDATE social_media SET used = 1 WHERE id = ?').run(m.id);
  const id = db.prepare('INSERT INTO reels (user_id, media_id, caption) VALUES (?,?,?)').run(req.user.id, m.id, clip(req.body.caption, 300)).lastInsertRowid;
  res.json({ id: Number(id) });
});

router.get('/reels', (req, res) => {
  const me = req.user.id, before = Number(req.query.before) || 1e15, start = Number(req.query.start) || 0;
  let rows = db.prepare(`${REEL} WHERE r.id < @before ORDER BY r.id DESC LIMIT 6`).all({ me, before });
  if (start && before === 1e15) { // opened from a shared link: show that reel first
    const one = db.prepare(`${REEL} WHERE r.id = @start`).get({ me, start });
    if (one) rows = [one, ...rows.filter((r) => r.id !== one.id)];
  }
  res.json({ reels: rows.map((r) => shape(r, me)), more: rows.length >= 6 });
});

router.post('/reels/:id/like', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM reels WHERE id = ?').get(id)) return res.status(404).json({ error: 'Reel not found.' });
  const has = db.prepare('SELECT 1 FROM reel_likes WHERE reel_id = ? AND user_id = ?').get(id, req.user.id);
  db.prepare(has ? 'DELETE FROM reel_likes WHERE reel_id = ? AND user_id = ?' : 'INSERT INTO reel_likes (reel_id, user_id) VALUES (?,?)').run(id, req.user.id);
  res.json({ on: !has, count: db.prepare('SELECT COUNT(*) AS n FROM reel_likes WHERE reel_id = ?').get(id).n });
});

router.post('/reels/:id/view', (req, res) => {
  db.prepare('UPDATE reels SET views = views + 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

router.get('/reels/:id/comments', (req, res) => {
  res.json(db.prepare(`SELECT c.id, c.user_id AS userId, u.display_name AS displayName, c.body, c.deleted, c.created_at AS createdAt
    FROM reel_comments c JOIN users u ON u.id = c.user_id WHERE c.reel_id = ? ORDER BY c.id`).all(Number(req.params.id))
    .filter((c) => !c.deleted).map(({ deleted, ...c }) => c));
});

router.post('/reels/:id/comments', (req, res) => {
  const id = Number(req.params.id), body = clip(req.body.body, 500);
  if (!db.prepare('SELECT 1 FROM reels WHERE id = ?').get(id)) return res.status(404).json({ error: 'Reel not found.' });
  if (!body) return res.status(400).json({ error: 'Write a comment first.' });
  db.prepare('INSERT INTO reel_comments (reel_id, user_id, body) VALUES (?,?,?)').run(id, req.user.id, body);
  res.json({ ok: true });
});

router.delete('/reels/comments/:cid', (req, res) => {
  const c = db.prepare('SELECT c.id, c.user_id, r.user_id AS owner FROM reel_comments c JOIN reels r ON r.id = c.reel_id WHERE c.id = ?').get(Number(req.params.cid));
  if (!c || (c.user_id !== req.user.id && c.owner !== req.user.id)) return res.status(404).json({ error: 'Comment not found.' });
  db.prepare('UPDATE reel_comments SET deleted = 1 WHERE id = ?').run(c.id);
  res.json({ ok: true });
});

router.delete('/reels/:id', (req, res) => {
  const r = db.prepare('SELECT id, media_id FROM reels WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!r) return res.status(404).json({ error: 'Reel not found.' });
  db.prepare('DELETE FROM reels WHERE id = ?').run(r.id);
  dropMedia(r.media_id);
  res.json({ ok: true });
});

module.exports = router;
module.exports.purge = purge;
module.exports.dropMedia = dropMedia;
