// Job portal: recruiters (HR) post jobs for their company, members search and apply
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const codes = require('./codes');
const { requireAuth } = require('./auth');
const { EMAIL_RE, domainOf } = require('./account');

const UPLOADS = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

const CATEGORIES = ['Software Development', 'Data & AI', 'DevOps & Cloud', 'Cybersecurity', 'Design & UX', 'Product Management', 'Marketing',
  'Sales & Business', 'Human Resources', 'Finance & Accounting', 'Customer Support', 'Operations', 'Education', 'Healthcare', 'Other'];
const TYPES = ['Full-time', 'Part-time', 'Contract', 'Internship', 'Freelance'];
const MODES = ['On-site', 'Hybrid', 'Remote'];
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'];
const SIZES = ['1-10', '11-50', '51-200', '201-1000', '1001-5000', '5000+'];
const STATUSES = ['applied', 'shortlisted', 'interview', 'offered', 'hired', 'rejected'];
const REASONS = ['Asks for money or fees', 'Fake or unknown company', 'Misleading details', 'Spam or duplicate', 'Other'];
// Personal email providers: recruiters must use their company's own domain so candidates can trust the posting
const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.in', 'yahoo.co.in', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'mail.com', 'gmx.com', 'yandex.com', 'rediffmail.com', 'zoho.com']);

const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const num = (v, lo, hi, def) => { if (v === '' || v == null) return def; const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : def; };
const fail = (res, e) => res.status(e.status || 500).json({ error: e.status ? e.message : 'Something went wrong.' });

// What a recruiter still has to finish before publishing jobs
const todo = (u) => {
  const m = [];
  if (u.role !== 'hr' || !u.companyId) m.push('recruiter');
  if (!u.emailVerified) m.push('email');
  if (process.env.REQUIRE_HR_2FA === '1' && !u.totpEnabled) m.push('2fa');
  return m;
};

const JOB = `SELECT j.*, c.name AS companyName, c.verified AS companyVerified, c.industry, c.size AS companySize, c.location AS companyLocation,
  c.website, c.about AS companyAbout, c.domain,
  EXISTS(SELECT 1 FROM saved_jobs s WHERE s.job_id = j.id AND s.user_id = @me) AS saved,
  EXISTS(SELECT 1 FROM applications a WHERE a.job_id = j.id AND a.user_id = @me) AS applied
  FROM jobs j JOIN companies c ON c.id = j.company_id`;

function shape(rows, full) {
  const ids = rows.map((r) => r.id), by = {};
  if (ids.length) db.prepare(`SELECT job_id, skill FROM job_skills WHERE job_id IN (${ids.map(() => '?').join(',')}) ORDER BY skill`).all(...ids)
    .forEach((s) => (by[s.job_id] ??= []).push(s.skill));
  return rows.map((r) => {
    const o = {
      id: r.id, title: r.title, category: r.category, type: r.job_type, mode: r.work_mode, location: r.location,
      salaryMin: r.salary_min, salaryMax: r.salary_max, currency: r.currency, expMin: r.exp_min, expMax: r.exp_max, openings: r.openings,
      deadline: r.deadline, status: r.status, publishedAt: r.published_at, saved: !!r.saved, applied: !!r.applied, skills: by[r.id] || [],
      company: { id: r.company_id, name: r.companyName, verified: !!r.companyVerified, industry: r.industry, size: r.companySize, location: r.companyLocation },
    };
    if (full) Object.assign(o, { description: r.description, responsibilities: r.responsibilities, requirements: r.requirements, benefits: r.benefits,
      interview: JSON.parse(r.interview || '[]'), contactEmail: r.contact_email, views: r.views,
      company: { ...o.company, website: r.website, about: r.companyAbout, domain: r.domain } });
    return o;
  });
}

const router = express.Router();
router.use(requireAuth);
const limit = rateLimit({ windowMs: 60e3, limit: 40, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Try again in a minute.' } });
router.use((req, res, next) => (req.method === 'GET' ? next() : limit(req, res, next)));

const isPdf = (file) => {
  const fd = fs.openSync(file.path, 'r'), b = Buffer.alloc(5);
  fs.readSync(fd, b, 0, 5, 0); fs.closeSync(fd);
  return b.toString('latin1') === '%PDF-';
};
const resumeUpload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (q, f, cb) => cb(null, 'cv-' + crypto.randomBytes(16).toString('hex') + '.pdf') }),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (q, f, cb) => (f.mimetype === 'application/pdf' ? cb(null, true) : cb(new Error('Your resume must be a PDF file.'))),
});

// ---------- Hub: categories, companies, totals ----------
router.get('/meta', (req, res) => {
  const open = "j.status = 'open' AND (j.deadline IS NULL OR j.deadline >= date('now'))";
  const counts = Object.fromEntries(db.prepare(`SELECT j.category, COUNT(*) AS n FROM jobs j WHERE ${open} GROUP BY j.category`).all().map((r) => [r.category, r.n]));
  res.json({
    categories: CATEGORIES.map((name) => ({ name, count: counts[name] || 0 })), types: TYPES, modes: MODES, currencies: CURRENCIES, sizes: SIZES, reasons: REASONS,
    companies: db.prepare(`SELECT c.id, c.name, c.verified, c.industry, COUNT(*) AS jobs FROM jobs j JOIN companies c ON c.id = j.company_id WHERE ${open}
      GROUP BY c.id ORDER BY jobs DESC, c.name LIMIT 8`).all().map((c) => ({ ...c, verified: !!c.verified })),
    locations: db.prepare(`SELECT j.location AS name, COUNT(*) AS n FROM jobs j WHERE ${open} AND j.location != '' GROUP BY j.location ORDER BY n DESC LIMIT 8`).all(),
    totals: { jobs: db.prepare(`SELECT COUNT(*) AS n FROM jobs j WHERE ${open}`).get().n,
      companies: db.prepare('SELECT COUNT(*) AS n FROM companies WHERE verified = 1').get().n },
  });
});

// ---------- Search ----------
router.get('/', (req, res) => {
  const q = req.query, p = { me: req.user.id, limit: 13, offset: Math.max(0, num(q.page, 0, 1000, 0)) * 12 };
  const w = ["j.status = 'open'", "(j.deadline IS NULL OR j.deadline >= date('now'))"];
  const text = clip(q.q, 60).replace(/[%_\\]/g, '');
  if (text) { w.push('(j.title LIKE @q OR c.name LIKE @q OR j.description LIKE @q OR j.id IN (SELECT job_id FROM job_skills WHERE skill LIKE @q))'); p.q = `%${text}%`; }
  if (CATEGORIES.includes(q.category)) { w.push('j.category = @cat'); p.cat = q.category; }
  if (MODES.includes(q.mode)) { w.push('j.work_mode = @mode'); p.mode = q.mode; }
  if (TYPES.includes(q.type)) { w.push('j.job_type = @type'); p.type = q.type; }
  const loc = clip(q.location, 60).replace(/[%_\\]/g, '');
  if (loc) { w.push("(j.location LIKE @loc OR j.work_mode = 'Remote')"); p.loc = `%${loc}%`; }
  if (q.exp !== undefined && q.exp !== '') { w.push('j.exp_min <= @exp'); p.exp = num(q.exp, 0, 50, 0); }
  if (q.salary) { w.push('j.salary_max >= @sal'); p.sal = num(q.salary, 0, 1e9, 0); }
  if (q.company) { w.push('j.company_id = @co'); p.co = num(q.company, 1, 1e9, 0); }
  if (q.days) { w.push("j.published_at >= datetime('now', '-' || @days || ' days')"); p.days = num(q.days, 1, 365, 30); }
  const order = q.sort === 'salary' ? 'COALESCE(j.salary_max, 0) DESC, j.published_at DESC' : 'j.published_at DESC, j.id DESC';
  const rows = db.prepare(`${JOB} WHERE ${w.join(' AND ')} ORDER BY ${order} LIMIT @limit OFFSET @offset`).all(p);
  res.json({ jobs: shape(rows.slice(0, 12)), more: rows.length > 12 });
});

router.get('/saved', (req, res) => res.json(shape(db.prepare(`${JOB} WHERE j.id IN (SELECT job_id FROM saved_jobs WHERE user_id = @me) ORDER BY j.published_at DESC`).all({ me: req.user.id }))));

router.get('/applications/mine', (req, res) => res.json(db.prepare(`SELECT a.id, a.status, a.created_at AS appliedAt, a.updated_at AS updatedAt, j.id AS jobId, j.title, j.status AS jobStatus,
  c.name AS company, c.verified FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id WHERE a.user_id = ? ORDER BY a.id DESC`)
  .all(req.user.id).map((a) => ({ ...a, verified: !!a.verified }))));

// ---------- Recruiter setup and company profile ----------
router.post('/hr/setup', async (req, res) => {
  const b = req.body || {}, u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!bcrypt.compareSync(String(b.password || ''), u.password_hash)) return res.status(401).json({ error: 'Your password is not correct.' });
  const email = clip(b.workEmail, 120).toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter your work email address.' });
  const domain = domainOf(email);
  if (FREE_MAIL.has(domain)) return res.status(400).json({ error: 'Please use your company email (not Gmail, Yahoo, Outlook, etc.) so candidates can trust your postings.' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ? AND id != ?').get(email, u.id)) return res.status(409).json({ error: 'That email is already used by another account.' });
  let company = db.prepare('SELECT * FROM companies WHERE domain = ?').get(domain);
  if (!company) {
    const name = clip(b.companyName, 80);
    if (!name) return res.status(400).json({ error: 'Enter your company name.' });
    const website = clip(b.website, 120);
    if (website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(website)) return res.status(400).json({ error: 'Website must start with https://' });
    const id = db.prepare('INSERT INTO companies (name, domain, website, industry, size, location, about) VALUES (?,?,?,?,?,?,?)')
      .run(name, domain, website, clip(b.industry, 60), SIZES.includes(b.size) ? b.size : '', clip(b.location, 80), clip(b.about, 2000)).lastInsertRowid;
    company = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  }
  const same = u.email === email && u.email_verified;
  db.prepare("UPDATE users SET email = ?, email_verified = ?, role = 'hr', company_id = ? WHERE id = ?").run(email, same ? 1 : 0, company.id, u.id);
  if (same) db.prepare('UPDATE companies SET verified = 1 WHERE id = ?').run(company.id);
  try { if (!same) await codes.sendVerification({ id: u.id, email }); }
  catch (e) { if (e.status !== 429) return fail(res, e); } // a code was just sent to this address; it is still valid
  res.json({ ok: true, needsVerify: !same, company: { id: company.id, name: company.name } });
});

const hrOnly = (req, res, next) => (req.user.role === 'hr' && req.user.companyId ? next() : res.status(403).json({ error: 'Set up your recruiter account first.' }));

router.get('/hr/company', hrOnly, (req, res) => res.json(db.prepare('SELECT id, name, domain, website, industry, size, location, about, verified FROM companies WHERE id = ?').get(req.user.companyId)));

router.put('/hr/company', hrOnly, (req, res) => {
  const b = req.body || {}, name = clip(b.name, 80), website = clip(b.website, 120);
  if (!name) return res.status(400).json({ error: 'Company name is required.' });
  if (website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(website)) return res.status(400).json({ error: 'Website must start with https://' });
  db.prepare('UPDATE companies SET name = ?, website = ?, industry = ?, size = ?, location = ?, about = ? WHERE id = ?')
    .run(name, website, clip(b.industry, 60), SIZES.includes(b.size) ? b.size : '', clip(b.location, 80), clip(b.about, 2000), req.user.companyId);
  res.json({ ok: true });
});

router.get('/hr/dashboard', hrOnly, (req, res) => {
  const c = req.user.companyId;
  const jobs = db.prepare(`SELECT j.id, j.title, j.status, j.views, j.category, j.location, j.published_at AS publishedAt, j.updated_at AS updatedAt, j.deadline,
    (SELECT COUNT(*) FROM applications WHERE job_id = j.id) AS applicants,
    (SELECT COUNT(*) FROM applications WHERE job_id = j.id AND status = 'applied') AS fresh
    FROM jobs j WHERE j.company_id = ? ORDER BY j.updated_at DESC`).all(c);
  res.json({
    todo: todo(req.user), company: db.prepare('SELECT id, name, domain, verified FROM companies WHERE id = ?').get(c), jobs,
    stats: { open: jobs.filter((j) => j.status === 'open').length, applicants: jobs.reduce((s, j) => s + j.applicants, 0), fresh: jobs.reduce((s, j) => s + j.fresh, 0), views: jobs.reduce((s, j) => s + j.views, 0) },
  });
});

router.get('/companies/:id(\\d+)', (req, res) => {
  const c = db.prepare('SELECT id, name, domain, website, industry, size, location, about, verified FROM companies WHERE id = ?').get(Number(req.params.id));
  if (!c) return res.status(404).json({ error: 'Company not found.' });
  const rows = db.prepare(`${JOB} WHERE j.company_id = @co AND j.status = 'open' AND (j.deadline IS NULL OR j.deadline >= date('now')) ORDER BY j.published_at DESC`).all({ me: req.user.id, co: c.id });
  res.json({ ...c, verified: !!c.verified, jobs: shape(rows) });
});

// ---------- Applications (recruiter side) ----------
const appRow = (id) => db.prepare('SELECT a.*, j.company_id FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = ?').get(id);

router.post('/applications/:id(\\d+)/status', hrOnly, (req, res) => {
  const a = appRow(Number(req.params.id));
  if (!a || a.company_id !== req.user.companyId) return res.status(404).json({ error: 'Application not found.' });
  if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Unknown status.' });
  db.prepare("UPDATE applications SET status = ?, hr_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(req.body.status, clip(req.body.note, 500), a.id);
  res.json({ ok: true });
});

router.get('/applications/:id(\\d+)/resume', (req, res) => {
  const a = appRow(Number(req.params.id));
  const allowed = a && a.resume_file && (a.user_id === req.user.id || (req.user.role === 'hr' && req.user.companyId === a.company_id));
  if (!allowed) return res.status(404).end();
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' });
  res.download(path.join(UPLOADS, a.resume_file), a.resume_name || 'resume.pdf');
});

// ---------- Jobs ----------
function readJob(b, u, company) {
  const title = clip(b.title, 120);
  if (!title) return { error: 'Give the job a title.' };
  const category = CATEGORIES.includes(b.category) ? b.category : null, type = TYPES.includes(b.type) ? b.type : null, mode = MODES.includes(b.mode) ? b.mode : null;
  if (!category || !type || !mode) return { error: 'Choose a category, job type and work mode.' };
  const location = clip(b.location, 100);
  if (mode !== 'Remote' && !location) return { error: 'Add the job location.' };
  const salaryMin = num(b.salaryMin, 0, 1e9, null), salaryMax = num(b.salaryMax, 0, 1e9, null);
  if (salaryMin != null && salaryMax != null && salaryMax < salaryMin) return { error: 'Maximum salary cannot be lower than the minimum.' };
  const expMin = num(b.expMin, 0, 50, 0), expMax = num(b.expMax, 0, 50, expMin);
  if (expMax < expMin) return { error: 'Maximum experience cannot be lower than the minimum.' };
  const contact = clip(b.contactEmail || u.email, 120).toLowerCase();
  if (!EMAIL_RE.test(contact) || domainOf(contact) !== company.domain) return { error: `Contact email must be an address at @${company.domain}.` };
  const deadline = clip(b.deadline, 10);
  if (deadline && (!/^\d{4}-\d{2}-\d{2}$/.test(deadline) || deadline < new Date().toISOString().slice(0, 10))) return { error: 'The last date to apply must be today or later.' };
  const stages = (Array.isArray(b.interview) ? b.interview : []).map((s) => ({ name: clip(s.name, 60), details: clip(s.details, 400), duration: clip(s.duration, 40) })).filter((s) => s.name).slice(0, 8);
  const raw = Array.isArray(b.skills) ? b.skills : String(b.skills || '').split(',');
  const skills = [...new Map(raw.map((s) => clip(s, 30)).filter(Boolean).map((s) => [s.toLowerCase(), s])).values()].slice(0, 15);
  return { v: { title, category, type, mode, location, salaryMin, salaryMax, currency: CURRENCIES.includes(b.currency) ? b.currency : 'INR', expMin, expMax,
    openings: num(b.openings, 1, 999, 1), description: clip(b.description, 8000), responsibilities: clip(b.responsibilities, 6000), requirements: clip(b.requirements, 6000),
    benefits: clip(b.benefits, 4000), interview: JSON.stringify(stages), contact, deadline: deadline || null, skills } };
}

function saveJob(id, u, v, status) {
  const company = u.companyId;
  db.transaction(() => {
    if (!id) {
      id = db.prepare(`INSERT INTO jobs (company_id, posted_by, title, category, job_type, work_mode, location, salary_min, salary_max, currency, exp_min, exp_max, openings,
        description, responsibilities, requirements, benefits, interview, contact_email, deadline, status, published_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, CASE WHEN ? = 'open' THEN CURRENT_TIMESTAMP END)`)
        .run(company, u.id, v.title, v.category, v.type, v.mode, v.location, v.salaryMin, v.salaryMax, v.currency, v.expMin, v.expMax, v.openings,
          v.description, v.responsibilities, v.requirements, v.benefits, v.interview, v.contact, v.deadline, status, status).lastInsertRowid;
    } else {
      db.prepare(`UPDATE jobs SET title=?, category=?, job_type=?, work_mode=?, location=?, salary_min=?, salary_max=?, currency=?, exp_min=?, exp_max=?, openings=?,
        description=?, responsibilities=?, requirements=?, benefits=?, interview=?, contact_email=?, deadline=?, status=?,
        published_at = CASE WHEN ? = 'open' AND published_at IS NULL THEN CURRENT_TIMESTAMP ELSE published_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ?`)
        .run(v.title, v.category, v.type, v.mode, v.location, v.salaryMin, v.salaryMax, v.currency, v.expMin, v.expMax, v.openings,
          v.description, v.responsibilities, v.requirements, v.benefits, v.interview, v.contact, v.deadline, status, status, id);
    }
    db.prepare('DELETE FROM job_skills WHERE job_id = ?').run(id);
    const ins = db.prepare('INSERT INTO job_skills (job_id, skill) VALUES (?,?)');
    v.skills.forEach((s) => ins.run(id, s));
  })();
  return Number(id);
}

function handleSave(req, res, id) {
  const company = db.prepare('SELECT * FROM companies WHERE id = ?').get(req.user.companyId);
  const r = readJob(req.body || {}, req.user, company);
  if (r.error) return res.status(400).json({ error: r.error });
  const current = id ? db.prepare('SELECT status FROM jobs WHERE id = ?').get(id).status : 'draft';
  const wantOpen = req.body.publish === true;
  const status = wantOpen ? 'open' : current; // saving edits never changes whether the job is live; only publishing does
  if (wantOpen) {
    const left = todo(req.user);
    if (left.length) return res.status(403).json({ error: 'Finish your recruiter checklist before publishing.', todo: left });
  }
  if (status === 'open' && r.v.description.length < 50) return res.status(400).json({ error: 'Describe the role in at least a few sentences before publishing.' });
  res.json({ id: saveJob(id, req.user, r.v, status), status });
}

router.post('/', hrOnly, (req, res) => handleSave(req, res, 0));

const ownJob = (req) => db.prepare('SELECT * FROM jobs WHERE id = ? AND company_id = ?').get(Number(req.params.id), req.user.companyId || -1);

router.put('/:id(\\d+)', hrOnly, (req, res) => (ownJob(req) ? handleSave(req, res, Number(req.params.id)) : res.status(404).json({ error: 'Job not found.' })));

router.post('/:id(\\d+)/status', hrOnly, (req, res) => {
  const j = ownJob(req), status = req.body.status;
  if (!j || !['draft', 'open', 'closed'].includes(status)) return res.status(404).json({ error: 'Job not found.' });
  if (status === 'open') {
    const left = todo(req.user);
    if (left.length) return res.status(403).json({ error: 'Finish your recruiter checklist before publishing.', todo: left });
    if (j.description.length < 50) return res.status(400).json({ error: 'Add a fuller description first.' });
  }
  db.prepare("UPDATE jobs SET status = ?, published_at = CASE WHEN ? = 'open' AND published_at IS NULL THEN CURRENT_TIMESTAMP ELSE published_at END, updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(status, status, j.id);
  res.json({ ok: true });
});

router.delete('/:id(\\d+)', hrOnly, (req, res) => {
  const j = ownJob(req);
  if (!j) return res.status(404).json({ error: 'Job not found.' });
  db.prepare('SELECT resume_file FROM applications WHERE job_id = ? AND resume_file IS NOT NULL').all(j.id).forEach((a) => fs.unlink(path.join(UPLOADS, a.resume_file), () => {}));
  db.prepare('DELETE FROM jobs WHERE id = ?').run(j.id);
  res.json({ ok: true });
});

router.get('/:id(\\d+)', (req, res) => {
  const me = req.user.id, row = db.prepare(`${JOB} WHERE j.id = @id`).get({ me, id: Number(req.params.id) });
  const mine = row && req.user.role === 'hr' && req.user.companyId === row.company_id;
  const live = row && row.status === 'open' && (!row.deadline || row.deadline >= new Date().toISOString().slice(0, 10));
  if (!row || !(live || mine || row.status === 'closed')) return res.status(404).json({ error: 'This job is no longer available.' });
  if (row.status === 'draft' && !mine) return res.status(404).json({ error: 'This job is no longer available.' });
  if (!mine) { db.prepare('UPDATE jobs SET views = views + 1 WHERE id = ?').run(row.id); row.views += 1; }
  const [job] = shape([row], true);
  job.mine = !!mine; job.expired = !live;
  job.applicants = mine ? db.prepare('SELECT COUNT(*) AS n FROM applications WHERE job_id = ?').get(row.id).n : undefined;
  job.similar = shape(db.prepare(`${JOB} WHERE j.id != @id AND j.status = 'open' AND j.category = @cat ORDER BY j.published_at DESC LIMIT 4`).all({ me, id: row.id, cat: row.category }));
  res.json(job);
});

router.post('/:id(\\d+)/save', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM jobs WHERE id = ?').get(id)) return res.status(404).json({ error: 'Job not found.' });
  const has = db.prepare('SELECT 1 FROM saved_jobs WHERE job_id = ? AND user_id = ?').get(id, req.user.id);
  db.prepare(has ? 'DELETE FROM saved_jobs WHERE job_id = ? AND user_id = ?' : 'INSERT INTO saved_jobs (job_id, user_id) VALUES (?,?)').run(id, req.user.id);
  res.json({ saved: !has });
});

router.post('/:id(\\d+)/apply', (req, res) => {
  const id = Number(req.params.id), j = db.prepare("SELECT id, company_id, status, deadline FROM jobs WHERE id = ?").get(id);
  if (!j || j.status !== 'open' || (j.deadline && j.deadline < new Date().toISOString().slice(0, 10))) return res.status(400).json({ error: 'This job is not accepting applications.' });
  if (!req.user.emailVerified) return res.status(403).json({ error: 'Verify your email address before applying.', needsEmail: true });
  if (req.user.role === 'hr' && req.user.companyId === j.company_id) return res.status(400).json({ error: 'You cannot apply to your own company\'s job.' });
  if (db.prepare('SELECT 1 FROM applications WHERE job_id = ? AND user_id = ?').get(id, req.user.id)) return res.status(409).json({ error: 'You have already applied to this job.' });
  resumeUpload.single('resume')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Your resume is over 5 MB.' : err.message });
    const f = req.file;
    if (f && !isPdf(f)) { fs.unlink(f.path, () => {}); return res.status(400).json({ error: 'That file is not a real PDF.' }); }
    const phone = /^[+\d][\d\s-]{6,18}$/.test(clip(req.body.phone, 20)) ? clip(req.body.phone, 20) : '';
    db.prepare('INSERT INTO applications (job_id, user_id, phone, note, resume_file, resume_name) VALUES (?,?,?,?,?,?)')
      .run(id, req.user.id, phone, clip(req.body.note, 1500), f ? f.filename : null, f ? path.basename(f.originalname).slice(0, 80) : null);
    res.json({ ok: true });
  });
});

router.get('/:id(\\d+)/applicants', hrOnly, (req, res) => {
  const j = ownJob(req);
  if (!j) return res.status(404).json({ error: 'Job not found.' });
  res.json({ job: { id: j.id, title: j.title }, applicants: db.prepare(`SELECT a.id, a.status, a.phone, a.note, a.resume_name AS resumeName, a.hr_note AS hrNote, a.created_at AS createdAt,
    u.id AS userId, u.display_name AS name, u.email, u.email_verified AS emailVerified FROM applications a JOIN users u ON u.id = a.user_id WHERE a.job_id = ? ORDER BY a.id DESC`).all(j.id)
    .map((a) => ({ ...a, emailVerified: !!a.emailVerified })), statuses: STATUSES });
});

router.post('/:id(\\d+)/report', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM jobs WHERE id = ?').get(id)) return res.status(404).json({ error: 'Job not found.' });
  if (!REASONS.includes(req.body.reason)) return res.status(400).json({ error: 'Choose a reason.' });
  db.prepare('INSERT OR REPLACE INTO job_reports (job_id, user_id, reason, details) VALUES (?,?,?,?)').run(id, req.user.id, req.body.reason, clip(req.body.details, 500));
  res.json({ ok: true });
});

module.exports = router;
