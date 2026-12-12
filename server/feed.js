// Instagram-style posts: photos and videos in a swipeable carousel, filters, likes, comments, saves, profiles
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('./db');
const { requireAuth } = require('./auth');
const { dropMedia } = require('./social');

const FILTERS = ['none', 'clarendon', 'gingham', 'moon', 'lark', 'reyes', 'juno', 'slumber', 'crema', 'ludwig', 'aden', 'perpetua', 'valencia', 'xpro', 'sepia', 'noir'];
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const tagsOf = (t) => [...new Set([...String(t).matchAll(/(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,32})/gu)].map((m) => m[1].toLowerCase()))].slice(0, 15);

const POST = `SELECT p.id, p.caption, p.location, p.filter, p.created_at AS createdAt, u.id AS userId, u.username, u.display_name AS displayName,
  (SELECT COUNT(*) FROM ig_likes WHERE post_id = p.id) AS likes,
  (SELECT COUNT(*) FROM ig_comments WHERE post_id = p.id AND deleted = 0) AS comments,
  EXISTS(SELECT 1 FROM ig_likes WHERE post_id = p.id AND user_id = @me) AS liked,
  EXISTS(SELECT 1 FROM ig_saves WHERE post_id = p.id AND user_id = @me) AS saved,
  EXISTS(SELECT 1 FROM follows WHERE follower_id = @me AND followee_id = p.user_id) AS following
  FROM ig_posts p JOIN users u ON u.id = p.user_id`;

function shape(rows, me) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id), by = {};
  db.prepare(`SELECT m.post_id, s.id, s.mime FROM ig_media m JOIN social_media s ON s.id = m.media_id
    WHERE m.post_id IN (${ids.map(() => '?').join(',')}) ORDER BY m.position`).all(...ids)
    .forEach((m) => (by[m.post_id] ??= []).push({ id: m.id, kind: m.mime.startsWith('video/') ? 'video' : 'image', url: `/api/social/media/${m.id}` }));
  return rows.map((r) => ({
    id: r.id, caption: r.caption, location: r.location, filter: r.filter, createdAt: r.createdAt, media: by[r.id] || [],
    likes: r.likes, comments: r.comments, liked: !!r.liked, saved: !!r.saved, following: !!r.following, mine: r.userId === me,
    author: { id: r.userId, username: r.username, displayName: r.displayName },
  }));
}

const router = express.Router();
router.use(requireAuth);
const limit = rateLimit({ windowMs: 60e3, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
router.use((req, res, next) => (req.method === 'GET' ? next() : limit(req, res, next)));

router.post('/posts', (req, res) => {
  const me = req.user.id, b = req.body || {};
  const ids = [...new Set((Array.isArray(b.media) ? b.media : []).map(Number).filter(Number.isInteger))];
  if (!ids.length || ids.length > 10) return res.status(400).json({ error: 'Add 1 to 10 photos or videos.' });
  const files = ids.map((id) => db.prepare('SELECT id FROM social_media WHERE id = ? AND owner_id = ? AND used = 0').get(id, me));
  if (files.some((f) => !f)) return res.status(400).json({ error: 'One of your uploads is missing. Please add it again.' });
  const caption = clip(b.caption, 2200);
  const id = db.transaction(() => {
    const pid = db.prepare('INSERT INTO ig_posts (user_id, caption, location, filter) VALUES (?,?,?,?)')
      .run(me, caption, clip(b.location, 80), FILTERS.includes(b.filter) ? b.filter : 'none').lastInsertRowid;
    const m = db.prepare('INSERT INTO ig_media (post_id, media_id, position) VALUES (?,?,?)'), used = db.prepare('UPDATE social_media SET used = 1 WHERE id = ?');
    ids.forEach((mid, i) => { m.run(pid, mid, i); used.run(mid); });
    const t = db.prepare('INSERT INTO ig_tags (post_id, tag) VALUES (?,?)');
    tagsOf(caption).forEach((tag) => t.run(pid, tag));
    return pid;
  })();
  res.json({ id: Number(id) });
});

router.get('/posts', (req, res) => {
  const me = req.user.id, q = req.query, tab = String(q.tab || 'latest');
  const size = Math.min(30, Math.max(1, Number(q.size) || 6)), p = { me, limit: size + 1, offset: Math.max(0, Number(q.page) || 0) * size };
  const w = ['1 = 1'];
  if (tab === 'following') w.push('(p.user_id IN (SELECT followee_id FROM follows WHERE follower_id = @me) OR p.user_id = @me)');
  if (tab === 'saved') w.push('p.id IN (SELECT post_id FROM ig_saves WHERE user_id = @me)');
  if (q.user) { w.push('u.username = @user'); p.user = clip(q.user, 24); }
  if (q.tag) { w.push('p.id IN (SELECT post_id FROM ig_tags WHERE tag = @tag)'); p.tag = clip(q.tag, 32).toLowerCase().replace(/^#/, ''); }
  const order = tab === 'explore' ? '(likes * 2 + comments * 3) DESC, p.id DESC' : 'p.id DESC';
  const rows = db.prepare(`${POST} WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT @limit OFFSET @offset`).all(p);
  res.json({ posts: shape(rows.slice(0, size), me), more: rows.length > size });
});

router.get('/posts/:id(\\d+)', (req, res) => {
  const row = db.prepare(`${POST} WHERE p.id = @id`).get({ me: req.user.id, id: Number(req.params.id) });
  if (!row) return res.status(404).json({ error: 'Post not found.' });
  res.json(shape([row], req.user.id)[0]);
});

const toggle = (table) => (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM ig_posts WHERE id = ?').get(id)) return res.status(404).json({ error: 'Post not found.' });
  const has = db.prepare(`SELECT 1 FROM ${table} WHERE post_id = ? AND user_id = ?`).get(id, req.user.id);
  db.prepare(has ? `DELETE FROM ${table} WHERE post_id = ? AND user_id = ?` : `INSERT INTO ${table} (post_id, user_id) VALUES (?,?)`).run(id, req.user.id);
  res.json({ on: !has, count: db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE post_id = ?`).get(id).n });
};
router.post('/posts/:id(\\d+)/like', toggle('ig_likes'));
router.post('/posts/:id(\\d+)/save', toggle('ig_saves'));

router.get('/posts/:id(\\d+)/comments', (req, res) => res.json(db.prepare(`SELECT c.id, c.user_id AS userId, u.username, u.display_name AS displayName, c.body, c.created_at AS createdAt
  FROM ig_comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? AND c.deleted = 0 ORDER BY c.id`).all(Number(req.params.id))));

router.post('/posts/:id(\\d+)/comments', (req, res) => {
  const id = Number(req.params.id), body = clip(req.body.body, 500);
  if (!db.prepare('SELECT 1 FROM ig_posts WHERE id = ?').get(id)) return res.status(404).json({ error: 'Post not found.' });
  if (!body) return res.status(400).json({ error: 'Write a comment first.' });
  db.prepare('INSERT INTO ig_comments (post_id, user_id, body) VALUES (?,?,?)').run(id, req.user.id, body);
  res.json({ ok: true });
});

router.delete('/comments/:cid(\\d+)', (req, res) => {
  const c = db.prepare('SELECT c.id, c.user_id, p.user_id AS owner FROM ig_comments c JOIN ig_posts p ON p.id = c.post_id WHERE c.id = ?').get(Number(req.params.cid));
  if (!c || (c.user_id !== req.user.id && c.owner !== req.user.id)) return res.status(404).json({ error: 'Comment not found.' });
  db.prepare('UPDATE ig_comments SET deleted = 1 WHERE id = ?').run(c.id);
  res.json({ ok: true });
});

router.delete('/posts/:id(\\d+)', (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT id FROM ig_posts WHERE id = ? AND user_id = ?').get(id, req.user.id);
  if (!p) return res.status(404).json({ error: 'Post not found.' });
  const files = db.prepare('SELECT media_id FROM ig_media WHERE post_id = ?').all(id);
  db.prepare('DELETE FROM ig_posts WHERE id = ?').run(id);
  files.forEach((f) => dropMedia(f.media_id));
  res.json({ ok: true });
});

router.get('/users/:username', (req, res) => {
  const u = db.prepare('SELECT id, username, display_name AS displayName, bio FROM users WHERE username = ?').get(String(req.params.username));
  if (!u) return res.status(404).json({ error: 'Profile not found.' });
  const n = (sql) => db.prepare(sql).get(u.id).n;
  res.json({ ...u, posts: n('SELECT COUNT(*) AS n FROM ig_posts WHERE user_id = ?'), followers: n('SELECT COUNT(*) AS n FROM follows WHERE followee_id = ?'),
    following: n('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?'),
    isFollowing: !!db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND followee_id = ?').get(req.user.id, u.id), mine: u.id === req.user.id });
});

router.get('/tags/trending', (req, res) => res.json(db.prepare(`SELECT tag, COUNT(*) AS n FROM ig_tags GROUP BY tag ORDER BY n DESC, MAX(post_id) DESC LIMIT 12`).all()));

module.exports = router;
