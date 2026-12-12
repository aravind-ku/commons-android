// Status (24-hour stories, like WhatsApp) and Reels (short videos, like Instagram)
(() => {
  const { api, h, toast, me, parseTime } = window.Commons;
  const $ = (s) => document.querySelector(s);
  const initial = (u) => u.displayName[0].toUpperCase();
  const ago = (s) => { const m = Math.round((Date.now() - parseTime(s)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : 'yesterday'; };
  const duration = (file) => new Promise((res, rej) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(v.src); res(v.duration); };
    v.onerror = () => rej(new Error('That video could not be read. Try an MP4 or WebM file.'));
    v.src = URL.createObjectURL(file);
  });
  let pollTimer = null;

  // =====================  STATUS  =====================
  const sv = $('#sv');
  let groups = [], gi = 0, si = 0, timer = null;

  function tile(u, label, seen, onclick, plus) {
    return h('button', { type: 'button', class: 'story' + (seen ? ' seen' : ''), onclick },
      h('span', { class: 'ring' }, h('span', { class: `av c${u.id % 7}` }, initial(u))),
      plus ? h('span', { class: 'plus', onclick: (e) => { e.stopPropagation(); composeStatus(); } }, '+') : '',
      h('small', {}, label));
  }

  async function loadStatus(target) {
    const row = target || $('#statusRow');
    try {
      const d = await api('GET', '/api/status');
      const list = [d.mine, ...d.others].filter(Boolean);
      row.replaceChildren(
        tile(me(), 'My status', true, () => (d.mine ? openViewer(list, 0) : composeStatus()), true),
        ...d.others.map((g) => tile(g.user, g.user.displayName.split(' ')[0], g.allSeen, () => openViewer(list, list.indexOf(g)))));
      window.__statusGroups = list;
    } catch { /* the row just stays as it was */ }
  }

  function openViewer(list, start) { groups = list; gi = start; si = 0; sv.hidden = false; play(); }
  function closeViewer() { clearTimeout(timer); sv.hidden = true; $('#svStage').replaceChildren(); loadStatus(); }

  function play() {
    clearTimeout(timer);
    const g = groups[gi], s = g.stories[si], mine = g.user.id === me().id;
    $('#svAv').className = `av sm c${g.user.id % 7}`; $('#svAv').textContent = initial(g.user);
    $('#svName').textContent = mine ? 'My status' : g.user.displayName;
    $('#svTime').textContent = ago(s.createdAt);
    $('#svCaption').textContent = s.kind === 'text' ? '' : s.text;
    $('#svViews').hidden = $('#svDel').hidden = !mine;
    $('#svViews').textContent = `👁 ${s.views}`;
    const bars = $('#svBars');
    bars.replaceChildren(...g.stories.map((_, k) => h('i', { class: k < si ? 'done' : '' }, h('b'))));
    const fill = bars.children[si];
    const run = (ms, auto) => { fill.firstChild.style.animationDuration = ms + 'ms'; fill.className = 'active'; if (auto) timer = setTimeout(next, ms); };
    const stage = $('#svStage');
    stage.replaceChildren();
    if (!mine && !s.seen) { s.seen = true; api('POST', `/api/status/${s.id}/view`).catch(() => {}); }
    if (s.kind === 'text') { stage.append(h('div', { class: `sv-text bg${s.bg}` }, h('p', {}, s.text))); run(6000, true); }
    else if (s.kind === 'image') { stage.append(h('img', { src: s.url, alt: '' })); run(5000, true); }
    else {
      const v = h('video', { src: s.url, playsinline: '' });
      v.onloadedmetadata = () => run(Math.max(1000, v.duration * 1000), false);
      v.onended = next; v.onerror = next;
      stage.append(v);
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    }
  }
  function next() { const g = groups[gi]; if (si < g.stories.length - 1) si++; else if (gi < groups.length - 1) { gi++; si = 0; } else return closeViewer(); play(); }
  function prev() { if (si > 0) si--; else if (gi > 0) { gi--; si = 0; } play(); }

  $('#svNext').onclick = next; $('#svPrev').onclick = prev; $('#svClose').onclick = closeViewer;
  document.addEventListener('keydown', (e) => {
    if (sv.hidden || $('#vwDlg').open) return;
    if (e.key === 'Escape') closeViewer(); else if (e.key === 'ArrowRight') next(); else if (e.key === 'ArrowLeft') prev();
  });

  $('#svViews').onclick = async () => {
    clearTimeout(timer); $('#svStage video')?.pause();
    try {
      const s = groups[gi].stories[si], list = await api('GET', `/api/status/${s.id}/viewers`);
      $('#vwList').replaceChildren(...(list.length ? list.map((v) => h('li', {}, h('span', { class: `av sm c${v.id % 7}` }, v.displayName[0].toUpperCase()), h('span', {}, v.displayName), h('small', {}, ago(v.viewedAt))))
        : [h('li', { class: 'hint' }, 'No views yet.')]));
      $('#vwDlg').showModal();
    } catch (err) { toast(err.message); }
  };
  $('#vwDlg').addEventListener('close', () => { if (!sv.hidden) play(); });
  $('#vwClose').onclick = () => $('#vwDlg').close();

  $('#svDel').onclick = async () => {
    if (!confirm('Delete this status?')) return;
    clearTimeout(timer);
    const g = groups[gi], s = g.stories[si];
    try { await api('DELETE', `/api/status/${s.id}`); } catch (err) { return toast(err.message); }
    g.stories.splice(si, 1);
    if (!g.stories.length) { groups.splice(gi, 1); si = 0; if (gi >= groups.length) gi = groups.length - 1; }
    else if (si >= g.stories.length) si = g.stories.length - 1;
    if (!groups.length) closeViewer(); else play();
  };

  // ----- Add a status -----
  let stMode = 'media', stFile = null, stBg = 0, stUrl = '';
  const stDlg = $('#stDlg');
  const swatches = $('#stSw');
  for (let k = 0; k < 6; k++) swatches.append(h('button', { type: 'button', class: `sw bg${k}` + (k === 0 ? ' on' : ''), 'aria-label': 'Background ' + (k + 1),
    onclick: () => { stBg = k; swatches.querySelectorAll('.sw').forEach((b, n) => b.classList.toggle('on', n === k)); $('#stTxt').className = `bg${k}`; } }));
  function setStMode(m) {
    stMode = m;
    $('#stDlg .seg').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === m));
    $('#stMedia').hidden = m !== 'media'; $('#stText').hidden = m !== 'text';
  }
  $('#stDlg .seg').querySelectorAll('button').forEach((b) => { b.onclick = () => setStMode(b.dataset.k); });

  function composeStatus() {
    stFile = null; stBg = 0; $('#stFile').value = ''; $('#stCap').value = ''; $('#stTxt').value = ''; $('#stTxt').className = 'bg0';
    $('#stPrev').replaceChildren(); $('#stErr').textContent = '';
    swatches.querySelectorAll('.sw').forEach((b, n) => b.classList.toggle('on', n === 0));
    setStMode('media');
    stDlg.showModal();
  }
  $('#stFile').onchange = async (e) => {
    const f = e.target.files[0];
    $('#stErr').textContent = ''; $('#stPrev').replaceChildren(); stFile = null;
    if (!f) return;
    try {
      if (f.size > 50 * 1024 * 1024) throw new Error('That file is over 50 MB.');
      if (f.type.startsWith('video/') && (await duration(f)) > 30.5) throw new Error('Status videos can be up to 30 seconds. Try a shorter clip, or post it as a reel.');
      stFile = f;
      if (stUrl) URL.revokeObjectURL(stUrl);
      stUrl = URL.createObjectURL(f);
      $('#stPrev').append(f.type.startsWith('video/') ? h('video', { src: stUrl, controls: '', playsinline: '' }) : h('img', { src: stUrl, alt: 'Preview' }));
    } catch (err) { $('#stErr').textContent = err.message; e.target.value = ''; }
  };
  $('#stCancel').onclick = () => stDlg.close();
  $('#stPost').onclick = async () => {
    const btn = $('#stPost');
    btn.disabled = true; $('#stErr').textContent = '';
    try {
      if (stMode === 'text') await api('POST', '/api/status', { kind: 'text', text: $('#stTxt').value, bg: stBg });
      else {
        if (!stFile) throw new Error('Choose a photo or video first.');
        btn.textContent = 'Uploading…';
        const fd = new FormData(); fd.append('file', stFile);
        const up = await api('POST', '/api/social/upload', fd, true);
        await api('POST', '/api/status', { kind: up.kind, mediaId: up.id, text: $('#stCap').value });
      }
      stDlg.close(); toast('Status shared for 24 hours'); loadStatus();
    } catch (err) { $('#stErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Share'; }
  };

  // =====================  REELS  =====================
  const rv = $('#reels'), feed = $('#reelFeed');
  let rs = { before: 0, more: true, loading: false, muted: false };
  const counted = new Set();
  const paintMute = () => { $('#reelMute').textContent = rs.muted ? '🔇' : '🔊'; };

  const watcher = new IntersectionObserver((entries) => entries.forEach((e) => {
    const v = e.target.querySelector('video');
    if (e.isIntersecting && e.intersectionRatio >= 0.6) {
      v.muted = rs.muted;
      v.play().catch(() => { rs.muted = true; paintMute(); v.muted = true; v.play().catch(() => {}); }); // browsers may block sound until you tap
      const id = Number(e.target.dataset.id);
      if (!counted.has(id)) { counted.add(id); api('POST', `/api/reels/${id}/view`).catch(() => {}); }
      if (e.target === feed.lastElementChild || e.target.nextElementSibling === feed.lastElementChild) loadMore();
    } else v.pause();
  }), { root: feed, threshold: [0.6] });

  function railBtn(icon, label, fn) {
    const n = h('span', {}, String(label ?? ''));
    return [h('button', { type: 'button', class: 'rail-btn', onclick: fn }, h('span', { class: 'ic' }, icon), n), n];
  }

  function reelEl(r) {
    const video = h('video', { src: r.url, loop: '', playsinline: '', preload: 'metadata' });
    const pp = h('div', { class: 'reel-pp' }, '▶');
    const bar = h('i');
    video.ontimeupdate = () => { bar.style.width = (video.duration ? (video.currentTime / video.duration) * 100 : 0) + '%'; };
    video.onclick = () => { if (video.paused) { video.play(); pp.classList.remove('show'); } else { video.pause(); pp.classList.add('show'); } };

    const [likeBtn, likeN] = railBtn(r.liked ? '♥' : '♡', r.likes, async () => {
      try { const x = await api('POST', `/api/reels/${r.id}/like`); r.liked = x.on; r.likes = x.count; likeBtn.firstChild.textContent = x.on ? '♥' : '♡'; likeBtn.classList.toggle('on', x.on); likeN.textContent = x.count; }
      catch (err) { toast(err.message); }
    });
    likeBtn.classList.toggle('on', r.liked);
    const [cmBtn, cmN] = railBtn('💬', r.comments, () => openComments(r, cmN));
    const [shBtn] = railBtn('🔗', 'Share', async () => {
      try { await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/reels/${r.id}`); toast('Link copied'); } catch { toast('Could not copy the link.'); }
    });
    const rail = h('div', { class: 'rail' }, likeBtn, cmBtn, shBtn);
    if (r.mine) rail.append(railBtn('🗑', 'Delete', async () => {
      if (!confirm('Delete this reel?')) return;
      try { await api('DELETE', `/api/reels/${r.id}`); el.remove(); toast('Reel deleted'); } catch (err) { toast(err.message); }
    })[0]);

    let following = r.following;
    const follow = r.mine ? '' : h('button', { type: 'button', class: 'follow' + (following ? ' on' : ''), onclick: async (e) => {
      try { following = (await api('POST', `/api/blog/users/${r.author.id}/follow`)).following; e.target.textContent = following ? 'Following' : 'Follow'; e.target.classList.toggle('on', following); }
      catch (err) { toast(err.message); }
    } }, following ? 'Following' : 'Follow');

    const el = h('section', { class: 'reel', 'data-id': r.id }, video, pp, h('div', { class: 'reel-bar' }, bar),
      h('div', { class: 'reel-info' }, h('div', { class: 'reel-who' }, h('b', {}, '@' + r.author.username), follow), r.caption ? h('p', {}, r.caption) : ''), rail);
    return el;
  }

  async function loadMore(startId) {
    if (rs.loading || !rs.more) return;
    rs.loading = true;
    try {
      const q = new URLSearchParams();
      if (rs.before) q.set('before', rs.before); else if (startId) q.set('start', startId);
      const d = await api('GET', '/api/reels?' + q);
      feed.querySelector('.reel-empty')?.remove();
      for (const r of d.reels) { const el = reelEl(r); feed.append(el); watcher.observe(el); rs.before = rs.before ? Math.min(rs.before, r.id) : r.id; }
      if (d.reels.length) rs.before = Math.min(rs.before, ...d.reels.map((r) => r.id));
      rs.more = d.more;
      if (!feed.children.length) feed.append(h('div', { class: 'reel-empty' }, h('p', {}, 'No reels yet.'), h('p', { class: 'hint' }, 'Press “＋ Post a reel” to share the first one.')));
    } catch (err) { toast(err.message); }
    finally { rs.loading = false; }
  }

  function openReels(startId) {
    window.Commons.enterView('reels');
    rv.hidden = false;
    feed.replaceChildren();
    rs = { before: 0, more: true, loading: false, muted: rs.muted };
    counted.clear(); paintMute();
    loadMore(startId);
  }
  function hideReels() { rv.hidden = true; feed.querySelectorAll('video').forEach((v) => v.pause()); $('#rc').hidden = true; }

  $('#reelsBtn').onclick = () => (location.hash === '#/reels' ? openReels() : (location.hash = '#/reels'));
  $('#reelsBack').onclick = () => window.Commons.leaveViews();
  window.Commons.registerView('reels', hideReels);
  $('#reelMute').onclick = () => { rs.muted = !rs.muted; paintMute(); feed.querySelectorAll('video').forEach((v) => { v.muted = rs.muted; }); };
  window.addEventListener('hashchange', () => {
    if (!me()) return;
    if (/^#\/reels/.test(location.hash)) openReels(Number(location.hash.split('/')[2]) || 0);
    else if (!rv.hidden) hideReels();
  });

  // ----- Comments -----
  async function openComments(r, countEl) {
    const list = $('#rcList');
    const draw = async () => {
      const all = await api('GET', `/api/reels/${r.id}/comments`);
      $('#rcTitle').textContent = `${all.length} comment${all.length === 1 ? '' : 's'}`;
      countEl.textContent = all.length; r.comments = all.length;
      list.replaceChildren(...(all.length ? all.map((c) => h('div', { class: 'rc-item' },
        h('span', { class: `av sm c${c.userId % 7}` }, c.displayName[0].toUpperCase()),
        h('div', {}, h('b', {}, c.displayName), h('small', {}, ' ' + ago(c.createdAt)), h('p', {}, c.body)),
        c.userId === me().id || r.mine ? h('button', { type: 'button', class: 'rc-del', 'aria-label': 'Delete comment', onclick: async () => { await api('DELETE', `/api/reels/comments/${c.id}`).catch((e) => toast(e.message)); draw(); } }, '✕') : ''))
        : [h('p', { class: 'hint pad' }, 'No comments yet. Start the conversation.')]));
    };
    $('#rcForm').onsubmit = async (e) => {
      e.preventDefault();
      const t = $('#rcText').value.trim();
      if (!t) return;
      try { await api('POST', `/api/reels/${r.id}/comments`, { body: t }); $('#rcText').value = ''; draw(); } catch (err) { toast(err.message); }
    };
    $('#rc').hidden = false;
    try { await draw(); } catch (err) { toast(err.message); }
  }
  $('#rcClose').onclick = () => { $('#rc').hidden = true; };

  // ----- Post a reel -----
  const rpDlg = $('#rpDlg');
  let rpFile = null, rpUrl = '';
  $('#reelPost').onclick = () => {
    rpFile = null; $('#rpFile').value = ''; $('#rpCap').value = ''; $('#rpErr').textContent = '';
    $('#rpPrev').hidden = true; $('#rpPrev').removeAttribute('src');
    rpDlg.showModal();
  };
  $('#rpFile').onchange = async (e) => {
    const f = e.target.files[0];
    rpFile = null; $('#rpErr').textContent = ''; $('#rpPrev').hidden = true;
    if (!f) return;
    try {
      if (f.size > 50 * 1024 * 1024) throw new Error('That video is over 50 MB. Try a shorter clip.');
      const d = await duration(f);
      if (d > 60.5) throw new Error(`That video is ${Math.round(d)} seconds. Reels can be up to 60 seconds.`);
      rpFile = f;
      if (rpUrl) URL.revokeObjectURL(rpUrl);
      rpUrl = URL.createObjectURL(f);
      $('#rpPrev').src = rpUrl; $('#rpPrev').hidden = false;
    } catch (err) { $('#rpErr').textContent = err.message; e.target.value = ''; }
  };
  $('#rpCancel').onclick = () => { $('#rpPrev').pause(); rpDlg.close(); };
  $('#rpGo').onclick = async () => {
    const btn = $('#rpGo');
    if (!rpFile) { $('#rpErr').textContent = 'Choose a video first.'; return; }
    btn.disabled = true; btn.textContent = 'Uploading…'; $('#rpErr').textContent = '';
    try {
      const fd = new FormData(); fd.append('file', rpFile);
      const up = await api('POST', '/api/social/upload', fd, true);
      await api('POST', '/api/reels', { mediaId: up.id, caption: $('#rpCap').value });
      $('#rpPrev').pause(); rpDlg.close(); toast('Reel posted');
      openReels();
    } catch (err) { $('#rpErr').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Post reel'; }
  };

  window.Social = {
    loadStatus,
    onEnter() {
      loadStatus();
      clearInterval(pollTimer);
      pollTimer = setInterval(loadStatus, 60000);
      if (/^#\/reels/.test(location.hash)) openReels(Number(location.hash.split('/')[2]) || 0);
    },
    close() {
      clearInterval(pollTimer); clearTimeout(timer);
      sv.hidden = true; $('#svStage').replaceChildren(); hideReels(); $('#statusRow').replaceChildren();
    },
  };
})();
