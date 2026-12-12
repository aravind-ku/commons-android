// Instagram-style feed: photo and video posts with carousels, filters, double-tap likes, comments, saves, explore and profiles
(() => {
  const { api, h, toast, me, parseTime } = window.Commons;
  const $ = (s) => document.querySelector(s);
  const page = $('#feed');
  const FILTERS = [['none', 'Normal'], ['clarendon', 'Clarendon'], ['gingham', 'Gingham'], ['moon', 'Moon'], ['lark', 'Lark'], ['reyes', 'Reyes'], ['juno', 'Juno'], ['slumber', 'Slumber'],
    ['crema', 'Crema'], ['ludwig', 'Ludwig'], ['aden', 'Aden'], ['perpetua', 'Perpetua'], ['valencia', 'Valencia'], ['xpro', 'X-Pro'], ['sepia', 'Sepia'], ['noir', 'Noir']];
  let body, timer, dlg;

  const go = (p) => { location.hash = '#/feed' + p; };
  const ago = (s) => {
    const m = Math.round((Date.now() - parseTime(s)) / 60000);
    return m < 1 ? 'just now' : m < 60 ? `${m} minute${m === 1 ? '' : 's'} ago` : m < 1440 ? `${Math.floor(m / 60)} hour${Math.floor(m / 60) === 1 ? '' : 's'} ago`
      : m < 10080 ? `${Math.floor(m / 1440)} day${Math.floor(m / 1440) === 1 ? '' : 's'} ago` : parseTime(s).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  };
  const avatar = (u, cls = '') => h('span', { class: `av c${u.id % 7} ${cls}` }, u.displayName[0].toUpperCase());
  const ringAvatar = (u) => h('a', { class: 'igring', href: '#/feed/@' + u.username, 'aria-label': u.displayName }, h('span', { class: 'igring-in' }, avatar(u, 'sm')));

  // Plays a video only while it is on screen, like a real feed
  const vids = new IntersectionObserver((entries) => entries.forEach((e) => {
    const v = e.target;
    if (e.isIntersecting && e.intersectionRatio >= 0.6) v.play().catch(() => {}); else v.pause();
  }), { threshold: [0.6] });

  // #tags and @mentions in captions are clickable
  function rich(text) {
    const out = document.createDocumentFragment();
    let i = 0;
    for (const m of text.matchAll(/(?<![\p{L}\p{N}_#@])([#@])([\p{L}\p{N}_]{2,32})/gu)) {
      if (m.index > i) out.append(text.slice(i, m.index));
      out.append(h('a', { class: 'ig-link', href: m[1] === '#' ? '#/feed/tag/' + m[2].toLowerCase() : '#/feed/@' + m[2] }, m[0]));
      i = m.index + m[0].length;
    }
    if (i < text.length) out.append(text.slice(i));
    return out;
  }

  // ---------- A single post ----------
  function carousel(p, onDouble) {
    const slides = h('div', { class: 'slides' }, ...p.media.map((m, i) => {
      if (m.kind === 'video') {
        const v = h('video', { src: m.url, loop: '', playsinline: '', preload: 'metadata', class: 'f-' + p.filter });
        v.muted = true; vids.observe(v);
        const sound = h('button', { type: 'button', class: 'vol', 'aria-label': 'Sound on or off', onclick: (e) => { e.stopPropagation(); v.muted = !v.muted; sound.textContent = v.muted ? '🔇' : '🔊'; } }, '🔇');
        return h('div', { class: 'slide' }, v, sound);
      }
      return h('div', { class: 'slide' }, h('img', { src: m.url, alt: `Photo ${i + 1} by ${p.author.displayName}`, loading: 'lazy', class: 'f-' + p.filter }));
    }));
    const wrap = h('div', { class: 'car' }, slides, h('span', { class: 'burst', 'aria-hidden': 'true' }, '♥'));
    let last = 0;
    wrap.addEventListener('click', (e) => { // two quick taps = like
      if (e.target.closest('button')) return;
      const now = Date.now();
      if (now - last < 320) { onDouble(); const b = wrap.querySelector('.burst'); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go'); }
      last = now;
    });
    if (p.media.length > 1) {
      const dots = h('div', { class: 'dots-nav' }, ...p.media.map(() => h('i')));
      const count = h('span', { class: 'ccount' }, `1/${p.media.length}`);
      const paint = () => { const k = slides.clientWidth ? Math.round(slides.scrollLeft / slides.clientWidth) : 0; [...dots.children].forEach((d, n) => d.classList.toggle('on', n === k)); count.textContent = `${k + 1}/${p.media.length}`; };
      slides.addEventListener('scroll', paint); paint();
      const step = (d) => slides.scrollBy({ left: d * slides.clientWidth, behavior: 'smooth' });
      wrap.append(count, dots, h('button', { type: 'button', class: 'cnav l', 'aria-label': 'Previous', onclick: () => step(-1) }, '‹'), h('button', { type: 'button', class: 'cnav r', 'aria-label': 'Next', onclick: () => step(1) }, '›'));
    }
    return wrap;
  }

  function postCard(p, open) {
    const like = async (onlyLike) => {
      if (onlyLike && p.liked) return;
      try { const r = await api('POST', `/api/feed/posts/${p.id}/like`); p.liked = r.on; p.likes = r.count; paint(); } catch (err) { toast(err.message); }
    };
    const heart = h('button', { type: 'button', class: 'ig-act', 'aria-label': 'Like', onclick: () => like(false) });
    const likes = h('div', { class: 'ig-likes' });
    const save = h('button', { type: 'button', class: 'ig-act sv', 'aria-label': 'Save', onclick: async () => {
      try { p.saved = (await api('POST', `/api/feed/posts/${p.id}/save`)).on; paint(); toast(p.saved ? 'Saved' : 'Removed from saved'); } catch (err) { toast(err.message); }
    } });
    const paint = () => {
      heart.textContent = p.liked ? '♥' : '♡'; heart.classList.toggle('on', p.liked);
      save.textContent = p.saved ? '🔖' : '🏷'; likes.textContent = p.likes ? `${p.likes} like${p.likes === 1 ? '' : 's'}` : 'Be the first to like this';
    };

    const menu = h('div', { class: 'ig-menu', hidden: '' },
      p.mine ? h('button', { type: 'button', onclick: async () => { if (confirm('Delete this post?')) { try { await api('DELETE', `/api/feed/posts/${p.id}`); card.remove(); toast('Post deleted'); } catch (err) { toast(err.message); } } } }, 'Delete')
        : '', h('button', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/feed/post/${p.id}`); toast('Link copied'); } catch { toast('Could not copy the link.'); } menu.hidden = true; } }, 'Copy link'));
    let following = p.following;
    const follow = p.mine ? '' : h('button', { type: 'button', class: 'ig-follow' + (following ? ' on' : ''), onclick: async (e) => {
      try { following = (await api('POST', `/api/blog/users/${p.author.id}/follow`)).following; e.target.textContent = following ? 'Following' : 'Follow'; e.target.classList.toggle('on', following); } catch (err) { toast(err.message); }
    } }, following ? 'Following' : 'Follow');

    const cap = h('div', { class: 'ig-cap' + (p.caption.length > 140 ? ' clamp' : '') }, h('a', { class: 'ig-user', href: '#/feed/@' + p.author.username }, p.author.username), ' ', rich(p.caption));
    const more = p.caption.length > 140 ? h('button', { type: 'button', class: 'ig-more', onclick: (e) => { cap.classList.remove('clamp'); e.target.remove(); } }, 'more') : '';
    const cm = h('div', { class: 'ig-comments' });
    const viewAll = h('button', { type: 'button', class: 'ig-more ig-viewall', onclick: () => loadComments() }, p.comments ? `View all ${p.comments} comment${p.comments === 1 ? '' : 's'}` : '');
    async function loadComments() {
      try {
        const list = await api('GET', `/api/feed/posts/${p.id}/comments`);
        cm.replaceChildren(...list.map((c) => h('div', { class: 'ig-c' },
          h('span', {}, h('a', { class: 'ig-user', href: '#/feed/@' + c.username }, c.username), ' ', rich(c.body)),
          c.userId === me().id || p.mine ? h('button', { type: 'button', class: 'rc-del', 'aria-label': 'Delete comment', onclick: async () => { await api('DELETE', `/api/feed/comments/${c.id}`).catch((e) => toast(e.message)); loadComments(); } }, '✕') : '')));
        viewAll.hidden = true; p.comments = list.length;
      } catch (err) { toast(err.message); }
    }
    const input = h('input', { placeholder: 'Add a comment…', maxlength: '500', 'aria-label': 'Add a comment' });
    const post = h('button', { type: 'button', class: 'ig-post', onclick: async () => {
      if (!input.value.trim()) return;
      try { await api('POST', `/api/feed/posts/${p.id}/comments`, { body: input.value }); input.value = ''; await loadComments(); } catch (err) { toast(err.message); }
    } }, 'Post');
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') post.click(); });

    const card = h('article', { class: 'ig-card' },
      h('header', { class: 'ig-head' }, ringAvatar(p.author),
        h('div', { class: 'ig-who' }, h('a', { class: 'ig-user', href: '#/feed/@' + p.author.username }, p.author.username), p.location ? h('small', {}, p.location) : ''),
        follow, h('button', { type: 'button', class: 'ig-dots', 'aria-label': 'More', onclick: () => { menu.hidden = !menu.hidden; } }, '⋯'), menu),
      carousel(p, () => like(true)),
      h('div', { class: 'ig-actions' }, heart,
        h('button', { type: 'button', class: 'ig-act', 'aria-label': 'Comment', onclick: () => { if (open) open(); else { loadComments(); input.focus(); } } }, '💬'),
        h('button', { type: 'button', class: 'ig-act', 'aria-label': 'Share', onclick: async () => { try { await navigator.clipboard.writeText(`${location.origin}${location.pathname}#/feed/post/${p.id}`); toast('Link copied'); } catch { toast('Could not copy the link.'); } } }, '✈'), save),
      likes, p.caption ? h('div', {}, cap, more) : '', viewAll, cm,
      h('time', { class: 'ig-time' }, ago(p.createdAt)), h('div', { class: 'ig-add' }, input, post));
    paint();
    return card;
  }

  // ---------- Grids (explore, profile, hashtags, saved) ----------
  function tile(p) {
    const m = p.media[0], more = p.media.length > 1;
    const thumb = m.kind === 'video' ? (() => { const v = h('video', { src: m.url + '#t=0.1', preload: 'metadata', playsinline: '', class: 'f-' + p.filter }); v.muted = true; return v; })()
      : h('img', { src: m.url, alt: '', loading: 'lazy', class: 'f-' + p.filter });
    return h('a', { class: 'gtile', href: '#/feed/post/' + p.id, 'aria-label': `Post by ${p.author.displayName}` }, thumb,
      more ? h('span', { class: 'gbadge' }, '❐') : m.kind === 'video' ? h('span', { class: 'gbadge' }, '▶') : '',
      h('span', { class: 'gover' }, `♥ ${p.likes}   💬 ${p.comments}`));
  }

  function paged(container, params, render, empty) {
    let n = 0, busy = false, more = true;
    const list = h('div', { class: render === tile ? 'ggrid' : 'ig-list' }), sentinel = h('div', { class: 'sentinel' });
    container.append(list, sentinel);
    const load = async () => {
      if (busy || !more) return;
      busy = true;
      try {
        const d = await api('GET', '/api/feed/posts?' + new URLSearchParams({ ...params, page: n, size: render === tile ? 18 : 6 }));
        if (!n && !d.posts.length) list.append(h('p', { class: 'hint pad ig-empty' }, empty));
        d.posts.forEach((p) => list.append(render(p)));
        more = d.more; n++;
      } catch (err) { toast(err.message); } finally { busy = false; }
    };
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) load(); }, { root: body, rootMargin: '400px' });
    io.observe(sentinel);
    return () => io.disconnect();
  }

  // ---------- Screens ----------
  let stopPaging = () => {};
  const screen = (...kids) => { stopPaging(); stopPaging = () => {}; body.replaceChildren(...kids); body.scrollTop = 0; };

  function homeView(tab) {
    const tabs = h('nav', { class: 'ig-tabs' }, ...[['latest', 'For you'], ['following', 'Following']].map(([k, l]) => h('button', { class: k === tab ? 'on' : '', onclick: () => go(k === 'latest' ? '' : '/following') }, l)));
    const stories = h('div', { class: 'statusrow ig-stories' });
    const col = h('div', { class: 'ig-col' }, stories, tabs);
    const rail = h('aside', { class: 'ig-rail' }, h('h3', {}, 'Trending'), h('div', { class: 'trending', id: 'igTags' }));
    screen(h('div', { class: 'ig-layout' }, col, rail));
    stopPaging = paged(col, { tab }, (p) => postCard(p), tab === 'following' ? 'Follow people to fill this feed. Their posts will show up here.' : 'No posts yet. Tap ＋ to share the first photo or video.');
    if (window.Social) window.Social.loadStatus(stories);
    api('GET', '/api/feed/tags/trending').then((t) => {
      const box = $('#igTags'); if (!box) return;
      if (!t.length) box.append(h('span', { class: 'hint' }, 'Hashtags in captions show up here.'));
      t.forEach((x) => box.append(h('a', { class: 'trend', href: '#/feed/tag/' + x.tag }, '#' + x.tag, h('small', {}, String(x.n)))));
    }).catch(() => {});
  }

  function gridView(title, sub, params, empty, header) {
    const wrap = h('div', { class: 'ig-wide' }, header || h('div', { class: 'ig-title' }, h('h1', {}, title), sub ? h('p', { class: 'hint' }, sub) : ''));
    screen(wrap);
    stopPaging = paged(wrap, params, tile, empty);
  }

  async function profileView(username) {
    let u;
    try { u = await api('GET', '/api/feed/users/' + encodeURIComponent(username)); } catch (err) { return screen(h('p', { class: 'hint pad' }, err.message)); }
    let following = u.isFollowing;
    const fc = h('b', {}, String(u.followers));
    const fbtn = u.mine ? h('button', { class: 'ghost', onclick: () => { if (window.Account) window.Account.openSecurity(); } }, 'Account security')
      : h('button', { class: 'primary' + (following ? ' on' : ''), onclick: async (e) => {
        try { const r = await api('POST', `/api/blog/users/${u.id}/follow`); following = r.following; fc.textContent = r.followers; e.target.textContent = following ? 'Following' : 'Follow'; } catch (err) { toast(err.message); }
      } }, following ? 'Following' : 'Follow');
    const head = h('header', { class: 'ig-prof' },
      h('span', { class: 'igring big' }, h('span', { class: 'igring-in' }, avatar(u, 'xl'))),
      h('div', {}, h('div', { class: 'ig-prof-top' }, h('h1', {}, u.username), fbtn),
        h('div', { class: 'ig-stats' }, h('span', {}, h('b', {}, String(u.posts)), ' posts'), h('span', {}, fc, ' followers'), h('span', {}, h('b', {}, String(u.following)), ' following')),
        h('b', {}, u.displayName), u.bio ? h('p', { class: 'ig-bio' }, u.bio) : ''));
    gridView('', '', { user: u.username }, u.mine ? 'Share your first photo or video with the ＋ button.' : 'No posts yet.', head);
  }

  async function postView(id) {
    screen(h('p', { class: 'hint pad' }, 'Loading…'));
    try {
      const p = await api('GET', '/api/feed/posts/' + id);
      const card = postCard(p);
      screen(h('div', { class: 'ig-single' }, h('button', { class: 'ghost', onclick: () => history.back() }, '‹ Back'), card));
      card.querySelector('.ig-viewall')?.click(); // the post page shows the comments straight away
    } catch (err) { screen(h('p', { class: 'hint pad' }, err.message)); }
  }

  // ---------- New post ----------
  function composer() {
    dlg?.remove();
    let files = [], filter = 'none', cur = 0;
    const stage = h('div', { class: 'np-stage' }), strip = h('div', { class: 'np-strip' }), filters = h('div', { class: 'np-filters' });
    const caption = h('textarea', { maxlength: '2200', rows: '4', placeholder: 'Write a caption… use #hashtags and @mentions', 'aria-label': 'Caption' });
    const count = h('small', { class: 'hint' }, '0/2200');
    caption.addEventListener('input', () => { count.textContent = `${caption.value.length}/2200`; });
    const loc = h('input', { placeholder: 'Add location', maxlength: '80', 'aria-label': 'Location' });
    const err = h('p', { class: 'err', role: 'alert' });
    const pick = h('input', { type: 'file', multiple: '', accept: 'image/jpeg,image/png,image/gif,image/webp,video/mp4,video/webm', hidden: '' });
    const share = h('button', { type: 'button', class: 'primary' }, 'Share');

    const paint = () => {
      stage.replaceChildren(); strip.replaceChildren(); filters.replaceChildren();
      if (!files.length) {
        stage.append(h('button', { type: 'button', class: 'np-drop', onclick: () => pick.click() }, h('span', {}, '📸'), h('b', {}, 'Select photos and videos'), h('small', {}, 'Up to 10 items, 50 MB each')));
        return;
      }
      const f = files[cur];
      stage.append(f.video ? Object.assign(h('video', { src: f.url, controls: '', playsinline: '', class: 'f-' + filter }), { muted: true }) : h('img', { src: f.url, alt: 'Preview', class: 'f-' + filter }));
      files.forEach((x, i) => strip.append(h('div', { class: 'np-thumb' + (i === cur ? ' on' : '') },
        h('button', { type: 'button', 'aria-label': `Show item ${i + 1}`, onclick: () => { cur = i; paint(); } }, x.video ? h('video', { src: x.url + '#t=0.1', preload: 'metadata' }) : h('img', { src: x.url, alt: '' })),
        h('button', { type: 'button', class: 'np-x', 'aria-label': 'Remove', onclick: () => { URL.revokeObjectURL(x.url); files.splice(i, 1); cur = Math.max(0, Math.min(cur, files.length - 1)); paint(); } }, '✕'))));
      if (files.length < 10) strip.append(h('button', { type: 'button', class: 'np-add', onclick: () => pick.click() }, '＋'));
      const first = files.find((x) => !x.video);
      FILTERS.forEach(([k, label]) => filters.append(h('button', { type: 'button', class: 'np-f' + (k === filter ? ' on' : ''), onclick: () => { filter = k; paint(); } },
        first ? h('img', { src: first.url, alt: '', class: 'f-' + k }) : h('span', { class: 'np-fb f-' + k }), h('small', {}, label))));
    };
    pick.onchange = () => {
      err.textContent = '';
      for (const f of pick.files) {
        if (files.length >= 10) { err.textContent = 'You can add up to 10 photos or videos.'; break; }
        if (f.size > 50 * 1024 * 1024) { err.textContent = `${f.name} is over 50 MB.`; continue; }
        files.push({ file: f, url: URL.createObjectURL(f), video: f.type.startsWith('video/') });
      }
      pick.value = ''; paint();
    };
    share.onclick = async () => {
      if (!files.length) { err.textContent = 'Add at least one photo or video.'; return; }
      share.disabled = true; err.textContent = '';
      try {
        const ids = [];
        for (let i = 0; i < files.length; i++) {
          share.textContent = `Uploading ${i + 1} of ${files.length}…`;
          const fd = new FormData(); fd.append('file', files[i].file);
          ids.push((await api('POST', '/api/social/upload', fd, true)).id);
        }
        share.textContent = 'Sharing…';
        const r = await api('POST', '/api/feed/posts', { caption: caption.value, location: loc.value, filter, media: ids });
        files.forEach((x) => URL.revokeObjectURL(x.url));
        dlg.close(); toast('Posted'); go('/post/' + r.id);
      } catch (e) { err.textContent = e.message; } finally { share.disabled = false; share.textContent = 'Share'; }
    };
    dlg = h('dialog', { class: 'npdlg' }, h('div', { class: 'dlg' }, h('h3', {}, 'Create new post'), pick, stage, strip, filters,
      h('label', {}, 'Caption', caption, count), h('label', {}, 'Location', loc), err,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => dlg.close() }, 'Cancel'), share)));
    document.body.append(dlg); dlg.showModal(); paint();
  }

  // ---------- Frame and routing ----------
  function frame() {
    if (body) return;
    const nav = h('nav', { class: 'ig-nav' },
      ...[['🏠', 'Home', ''], ['🔍', 'Explore', '/explore'], ['🔖', 'Saved', '/saved']].map(([i, l, p]) => h('button', { type: 'button', 'aria-label': l, title: l, onclick: () => go(p) }, i)),
      h('button', { type: 'button', class: 'ig-new', 'aria-label': 'Create new post', title: 'New post', onclick: composer }, '＋'),
      h('button', { type: 'button', 'aria-label': 'Your profile', title: 'Your profile', onclick: () => go('/@' + me().username) }, '👤'));
    body = h('div', { class: 'feed-body' });
    page.append(h('header', { class: 'feed-head' }, h('button', { class: 'ghost', onclick: () => window.Commons.leaveViews() }, '‹ Chats'), h('strong', { class: 'ig-brand' }, 'Feed'), nav), body);
  }

  function route() {
    if (!location.hash.startsWith('#/feed') || !me()) return;
    frame(); window.Commons.enterView('feed'); page.hidden = false;
    const [a, b] = location.hash.slice(6).split('/').filter(Boolean).map(decodeURIComponent);
    if (!a) return homeView('latest');
    if (a === 'following') return homeView('following');
    if (a === 'explore') {
      gridView('Explore', 'Popular posts from the community', { tab: 'explore' }, 'Nothing to explore yet.');
      return;
    }
    if (a === 'saved') return gridView('Saved', 'Only you can see this', { tab: 'saved' }, 'Tap the bookmark on a post to save it here.');
    if (a === 'tag') return gridView('#' + b, 'Posts with this hashtag', { tag: b }, 'No posts with this hashtag yet.');
    if (a === 'post') return postView(Number(b));
    if (a[0] === '@') return profileView(a.slice(1));
    homeView('latest');
  }

  function close() { stopPaging(); stopPaging = () => {}; page.hidden = true; page.querySelectorAll('video').forEach((v) => v.pause()); dlg?.remove(); dlg = null; }

  window.addEventListener('hashchange', route);
  $('#feedBtn').onclick = () => (location.hash === '#/feed' ? route() : go(''));
  window.Commons.registerView('feed', close);
  window.Feed = { onEnter: route, close };
})();
