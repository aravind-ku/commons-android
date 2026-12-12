require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const helmet = require('helmet');
const { Server } = require('socket.io');
const db = require('./db');
const auth = require('./auth');
const chat = require('./chat');

// HTTPS_ONLY=1 adds Secure cookies and HSTS. It defaults to on in production; set HTTPS_ONLY=0 to test over plain http (e.g. Docker on localhost).
const prod = process.env.HTTPS_ONLY ? process.env.HTTPS_ONLY === '1' : process.env.NODE_ENV === 'production';
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e5 });
app.set('io', io);
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'", 'blob:'], connectSrc: ["'self'"],
      objectSrc: ["'none'"], frameAncestors: ["'none'"],
      upgradeInsecureRequests: prod ? [] : null,
    },
  },
  hsts: prod,
}));
app.use(express.json({ limit: '50kb' }));

const sameHost = (origin, host) => { try { return new URL(origin).host === host; } catch { return false; } };

// CSRF defence (on top of SameSite=Strict cookies): state-changing calls must come from our own pages
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers.origin && !sameHost(req.headers.origin, req.headers.host))
    return res.status(403).json({ error: 'Blocked cross-site request.' });
  if (req.headers['x-requested-with'] !== 'fetch') return res.status(403).json({ error: 'Blocked request.' });
  next();
});

const account = require('./account');
app.use('/api/auth', auth.router);
app.use('/api/auth', account.publicRouter);
app.use('/api/account', account.privateRouter);
app.use('/api/blog', require('./blog'));
app.use('/api/jobs', require('./jobs'));
app.use('/api/feed', require('./feed'));
const social = require('./social');
app.use('/api', social);
app.use('/api', require('./api')(io));
// Code formatter (Prettier) is served from your own server, so no outside websites are needed
app.get(/^\/vendor\/prettier\/(standalone\.js|plugins\/[a-z]+\.js)$/, (req, res) =>
  res.sendFile(path.join(__dirname, '..', 'node_modules', 'prettier', req.params[0]), { maxAge: '7d' }, (err) => err && res.status(404).end()));
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => {
  if (!err.status) console.error(err);
  res.status(err.status || 500).json({ error: err.status ? 'Invalid request.' : 'Something went wrong.' });
});

// ---- Real-time chat ----
io.use((socket, next) => {
  const { origin, host, cookie } = socket.handshake.headers;
  if (origin && !sameHost(origin, host)) return next(new Error('origin'));
  const user = auth.userFromCookieHeader(cookie);
  if (!user) return next(new Error('unauthorized'));
  socket.user = user;
  next();
});

const online = new Map(); // userId -> open connections

io.on('connection', (socket) => {
  const u = socket.user;
  socket.join([`user:${u.id}`, `sess:${u.sessionHash}`]);
  chat.listFor(u.id).forEach((c) => socket.join(`conv:${c.id}`));

  // Online status is only shared with people you have a chat with
  const friends = chat.contacts(u.id);
  online.set(u.id, (online.get(u.id) || 0) + 1);
  if (online.get(u.id) === 1) friends.forEach((id) => io.to(`user:${id}`).emit('presence', { userId: u.id, online: true }));
  socket.emit('presence:list', friends.filter((id) => online.has(id)));
  socket.on('disconnect', () => {
    const n = (online.get(u.id) || 1) - 1;
    if (n > 0) return online.set(u.id, n);
    online.delete(u.id);
    chat.contacts(u.id).forEach((id) => io.to(`user:${id}`).emit('presence', { userId: u.id, online: false }));
  });

  const recent = [];
  const allowed = () => {
    const now = Date.now();
    while (recent.length && now - recent[0] > 10000) recent.shift();
    if (recent.length >= 30) return false;
    recent.push(now);
    return true;
  };
  const on = (event, fn) => socket.on(event, (data, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!allowed()) return reply({ error: 'Slow down a little.' });
    try { fn(data || {}, reply); } catch (e) { console.error(e); reply({ error: 'Something went wrong.' }); }
  });
  const text = (v) => String(v ?? '').trim().slice(0, 2000);
  const changed = (m, reply) => {
    if (!m) return reply({ error: 'That did not work.' });
    io.to(`conv:${m.conversationId}`).emit('message:update', m);
    reply({ ok: true });
  };

  on('message:send', (d, reply) => {
    const cid = Number(d.conversationId), body = text(d.body);
    if (!body || !chat.isMember(cid, u.id)) return reply({ error: 'Message not sent.' });
    io.to(`conv:${cid}`).emit('message:new', chat.saveMessage(cid, u.id, body, null, Number(d.replyTo) || null));
    reply({ ok: true });
  });
  on('message:edit', (d, reply) => changed(chat.editMessage(Number(d.id), u.id, text(d.body)), reply));
  on('message:delete', (d, reply) => changed(chat.deleteMessage(Number(d.id), u.id), reply));
  on('message:react', (d, reply) => changed(chat.toggleReaction(Number(d.id), u.id, String(d.emoji)), reply));

  socket.on('typing', (d) => {
    const cid = Number(d && d.conversationId);
    if (chat.isMember(cid, u.id)) socket.to(`conv:${cid}`).emit('typing', { conversationId: cid, userId: u.id, name: u.display_name });
  });
});

social.purge();
setInterval(social.purge, 10 * 60e3).unref(); // removes status posts after 24 hours
setInterval(() => db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now()), 3600e3).unref();

const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Commons is running at http://localhost:${port}`));
