(() => {
  const { api, h, toast, parseTime, me } = window.Commons;
  const { render } = window.MD;
  const $ = (s) => document.querySelector(s);
  const page = $('#blog'), view = $('#blogBody');
  let timer = null;

  const go = (p) => { location.hash = '#/blog' + p; };
  const when = (s) => (s ? parseTime(s).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const note = (t) => view.replaceChildren(h('p', { class: 'hint pad' }, t));
  const avatar = (u) => h('span', { class: `av sm c${u.id % 7}` }, u.displayName[0].toUpperCase());

  // ---------- Small shared pieces ----------
  function toggleBtn(p, kind) {
    const b = h('button', { type: 'button', class: 'pill' });
    const paint = () => {
      b.textContent = kind === 'like' ? `${p.liked ? '♥' : '♡'} ${p.likes}` : p.bookmarked ? '★ Saved' : '☆ Save';
      b.classList.toggle('on', kind === 'like' ? p.liked : p.bookmarked);
    };
    paint();
    b.onclick = async () => {
      try {
        const r = await api('POST', `/api/blog/posts/${p.id}/${kind === 'like' ? 'like' : 'bookmark'}`);
        if (kind === 'like') { p.liked = r.on; p.likes = r.count; } else p.bookmarked = r.on;
        paint();
      } catch (err) { toast(err.message); }
    };
    return b;
  }

  const tagRow = (tags) => h('div', { class: 'tagrow' }, ...tags.map((t) =>
    h('a', { class: 'tg', href: '#/blog/tag/' + encodeURIComponent(t) }, '#' + t)));

  function card(p) {
    return h('article', { class: 'card' },
      p.coverId ? h('img', { class: 'thumb', src: `/api/blog/images/${p.coverId}`, alt: '', loading: 'lazy' }) : '',
      h('div', { class: 'card-b' },
        h('a', { class: 'au', href: '#/blog/@' + p.author.username }, avatar(p.author), p.author.displayName),
        h('h2', {}, h('a', { href: '#/blog/post/' + p.id }, p.title || 'Untitled')),
        h('p', { class: 'ex' }, p.subtitle || p.excerpt),
        tagRow(p.tags),
        h('div', { class: 'stats' }, toggleBtn(p, 'like'), h('span', { class: 'pill' }, `💬 ${p.comments}`), toggleBtn(p, 'mark'),
          h('span', { class: 'meta' }, `${when(p.publishedAt)} · ${p.readMins} min read`))));
  }

  // ---------- Feed ----------
  function tabsBar(tab) {
    return h('nav', { class: 'tabs blog-tabs' }, ...[['latest', 'Latest'], ['trending', 'Trending'], ['following', 'Following'], ['bookmarks', 'Bookmarks']]
      .map(([k, l]) => h('button', { class: k === tab ? 'on' : '', onclick: () => go('/feed/' + k) }, l)));
  }

  function sideBox() {
    const box = h('aside', { class: 'blog-side' },
      h('div', { class: 'box' },
        h('button', { class: 'primary wide', onclick: () => go('/write') }, 'Write an article'),
        h('button', { class: 'ghost wide', onclick: () => go('/me') }, 'My articles')));
    const tags = h('div', { class: 'trending' });
    box.append(h('div', { class: 'box' }, h('h3', {}, 'Popular tags'), tags));
    api('GET', '/api/blog/tags/popular').then((list) => {
      if (!list.length) tags.append(h('span', { class: 'hint' }, 'No tags yet.'));
      list.forEach((x) => tags.append(h('button', { class: 'trend', onclick: () => go('/tag/' + encodeURIComponent(x.tag)) }, '#' + x.tag, h('small', {}, String(x.n)))));
    }).catch(() => {});
    return box;
  }

  function feedInto(main, params) {
    const list = h('div', { class: 'cards' });
    const more = h('button', { class: 'ghost wide', hidden: '' }, 'Load more');
    main.append(list, more);
    let n = 0;
    const load = async () => {
      try {
        const d = await api('GET', '/api/blog/feed?' + new URLSearchParams({ ...params, page: n }));
        if (!n && !d.posts.length) list.append(h('p', { class: 'hint pad' },
          params.tab === 'following' ? 'Follow authors to see their articles here.' : params.tab === 'bookmarks' ? 'Articles you save appear here.' : 'No articles here yet.'));
        d.posts.forEach((p) => list.append(card(p)));
        more.hidden = !d.more;
        n++;
      } catch (err) { toast(err.message); }
    };
    more.onclick = load;
    load();
  }

  function feedView(params, title) {
    view.replaceChildren();
    const main = h('main', { class: 'blog-main' }, title ? h('h1', { class: 'blog-h' }, title) : tabsBar(params.tab));
    feedInto(main, params);
    view.append(h('div', { class: 'blog-grid' }, main, sideBox()));
  }

  // ---------- Article page ----------
  async function postView(id) {
    note('Loading…');
    let p;
    try { p = await api('GET', '/api/blog/posts/' + id); } catch (err) { return note(err.message); }
    const mine = p.authorId === me().id;
    const { root: md, toc } = render(p.body);
    const art = h('article', { class: 'post' });
    if (p.status === 'draft') art.append(h('p', { class: 'banner' }, 'Draft – only you can see this.'));
    if (p.coverId) art.append(h('img', { class: 'cover', src: `/api/blog/images/${p.coverId}`, alt: '' }));
    art.append(h('h1', {}, p.title || 'Untitled'));
    if (p.subtitle) art.append(h('p', { class: 'sub' }, p.subtitle));

    const byline = h('div', { class: 'byline' },
      h('a', { class: 'au', href: '#/blog/@' + p.author.username }, avatar(p.author), p.author.displayName),
      h('span', { class: 'meta' }, `${when(p.publishedAt || p.updatedAt)} · ${p.readMins} min read · ${p.views} views`));
    if (!mine) byline.append(followBtn(p.author.id, p.following));
    art.append(byline, tagRow(p.tags));

    const actions = h('div', { class: 'actions' });
    if (p.status === 'published') actions.append(toggleBtn(p, 'like'), toggleBtn(p, 'mark'),
      h('button', { class: 'pill', onclick: async () => { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copy the link from the address bar.'); } } }, '🔗 Share'));
    if (mine) actions.append(h('button', { class: 'ghost', onclick: () => go('/write/' + p.id) }, 'Edit'),
      h('button', { class: 'ghost', onclick: async () => { if (confirm('Delete this article for good?')) { await api('DELETE', '/api/blog/posts/' + p.id).catch((e) => toast(e.message)); go('/me'); } } }, 'Delete'));
    art.append(actions);

    if (toc.length >= 3) art.append(h('nav', { class: 'toc' }, h('b', {}, 'In this article'), ...toc.filter((t) => t.lvl <= 3).map((t) =>
      h('button', { type: 'button', style: '', onclick: () => document.getElementById(t.id).scrollIntoView({ behavior: 'smooth' }) }, t.text))));
    art.append(md);

    if (p.seriesPosts.length > 1) art.append(h('div', { class: 'series' }, h('b', {}, 'Series: ' + p.series),
      h('ol', {}, ...p.seriesPosts.map((s) => h('li', {}, s.id === p.id ? h('b', {}, s.title) : h('a', { href: '#/blog/post/' + s.id }, s.title))))));

    if (p.status === 'published') art.append(commentsBox(p));
    view.replaceChildren(art);
    const bar = $('#readbar');
    view.onscroll = () => { const max = view.scrollHeight - view.clientHeight; bar.style.width = (max > 0 ? Math.min(100, (view.scrollTop / max) * 100) : 0) + '%'; };
    view.onscroll();
  }

  function followBtn(userId, following) {
    const b = h('button', { type: 'button', class: 'pill' });
    const paint = () => { b.textContent = following ? 'Following ✓' : '+ Follow'; b.classList.toggle('on', following); };
    paint();
    b.onclick = async () => {
      try { following = (await api('POST', `/api/blog/users/${userId}/follow`)).following; paint(); } catch (err) { toast(err.message); }
    };
    return b;
  }

  // ---------- Comments ----------
  function commentsBox(p) {
    const box = h('section', { class: 'cms' });
    const head = h('h3', {}, 'Comments');
    const list = h('div', {});
    const mineId = me().id;

    const form = (parentId, done) => {
      const ta = h('textarea', { maxlength: '1000', placeholder: parentId ? 'Write a reply…' : 'Join the discussion…', rows: '3' });
      const btn = h('button', { class: 'primary', type: 'button' }, parentId ? 'Reply' : 'Comment');
      btn.onclick = async () => {
        if (!ta.value.trim()) return;
        try { await api('POST', `/api/blog/posts/${p.id}/comments`, { body: ta.value, parentId }); ta.value = ''; done(); } catch (err) { toast(err.message); }
      };
      return h('div', { class: 'cmform' }, ta, btn);
    };

    const one = (c, all, reply) => {
      const el = h('div', { class: 'cm' });
      if (c.deleted) { el.append(h('p', { class: 'meta' }, 'Comment deleted')); return el; }
      el.append(h('div', { class: 'meta' }, h('b', {}, c.displayName), ` · ${when(c.createdAt)}`), h('p', {}, c.body));
      const bar = h('div', { class: 'actions' });
      const slot = h('div', {});
      if (!reply) bar.append(h('button', { class: 'tg', onclick: () => { slot.replaceChildren(slot.firstChild ? '' : form(c.id, draw)); } }, 'Reply'));
      if (c.userId === mineId || p.authorId === mineId) bar.append(h('button', { class: 'tg', onclick: async () => { await api('DELETE', '/api/blog/comments/' + c.id).catch((e) => toast(e.message)); draw(); } }, 'Delete'));
      el.append(bar, slot);
      return el;
    };

    async function draw() {
      try {
        const all = await api('GET', `/api/blog/posts/${p.id}/comments`);
        list.replaceChildren();
        all.filter((c) => !c.parentId).forEach((c) => {
          const el = one(c, all, false);
          all.filter((k) => k.parentId === c.id).forEach((k) => el.append(h('div', { class: 'cm-reply' }, one(k, all, true))));
          list.append(el);
        });
        head.textContent = `${all.filter((c) => !c.deleted).length} comments`;
      } catch (err) { toast(err.message); }
    }
    box.append(head, form(null, draw), list);
    draw();
    return box;
  }

  // ---------- Editor ----------
  async function editorView(id) {
    let p = { title: '', subtitle: '', body: '', tags: [], series: '', coverId: null, status: 'draft' };
    if (id) {
      try {
        p = await api('GET', '/api/blog/posts/' + id);
        if (p.authorId !== me().id) return note('You can only edit your own articles.');
      } catch (err) { return note(err.message); }
    }
    let dirty = false, coverId = p.coverId;
    const title = h('input', { class: 't-title', placeholder: 'Article title', maxlength: '150', 'aria-label': 'Title' });
    const subtitle = h('input', { placeholder: 'Subtitle (optional)', maxlength: '200', 'aria-label': 'Subtitle' });
    const tags = h('input', { placeholder: 'Tags, separated by commas (up to 5)', 'aria-label': 'Tags' });
    const series = h('input', { placeholder: 'Series name (optional)', maxlength: '80', 'aria-label': 'Series' });
    const ta = h('textarea', { class: 'ta', placeholder: 'Write in Markdown…  # Heading, **bold**, `code`, ``` for code blocks', 'aria-label': 'Article body' });
    const prev = h('div', { class: 'preview md-wrap' });
    const status = h('span', { class: 'meta' });
    title.value = p.title; subtitle.value = p.subtitle; tags.value = p.tags.join(', '); series.value = p.series; ta.value = p.body;

    const update = () => { dirty = true; prev.replaceChildren(render(ta.value).root); };
    [title, subtitle, tags, series].forEach((el) => el.addEventListener('input', () => { dirty = true; }));
    ta.addEventListener('input', update);
    // Pasting code turns it into a code block automatically, with the language detected and indentation fixed
    ta.addEventListener('paste', async (e) => {
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (!text || text.split('\n').filter((l) => l.trim()).length < 3) return;
      const before = ta.value.slice(0, ta.selectionStart);
      if ((before.match(/^(`{3,}|~{3,})/gm) || []).length % 2) return; // already inside a code block: paste normally
      if (!window.MD.looksLikeCode(text)) return;
      e.preventDefault();
      let code = text.replace(/\s+$/, ''), lang = window.Fmt.detect(code), note = '';
      try { const r = await window.Fmt.format(code, lang); code = r.code; lang = r.lang || lang; }
      catch (err) { note = ` (${err.message} Pasted as typed.)`; }
      let fence = '```';
      while (code.includes(fence)) fence += '`';
      const block = `\n\n${fence}${lang}\n${code}\n${fence}\n\n`;
      ta.focus();
      if (!document.execCommand('insertText', false, block)) ta.setRangeText(block, ta.selectionStart, ta.selectionEnd, 'end');
      update();
      toast(`Pasted as a ${lang || 'code'} block with colours and indentation. Ctrl+Z undoes it.${note}`);
    });

    const cover = h('div', { class: 'cover-pick' });
    const paintCover = () => {
      cover.replaceChildren();
      if (coverId) cover.append(h('img', { class: 'cover', src: `/api/blog/images/${coverId}`, alt: 'Cover' }),
        h('button', { type: 'button', class: 'ghost', onclick: () => { coverId = null; dirty = true; paintCover(); } }, 'Remove cover'));
      else cover.append(h('button', { type: 'button', class: 'ghost', onclick: () => pickImage((r) => { coverId = r.id; dirty = true; paintCover(); }) }, 'Add cover image'));
    };
    paintCover();

    function pickFile(accept, url, field, done) {
      const f = h('input', { type: 'file', accept });
      f.onchange = async () => {
        if (!f.files[0]) return;
        const fd = new FormData();
        fd.append(field, f.files[0]);
        toast('Uploading… videos can take a moment');
        try { done(await api('POST', url, fd, true)); toast('Added'); } catch (err) { toast(err.message); }
      };
      f.click();
    }
    function pickImage(done) { pickFile('image/jpeg,image/png,image/gif,image/webp', '/api/blog/images', 'image', done); }

    // Put text at the cursor; optionally select a placeholder inside it so you can type over it
    const insert = (text, select) => {
      const s = ta.selectionStart;
      ta.setRangeText(text, s, ta.selectionEnd, 'end');
      if (select) { const at = s + text.indexOf(select); ta.setSelectionRange(at, at + select.length); }
      ta.focus(); update();
    };
    const wrap = (l, r = l, ph = 'text') => {
      const s = ta.selectionStart, e = ta.selectionEnd;
      ta.setRangeText(l + (ta.value.slice(s, e) || ph) + r, s, e, 'select');
      ta.focus(); update();
    };
    const line = (prefix) => {
      const at = ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
      ta.setRangeText(prefix, at, at, 'end');
      ta.focus(); update();
    };
    const media = (kind) => pickFile(kind === 'video' ? 'video/mp4,video/webm' : 'image/jpeg,image/png,image/gif,image/webp', '/api/blog/media', 'file',
      (r) => insert(kind === 'video' ? `\n\n!video[Add a caption](${r.url})\n\n` : `\n\n![Add a caption](${r.url})\n\n`, 'Add a caption'));

    // Code block dialog: paste code, pick a language, done
    const LANGS = [['', 'Plain text'], ['groovy', 'Jenkinsfile / Groovy'], ['bash', 'Shell / Bash'], ['yaml', 'YAML'], ['json', 'JSON'], ['dockerfile', 'Dockerfile'],
      ['js', 'JavaScript'], ['ts', 'TypeScript'], ['python', 'Python'], ['java', 'Java'], ['go', 'Go'], ['sql', 'SQL'], ['html', 'HTML / XML']];
    const guess = (c) => /\bstage\s*\(|\bpipeline\s*\{|\bsteps\s*\{/.test(c) ? 'groovy' : /^\s*FROM\s/m.test(c) ? 'dockerfile'
      : /^\s*[{[]/.test(c) ? 'json' : /^\s*[\w-]+:(\s|$)/m.test(c) && !/[{;]/.test(c) ? 'yaml' : /^#!|^\s*(docker|kubectl|npm|git|sudo|apt|cd|ls)\s/m.test(c) ? 'bash'
      : /^\s*(def|import|print)\b/m.test(c) ? 'python' : '';
    const codeLang = h('select', { 'aria-label': 'Language' }, ...LANGS.map(([v, l]) => h('option', { value: v }, l)));
    const codeTitle = h('input', { placeholder: 'e.g. Jenkinsfile', maxlength: '60' });
    const codeText = h('textarea', { class: 'codein', rows: '12', spellcheck: 'false', placeholder: 'Paste your code here' });
    const codeTidy = h('input', { type: 'checkbox', checked: '' });
    const tidyNow = async () => {
      if (!codeText.value.trim()) return false;
      try {
        const r = await window.Fmt.format(codeText.value, codeLang.value);
        codeText.value = r.code;
        if (!codeLang.value && LANGS.some(([v]) => v === r.lang)) codeLang.value = r.lang;
        toast(r.note || 'Indentation tidied');
        return true;
      } catch (err) { toast(err.message); return false; } // a syntax problem is explained and your code is left as typed
    };
    const codeDlg = h('dialog', {}, h('div', { class: 'dlg' }, h('h3', {}, 'Add a code block'),
      h('label', {}, 'Language', codeLang), h('label', {}, 'Title (optional)', codeTitle), h('label', {}, 'Code', codeText),
      h('label', { class: 'check' }, codeTidy, ' Fix the indentation automatically for this language'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'ghost', onclick: () => codeDlg.close() }, 'Cancel'),
        h('button', { type: 'button', class: 'ghost', onclick: tidyNow }, 'Tidy now'),
        h('button', { type: 'button', class: 'primary', onclick: async () => {
          if (!codeText.value.trim()) return toast('Paste some code first.');
          if (codeTidy.checked) await tidyNow();
          const code = codeText.value.replace(/\s+$/, '');
          let fence = '```';
          while (code.includes(fence)) fence += '`'; // stays safe even if your code contains backticks
          const t = codeTitle.value.trim().replace(/[\r\n]+/g, ' ');
          codeDlg.close();
          insert(`\n\n${fence}${codeLang.value}${t ? ' ' + t : ''}\n${code}\n${fence}\n\n`);
        } }, 'Insert code'))));
    // Fix the indentation of code you already wrote: the block your cursor is in, or every block
    async function tidyBlocks() {
      const lines = ta.value.split('\n');
      const at = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
      const blocks = [];
      for (let i = 0; i < lines.length; i++) {
        const m = /^(`{3,}|~{3,})\s*([^\s`]*)/.exec(lines[i]);
        if (!m) continue;
        const close = new RegExp(`^\\s*${m[1][0]}{${m[1].length},}\\s*$`);
        let j = i + 1;
        while (j < lines.length && !close.test(lines[j])) j++;
        blocks.push({ start: i, end: j, lang: m[2] });
        i = j;
      }
      const here = blocks.filter((b) => at >= b.start && at <= b.end);
      const todo = here.length ? here : blocks;
      if (!todo.length) return toast('Add a code block first, then tidy it.');
      let fixed = 0; const problems = [];
      for (const b of todo.slice().reverse()) {
        try {
          const r = await window.Fmt.format(lines.slice(b.start + 1, b.end).join('\n'), b.lang);
          lines.splice(b.start + 1, b.end - b.start - 1, ...r.code.split('\n'));
          fixed++;
        } catch (err) { problems.push(err.message); }
      }
      ta.value = lines.join('\n'); update();
      toast(problems.length ? problems[0] : `Tidied ${fixed} code block${fixed === 1 ? '' : 's'}`);
    }
    const openCode = () => {
      codeText.value = ta.value.slice(ta.selectionStart, ta.selectionEnd); // selected text moves into the dialog
      codeLang.value = guess(codeText.value);
      codeTitle.value = '';
      codeDlg.showModal();
      codeText.focus();
    };

    const tb = (label, fn, tip) => h('button', { type: 'button', title: tip, 'aria-label': tip, onclick: fn }, label);
    const toolbar = h('div', { class: 'toolbar' },
      tb('H2', () => line('## '), 'Heading'), tb('B', () => wrap('**'), 'Bold'), tb('I', () => wrap('*'), 'Italic'),
      tb('`', () => wrap('`'), 'Inline code'), tb('Code block', openCode, 'Add a code block (select your code first to move it in)'),
      tb('Tidy code', tidyBlocks, 'Fix the indentation of the code block your cursor is in (or all code blocks)'),
      tb('Link', () => wrap('[', '](https://)', 'link text'), 'Link'), tb('• List', () => line('- '), 'List'), tb('❝', () => line('> '), 'Quote'),
      tb('Tip box', () => insert('\n\n> [!TIP]\n> Your helpful tip here\n\n', 'Your helpful tip here'), 'Highlighted tip box'),
      tb('Image', () => media('image'), 'Upload an image'), tb('Video', () => media('video'), 'Upload a short video (MP4 or WebM, up to 40 MB)'));
    const hint = h('p', { class: 'hint-line' }, 'Select pasted code and press “Code block” to show it as code. Image and Video add media on their own line with a caption.');

    async function save(publish, silent) {
      const data = { title: title.value, subtitle: subtitle.value, body: ta.value, series: series.value, coverId,
        tags: tags.value.split(',').map((t) => t.trim()).filter(Boolean), publish };
      try {
        const r = id ? await api('PUT', '/api/blog/posts/' + id, data) : await api('POST', '/api/blog/posts', data);
        if (!id) history.replaceState(null, '', '#/blog/write/' + r.id);
        id = r.id; dirty = false; p.status = publish ? 'published' : 'draft';
        status.textContent = 'Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (publish) { toast('Published'); go('/post/' + id); } else if (!silent) { toast('Draft saved'); render_buttons(); }
      } catch (err) { if (!silent) toast(err.message); }
    }

    const buttons = h('div', { class: 'actions' });
    function render_buttons() {
      buttons.replaceChildren(
        p.status === 'published'
          ? h('button', { class: 'primary', type: 'button', onclick: () => save(true) }, 'Update article')
          : h('button', { class: 'primary', type: 'button', onclick: () => save(true) }, 'Publish'),
        p.status === 'published'
          ? h('button', { class: 'ghost', type: 'button', onclick: () => save(false) }, 'Unpublish')
          : h('button', { class: 'ghost', type: 'button', onclick: () => save(false) }, 'Save draft'),
        id ? h('button', { class: 'ghost', type: 'button', onclick: () => go('/post/' + id) }, 'View') : '', status);
    }
    render_buttons();

    const grid = h('div', { class: 'editor-grid' }, h('div', { class: 'edit' }, toolbar, ta), prev);
    const toggle = h('button', { type: 'button', class: 'ghost only-narrow', onclick: () => grid.classList.toggle('show-prev') }, 'Preview / Edit');
    view.replaceChildren(h('section', { class: 'editor' }, cover, title, subtitle, h('div', { class: 'two' }, tags, series), toggle, hint, grid, buttons, codeDlg));
    update(); dirty = false;
    // Drafts save themselves every 20 seconds while you type
    timer = setInterval(() => { if (dirty && p.status !== 'published' && (title.value || ta.value)) save(false, true); }, 20000);
  }

  // ---------- My articles and author pages ----------
  async function mineView() {
    note('Loading…');
    try {
      const list = await api('GET', '/api/blog/mine');
      const totals = list.filter((p) => p.status === 'published').reduce((a, p) => ({ v: a.v + p.views, l: a.l + p.likes, c: a.c + p.comments }), { v: 0, l: 0, c: 0 });
      const row = (p) => h('div', { class: 'row-item' },
        h('div', {}, h('a', { href: '#/blog/' + (p.status === 'draft' ? 'write/' : 'post/') + p.id }, p.title || 'Untitled'),
          h('div', { class: 'meta' }, `${p.status === 'draft' ? 'Draft' : 'Published'} · updated ${when(p.updatedAt)}` + (p.status === 'published' ? ` · ${p.views} views · ${p.likes} likes · ${p.comments} comments` : ''))),
        h('div', { class: 'actions' }, h('button', { class: 'ghost', onclick: () => go('/write/' + p.id) }, 'Edit'),
          h('button', { class: 'ghost', onclick: async () => { if (confirm('Delete this article for good?')) { await api('DELETE', '/api/blog/posts/' + p.id).catch((e) => toast(e.message)); mineView(); } } }, 'Delete')));
      const sec = (t, arr) => h('div', {}, h('h3', {}, `${t} (${arr.length})`), ...(arr.length ? arr.map(row) : [h('p', { class: 'hint' }, 'Nothing here yet.')]));
      view.replaceChildren(h('section', { class: 'mine' },
        h('div', { class: 'row-item' }, h('h1', { class: 'blog-h' }, 'My articles'), h('button', { class: 'primary', onclick: () => go('/write') }, 'Write')),
        h('p', { class: 'meta' }, `Totals: ${totals.v} views · ${totals.l} likes · ${totals.c} comments`),
        sec('Drafts', list.filter((p) => p.status === 'draft')), sec('Published', list.filter((p) => p.status === 'published'))));
    } catch (err) { note(err.message); }
  }

  async function profileView(username) {
    note('Loading…');
    let u;
    try { u = await api('GET', '/api/blog/users/' + encodeURIComponent(username)); } catch (err) { return note(err.message); }
    const head = h('section', { class: 'prof' },
      h('div', { class: 'byline' }, h('span', { class: `av c${u.id % 7}` }, u.displayName[0].toUpperCase()),
        h('div', {}, h('h1', { class: 'blog-h' }, u.displayName), h('span', { class: 'meta' }, '@' + u.username))),
      u.bio ? h('p', {}, u.bio) : '',
      h('p', { class: 'meta' }, `${u.articles} articles · ${u.followers} followers · ${u.following} following`));
    if (u.id !== me().id) head.append(followBtn(u.id, u.isFollowing));
    const main = h('main', { class: 'blog-main' }, head);
    feedInto(main, { author: u.username });
    view.replaceChildren(h('div', { class: 'blog-grid' }, main, sideBox()));
  }

  // ---------- Routing ----------
  function show(on) { page.hidden = !on; $('#app').hidden = on; }

  function route() {
    if (!location.hash.startsWith('#/blog') || !me()) return;
    clearInterval(timer);
    view.onscroll = null;
    $('#readbar').style.width = '0';
    window.Commons.enterView('blog');
    show(true);
    view.scrollTop = 0;
    const [a, b] = location.hash.slice(6).split('/').filter(Boolean).map(decodeURIComponent);
    if (!a || a === 'feed') return feedView({ tab: b || 'latest' });
    if (a === 'tag') return feedView({ tag: b }, '#' + b);
    if (a === 'search') return feedView({ q: b }, `Results for “${b}”`);
    if (a === 'post') return postView(Number(b));
    if (a === 'write') return editorView(b ? Number(b) : 0);
    if (a === 'me') return mineView();
    if (a[0] === '@') return profileView(a.slice(1));
    feedView({ tab: 'latest' });
  }

  window.addEventListener('hashchange', route);
  $('#blogBtn').onclick = () => (location.hash === '#/blog' ? route() : go(''));
  $('#writeBtn').onclick = () => go('/write');
  $('#blogBack').onclick = () => { clearInterval(timer); window.Commons.leaveViews(); };
  $('#blogSearch').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#blogQ').value.trim();
    if (q) go('/search/' + encodeURIComponent(q));
  });

  window.Commons.registerView('blog', () => { clearInterval(timer); page.hidden = true; });
  window.Blog = {
    onEnter: route,
    close: () => { clearInterval(timer); page.hidden = true; view.replaceChildren(); },
  };
})();
