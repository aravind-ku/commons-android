const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const chat = require('./chat');
const { encrypt, decrypt } = require('./crypto');
const { requireAuth } = require('./auth');

const UPLOADS = path.join(__dirname, '..', 'uploads'); // outside /public: only reachable through /api/files
fs.mkdirSync(UPLOADS, { recursive: true });

const TYPES = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
  'video/mp4': '.mp4', 'video/webm': '.webm',
};

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOADS,
    filename: (req, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + (TYPES[f.mimetype] || '')),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) =>
    TYPES[f.mimetype] ? cb(null, true) : cb(new Error('Only JPG, PNG, GIF, WebP, MP4 and WebM files are allowed.')),
});

// Check the file's real header, not just the type the browser claims
function looksValid(file) {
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

module.exports = (io) => {
  const r = express.Router();
  r.use(requireAuth);

  const announce = (c, userIds) => userIds.forEach((uid) => {
    io.in(`user:${uid}`).socketsJoin(`conv:${c.id}`);
    io.to(`user:${uid}`).emit('conversation:new', chat.describe(c, uid));
  });

  // ---- Members ----
  r.get('/users', (req, res) => {
    const q = clip(req.query.q, 40).replace(/[%_\\]/g, '');
    if (q.length < 2) return res.json([]);
    res.json(db.prepare(`SELECT id, username, display_name AS displayName FROM users
      WHERE id != ? AND (username LIKE ? OR display_name LIKE ?) LIMIT 20`).all(req.user.id, `%${q}%`, `%${q}%`));
  });

  // ---- Conversations ----
  r.get('/conversations', (req, res) => res.json(chat.listFor(req.user.id)));

  r.post('/conversations/dm', (req, res) => {
    const other = Number(req.body.userId);
    if (!Number.isInteger(other) || other === req.user.id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(other))
      return res.status(400).json({ error: 'Choose another member.' });
    const key = [req.user.id, other].sort((a, b) => a - b).join(':');
    let c = db.prepare('SELECT * FROM conversations WHERE dm_key = ?').get(key);
    if (!c) {
      const id = db.transaction(() => {
        const cid = db.prepare("INSERT INTO conversations (type, dm_key, created_by) VALUES ('dm', ?, ?)").run(key, req.user.id).lastInsertRowid;
        const ins = db.prepare('INSERT INTO members (conversation_id, user_id) VALUES (?,?)');
        ins.run(cid, req.user.id); ins.run(cid, other);
        return cid;
      })();
      c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
      announce(c, [req.user.id, other]);
    }
    res.json(chat.describe(c, req.user.id));
  });

  r.post('/conversations/group', (req, res) => {
    const name = clip(req.body.name, 60);
    if (!name) return res.status(400).json({ error: 'Give the group a name.' });
    const ids = [...new Set((Array.isArray(req.body.memberIds) ? req.body.memberIds : []).map(Number).filter(Number.isInteger))].slice(0, 200);
    const valid = ids.filter((id) => id !== req.user.id && db.prepare('SELECT 1 FROM users WHERE id = ?').get(id));
    if (!valid.length) return res.status(400).json({ error: 'Add at least one other member.' });
    const id = db.transaction(() => {
      const cid = db.prepare("INSERT INTO conversations (type, name, created_by) VALUES ('group', ?, ?)").run(name, req.user.id).lastInsertRowid;
      const ins = db.prepare('INSERT INTO members (conversation_id, user_id, role) VALUES (?,?,?)');
      ins.run(cid, req.user.id, 'admin');
      valid.forEach((u) => ins.run(cid, u, 'member'));
      return cid;
    })();
    const c = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    announce(c, [req.user.id, ...valid]);
    res.json(chat.describe(c, req.user.id));
  });

  // ---- Messages and media ----
  r.get('/conversations/:id/messages', (req, res) => {
    const cid = Number(req.params.id);
    if (!chat.isMember(cid, req.user.id)) return res.status(403).json({ error: 'You are not in this conversation.' });
    res.json(chat.history(cid, Number(req.query.before) || 0));
  });

  r.post('/conversations/:id/upload', (req, res) => {
    const cid = Number(req.params.id);
    if (!chat.isMember(cid, req.user.id)) return res.status(403).json({ error: 'You are not in this conversation.' });
    upload.single('file')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'That file is larger than 25 MB.' : err.message });
      const f = req.file;
      if (!f) return res.status(400).json({ error: 'Choose a photo or video to send.' });
      if (!looksValid(f)) { fs.unlink(f.path, () => {}); return res.status(400).json({ error: 'That file does not match its type.' }); }
      const fid = db.prepare('INSERT INTO files (conversation_id, owner_id, stored_name, original_name, mime, size) VALUES (?,?,?,?,?,?)')
        .run(cid, req.user.id, f.filename, path.basename(f.originalname).slice(0, 120), f.mimetype, f.size).lastInsertRowid;
      const msg = chat.saveMessage(cid, req.user.id, clip(req.body.caption, 500), fid, Number(req.body.replyTo) || null);
      io.to(`conv:${cid}`).emit('message:new', msg);
      res.json({ ok: true });
    });
  });

  r.get('/files/:id', (req, res) => {
    const f = db.prepare('SELECT * FROM files WHERE id = ?').get(Number(req.params.id));
    if (!f || !chat.isMember(f.conversation_id, req.user.id)) return res.status(404).end();
    res.set({ 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
    res.sendFile(path.join(UPLOADS, f.stored_name)); // supports range requests, so videos can seek
  });

  // ---- Hashtags (searches only your own conversations) ----
  r.get('/hashtags/trending', (req, res) => res.json(chat.trending(req.user.id)));
  r.get('/hashtags/:tag', (req, res) => {
    const tag = String(req.params.tag).toLowerCase();
    if (!/^[\p{L}\p{N}_]{2,32}$/u.test(tag)) return res.json([]);
    const titles = Object.fromEntries(chat.listFor(req.user.id).map((c) => [c.id, c.title]));
    res.json(chat.byTag(req.user.id, tag).map((m) => ({ ...m, conversation: titles[m.conversationId] || '' })));
  });

  // ---- Profile and private vault ----
  r.get('/profile', (req, res) => {
    const row = db.prepare('SELECT data FROM vault WHERE user_id = ?').get(req.user.id);
    res.json({ username: req.user.username, displayName: req.user.display_name, bio: req.user.bio,
      vault: row ? JSON.parse(decrypt(row.data)) : {} });
  });

  r.put('/profile', (req, res) => {
    const b = req.body || {}, v = b.vault || {};
    const displayName = clip(b.displayName, 40);
    if (!displayName) return res.status(400).json({ error: 'Display name is required.' });
    db.prepare('UPDATE users SET display_name = ?, bio = ? WHERE id = ?').run(displayName, clip(b.bio, 200), req.user.id);
    const vault = { fullName: clip(v.fullName, 80), phone: clip(v.phone, 30), address: clip(v.address, 200), notes: clip(v.notes, 2000) };
    db.prepare('INSERT INTO vault (user_id, data) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data')
      .run(req.user.id, encrypt(JSON.stringify(vault)));
    res.json({ ok: true });
  });

  return r;
};
