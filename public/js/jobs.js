// Job portal: a central hub where members find jobs by category, and recruiters (HR) post jobs for their company
(() => {
  const { api, h, toast, me, parseTime } = window.Commons;
  const $ = (s) => document.querySelector(s);
  const page = $('#jobs');
  let meta = null, view, bar, dlg;

  const go = (p) => { location.hash = '#/jobs' + p; };
  const ICONS = { 'Software Development': '💻', 'Data & AI': '📊', 'DevOps & Cloud': '☁️', Cybersecurity: '🛡️', 'Design & UX': '🎨', 'Product Management': '🧭', Marketing: '📣',
    'Sales & Business': '🤝', 'Human Resources': '👥', 'Finance & Accounting': '💰', 'Customer Support': '🎧', Operations: '⚙️', Education: '🎓', Healthcare: '⚕️', Other: '📌' };
  const SYM = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', SGD: 'S$', AUD: 'A$', CAD: 'C$' };
  const ago = (s) => {
    if (!s) return '';
    const d = Math.floor((Date.now() - parseTime(s)) / 864e5);
    return d < 1 ? 'Today' : d === 1 ? 'Yesterday' : d < 30 ? `${d} days ago` : parseTime(s).toLocaleDateString([], { day: 'numeric', month: 'short' });
  };
  const num = (n) => +n.toFixed(n < 10 ? 1 : 0);
  function salary(j) {
    if (j.salaryMin == null && j.salaryMax == null) return 'Not disclosed';
    const lo = j.salaryMin ?? j.salaryMax, hi = j.salaryMax ?? j.salaryMin, s = SYM[j.currency] || '';
    if (j.currency === 'INR') return lo === hi ? `₹${num(lo / 1e5)} LPA` : `₹${num(lo / 1e5)}–${num(hi / 1e5)} LPA`;
    const k = (n) => (n >= 1000 ? `${num(n / 1000)}k` : n);
    return (lo === hi ? `${s}${k(lo)}` : `${s}${k(lo)}–${k(hi)}`) + ' / year';
  }
  const exp = (j) => (j.expMax ? `${j.expMin}–${j.expMax} yrs` : j.expMin ? `${j.expMin}+ yrs` : 'Fresher friendly');
  const logo = (c, big) => h('span', { class: `clogo c${c.id % 7}` + (big ? ' big' : '') }, c.name[0].toUpperCase());
  const tick = (c) => (c.verified ? h('span', { class: 'vbadge', title: 'Company verified through its own email domain' }, '✓ Verified') : '');
  const chip = (t, cls = '') => h('span', { class: 'jchip ' + cls }, t);
  const note = (t) => view.replaceChildren(h('p', { class: 'hint pad' }, t));
  const fld = (label, el, hint) => h('label', { class: 'jf' }, label, el, hint ? h('small', { class: 'hint' }, hint) : '');
  const sel = (opts, value, attrs = {}) => { const s = h('select', attrs, ...opts.map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o)))); s.value = value ?? ''; return s; };
  const mdBox = (text) => (text ? window.MD.render(text).root : '');
  const ensureMeta = async () => { if (!meta) meta = await api('GET', '/api/jobs/meta'); return meta; };
  const refreshMeta = async () => { meta = await api('GET', '/api/jobs/meta'); return meta; };

  function saveBtn(j) {
    const b = h('button', { type: 'button', class: 'jsave', 'aria-label': 'Save job' });
    const paint = () => { b.textContent = j.saved ? '🔖 Saved' : '🏷 Save'; b.classList.toggle('on', j.saved); };
    paint();
    b.onclick = async (e) => { e.preventDefault(); try { j.saved = (await api('POST', `/api/jobs/${j.id}/save`)).saved; paint(); } catch (err) { toast(err.message); } };
    return b;
  }

  function jobCard(j) {
    return h('article', { class: 'jcard' }, logo(j.company),
      h('div', { class: 'jcard-b' },
        h('h3', {}, h('a', { href: '#/jobs/view/' + j.id }, j.title)),
        h('div', { class: 'jco' }, h('a', { href: '#/jobs/company/' + j.company.id }, j.company.name), tick(j.company)),
        h('div', { class: 'jchips' }, chip('📍 ' + (j.location || j.mode)), chip(j.mode), chip(j.type), chip('🎓 ' + exp(j)), chip('💰 ' + salary(j), 'pay')),
        j.skills.length ? h('div', { class: 'jskills' }, ...j.skills.slice(0, 5).map((s) => h('span', {}, s))) : '',
        h('div', { class: 'jmeta' }, h('span', {}, ago(j.publishedAt)), j.applied ? h('span', { class: 'japplied' }, '✓ Applied') : saveBtn(j))));
  }

  function listInto(container, params, empty) {
    const list = h('div', { class: 'jlist' }), more = h('button', { class: 'ghost wide', hidden: '' }, 'Show more jobs');
    container.append(list, more);
    let n = 0;
    const load = async () => {
      try {
        const d = await api('GET', '/api/jobs?' + new URLSearchParams({ ...params, page: n }));
        if (!n && !d.jobs.length) list.append(h('div', { class: 'jempty' }, h('b', {}, 'No jobs match yet'), h('p', { class: 'hint' }, empty || 'Try fewer filters, a different keyword, or check back soon.')));
        d.jobs.forEach((j) => list.append(jobCard(j)));
        more.hidden = !d.more; n++;
      } catch (err) { toast(err.message); }
    };
    more.onclick = load;
    return load();
  }

  // ---------- Hub: the central place to find jobs ----------
  async function hubView() {
    note('Loading…');
    let m; try { m = await refreshMeta(); } catch (err) { return note(err.message); }
    const kw = h('input', { placeholder: 'Job title, skill or company', 'aria-label': 'Keywords' });
    const loc = h('input', { placeholder: 'City or "Remote"', 'aria-label': 'Location' });
    const cat = sel([['', 'All categories'], ...m.categories.map((c) => c.name)], '', { 'aria-label': 'Category' });
    const search = () => { const q = {}; if (kw.value.trim()) q.q = kw.value.trim(); if (loc.value.trim()) q.location = loc.value.trim(); if (cat.value) q.category = cat.value; go('/search/' + encodeURIComponent(new URLSearchParams(q).toString())); };
    [kw, loc].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); }));
    const latest = h('div', {});
    view.replaceChildren(
      h('section', { class: 'jhero' }, h('div', { class: 'jwrap' },
        h('h1', {}, 'Find your next opportunity'),
        h('p', {}, `${m.totals.jobs} open job${m.totals.jobs === 1 ? '' : 's'} from ${m.totals.companies} verified compan${m.totals.companies === 1 ? 'y' : 'ies'}, all in one place.`),
        h('div', { class: 'jsearch' }, kw, loc, cat, h('button', { class: 'jbtn', onclick: search }, 'Search jobs')))),
      h('section', { class: 'jwrap jtrust' },
        ...[['✔', 'Verified companies', 'Recruiters confirm their company email domain'], ['🔐', 'Email-verified recruiters', 'Every job is posted by a confirmed email'],
          ['🛡', 'Two-step protected', 'Recruiter accounts can require authenticator codes'], ['🚫', 'Never pay to apply', 'Report any job that asks for money']]
          .map(([i, t, s]) => h('div', {}, h('span', {}, i), h('b', {}, t), h('small', {}, s)))),
      h('section', { class: 'jwrap' }, h('h2', { class: 'jh2' }, 'Browse by category'),
        h('div', { class: 'jcats' }, ...m.categories.map((c) => h('a', { class: 'jcat', href: '#/jobs/search/' + encodeURIComponent('category=' + c.name) },
          h('span', {}, ICONS[c.name] || '📌'), h('b', {}, c.name), h('small', {}, `${c.count} job${c.count === 1 ? '' : 's'}`))))),
      m.companies.length ? h('section', { class: 'jwrap' }, h('h2', { class: 'jh2' }, 'Companies hiring now'),
        h('div', { class: 'jcos' }, ...m.companies.map((c) => h('a', { class: 'jco-card', href: '#/jobs/company/' + c.id }, logo(c, true), h('b', {}, c.name), tick(c),
          h('small', {}, `${c.jobs} open role${c.jobs === 1 ? '' : 's'}`))))) : '',
      h('section', { class: 'jwrap' }, h('h2', { class: 'jh2' }, 'Latest jobs'), latest),
      h('section', { class: 'jwrap' }, h('div', { class: 'jcta' }, h('div', {}, h('h2', {}, 'Hiring for your company?'), h('p', {}, 'Post jobs, describe your interview process and manage applicants in one place. Free for verified company emails.')),
        h('button', { class: 'jbtn', onclick: () => go('/hr') }, 'Post a job'))));
    listInto(latest, { sort: 'latest' }, 'No jobs have been posted yet. Recruiters can post the first one from “For employers”.');
  }

  // ---------- Search with filters ----------
  async function searchView(qs) {
    const m = await ensureMeta();
    const q = Object.fromEntries(new URLSearchParams(qs || ''));
    const set = (k, v) => { const n = { ...q }; if (v === '' || v == null) delete n[k]; else n[k] = v; go('/search/' + encodeURIComponent(new URLSearchParams(n).toString())); };
    const kw = h('input', { placeholder: 'Job title, skill or company', value: q.q || '', 'aria-label': 'Keywords' }), loc = h('input', { placeholder: 'Location', value: q.location || '', 'aria-label': 'Location' });
    const run = () => { const n = { ...q }; kw.value.trim() ? (n.q = kw.value.trim()) : delete n.q; loc.value.trim() ? (n.location = loc.value.trim()) : delete n.location; go('/search/' + encodeURIComponent(new URLSearchParams(n).toString())); };
    [kw, loc].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') run(); }));
    const onc = (key) => (e) => set(key, e.target.value);
    const filters = h('aside', { class: 'jfilters' }, h('h3', {}, 'Filters'),
      fld('Category', sel([['', 'All categories'], ...m.categories.map((c) => [c.name, `${c.name} (${c.count})`])], q.category, { onchange: onc('category') })),
      fld('Work mode', sel([['', 'Any'], ...m.modes], q.mode, { onchange: onc('mode') })),
      fld('Job type', sel([['', 'Any'], ...m.types], q.type, { onchange: onc('type') })),
      fld('My experience', sel([['', 'Any'], ['0', 'Fresher'], ['1', '1 year'], ['2', '2 years'], ['3', '3 years'], ['5', '5 years'], ['8', '8 years'], ['10', '10+ years']], q.exp ?? '', { onchange: onc('exp') })),
      fld('Minimum salary (per year)', sel([['', 'Any'], ['300000', '₹3 LPA'], ['600000', '₹6 LPA'], ['1000000', '₹10 LPA'], ['1500000', '₹15 LPA'], ['2500000', '₹25 LPA'], ['4000000', '₹40 LPA']], q.salary, { onchange: onc('salary') }), 'Amounts in rupees'),
      fld('Posted', sel([['', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']], q.days, { onchange: onc('days') })),
      fld('Sort by', sel([['latest', 'Latest'], ['salary', 'Highest salary']], q.sort || 'latest', { onchange: onc('sort') })),
      h('button', { class: 'ghost wide', onclick: () => go('/search/') }, 'Clear all'));
    const results = h('div', {});
    view.replaceChildren(h('div', { class: 'jwrap' }, h('div', { class: 'jsearch slim' }, kw, loc, h('button', { class: 'jbtn', onclick: run }, 'Search')),
      h('div', { class: 'jgrid' }, filters, h('main', {}, h('h2', { class: 'jh2' }, q.category || (q.q ? `Results for “${q.q}”` : 'All jobs')), results))));
    listInto(results, q);
  }

  // ---------- Job page ----------
  async function jobView(id) {
    note('Loading…');
    let j; try { j = await api('GET', '/api/jobs/' + id); } catch (err) { return note(err.message); }
    const facts = h('div', { class: 'jfacts' }, ...[['Experience', exp(j)], ['Salary', salary(j)], ['Location', j.location || 'Remote'], ['Work mode', j.mode], ['Job type', j.type],
      ['Openings', String(j.openings)], ['Apply by', j.deadline ? new Date(j.deadline + 'T00:00').toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : 'Open until filled'], ['Category', j.category]]
      .map(([k, v]) => h('div', {}, h('small', {}, k), h('b', {}, v))));
    const section = (title, content) => (content ? h('section', { class: 'jsec' }, h('h3', {}, title), content) : '');
    const process = j.interview.length ? h('ol', { class: 'jprocess' }, ...j.interview.map((s, i) => h('li', {}, h('span', { class: 'step' }, String(i + 1)),
      h('div', {}, h('b', {}, s.name), s.duration ? h('small', {}, ' · ' + s.duration) : '', s.details ? h('p', {}, s.details) : '')))) : '';

    const apply = h('div', { class: 'jside-card' });
    if (j.mine) apply.append(h('b', {}, `${j.applicants} applicant${j.applicants === 1 ? '' : 's'}`), h('button', { class: 'jbtn wide', onclick: () => go('/hr/applicants/' + j.id) }, 'View applicants'),
      h('button', { class: 'ghost wide', onclick: () => go('/hr/edit/' + j.id) }, 'Edit job'));
    else if (j.expired || j.status !== 'open') apply.append(h('b', {}, 'No longer accepting applications'), h('small', { class: 'hint' }, 'This job has closed or passed its last date.'));
    else if (j.applied) apply.append(h('b', {}, '✓ You applied'), h('button', { class: 'ghost wide', onclick: () => go('/applied') }, 'Track my application'));
    else apply.append(h('button', { class: 'jbtn wide', onclick: () => applyDialog(j) }, 'Apply now'));
    if (!j.mine) apply.append(saveBtn(j));
    apply.append(h('button', { class: 'ghost wide', onclick: async () => { try { await navigator.clipboard.writeText(location.href); toast('Link copied'); } catch { toast('Copy the link from the address bar.'); } } }, '🔗 Share'));

    const safety = h('div', { class: 'jsafe' }, h('b', {}, '🛡 Stay safe'), h('p', {}, 'Genuine employers never ask you to pay for applications, interviews, equipment or training. Only share documents through this page.'),
      h('button', { class: 'link', onclick: () => reportDialog(j) }, 'Report this job'));

    view.replaceChildren(h('div', { class: 'jwrap jdetail' },
      h('main', {},
        h('header', { class: 'jhead' }, logo(j.company, true), h('div', {}, h('h1', {}, j.title),
          h('div', { class: 'jco' }, h('a', { href: '#/jobs/company/' + j.company.id }, j.company.name), tick(j.company)),
          h('small', { class: 'hint' }, [j.status === 'draft' ? 'Draft · only your team can see this' : j.status === 'closed' ? 'Closed' : `Posted ${ago(j.publishedAt)}`, `${j.views} views`].join(' · ')))),
        facts,
        section('About the role', mdBox(j.description)), section('Responsibilities', mdBox(j.responsibilities)), section('Requirements', mdBox(j.requirements)),
        j.skills.length ? section('Skills', h('div', { class: 'jskills big' }, ...j.skills.map((s) => h('span', {}, s)))) : '',
        section('Interview process', process), section('Benefits', mdBox(j.benefits)),
        section('About the company', h('div', {}, h('p', {}, h('b', {}, j.company.name), [j.company.industry, j.company.size && `${j.company.size} employees`, j.company.location].filter(Boolean).map((x) => ' · ' + x).join('')),
          j.company.about ? h('p', {}, j.company.about) : '',
          h('p', {}, j.company.website ? h('a', { href: j.company.website, target: '_blank', rel: 'noopener noreferrer nofollow' }, j.company.website.replace(/^https?:\/\//, '')) : '',
            j.company.website ? ' · ' : '', h('a', { href: 'mailto:' + j.contactEmail }, j.contactEmail)))),
        j.similar.length ? section('Similar jobs', h('div', { class: 'jlist' }, ...j.similar.map(jobCard))) : ''),
      h('aside', {}, apply, h('div', { class: 'jside-card' }, h('div', { class: 'jco-row' }, logo(j.company), h('div', {}, h('b', {}, j.company.name), tick(j.company))),
        h('button', { class: 'ghost wide', onclick: () => go('/company/' + j.company.id) }, 'View company'), h('small', { class: 'hint' }, `Recruiter email domain: @${j.company.domain}`)), safety)));
  }

  function modal(title, body, actions) {
    dlg?.remove();
    dlg = h('dialog', { class: 'jdlg' }, h('div', { class: 'dlg' }, h('h3', {}, title), ...body, h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => dlg.close() }, 'Cancel'), ...actions)));
    document.body.append(dlg); dlg.showModal();
    return dlg;
  }

  function applyDialog(j) {
    const user = me();
    const phone = h('input', { type: 'tel', placeholder: '+91 98765 43210', maxlength: '20', autocomplete: 'tel' });
    const noteBox = h('textarea', { rows: '5', maxlength: '1500', placeholder: 'Briefly say why you are a good fit (optional)' });
    const file = h('input', { type: 'file', accept: 'application/pdf' });
    const err = h('p', { class: 'err', role: 'alert' });
    const go2 = h('button', { type: 'button', class: 'jbtn' }, 'Submit application');
    go2.onclick = async () => {
      err.textContent = '';
      if (file.files[0] && file.files[0].size > 5 * 1024 * 1024) { err.textContent = 'Your resume is over 5 MB.'; return; }
      go2.disabled = true;
      try {
        const fd = new FormData(); fd.append('phone', phone.value); fd.append('note', noteBox.value); if (file.files[0]) fd.append('resume', file.files[0]);
        await api('POST', `/api/jobs/${j.id}/apply`, fd, true);
        dlg.close(); toast('Application sent. Good luck!'); jobView(j.id);
      } catch (e) {
        err.textContent = e.message;
        if (/verify your email/i.test(e.message) && window.Account) { dlg.close(); window.Account.openSecurity(); }
      } finally { go2.disabled = false; }
    };
    modal(`Apply to ${j.company.name}`, [h('p', { class: 'hint' }, `${j.title} · applying as ${user.displayName}${user.email ? ` (${user.email})` : ''}`), fld('Phone number (optional)', phone),
      fld('Cover note', noteBox), fld('Resume (PDF, up to 5 MB)', file), err], [go2]);
  }

  function reportDialog(j) {
    const reason = sel(meta.reasons, meta.reasons[0]), details = h('textarea', { rows: '3', maxlength: '500', placeholder: 'What looks wrong? (optional)' });
    const go2 = h('button', { type: 'button', class: 'primary' }, 'Send report');
    go2.onclick = async () => { try { await api('POST', `/api/jobs/${j.id}/report`, { reason: reason.value, details: details.value }); dlg.close(); toast('Thanks. Our moderators will review this job.'); } catch (e) { toast(e.message); } };
    modal('Report this job', [fld('Reason', reason), fld('Details', details)], [go2]);
  }

  // ---------- Company, saved, applications ----------
  async function companyView(id) {
    note('Loading…');
    let c; try { c = await api('GET', '/api/jobs/companies/' + id); } catch (err) { return note(err.message); }
    const list = h('div', { class: 'jlist' }, ...(c.jobs.length ? c.jobs.map(jobCard) : [h('p', { class: 'hint' }, 'No open roles right now.')]));
    view.replaceChildren(h('div', { class: 'jwrap' }, h('header', { class: 'jhead card' }, logo(c, true), h('div', {}, h('h1', {}, c.name), tick(c),
      h('p', { class: 'hint' }, [c.industry, c.size && `${c.size} employees`, c.location].filter(Boolean).join(' · ')),
      c.website ? h('a', { href: c.website, target: '_blank', rel: 'noopener noreferrer nofollow' }, c.website.replace(/^https?:\/\//, '')) : '')),
      c.about ? h('section', { class: 'jsec' }, h('h3', {}, 'About'), h('p', {}, c.about)) : '', h('h2', { class: 'jh2' }, `Open roles (${c.jobs.length})`), list));
  }

  async function savedView() {
    note('Loading…');
    try {
      const list = await api('GET', '/api/jobs/saved');
      view.replaceChildren(h('div', { class: 'jwrap' }, h('h2', { class: 'jh2' }, 'Saved jobs'), h('div', { class: 'jlist' }, ...(list.length ? list.map(jobCard) : [h('div', { class: 'jempty' }, h('b', {}, 'Nothing saved yet'), h('p', { class: 'hint' }, 'Tap “Save” on a job to keep it here.'))]))));
    } catch (err) { note(err.message); }
  }

  const STAGE = { applied: 'Applied', shortlisted: 'Shortlisted', interview: 'Interview', offered: 'Offer made', hired: 'Hired', rejected: 'Not selected' };
  async function appliedView() {
    note('Loading…');
    try {
      const list = await api('GET', '/api/jobs/applications/mine');
      const track = ['applied', 'shortlisted', 'interview', 'offered', 'hired'];
      view.replaceChildren(h('div', { class: 'jwrap' }, h('h2', { class: 'jh2' }, 'My applications'),
        ...(list.length ? list.map((a) => h('article', { class: 'jcard app' }, h('div', { class: 'jcard-b' },
          h('h3', {}, h('a', { href: '#/jobs/view/' + a.jobId }, a.title)), h('div', { class: 'jco' }, a.company, a.verified ? h('span', { class: 'vbadge' }, '✓ Verified') : ''),
          h('small', { class: 'hint' }, `Applied ${ago(a.appliedAt)} · updated ${ago(a.updatedAt)}`),
          a.status === 'rejected' ? h('div', { class: 'jstatus no' }, 'Not selected this time')
            : h('div', { class: 'jtrack' }, ...track.map((s, i) => h('span', { class: i <= track.indexOf(a.status) ? 'on' : '' }, STAGE[s])))))) : [h('div', { class: 'jempty' }, h('b', {}, 'No applications yet'), h('p', { class: 'hint' }, 'Find a job you like and press Apply.'))])));
    } catch (err) { note(err.message); }
  }

  // ---------- Recruiter (HR) portal ----------
  const CHECK = { recruiter: 'Set up your recruiter profile', email: 'Verify your work email', '2fa': 'Turn on two-step verification' };

  async function hrView() {
    note('Loading…');
    let d;
    try { d = await api('GET', '/api/jobs/hr/dashboard'); }
    catch (err) { return /recruiter account/i.test(err.message) ? hrSetup() : note(err.message); }
    const s = await api('GET', '/api/account/security').catch(() => ({}));
    const step = (ok, label, action, optional) => h('li', { class: ok ? 'ok' : '' }, h('span', {}, ok ? '✓' : '○'), h('div', {}, h('b', {}, label), optional && !ok ? h('small', {}, ' (recommended)') : ''),
      !ok && action ? h('button', { class: 'ghost', onclick: action }, 'Do this now') : '');
    const need2fa = !!s.requireHr2fa;
    const checklist = h('section', { class: 'jcheck' }, h('h3', {}, d.todo.length ? 'Finish setup to publish jobs' : 'Your recruiter account is ready'),
      h('ul', {}, step(true, 'Recruiter profile for ' + d.company.name), step(!!s.emailVerified, 'Verify your work email', () => window.Account.openSecurity()),
        step(!!s.totpEnabled, 'Two-step verification' + (need2fa ? ' (required)' : ''), () => window.Account.openSecurity(), !need2fa)),
      d.company.verified ? h('small', { class: 'hint' }, `✓ ${d.company.name} is a verified company (@${d.company.domain}).`) : h('small', { class: 'hint' }, 'Your company becomes “Verified” once a recruiter confirms an email at its domain.'));
    const stat = (n, l) => h('div', { class: 'jstat' }, h('b', {}, String(n)), h('small', {}, l));
    const rows = d.jobs.map((j) => h('tr', {},
      h('td', {}, h('a', { href: '#/jobs/view/' + j.id }, j.title || 'Untitled'), h('small', { class: 'hint' }, ` ${j.category} · ${j.location || 'Remote'}`)),
      h('td', {}, h('span', { class: 'jst ' + j.status }, j.status)),
      h('td', {}, h('a', { href: '#/jobs/hr/applicants/' + j.id }, `${j.applicants}`), j.fresh ? h('span', { class: 'jnew' }, `${j.fresh} new`) : ''),
      h('td', {}, String(j.views)),
      h('td', { class: 'jact' }, h('button', { class: 'link', onclick: () => go('/hr/edit/' + j.id) }, 'Edit'),
        h('button', { class: 'link', onclick: async () => { try { await api('POST', `/api/jobs/${j.id}/status`, { status: j.status === 'open' ? 'closed' : 'open' }); hrView(); } catch (e) { toast(e.message); } } }, j.status === 'open' ? 'Close' : 'Publish'),
        h('button', { class: 'link', onclick: async () => { if (confirm('Delete this job and its applications?')) { try { await api('DELETE', '/api/jobs/' + j.id); hrView(); } catch (e) { toast(e.message); } } } }, 'Delete'))));
    view.replaceChildren(h('div', { class: 'jwrap' },
      h('div', { class: 'jtop' }, h('div', {}, h('h2', { class: 'jh2' }, 'Recruiter dashboard'), h('p', { class: 'hint' }, d.company.name)),
        h('div', {}, h('button', { class: 'ghost', onclick: () => go('/hr/company') }, 'Company profile'), ' ', h('button', { class: 'jbtn', onclick: () => go('/hr/new') }, '＋ Post a job'))),
      checklist,
      h('div', { class: 'jstats' }, stat(d.stats.open, 'Open jobs'), stat(d.stats.applicants, 'Applicants'), stat(d.stats.fresh, 'New applicants'), stat(d.stats.views, 'Job views')),
      h('section', { class: 'jsec' }, h('h3', {}, 'Your jobs'),
        d.jobs.length ? h('div', { class: 'jtable' }, h('table', {}, h('thead', {}, h('tr', {}, ...['Job', 'Status', 'Applicants', 'Views', ''].map((x) => h('th', {}, x)))), h('tbody', {}, ...rows)))
          : h('p', { class: 'hint' }, 'You have not posted a job yet. Press “Post a job” to start.'))));
  }

  function hrSetup() {
    const f = {
      company: h('input', { maxlength: '80', placeholder: 'Acme Technologies' }), email: h('input', { type: 'email', maxlength: '120', placeholder: 'you@yourcompany.com', autocomplete: 'email' }),
      website: h('input', { maxlength: '120', placeholder: 'https://yourcompany.com' }), industry: h('input', { maxlength: '60', placeholder: 'e.g. Fintech, Healthcare, IT services' }),
      size: sel([['', 'Select size'], ...meta.sizes], ''), location: h('input', { maxlength: '80', placeholder: 'Head office city' }),
      about: h('textarea', { rows: '4', maxlength: '2000', placeholder: 'What does your company do? What is it like to work there?' }), password: h('input', { type: 'password', autocomplete: 'current-password' }),
    };
    const err = h('p', { class: 'err', role: 'alert' }), go2 = h('button', { class: 'jbtn', type: 'button' }, 'Create recruiter account');
    go2.onclick = async () => {
      err.textContent = ''; go2.disabled = true;
      try {
        const r = await api('POST', '/api/jobs/hr/setup', { companyName: f.company.value, workEmail: f.email.value, website: f.website.value, industry: f.industry.value, size: f.size.value, location: f.location.value, about: f.about.value, password: f.password.value });
        toast(r.needsVerify ? 'We emailed a 6-digit code to your work email.' : 'Recruiter account ready.');
        hrView();
        if (r.needsVerify && window.Account) window.Account.openSecurity();
      } catch (e) { err.textContent = e.message; } finally { go2.disabled = false; }
    };
    view.replaceChildren(h('div', { class: 'jwrap narrow' }, h('h2', { class: 'jh2' }, 'Hire on Commons Jobs'),
      h('div', { class: 'jtrust small' }, ...[['🔐', 'Verified email'], ['🏢', 'Company badge'], ['📋', 'Interview process shown'], ['📥', 'Applicant tracking']].map(([i, t]) => h('div', {}, h('span', {}, i), h('b', {}, t)))),
      h('section', { class: 'jsec' }, h('p', { class: 'hint' }, 'Use your company email address (not Gmail or Yahoo). We confirm it with a code, so candidates know your jobs are real. If a colleague already registered your company, you will join the same company automatically.'),
        fld('Company name', f.company), fld('Work email', f.email, 'Must end with your company domain'), fld('Company website', f.website), h('div', { class: 'jtwo' }, fld('Industry', f.industry), fld('Company size', f.size)),
        fld('Head office', f.location), fld('About the company', f.about), fld('Confirm with your password', f.password), err, go2)));
  }

  async function companyEditView() {
    note('Loading…');
    let c; try { c = await api('GET', '/api/jobs/hr/company'); } catch (e) { return note(e.message); }
    await ensureMeta();
    const f = { name: h('input', { maxlength: '80' }), website: h('input', { maxlength: '120' }), industry: h('input', { maxlength: '60' }), size: sel([['', 'Select size'], ...meta.sizes], c.size),
      location: h('input', { maxlength: '80' }), about: h('textarea', { rows: '5', maxlength: '2000' }) };
    f.name.value = c.name; f.website.value = c.website; f.industry.value = c.industry; f.location.value = c.location; f.about.value = c.about;
    const err = h('p', { class: 'err', role: 'alert' }), save = h('button', { class: 'jbtn', type: 'button' }, 'Save company profile');
    save.onclick = async () => { try { await api('PUT', '/api/jobs/hr/company', { name: f.name.value, website: f.website.value, industry: f.industry.value, size: f.size.value, location: f.location.value, about: f.about.value }); toast('Saved'); go('/hr'); } catch (e) { err.textContent = e.message; } };
    view.replaceChildren(h('div', { class: 'jwrap narrow' }, h('h2', { class: 'jh2' }, 'Company profile'),
      h('section', { class: 'jsec' }, h('p', { class: 'hint' }, `Email domain: @${c.domain} ${c.verified ? '· ✓ Verified' : '· not verified yet'}`),
        fld('Company name', f.name), fld('Website', f.website), h('div', { class: 'jtwo' }, fld('Industry', f.industry), fld('Company size', f.size)), fld('Head office', f.location), fld('About', f.about), err, save)));
  }

  // ---------- Post / edit a job ----------
  async function jobFormView(id) {
    note('Loading…');
    await ensureMeta();
    let j = { title: '', category: '', type: 'Full-time', mode: 'On-site', location: '', salaryMin: null, salaryMax: null, currency: 'INR', expMin: 0, expMax: 0, openings: 1, description: '', responsibilities: '', requirements: '',
      benefits: '', interview: [], skills: [], contactEmail: me().email || '', deadline: '', status: 'draft' };
    if (id) { try { j = await api('GET', '/api/jobs/' + id); if (!j.mine) return note('You can only edit your own company\'s jobs.'); } catch (e) { return note(e.message); } }
    const m = meta, v = (x) => (x == null ? '' : x);
    const f = {
      title: h('input', { maxlength: '120', placeholder: 'e.g. Senior Backend Engineer' }), category: sel([['', 'Choose a category'], ...m.categories.map((c) => c.name)], j.category), type: sel(m.types, j.type), mode: sel(m.modes, j.mode),
      location: h('input', { maxlength: '100', placeholder: 'City, State' }), openings: h('input', { type: 'number', min: '1', max: '999' }),
      currency: sel(m.currencies, j.currency), smin: h('input', { type: 'number', min: '0', placeholder: 'Minimum per year' }), smax: h('input', { type: 'number', min: '0', placeholder: 'Maximum per year' }),
      emin: h('input', { type: 'number', min: '0', max: '50' }), emax: h('input', { type: 'number', min: '0', max: '50' }), skills: h('input', { placeholder: 'Node.js, PostgreSQL, AWS (separate with commas)' }),
      description: h('textarea', { rows: '8', maxlength: '8000', placeholder: 'What will this person do, and why is it a great opportunity? Markdown is supported.' }),
      responsibilities: h('textarea', { rows: '6', maxlength: '6000', placeholder: '- Build and maintain APIs\n- Review code and mentor teammates' }),
      requirements: h('textarea', { rows: '6', maxlength: '6000', placeholder: '- 4+ years of experience\n- Strong knowledge of SQL' }),
      benefits: h('textarea', { rows: '4', maxlength: '4000', placeholder: '- Health insurance\n- Flexible hours' }), contact: h('input', { type: 'email', maxlength: '120' }), deadline: h('input', { type: 'date' }),
    };
    f.title.value = j.title; f.location.value = j.location; f.openings.value = j.openings; f.smin.value = v(j.salaryMin); f.smax.value = v(j.salaryMax); f.emin.value = j.expMin; f.emax.value = j.expMax;
    f.skills.value = j.skills.join(', '); f.description.value = j.description; f.responsibilities.value = j.responsibilities; f.requirements.value = j.requirements; f.benefits.value = j.benefits;
    f.contact.value = j.contactEmail; f.deadline.value = j.deadline || '';

    const stages = j.interview.map((s) => ({ ...s })), stageBox = h('div', { class: 'jstages' });
    const paintStages = () => {
      stageBox.replaceChildren(...stages.map((s, i) => h('div', { class: 'jstage' }, h('span', { class: 'step' }, String(i + 1)),
        h('div', {}, h('input', { value: s.name, maxlength: '60', placeholder: 'Round name, e.g. Technical interview', oninput: (e) => { s.name = e.target.value; } }),
          h('input', { value: s.duration, maxlength: '40', placeholder: 'How long? e.g. 45 min', oninput: (e) => { s.duration = e.target.value; } }),
          h('textarea', { rows: '2', maxlength: '400', placeholder: 'What happens in this round?', oninput: (e) => { s.details = e.target.value; } }, s.details)),
        h('button', { type: 'button', class: 'link', onclick: () => { stages.splice(i, 1); paintStages(); } }, 'Remove'))));
    };
    paintStages();
    const addStage = h('button', { type: 'button', class: 'ghost', onclick: () => { if (stages.length < 8) { stages.push({ name: '', details: '', duration: '' }); paintStages(); } } }, '＋ Add a round');
    const template = h('button', { type: 'button', class: 'link', onclick: () => { stages.splice(0, stages.length, { name: 'Online assessment', duration: '60 min', details: 'Coding or aptitude test' }, { name: 'Technical interview', duration: '45 min', details: 'Problem solving and role-specific skills' }, { name: 'HR interview', duration: '30 min', details: 'Culture fit, expectations and offer discussion' }); paintStages(); } }, 'Use a standard process');

    const err = h('p', { class: 'err', role: 'alert' });
    const collect = (publish) => ({ title: f.title.value, category: f.category.value, type: f.type.value, mode: f.mode.value, location: f.location.value, openings: f.openings.value, currency: f.currency.value,
      salaryMin: f.smin.value, salaryMax: f.smax.value, expMin: f.emin.value, expMax: f.emax.value, skills: f.skills.value, description: f.description.value, responsibilities: f.responsibilities.value,
      requirements: f.requirements.value, benefits: f.benefits.value, interview: stages, contactEmail: f.contact.value, deadline: f.deadline.value, publish });
    const save = async (publish) => {
      err.textContent = '';
      try {
        const r = id ? await api('PUT', '/api/jobs/' + id, collect(publish)) : await api('POST', '/api/jobs', collect(publish));
        toast(publish ? 'Your job is live' : 'Saved'); if (publish) go('/view/' + r.id); else { id = r.id; history.replaceState(null, '', '#/jobs/hr/edit/' + r.id); }
      } catch (e) {
        err.textContent = e.message;
        if (e.message.includes('checklist')) { toast('Finish your recruiter checklist first.'); setTimeout(() => go('/hr'), 900); }
      }
    };
    const live = j.status === 'open';
    view.replaceChildren(h('div', { class: 'jwrap narrow' }, h('h2', { class: 'jh2' }, id ? 'Edit job' : 'Post a job'),
      h('section', { class: 'jsec' }, h('h3', {}, '1. The role'), fld('Job title', f.title), h('div', { class: 'jtwo' }, fld('Category', f.category), fld('Job type', f.type)),
        h('div', { class: 'jtwo' }, fld('Work mode', f.mode), fld('Location', f.location)), fld('Number of openings', f.openings)),
      h('section', { class: 'jsec' }, h('h3', {}, '2. Pay and experience'), h('div', { class: 'jtwo' }, fld('Currency', f.currency), fld('Years of experience', h('div', { class: 'jtwo' }, f.emin, f.emax), 'Minimum and maximum')),
        h('div', { class: 'jtwo' }, fld('Salary per year (minimum)', f.smin), fld('Salary per year (maximum)', f.smax)), fld('Key skills', f.skills)),
      h('section', { class: 'jsec' }, h('h3', {}, '3. Job details'), fld('About the role', f.description), fld('Responsibilities', f.responsibilities), fld('Requirements', f.requirements), fld('Benefits and perks', f.benefits)),
      h('section', { class: 'jsec' }, h('h3', {}, '4. Interview process'), h('p', { class: 'hint' }, 'Candidates trust jobs that explain the steps. List each round in order.'), stageBox, h('div', { class: 'jtop' }, addStage, template)),
      h('section', { class: 'jsec' }, h('h3', {}, '5. Contact and deadline'), fld('Company contact email', f.contact, `Must be an address at your company domain. Shown to candidates.`), fld('Last date to apply', f.deadline, 'Leave empty to keep it open until filled')),
      err, h('div', { class: 'jbar' }, h('button', { class: 'ghost', type: 'button', onclick: () => go('/hr') }, 'Cancel'), h('button', { class: 'ghost', type: 'button', onclick: () => save(false) }, live ? 'Save changes' : 'Save draft'),
        h('button', { class: 'jbtn', type: 'button', onclick: () => save(true) }, live ? 'Update job' : 'Publish job'))));
  }

  // ---------- Applicants ----------
  async function applicantsView(id) {
    note('Loading…');
    let d; try { d = await api('GET', `/api/jobs/${id}/applicants`); } catch (e) { return note(e.message); }
    let filter = '';
    const box = h('div', { class: 'japps' }), chips = h('div', { class: 'jfilterchips' });
    const paint = () => {
      chips.replaceChildren(...[['', 'All'], ...d.statuses.map((s) => [s, STAGE[s]])].map(([k, l]) => h('button', { class: k === filter ? 'on' : '', onclick: () => { filter = k; paint(); } },
        `${l} (${k ? d.applicants.filter((a) => a.status === k).length : d.applicants.length})`)));
      const list = d.applicants.filter((a) => !filter || a.status === filter);
      box.replaceChildren(...(list.length ? list.map((a) => {
        const status = sel(d.statuses.map((s) => [s, STAGE[s]]), a.status), hrNote = h('input', { placeholder: 'Private note for your team', maxlength: '500', value: a.hrNote || '' });
        const upd = h('button', { class: 'ghost', type: 'button', onclick: async () => { try { await api('POST', `/api/jobs/applications/${a.id}/status`, { status: status.value, note: hrNote.value }); a.status = status.value; a.hrNote = hrNote.value; toast('Updated'); paint(); } catch (e) { toast(e.message); } } }, 'Update');
        return h('article', { class: 'japp' }, h('div', { class: 'japp-h' }, h('span', { class: `av c${a.userId % 7}` }, a.name[0].toUpperCase()),
          h('div', {}, h('b', {}, a.name), h('div', {}, h('a', { href: 'mailto:' + a.email }, a.email), a.emailVerified ? h('span', { class: 'vbadge' }, '✓ Email verified') : '', a.phone ? ` · ${a.phone}` : ''),
            h('small', { class: 'hint' }, `Applied ${ago(a.createdAt)}`)), h('span', { class: 'jst ' + a.status }, STAGE[a.status])),
          a.note ? h('p', { class: 'japp-note' }, a.note) : '',
          h('div', { class: 'japp-f' }, a.resumeName ? h('a', { class: 'ghost', href: `/api/jobs/applications/${a.id}/resume`, download: a.resumeName }, '📄 ' + a.resumeName) : h('small', { class: 'hint' }, 'No resume attached'), status, hrNote, upd));
      }) : [h('div', { class: 'jempty' }, h('b', {}, 'No applicants here yet'))]));
    };
    paint();
    view.replaceChildren(h('div', { class: 'jwrap' }, h('button', { class: 'link', onclick: () => go('/hr') }, '‹ Dashboard'), h('h2', { class: 'jh2' }, `Applicants for ${d.job.title}`), chips, box));
  }

  // ---------- Frame and routing ----------
  function frame() {
    if (view) return;
    const nav = h('nav', { class: 'jnav' }, ...[['Find jobs', ''], ['Saved', '/saved'], ['My applications', '/applied'], ['For employers', '/hr']].map(([l, p]) => h('button', { type: 'button', 'data-p': p, onclick: () => go(p) }, l)));
    bar = h('header', { class: 'jbar-top' }, h('button', { class: 'ghost', onclick: () => window.Commons.leaveViews() }, '‹ Chats'), h('strong', { class: 'jbrand' }, '💼 Commons Jobs'), nav,
      h('button', { class: 'ghost', onclick: () => window.Account && window.Account.openSecurity() }, '🔒'));
    view = h('div', { class: 'jbody' });
    page.append(bar, view);
  }

  function route() {
    if (!location.hash.startsWith('#/jobs') || !me()) return;
    frame(); window.Commons.enterView('jobs'); page.hidden = false; view.scrollTop = 0;
    const parts = location.hash.slice(6).split('/').filter(Boolean).map(decodeURIComponent);
    const [a, b, c] = parts, key = '/' + (a || '');
    bar.querySelectorAll('.jnav button').forEach((x) => x.classList.toggle('on', x.dataset.p === (a === 'hr' ? '/hr' : a === 'saved' || a === 'applied' ? key : '')));
    if (!a) return hubView();
    if (a === 'search') return searchView(b);
    if (a === 'view') return jobView(Number(b));
    if (a === 'company') return companyView(Number(b));
    if (a === 'saved') return savedView();
    if (a === 'applied') return appliedView();
    if (a === 'hr') {
      if (!b) return hrView();
      if (b === 'new') return jobFormView(0);
      if (b === 'edit') return jobFormView(Number(c));
      if (b === 'applicants') return applicantsView(Number(c));
      if (b === 'company') return companyEditView();
    }
    hubView();
  }

  function close() { page.hidden = true; dlg?.remove(); dlg = null; }

  window.addEventListener('hashchange', route);
  $('#jobsBtn').onclick = () => (location.hash === '#/jobs' ? route() : go(''));
  window.Commons.registerView('jobs', close);
  window.Jobs = { onEnter: route, close };
})();
