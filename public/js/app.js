(() => {
  const $ = (s) => document.querySelector(s);
  // Builds DOM nodes with textContent only, so user content can never run as HTML
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v);
    }
    el.append(...kids);
    return el;
  };

  const REACT = ['👍', '❤️', '😂', '😮', '😢', '🎉'];
  const EMOJI = ['😀', '😂', '🥰', '😍', '😎', '🤔', '😢', '😡', '👍', '👏', '🙏', '🎉', '🔥', '❤️', '💯', '🙌', '😅', '🤝', '🌟', '✅', '🎶', '🍕', '☕', '🌍'];
  const TAG_RE = /(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_]{2,32})/gu;

  let me = null, convs = [], current = null, socket = null, authMode = 'sign-in';
  let onlineSet = new Set(), msgEls = new Map(), lastDay = '', replyTo = null, editing = null;
  let toastTimer, typingTimer, lastTyping = 0;

  // ---------- Theme ----------
  const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} };
  let saved = null; try { saved = localStorage.getItem('theme'); } catch {}
  setTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('#themeBtn').onclick = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

  // ---------- Helpers ----------
  const toast = (msg) => {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  };
  const parseTime = (s) => new Date(s.replace(' ', 'T') + 'Z');
  const clock = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const shortTime = (s) => { const d = parseTime(s); return d.toDateString() === new Date().toDateString() ? clock(d) : d.toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  const dayLabel = (d) => {
    const t = new Date(), y = new Date(Date.now() - 864e5);
    return d.toDateString() === t.toDateString() ? 'Today' : d.toDateString() === y.toDateString() ? 'Yesterday'
      : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const colorKey = (c) => (c.type === 'dm' ? c.userId : c.id + 3) % 7;
  const send = (ev, data) => socket.emit(ev, data, (r) => { if (r && r.error) toast(r.error); });

  async function api(method, url, body, isForm) {
    const opt = { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } };
    if (isForm) opt.body = body;
    else if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    const res = await fetch(url, opt);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && me && !url.startsWith('/api/auth/')) showAuth();
    if (!res.ok) throw new Error(data.error || 'Something went wrong.');
    return data;
  }

  // ---------- Sign in / out ----------
  function showAuth() {
    if (window.Blog) window.Blog.close();
    if (window.Social) window.Social.close();
    if (window.Account) window.Account.close();
    if (window.Feed) window.Feed.close();
    if (window.Jobs) window.Jobs.close();
    me = null; current = null; convs = []; msgEls.clear(); onlineSet = new Set();
    if (socket) { socket.disconnect(); socket = null; }
    $('#msgs').replaceChildren(); $('#pane').hidden = true; $('#tagview').hidden = true; $('#empty').hidden = false;
    $('#app').hidden = true; $('#app').classList.remove('chatting'); $('#auth').hidden = false;
  }

  async function enter() {
    $('#auth').hidden = true; $('#app').hidden = false;
    $('#meName').textContent = me.displayName;
    setTab('chats');
    connect();
    await loadConvs();
    if (window.Blog) window.Blog.onEnter();
    if (window.Social) window.Social.onEnter();
    if (window.Account) window.Account.onEnter();
    if (window.Feed) window.Feed.onEnter();
    if (window.Jobs) window.Jobs.onEnter();
  }

  function setAuthMode(mode) {
    authMode = mode;
    const reg = mode === 'register';
    document.querySelectorAll('.reg').forEach((el) => { el.hidden = !reg; });
    $('#authBtn').textContent = reg ? 'Create account' : 'Sign in';
    $('#authToggle').textContent = reg ? 'Already a member? Sign in' : 'New here? Create an account';
    $('#authForm').password.autocomplete = reg ? 'new-password' : 'current-password';
    $('#authForm').email.required = reg;
    $('#forgotBtn').hidden = reg;
    $('#authErr').textContent = '';
  }
  let ticket = null;
  function showTfa(on) {
    $('#authForm').hidden = on; $('#authToggle').hidden = on; $('#forgotBtn').hidden = on || authMode === 'register'; $('#tfaForm').hidden = !on;
    $('#tfaErr').textContent = '';
    if (on) $('#tfaForm').code.focus(); else { $('#tfaForm').reset(); ticket = null; }
  }
  $('#tfaBack').onclick = () => showTfa(false);
  $('#tfaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      me = await api('POST', '/api/auth/2fa/login', { ticket, code: e.target.code.value });
      showTfa(false); $('#authForm').reset();
      await enter();
    } catch (err) { $('#tfaErr').textContent = err.message; }
  });
  $('#authToggle').onclick = () => setAuthMode(authMode === 'register' ? 'sign-in' : 'register');

  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('#authErr').textContent = '';
    try {
      const body = Object.fromEntries(new FormData(e.target));
      const r = await api('POST', authMode === 'register' ? '/api/auth/register' : '/api/auth/login', body);
      if (r.needs2fa) { ticket = r.ticket; showTfa(true); return; } // password was right; now the authenticator code
      me = r;
      e.target.reset();
      await enter();
      if (authMode === 'register') toast('We emailed you a 6-digit code to confirm your email address.');
    } catch (err) { $('#authErr').textContent = err.message; }
  });

  $('#logoutBtn').onclick = async () => { await api('POST', '/api/auth/logout').catch(() => {}); showAuth(); };

  // ---------- Real time ----------
  function connect() {
    socket = io();
    socket.on('message:new', onMessage);
    socket.on('message:update', (m) => { if (current && current.id === m.conversationId) updateMsg(m); });
    socket.on('conversation:new', addConv);
    socket.on('presence:list', (ids) => { onlineSet = new Set(ids); renderConvs(); setSub(); });
    socket.on('presence', ({ userId, online }) => { online ? onlineSet.add(userId) : onlineSet.delete(userId); renderConvs(); setSub(); });
    socket.on('typing', ({ conversationId, name }) => {
      if (!current || current.id !== conversationId) return;
      setSub(`${name} is typing…`, true);
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => setSub(), 3000);
    });
    socket.on('connect_error', async () => { try { await api('GET', '/api/auth/me'); } catch { showAuth(); } });
  }

  function onMessage(m) {
    const i = convs.findIndex((c) => c.id === m.conversationId);
    if (i < 0) return loadConvs();
    const [c] = convs.splice(i, 1);
    c.last = { text: m.body || 'Photo or video', at: m.createdAt };
    convs.unshift(c);
    if (current && current.id === c.id) addMsg(m); else if (m.senderId !== me.id) c.unread = (c.unread || 0) + 1;
    renderConvs();
  }

  // ---------- Conversation list ----------
  async function loadConvs() { convs = await api('GET', '/api/conversations'); renderConvs(); }
  function addConv(c) { if (!convs.some((x) => x.id === c.id)) { convs.unshift(c); renderConvs(); } }

  const avatar = (c, extra = '') => h('span', { class: 'avw' },
    h('span', { class: `av c${colorKey(c)} ${extra}` }, c.title[0].toUpperCase()),
    c.type === 'dm' && onlineSet.has(c.userId) ? h('span', { class: 'dot' }) : '');

  function renderConvs() {
    const ul = $('#convList');
    ul.replaceChildren();
    if (!convs.length) { ul.append(h('li', { class: 'hint pad' }, 'No chats yet. Press + to message someone or start a group.')); return; }
    for (const c of convs) {
      ul.append(h('li', {}, h('button', { class: 'conv' + (current && current.id === c.id ? ' on' : ''), onclick: () => openConv(c) },
        avatar(c),
        h('span', { class: 'ct' },
          h('span', { class: 'top' }, h('b', {}, c.title), h('time', {}, c.last ? shortTime(c.last.at) : '')),
          h('span', { class: 'bot' },
            h('span', { class: 'prev' }, c.last ? c.last.text : c.type === 'group' ? `${c.members} members` : 'Say hello'),
            c.unread ? h('span', { class: 'badge' }, String(c.unread)) : '')))));
    }
  }

  function setSub(text, live) {
    if (!current) return;
    const el = $('#sub');
    el.className = live ? 'live' : '';
    el.textContent = text || (current.type === 'group' ? `${current.members} members` : onlineSet.has(current.userId) ? 'online' : 'offline');
    if (!text && current.type === 'dm' && onlineSet.has(current.userId)) el.className = 'live';
  }

  // ---------- Opening a chat ----------
  async function openConv(c) {
    current = c; c.unread = 0; msgEls.clear(); lastDay = '';
    cancelCompose();
    $('#empty').hidden = true; $('#tagview').hidden = true; $('#pane').hidden = false;
    $('#title').textContent = c.title;
    $('#headAv').className = `av c${colorKey(c)}`;
    $('#headAv').textContent = c.title[0].toUpperCase();
    setSub();
    $('#app').classList.add('chatting');
    $('#msgs').replaceChildren();
    setTab('chats');
    renderConvs();
    try {
      const list = await api('GET', `/api/conversations/${c.id}/messages`);
      if (current !== c) return;
      for (const m of list) addMsg(m);
    } catch (err) { toast(err.message); }
    $('#text').focus();
  }
  $('#backBtn').onclick = () => $('#app').classList.remove('chatting');
  $('#tagBack').onclick = () => $('#app').classList.remove('chatting');

  // ---------- Messages ----------
  function richText(text) {
    const frag = document.createDocumentFragment();
    let i = 0;
    for (const m of text.matchAll(TAG_RE)) {
      if (m.index > i) frag.append(text.slice(i, m.index));
      frag.append(h('button', { type: 'button', class: 'tag', onclick: (ev) => { ev.stopPropagation(); openTag(m[1].toLowerCase()); } }, m[0]));
      i = m.index + m[0].length;
    }
    if (i < text.length) frag.append(text.slice(i));
    return frag;
  }

  function tools(m, mine) {
    const act = (label, fn) => h('button', { type: 'button', class: 'act', onclick: (ev) => { ev.stopPropagation(); fn(); } }, label);
    const t = h('div', { class: 'tools' }, ...REACT.map((e) =>
      h('button', { type: 'button', onclick: (ev) => { ev.stopPropagation(); send('message:react', { id: m.id, emoji: e }); } }, e)));
    t.append(act('Reply', () => startReply(m)));
    if (mine) t.append(act('Edit', () => startEdit(m)), act('Delete', () => { if (confirm('Delete this message for everyone?')) send('message:delete', { id: m.id }); }));
    return t;
  }

  function renderMsg(m) {
    const mine = m.senderId === me.id;
    const el = h('article', { class: 'msg' + (mine ? ' mine' : '') });
    if (!mine && current.type === 'group') el.append(h('b', { class: 'who n' + (m.senderId % 7) }, m.sender));
    if (m.deleted) {
      el.append(h('p', { class: 'del' }, 'This message was deleted'));
    } else {
      if (m.reply) el.append(h('button', { type: 'button', class: 'quote', onclick: (ev) => { ev.stopPropagation(); jump(m.reply.id); } },
        h('b', {}, m.reply.sender), h('span', {}, m.reply.text)));
      if (m.file) {
        const src = `/api/files/${m.file.id}`;
        const toEnd = () => { const b = $('#msgs'); b.scrollTop = b.scrollHeight; };
        el.append(m.file.mime.startsWith('video/')
          ? h('video', { src, controls: '', preload: 'metadata', onloadedmetadata: toEnd })
          : h('img', { src, alt: m.file.name, onload: toEnd }));
      }
      if (m.body) el.append(h('p', {}, richText(m.body)));
      if (m.reactions.length) el.append(h('div', { class: 'rx' }, ...m.reactions.map((r) =>
        h('button', { type: 'button', class: 'rxb' + (r.users.includes(me.id) ? ' me' : ''),
          onclick: (ev) => { ev.stopPropagation(); send('message:react', { id: m.id, emoji: r.emoji }); } }, `${r.emoji} ${r.count}`))));
    }
    el.append(h('time', {}, (m.edited && !m.deleted ? 'edited ' : '') + clock(parseTime(m.createdAt))));
    if (!m.deleted) { el.append(tools(m, mine)); el.addEventListener('click', () => el.classList.toggle('open')); }
    return el;
  }

  function addMsg(m) {
    const box = $('#msgs');
    const t = parseTime(m.createdAt);
    if (t.toDateString() !== lastDay) { lastDay = t.toDateString(); box.append(h('div', { class: 'day' }, dayLabel(t))); }
    const el = renderMsg(m);
    msgEls.set(m.id, el);
    box.append(el);
    box.scrollTop = box.scrollHeight;
  }

  function updateMsg(m) {
    const old = msgEls.get(m.id);
    if (!old) return;
    const el = renderMsg(m);
    old.replaceWith(el);
    msgEls.set(m.id, el);
  }

  function jump(id) {
    const el = msgEls.get(id);
    if (!el) return toast('That message is further back in the chat.');
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1500);
  }

  // ---------- Composer: send, reply, edit, emoji, files, typing ----------
  function cancelCompose() {
    if (editing) $('#text').value = '';
    replyTo = editing = null;
    $('#replyBar').hidden = true;
  }
  function showBar(who, text) {
    $('#replyWho').textContent = who; $('#replyText').textContent = text;
    $('#replyBar').hidden = false;
    $('#text').focus();
  }
  function startReply(m) { editing = null; replyTo = m; showBar('Reply to ' + m.sender, m.body.slice(0, 60) || 'Photo or video'); }
  function startEdit(m) { replyTo = null; editing = m; $('#text').value = m.body; showBar('Editing message', m.body.slice(0, 60) || 'Photo or video'); }
  $('#replyX').onclick = cancelCompose;
  $('#text').addEventListener('keydown', (e) => { if (e.key === 'Escape') cancelCompose(); });

  $('#text').addEventListener('input', () => {
    if (!current || Date.now() - lastTyping < 2500) return;
    lastTyping = Date.now();
    socket.emit('typing', { conversationId: current.id });
  });

  $('#composer').addEventListener('submit', (e) => {
    e.preventDefault();
    const body = $('#text').value.trim();
    if (!current) return;
    if (editing) { send('message:edit', { id: editing.id, body }); cancelCompose(); return; }
    if (!body) return;
    send('message:send', { conversationId: current.id, body, replyTo: replyTo ? replyTo.id : null });
    $('#text').value = '';
    cancelCompose();
  });

  const panel = $('#emojiPanel');
  EMOJI.forEach((em) => panel.append(h('button', { type: 'button', onclick: () => { $('#text').value += em; $('#text').focus(); } }, em)));
  $('#emojiBtn').onclick = () => { panel.hidden = !panel.hidden; };

  $('#attach').onclick = () => { if (!editing) $('#file').click(); };
  $('#file').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !current) return;
    const fd = new FormData();
    fd.append('file', f);
    fd.append('caption', $('#text').value.trim());
    fd.append('replyTo', replyTo ? replyTo.id : '');
    toast('Sending…');
    try {
      await api('POST', `/api/conversations/${current.id}/upload`, fd, true);
      $('#text').value = '';
      cancelCompose();
      toast('Sent');
    } catch (err) { toast(err.message); }
  };

  // ---------- Hashtags ----------
  function setTab(tab) {
    const tags = tab === 'tags';
    $('#tabChats').classList.toggle('on', !tags);
    $('#tabTags').classList.toggle('on', tags);
    $('#convList').hidden = tags;
    $('#statusRow').hidden = tags;
    $('#tagPanel').hidden = !tags;
    if (tags) loadTrending();
  }
  $('#tabChats').onclick = () => setTab('chats');
  $('#tabTags').onclick = () => setTab('tags');

  async function loadTrending() {
    const box = $('#trending');
    box.replaceChildren();
    try {
      const list = await api('GET', '/api/hashtags/trending');
      if (!list.length) box.append(h('p', { class: 'hint' }, 'No hashtags yet. Type #something in a message to create one.'));
      for (const t of list) box.append(h('button', { type: 'button', class: 'trend', onclick: () => openTag(t.tag) }, '#' + t.tag, h('small', {}, String(t.n))));
    } catch (err) { toast(err.message); }
  }

  $('#tagForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const tag = $('#tagInput').value.trim().replace(/^#/, '').toLowerCase();
    if (/^[\p{L}\p{N}_]{2,32}$/u.test(tag)) openTag(tag);
    else toast('Hashtags use letters, numbers and underscores (2–32 characters).');
  });

  async function openTag(tag) {
    $('#tagInput').value = '#' + tag;
    $('#empty').hidden = true; $('#pane').hidden = true; $('#tagview').hidden = false;
    $('#app').classList.add('chatting');
    $('#tagTitle').textContent = '#' + tag;
    $('#tagCount').textContent = 'Searching your chats…';
    const list = $('#tagResults');
    list.replaceChildren();
    try {
      const res = await api('GET', '/api/hashtags/' + encodeURIComponent(tag));
      $('#tagCount').textContent = `${res.length} message${res.length === 1 ? '' : 's'} in your chats`;
      if (!res.length) list.append(h('p', { class: 'hint' }, `Nothing yet. Add #${tag} to a message to start it.`));
      for (const m of res) list.append(h('button', { type: 'button', class: 'hit', onclick: () => gotoMessage(m) },
        h('span', { class: `av sm c${m.senderId % 7}` }, m.sender[0].toUpperCase()),
        h('span', { class: 'ct' }, h('b', {}, `${m.conversation} · ${m.sender}`), h('span', { class: 'hit-text' }, m.body || 'Photo or video'),
          h('small', { class: 'prev' }, shortTime(m.createdAt)))));
    } catch (err) { toast(err.message); }
  }

  async function gotoMessage(m) {
    const c = convs.find((x) => x.id === m.conversationId);
    if (!c) return;
    await openConv(c);
    jump(m.id);
  }

  // ---------- New chat dialog ----------
  let newMode = 'dm', timer;
  const picked = new Map();

  function setNewMode(mode) {
    newMode = mode;
    document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    $('#gnameWrap').hidden = $('#createBtn').hidden = mode !== 'group';
    renderPicked();
  }
  document.querySelectorAll('.seg button').forEach((b) => { b.onclick = () => setNewMode(b.dataset.mode); });

  $('#newBtn').onclick = () => {
    picked.clear();
    $('#search').value = ''; $('#gname').value = ''; $('#newErr').textContent = '';
    $('#results').replaceChildren();
    setNewMode('dm');
    $('#newDlg').showModal();
  };
  $('#newDlg').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  $('#search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = $('#search').value.trim();
      const ul = $('#results');
      ul.replaceChildren();
      if (q.length < 2) return;
      const users = await api('GET', '/api/users?q=' + encodeURIComponent(q)).catch(() => []);
      if (!users.length) ul.append(h('li', { class: 'hint' }, 'No members found.'));
      for (const u of users) {
        ul.append(h('li', {}, h('button', { type: 'button', class: 'conv', onclick: () => pick(u) },
          h('span', { class: `av sm c${u.id % 7}` }, u.displayName[0].toUpperCase()),
          h('span', { class: 'ct' }, u.displayName, h('small', { class: 'prev' }, '@' + u.username)))));
      }
    }, 250);
  });

  function renderPicked() {
    const box = $('#picked');
    box.replaceChildren();
    if (newMode !== 'group') return;
    for (const u of picked.values())
      box.append(h('span', { class: 'chip' }, u.displayName,
        h('button', { type: 'button', 'aria-label': 'Remove ' + u.displayName, onclick: () => { picked.delete(u.id); renderPicked(); } }, '×')));
  }

  async function finishNew(c) {
    $('#newDlg').close();
    addConv(c);
    openConv(convs.find((x) => x.id === c.id));
  }

  async function pick(u) {
    if (newMode === 'group') { picked.set(u.id, u); renderPicked(); return; }
    try { await finishNew(await api('POST', '/api/conversations/dm', { userId: u.id })); }
    catch (err) { $('#newErr').textContent = err.message; }
  }

  $('#createBtn').onclick = async () => {
    try { await finishNew(await api('POST', '/api/conversations/group', { name: $('#gname').value, memberIds: [...picked.keys()] })); }
    catch (err) { $('#newErr').textContent = err.message; }
  };

  // ---------- Profile and private vault ----------
  $('#meBtn').onclick = async () => {
    try {
      const p = await api('GET', '/api/profile');
      const f = $('#profileForm');
      f.displayName.value = p.displayName; f.bio.value = p.bio;
      for (const k of ['fullName', 'phone', 'address', 'notes']) f[k].value = p.vault[k] || '';
      $('#profErr').textContent = '';
      $('#profileDlg').showModal();
    } catch (err) { toast(err.message); }
  };
  $('#profClose').onclick = () => $('#profileDlg').close();

  $('#profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('PUT', '/api/profile', {
        displayName: f.displayName.value, bio: f.bio.value,
        vault: { fullName: f.fullName.value, phone: f.phone.value, address: f.address.value, notes: f.notes.value },
      });
      me.displayName = f.displayName.value.trim();
      $('#meName').textContent = me.displayName;
      $('#profileDlg').close();
      toast('Profile saved');
    } catch (err) { $('#profErr').textContent = err.message; }
  });

  // Every full-screen area (Feed, Reels, Blog, Jobs) registers how to close itself, so opening one closes the others
  const views = {};
  window.Commons = {
    api, h, toast, parseTime, shortTime, me: () => me,
    registerView: (name, close) => { views[name] = close; },
    enterView: (name) => { for (const [n, close] of Object.entries(views)) if (n !== name) close(); $('#app').hidden = true; },
    leaveViews: () => { Object.values(views).forEach((close) => close()); $('#app').hidden = false; history.pushState(null, '', location.pathname + location.search); },
  };

  // ---------- Start ----------
  (async () => {
    try { me = await api('GET', '/api/auth/me'); await enter(); }
    catch { showAuth(); }
  })();
})();
