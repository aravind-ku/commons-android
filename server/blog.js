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
const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' };

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (q, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (IMG[f.mimetype] || '')),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (q, f, cb) => (IMG[f.mimetype] ? cb(null, true) : cb(new Error('Use a JPG, PNG, GIF or WebP image.'))),
});

const MEDIA = { ...IMG, 'video/mp4': '.mp4', 'video/webm': '.webm' };
const mediaUpload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (q, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (MEDIA[f.mimetype] || '')),
  }),
  limits: { fileSize: 40 * 1024 * 1024, files: 1 },
  fileFilter: (q, f, cb) => (MEDIA[f.mimetype] ? cb(null, true) : cb(new Error('Use a JPG, PNG, GIF or WebP image, or an MP4 or WebM video.'))),
});

function looksLikeImage(file) {
  const fd = fs.openSync(file.path, 'r');
  const b = Buffer.alloc(12);
  fs.readSync(fd, b, 0, 12, 0);
  fs.closeSync(fd);
  const s = b.toString('latin1');
  return {
    'image/jpeg': b[0] === 0xff && b[1] === 0xd8,
    'image/png': s.startsWith('\x89PNG'),
    'image/gif': s.startsWith('GIF8'),
    'image/webp': s.startsWith('RIFF') && s.slice(8, 12) === 'WEBP',
    'video/mp4': s.slice(4, 8) === 'ftyp',
    'video/webm': b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3,
  }[file.mimetype];
}

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const TAG_OK = /^[\p{L}\p{N}_-]{2,30}$/u;

// Every article row the app needs, with the viewer (@me) baked in
const CARD = `SELECT p.id, p.title, p.subtitle, p.body, p.series, p.status, p.cover_id AS coverId,
  p.published_at AS publishedAt, p.updated_at AS updatedAt, p.views,
  u.id AS authorId, u.username, u.display_name AS displayName, u.bio AS authorBio,
  (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes,
  (SELECT COUNT(*) FROM comments WHERE post_id = p.id AND deleted = 0) AS comments,
  EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = @me) AS liked,
  EXISTS(SELECT 1 FROM bookmarks WHERE post_id = p.id AND user_id = @me) AS bookmarked
  FROM posts p JOIN users u ON u.id = p.author_id`;

function card(r, full) {
  const text = r.body.replace(/```[\s\S]*?```/g, ' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*`_~-]/g, '').replace(/\s+/g, ' ').trim();
  const o = {
    id: r.id, title: r.title, subtitle: r.subtitle, excerpt: text.slice(0, 180), series: r.series, status: r.status,
    coverId: r.coverId, publishedAt: r.publishedAt, updatedAt: r.updatedAt, views: r.views,
    likes: r.likes, comments: r.comments, liked: !!r.liked, bookmarked: !!r.bookmarked,
    readMins: Math.max(1, Math.ceil((text ? text.split(' ').length : 0) / 220)),
    authorId: r.authorId, author: { id: r.authorId, username: r.username, displayName: r.displayName },
  };
  return full ? { ...o, body: r.body } : o;
}

function withTags(list) {
  if (!list.length) return list;
  const ids = list.map((p) => p.id);
  const rows = db.prepare(`SELECT post_id, tag FROM post_tags WHERE post_id IN (${ids.map(() => '?').join(',')}) ORDER BY tag`).all(...ids);
  const by = {};
  rows.forEach((x) => (by[x.post_id] ??= []).push(x.tag));
  return list.map((p) => ({ ...p, tags: by[p.id] || [] }));
}

const post = (id, uid) => db.prepare('SELECT id, author_id, status FROM posts WHERE id = ?').get(id);
const canSee = (p, uid) => p && (p.status === 'published' || p.author_id === uid);

const router = express.Router();
router.use(requireAuth);
const writeLimit = rateLimit({ windowMs: 60e3, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'You are doing that too fast. Try again in a minute.' } });
router.use((req, res, next) => (req.method === 'GET' ? next() : writeLimit(req, res, next)));

// ---------- Feed, search and tags ----------
router.get('/feed', (req, res) => {
  const tab = String(req.query.tab || 'latest');
  const prm = { me: req.user.id, limit: 11, offset: Math.max(0, Number(req.query.page) || 0) * 10 };
  const w = ["p.status = 'published'"];
  if (tab === 'following') w.push('p.author_id IN (SELECT followee_id FROM follows WHERE follower_id = @me)');
  if (tab === 'bookmarks') w.push('p.id IN (SELECT post_id FROM bookmarks WHERE user_id = @me)');
  if (req.query.tag) { w.push('p.id IN (SELECT post_id FROM post_tags WHERE tag = @tag)'); prm.tag = clip(req.query.tag, 30).toLowerCase(); }
  if (req.query.author) { w.push('u.username = @author'); prm.author = clip(req.query.author, 24); }
  const q = clip(req.query.q, 60).replace(/[%_\\]/g, '');
  if (q) {
    w.push('(p.title LIKE @q OR p.subtitle LIKE @q OR p.body LIKE @q OR p.id IN (SELECT post_id FROM post_tags WHERE tag = @exact))');
    prm.q = `%${q}%`; prm.exact = q.toLowerCase().replace(/^#/, '');
  }
  let order = 'p.published_at DESC, p.id DESC';
  if (tab === 'trending') {
    w.push("p.published_at > datetime('now', '-30 day')");
    order = '(likes * 3 + comments * 2 + p.views * 0.2) DESC, p.published_at DESC';
  }
  const rows = db.prepare(`${CARD} WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT @limit OFFSET @offset`).all(prm);
  res.json({ posts: withTags(rows.slice(0, 10).map((r) => card(r))), more: rows.length > 10 });
});

router.get('/mine', (req, res) => {
  const rows = db.prepare(`${CARD} WHERE p.author_id = @me ORDER BY p.updated_at DESC`).all({ me: req.user.id });
  res.json(withTags(rows.map((r) => card(r))));
});

router.get('/tags/popular', (req, res) => res.json(db.prepare(`SELECT t.tag, COUNT(*) AS n FROM post_tags t
  JOIN posts p ON p.id = t.post_id WHERE p.status = 'published' GROUP BY t.tag ORDER BY n DESC, t.tag LIMIT 15`).all()));

// ---------- Articles ----------
router.get('/posts/:id', (req, res) => {
  const me = req.user.id;
  const row = db.prepare(`${CARD} WHERE p.id = @id`).get({ me, id: Number(req.params.id) });
  if (!row || (row.status !== 'published' && row.authorId !== me)) return res.status(404).json({ error: 'Article not found.' });
  if (row.status === 'published' && row.authorId !== me) {
    db.prepare('UPDATE posts SET views = views + 1 WHERE id = ?').run(row.id);
    row.views += 1;
  }
  const [p] = withTags([card(row, true)]);
  p.authorBio = row.authorBio;
  p.following = !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(me, row.authorId);
  p.followers = db.prepare('SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?').get(row.authorId).n;
  p.seriesPosts = row.series
    ? db.prepare("SELECT id, title FROM posts WHERE author_id = ? AND series = ? AND status = 'published' ORDER BY published_at").all(row.authorId, row.series)
    : [];
  res.json(p);
});

function readPost(b, uid) {
  const tags = [...new Set((Array.isArray(b.tags) ? b.tags : []).map((t) => String(t).trim().toLowerCase().replace(/^#/, '')).filter((t) => TAG_OK.test(t)))].slice(0, 5);
  let coverId = Number(b.coverId) || null;
  if (coverId && !db.prepare('SELECT 1 FROM blog_images WHERE id = ? AND owner_id = ?').get(coverId, uid)) coverId = null;
  return { title: clip(b.title, 150), subtitle: clip(b.subtitle, 200), body: String(b.body ?? '').slice(0, 50000), series: clip(b.series, 80), tags, coverId, publish: !!b.publish };
}

function savePost(id, uid, d) {
  if (d.publish && (!d.title || !d.body.trim())) return { error: 'Add a title and some content before publishing.' };
  const status = d.publish ? 'published' : 'draft';
  db.transaction(() => {
    if (!id) {
      id = db.prepare(`INSERT INTO posts (author_id, title, subtitle, body, series, cover_id, status, published_at)
        VALUES (?,?,?,?,?,?,?, CASE WHEN ? = 'published' THEN CURRENT_TIMESTAMP END)`)
        .run(uid, d.title, d.subtitle, d.body, d.series, d.coverId, status, status).lastInsertRowid;
    } else {
      db.prepare(`UPDATE posts SET title = ?, subtitle = ?, body = ?, series = ?, cover_id = ?, status = ?,
        published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN CURRENT_TIMESTAMP ELSE published_at END,
        updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(d.title, d.subtitle, d.body, d.series, d.coverId, status, status, id);
    }
    db.prepare('DELETE FROM post_tags WHERE post_id = ?').run(id);
    const ins = db.prepare('INSERT INTO post_tags (post_id, tag) VALUES (?,?)');
    d.tags.forEach((t) => ins.run(id, t));
  })();
  return { id: Number(id) };
}

router.post('/posts', (req, res) => {
  const out = savePost(0, req.user.id, readPost(req.body || {}, req.user.id));
  res.status(out.error ? 400 : 200).json(out);
});

router.put('/posts/:id', (req, res) => {
  const id = Number(req.params.id), p = post(id);
  if (!p || p.author_id !== req.user.id) return res.status(404).json({ error: 'Article not found.' });
  const out = savePost(id, req.user.id, readPost(req.body || {}, req.user.id));
  res.status(out.error ? 400 : 200).json(out);
});

router.delete('/posts/:id', (req, res) => {
  const id = Number(req.params.id), p = post(id);
  if (!p || p.author_id !== req.user.id) return res.status(404).json({ error: 'Article not found.' });
  db.prepare('DELETE FROM posts WHERE id = ?').run(id);
  res.json({ ok: true });
});

const toggle = (table) => (req, res) => {
  const id = Number(req.params.id), p = post(id);
  if (!p || p.status !== 'published') return res.status(404).json({ error: 'Article not found.' });
  const has = db.prepare(`SELECT 1 FROM ${table} WHERE post_id = ? AND user_id = ?`).get(id, req.user.id);
  db.prepare(has ? `DELETE FROM ${table} WHERE post_id = ? AND user_id = ?` : `INSERT INTO ${table} (post_id, user_id) VALUES (?,?)`).run(id, req.user.id);
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE post_id = ?`).get(id).n;
  res.json({ on: !has, count: n });
};
router.post('/posts/:id/like', toggle('post_likes'));
router.post('/posts/:id/bookmark', toggle('bookmarks'));

// ---------- Comments ----------
router.get('/posts/:id/comments', (req, res) => {
  const p = post(Number(req.params.id));
  if (!canSee(p, req.user.id)) return res.status(404).json({ error: 'Article not found.' });
  res.json(db.prepare(`SELECT c.id, c.parent_id AS parentId, c.user_id AS userId, u.display_name AS displayName,
    c.body, c.deleted, c.created_at AS createdAt FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ? ORDER BY c.id`).all(p.id).map((c) => ({ ...c, deleted: !!c.deleted, body: c.deleted ? '' : c.body })));
});

router.post('/posts/:id/comments', (req, res) => {
  const p = post(Number(req.params.id));
  if (!p || p.status !== 'published') return res.status(404).json({ error: 'Article not found.' });
  const body = clip(req.body.body, 1000);
  if (!body) return res.status(400).json({ error: 'Write a comment first.' });
  let parent = Number(req.body.parentId) || null;
  if (parent) {
    const pc = db.prepare('SELECT id, parent_id FROM comments WHERE id = ? AND post_id = ?').get(parent, p.id);
    parent = pc ? (pc.parent_id || pc.id) : null; // replies stay one level deep
  }
  db.prepare('INSERT INTO comments (post_id, user_id, parent_id, body) VALUES (?,?,?,?)').run(p.id, req.user.id, parent, body);
  res.json({ ok: true });
});

router.delete('/comments/:id', (req, res) => {
  const c = db.prepare('SELECT c.id, c.user_id, p.author_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?').get(Number(req.params.id));
  if (!c || (c.user_id !== req.user.id && c.author_id !== req.user.id)) return res.status(404).json({ error: 'Comment not found.' });
  db.prepare("UPDATE comments SET deleted = 1, body = '' WHERE id = ?").run(c.id);
  res.json({ ok: true });
});

// ---------- Authors ----------
router.get('/users/:username', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name AS displayName, bio, created_at AS joined FROM users WHERE username = ?').get(String(req.params.username));
  if (!u) return res.status(404).json({ error: 'Author not found.' });
  const n = (sql) => db.prepare(sql).get(u.id).n;
  res.json({
    ...u,
    followers: n('SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?'),
    following: n('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?'),
    articles: n("SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND status = 'published'"),
    isFollowing: !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, u.id),
  });
});

router.post('/users/:id/follow', (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(400).json({ error: 'You cannot follow this person.' });
  const has = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, id);
  db.prepare(has ? 'DELETE FROM follows WHERE follower_id = ? AND followee_id = ?' : 'INSERT INTO follows (follower_id, followee_id) VALUES (?,?)').run(req.user.id, id);
  res.json({ following: !has, followers: db.prepare('SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?').get(id).n });
});

// ---------- Images for covers and article bodies ----------
router.post('/images', (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Images can be up to 5 MB.' : err.message });
    const f = req.file;
    if (!f) return res.status(400).json({ error: 'Choose an image.' });
    if (!looksLikeImage(f)) { fs.unlink(f.path, () => {}); return res.status(400).json({ error: 'That file is not a real image.' }); }
    const id = db.prepare('INSERT INTO blog_images (owner_id, stored_name, mime) VALUES (?,?,?)').run(req.user.id, f.filename, f.mimetype).lastInsertRowid;
    res.json({ id: Number(id), url: `/api/blog/images/${id}` });
  });
});

router.post('/media', (req, res) => {
  mediaUpload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Files can be up to 40 MB. Try a shorter clip.' : err.message });
    const f = req.file;
    if (!f) return res.status(400).json({ error: 'Choose an image or video.' });
    if (!looksLikeImage(f)) { fs.unlink(f.path, () => {}); return res.status(400).json({ error: 'That file does not match its type.' }); }
    const id = db.prepare('INSERT INTO blog_images (owner_id, stored_name, mime) VALUES (?,?,?)').run(req.user.id, f.filename, f.mimetype).lastInsertRowid;
    res.json({ id: Number(id), url: `/api/blog/media/${id}`, kind: f.mimetype.startsWith('video/') ? 'video' : 'image' });
  });
});

router.get(['/images/:id', '/media/:id'], (req, res) => {
  const id = Number(req.params.id);
  const img = db.prepare('SELECT * FROM blog_images WHERE id = ?').get(id);
  // Visible to its owner, or to anyone once it is used in a published article
  const shown = img && (img.owner_id === req.user.id || db.prepare(`SELECT 1 FROM posts WHERE status = 'published'
    AND (cover_id = @id OR instr(body, '/api/blog/images/' || CAST(@id AS INTEGER) || ')') > 0 OR instr(body, '/api/blog/media/' || CAST(@id AS INTEGER) || ')') > 0)`).get({ id }));
  if (!shown) return res.status(404).end();
  res.set({ 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
  res.sendFile(path.join(UPLOADS, img.stored_name));
});

module.exports = router;
