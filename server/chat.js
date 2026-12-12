const fs = require('fs');
const path = require('path');
const db = require('./db');
const { encrypt, decrypt } = require('./crypto');

const UPLOADS = path.join(__dirname, '..', 'uploads');
const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

const isMember = (cid, uid) =>
  !!db.prepare('SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?').get(cid, uid);

const SELECT = `SELECT m.id, m.conversation_id AS conversationId, m.sender_id AS senderId,
  u.display_name AS sender, m.body, m.created_at AS createdAt, m.edited, m.deleted, m.reply_to AS replyTo,
  f.id AS fileId, f.mime, f.original_name AS fileName,
  rm.body AS replyBody, rm.deleted AS replyDeleted, rm.file_id AS replyFile, ru.display_name AS replySender
  FROM messages m
  JOIN users u ON u.id = m.sender_id
  LEFT JOIN files f ON f.id = m.file_id
  LEFT JOIN messages rm ON rm.id = m.reply_to
  LEFT JOIN users ru ON ru.id = rm.sender_id`;

function shape(r, reactions) {
  const gone = !!r.deleted;
  return {
    id: r.id, conversationId: r.conversationId, senderId: r.senderId, sender: r.sender,
    body: gone || !r.body ? '' : decrypt(r.body), createdAt: r.createdAt,
    edited: !!r.edited, deleted: gone,
    file: !gone && r.fileId ? { id: r.fileId, mime: r.mime, name: r.fileName } : null,
    reply: r.replyTo ? {
      id: r.replyTo, sender: r.replySender || '',
      text: r.replyDeleted ? 'Deleted message' : r.replyBody ? decrypt(r.replyBody).slice(0, 80) : r.replyFile ? 'Photo or video' : '',
    } : null,
    reactions: gone ? [] : reactions,
  };
}

function shapeMany(rows) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const rx = db.prepare(`SELECT message_id, emoji, COUNT(*) AS n, GROUP_CONCAT(user_id) AS users FROM reactions
    WHERE message_id IN (${ids.map(() => '?').join(',')}) GROUP BY message_id, emoji`).all(...ids);
  const by = {};
  rx.forEach((x) => (by[x.message_id] ??= []).push({ emoji: x.emoji, count: x.n, users: x.users.split(',').map(Number) }));
  return rows.map((r) => shape(r, by[r.id] || []));
}

const getMessage = (id) => shapeMany([db.prepare(SELECT + ' WHERE m.id = ?').get(id)])[0];

// ---- Hashtags: the tag words are stored in plain text so they can be searched; message text stays encrypted ----
const tagsOf = (text) => [...new Set([...String(text).matchAll(/(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,32})/gu)]
  .map((m) => m[1].toLowerCase()))].slice(0, 10);

function setTags(mid, cid, text) {
  db.prepare('DELETE FROM hashtags WHERE message_id = ?').run(mid);
  const ins = db.prepare('INSERT INTO hashtags (message_id, conversation_id, tag) VALUES (?,?,?)');
  tagsOf(text).forEach((t) => ins.run(mid, cid, t));
}

function saveMessage(cid, uid, body, fileId = null, replyTo = null) {
  if (replyTo && !db.prepare('SELECT 1 FROM messages WHERE id = ? AND conversation_id = ?').get(replyTo, cid)) replyTo = null;
  const id = db.prepare('INSERT INTO messages (conversation_id, sender_id, body, file_id, reply_to) VALUES (?,?,?,?,?)')
    .run(cid, uid, body ? encrypt(body) : '', fileId, replyTo).lastInsertRowid;
  setTags(id, cid, body || '');
  return getMessage(id);
}

const own = (id, uid) => db.prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ? AND deleted = 0').get(id, uid);

function editMessage(id, uid, body) {
  const m = own(id, uid);
  if (!m || (!body && !m.file_id)) return null;
  db.prepare('UPDATE messages SET body = ?, edited = 1 WHERE id = ?').run(body ? encrypt(body) : '', id);
  setTags(id, m.conversation_id, body);
  return getMessage(id);
}

function deleteMessage(id, uid) {
  const m = own(id, uid);
  if (!m) return null;
  if (m.file_id) { // remove the media itself, not just the message
    const f = db.prepare('SELECT stored_name FROM files WHERE id = ?').get(m.file_id);
    db.prepare('UPDATE messages SET file_id = NULL WHERE id = ?').run(id);
    db.prepare('DELETE FROM files WHERE id = ?').run(m.file_id);
    if (f) fs.unlink(path.join(UPLOADS, f.stored_name), () => {});
  }
  db.prepare("UPDATE messages SET deleted = 1, body = '' WHERE id = ?").run(id);
  db.prepare('DELETE FROM hashtags WHERE message_id = ?').run(id);
  db.prepare('DELETE FROM reactions WHERE message_id = ?').run(id);
  return getMessage(id);
}

function toggleReaction(id, uid, emoji) {
  if (!EMOJIS.includes(emoji)) return null;
  const m = db.prepare('SELECT conversation_id FROM messages WHERE id = ? AND deleted = 0').get(id);
  if (!m || !isMember(m.conversation_id, uid)) return null;
  const has = db.prepare('SELECT 1 FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(id, uid, emoji);
  db.prepare(has
    ? 'DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?'
    : 'INSERT INTO reactions (message_id, user_id, emoji) VALUES (?,?,?)').run(id, uid, emoji);
  return getMessage(id);
}

const history = (cid, before) => shapeMany(
  db.prepare(SELECT + ' WHERE m.conversation_id = ? AND m.id < ? ORDER BY m.id DESC LIMIT 50')
    .all(cid, before || 1e15).reverse());

const trending = (uid) => db.prepare(`SELECT h.tag, COUNT(*) AS n FROM hashtags h
  JOIN members m ON m.conversation_id = h.conversation_id WHERE m.user_id = ?
  GROUP BY h.tag ORDER BY n DESC, MAX(h.message_id) DESC LIMIT 14`).all(uid);

const byTag = (uid, tag) => shapeMany(db.prepare(SELECT + ` WHERE m.deleted = 0 AND m.id IN (
  SELECT h.message_id FROM hashtags h JOIN members mm ON mm.conversation_id = h.conversation_id
  WHERE h.tag = ? AND mm.user_id = ?) ORDER BY m.id DESC LIMIT 50`).all(tag, uid));

// ---- Conversation list ----
function last(cid) {
  const r = db.prepare('SELECT body, deleted, created_at FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1').get(cid);
  if (!r) return null;
  return { text: r.deleted ? 'Message deleted' : r.body ? decrypt(r.body).slice(0, 60) : 'Photo or video', at: r.created_at };
}

function describe(c, uid) {
  if (c.type === 'dm') {
    const o = db.prepare(`SELECT u.id, u.display_name FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.conversation_id = ? AND m.user_id != ?`).get(c.id, uid);
    return { id: c.id, type: 'dm', title: o ? o.display_name : 'Former member', userId: o ? o.id : 0, last: last(c.id) };
  }
  const n = db.prepare('SELECT COUNT(*) AS n FROM members WHERE conversation_id = ?').get(c.id).n;
  return { id: c.id, type: 'group', title: c.name, members: n, last: last(c.id) };
}

const listFor = (uid) => db.prepare(`SELECT c.* FROM conversations c JOIN members m ON m.conversation_id = c.id
  WHERE m.user_id = ?
  ORDER BY COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id = c.id), 0) DESC, c.id DESC`)
  .all(uid).map((c) => describe(c, uid));

const contacts = (uid) => db.prepare(`SELECT DISTINCT m2.user_id AS id FROM members m1
  JOIN members m2 ON m1.conversation_id = m2.conversation_id WHERE m1.user_id = ? AND m2.user_id != ?`)
  .all(uid, uid).map((r) => r.id);

module.exports = { isMember, saveMessage, editMessage, deleteMessage, toggleReaction, history, trending, byTag, describe, listFor, contacts };
