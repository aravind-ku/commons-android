// Code tidy-up: fixes indentation for the language you picked. Runs in your browser only.
(() => {
  const root = typeof window !== 'undefined' ? window : globalThis;

  // ---------- Languages that use { } ( ) [ ]: Java, Groovy/Jenkinsfile, C#, Go, Kotlin, PHP, Rust ... ----------
  function cstyle(src, size) {
    const BLANK = { blank: true };
    const items = [], stack = [];
    let cur, nl = 0, i = 0;
    const fresh = () => { cur = { t: '', open: 0, close: 0, lead: 0, cmt: false }; };
    const brk = () => { if (cur.t.trim()) items.push(cur); fresh(); };
    const blank = () => { if (items.length && items[items.length - 1] !== BLANK) items.push(BLANK); };
    const lastCh = () => (/(\S)\s*$/.exec(cur.t) || [])[1] || '';
    const sp = () => (cur.t && !cur.t.endsWith(' ') ? ' ' : '');
    const trailing = (at) => { const e = src.indexOf('\n', at); return /^[ \t]*\/[/*]/.test(src.slice(at, e < 0 ? src.length : e)); };
    fresh();
    src = src.replace(/\r/g, '');

    while (i < src.length) {
      const c = src[i];
      if (c === '\n') { nl++; brk(); if (nl >= 2) blank(); i++; continue; }
      if (c === ' ' || c === '\t') { if (cur.t && !cur.t.endsWith(' ')) cur.t += ' '; i++; continue; }
      nl = 0;
      const two = src.substr(i, 2), three = src.substr(i, 3);

      if (two === '//') { // line comment stays on its line
        let j = src.indexOf('\n', i); if (j < 0) j = src.length;
        cur.t += sp() + src.slice(i, j).trimEnd(); i = j; continue;
      }
      if (two === '/*') { // block comment: tidy the leading * of each inner line
        let j = src.indexOf('*/', i + 2); j = j < 0 ? src.length : j + 2;
        const body = src.slice(i, j).split('\n').map((l, k) => (k === 0 ? l : l.trim().startsWith('*') ? ' ' + l.trim() : l.trim())).join('\n');
        cur.t += sp() + body; if (body.includes('\n')) cur.cmt = true; i = j; continue;
      }
      if (c === '"' || c === "'" || c === '`') { // strings are kept exactly as written
        let j;
        if (three === c.repeat(3) && c !== '`') { j = src.indexOf(three, i + 3); j = j < 0 ? src.length : j + 3; }
        else {
          j = i + 1;
          while (j < src.length && src[j] !== c && !(src[j] === '\n' && c !== '`')) { if (src[j] === '\\') j++; j++; }
          if (src[j] === c) j++;
        }
        cur.t += src.slice(i, j); i = j; continue;
      }
      if ('{[('.includes(c)) {
        const inInline = stack.some((k) => k !== 'block');
        const kind = c !== '{' ? 'paren' : inInline || /[=(,[]/.test(lastCh()) ? 'inline' : 'block';
        cur.t += c; cur.open++; stack.push(kind); i++;
        if (kind === 'block' && !trailing(i)) brk();
        continue;
      }
      if ('}])'.includes(c)) {
        const kind = stack.pop();
        if (c === '}' && kind === 'block') brk();       // a closing brace starts its own line
        if (/^[\s}\])]*$/.test(cur.t)) cur.lead++;
        cur.t += c; cur.close++; i++;
        if (c === '}' && kind === 'block') {
          const m = /^[ \t\n]*(else\b|catch\b|finally\b|[),;.\]])/.exec(src.slice(i));
          if (m) { i += m[0].length - m[1].length; if (/^[a-z]/.test(m[1])) cur.t += ' '; }
          else if (!trailing(i)) brk();
        }
        continue;
      }
      if (c === ';') {
        cur.t += c; i++;
        if (stack.every((k) => k === 'block') && !trailing(i)) brk();
        continue;
      }
      cur.t += c; i++;
    }
    brk();

    let depth = 0;
    const pad = ' '.repeat(size), out = [];
    for (const it of items) {
      if (it === BLANK) { out.push(''); continue; }
      const ind = pad.repeat(Math.max(0, depth - it.lead));
      const [first, ...rest] = it.t.trim().split('\n');
      out.push(ind + first, ...rest.map((l) => (it.cmt ? ind + l : l))); // text inside strings is never touched
      depth = Math.max(0, depth + it.open - it.close);
    }
    return out.join('\n').replace(/^\n+|\n+$/g, '');
  }

  // ---------- Shell ----------
  function bash(src) {
    const out = []; let d = 0, cont = false, here = null, inCase = 0;
    for (const raw of src.replace(/\r/g, '').split('\n')) {
      const l = raw.trim();
      if (here) { out.push(raw); if (l === here) here = null; continue; }
      if (!l) { out.push(''); cont = false; continue; }
      let dd = d;
      if (/^(fi|done|esac|\}|else|elif)\b/.test(l)) dd = Math.max(0, d - 1);
      if (/^esac\b/.test(l)) { dd = Math.max(0, d - 2); }
      if (/^;;/.test(l)) dd = Math.max(0, d - 1);
      out.push('  '.repeat(dd + (cont ? 1 : 0)) + l);
      d = dd;
      if (/(^|[;\s])(then|do)\s*(#.*)?$/.test(l) || /^(else)\b/.test(l) || /^elif\b.*\bthen\s*$/.test(l) || /\{\s*$/.test(l)) d++;
      if (/^case\b.*\bin\s*$/.test(l)) { d += 2; inCase++; }
      else if (inCase && /^[^\s()][^()]*\)\s*(#.*)?$/.test(l) && !/^(if|while|for|\$)/.test(l)) { /* case pattern: body is one deeper */ }
      cont = /\\$/.test(l);
      const h = /<<-?\s*['"]?(\w+)['"]?/.exec(l); if (h) here = h[1];
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- Dockerfile ----------
  function docker(src) {
    let cont = false;
    return src.replace(/\r/g, '').split('\n').map((raw) => {
      const l = raw.trim();
      const r = !l ? '' : cont ? '    ' + l : l;
      cont = /\\$/.test(l);
      return r;
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- SQL (keeps comments and strings; breaks before the main clauses) ----------
  function sql(src) {
    if (/--/.test(src)) return plain(src, 2);
    const strs = [];
    let s = src.replace(/'(?:''|[^'])*'/g, (m) => { strs.push(m); return `\u0001${strs.length - 1}\u0001`; }).replace(/\s+/g, ' ').trim();
    s = s.replace(/\s*\b(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|UNION ALL|UNION|VALUES|SET|(?:LEFT |RIGHT |INNER |OUTER |FULL |CROSS )?JOIN)\b/gi, '\n$1')
      .replace(/\s+\b(AND|OR)\b/gi, '\n  $1').replace(/;\s*/g, ';\n');
    return s.replace(/\u0001(\d+)\u0001/g, (m, k) => strs[k]).trim();
  }

  // ---------- Python and anything else: indentation is part of the meaning, so only tidy the basics ----------
  function plain(src, tab = 4) {
    const lines = src.replace(/\r/g, '').replace(/\t/g, ' '.repeat(tab)).split('\n').map((l) => l.replace(/\s+$/, ''));
    const min = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)[0].length), Infinity);
    return lines.map((l) => l.slice(Number.isFinite(min) ? min : 0)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  // ---------- Prettier (YAML, JavaScript, TypeScript, HTML, CSS) loaded from this server on demand ----------
  const loaded = {};
  const load = (src) => (loaded[src] ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('The formatter could not be loaded.'));
    document.head.append(s);
  }));
  async function pretty(code, parser, names) {
    if (!root.prettier) await load('/vendor/prettier/standalone.js');
    await Promise.all(names.map((n) => (root.prettierPlugins && root.prettierPlugins[n] ? null : load(`/vendor/prettier/plugins/${n}.js`))));
    return (await root.prettier.format(code, { parser, plugins: names.map((n) => root.prettierPlugins[n]), tabWidth: 2, printWidth: 100 })).trimEnd();
  }

  // ---------- Public API ----------
  const C4 = ['java', 'c', 'cpp', 'cs', 'csharp', 'kotlin', 'php', 'rust', 'go', 'golang', 'swift', 'scala', 'dart'];

  function detect(c) {
    return /\bstage\s*\(|\bpipeline\s*\{|\bsteps\s*\{/.test(c) ? 'groovy'
      : /^\s*FROM\s/m.test(c) ? 'dockerfile'
      : /\b(public|private|protected)\s+(static\s+)?(class|void|int|String|boolean)\b|System\.out\.print/.test(c) ? 'java'
      : /^\s*[{[]/.test(c) && /[}\]]\s*$/.test(c) ? 'json'
      : /^\s*(select|insert|update|delete|create)\b/i.test(c) ? 'sql'
      : /^\s*<(?:!doctype|html|head|body|div|span|p|a|ul|ol|li|section|script|style|link|meta|table|form|input|button|h[1-6]|img|nav|header|footer|main)\b/im.test(c) ? 'html'
      : /^package\s+\w+|\bfunc\s+\w+\(/m.test(c) ? 'go'
      : /^\s*[\w-]+:(\s|$)/m.test(c) && !/[{;]/.test(c) ? 'yaml'
      : /^#!|^\s*(docker|kubectl|npm|git|sudo|apt|cd|ls|echo)\s/m.test(c) ? 'bash'
      : /^\s*(def|import|print|class)\b.*:?$/m.test(c) && !/[{;]/.test(c) ? 'python'
      : /\b(const|let|var|function)\b|=>/.test(c) ? 'js' : '';
  }

  // Returns { code, lang, note }. Throws an Error with a plain-English message if the code has a syntax problem.
  async function format(code, lang) {
    lang = (lang || '').toLowerCase() || detect(code);
    const text = String(code).replace(/\r/g, '');
    let out, note = '';
    if (lang === 'groovy' || lang === 'jenkinsfile' || lang === 'gradle') out = cstyle(text, 2);
    else if (C4.includes(lang)) out = cstyle(text, 4);
    else if (lang === 'json') {
      try { out = JSON.stringify(JSON.parse(text), null, 2); } catch (e) { throw new Error('JSON problem: ' + e.message); }
    } else if (lang === 'yaml' || lang === 'yml') {
      try { out = await pretty(text, 'yaml', ['yaml']); }
      catch (e) {
        if (/could not be loaded/.test(e.message)) { out = plain(text.replace(/\t/g, '  '), 2); note = 'Basic tidy only.'; }
        else throw new Error('YAML problem: ' + String(e.message).split('\n')[0]);
      }
    } else if (lang === 'js' || lang === 'javascript' || lang === 'jsx') {
      try { out = await pretty(text, 'babel', ['babel', 'estree']); } catch (e) { throw new Error('JavaScript problem: ' + String(e.message).split('\n')[0]); }
    } else if (lang === 'ts' || lang === 'typescript') {
      try { out = await pretty(text, 'typescript', ['typescript', 'estree']); } catch (e) { throw new Error('TypeScript problem: ' + String(e.message).split('\n')[0]); }
    } else if (lang === 'html') {
      try { out = await pretty(text, 'html', ['html', 'postcss', 'babel', 'estree']); } catch (e) { throw new Error('HTML problem: ' + String(e.message).split('\n')[0]); }
    } else if (lang === 'css' || lang === 'scss') {
      try { out = await pretty(text, 'css', ['postcss']); } catch (e) { throw new Error('CSS problem: ' + String(e.message).split('\n')[0]); }
    } else if (['sh', 'bash', 'shell', 'zsh', 'console'].includes(lang)) out = bash(text);
    else if (lang === 'dockerfile' || lang === 'docker') out = docker(text);
    else if (lang === 'sql') out = sql(text);
    else { out = plain(text); note = 'Indentation is part of this language, so it was kept as you wrote it.'; }
    return { code: out, lang, note };
  }

  root.Fmt = { format, detect, _cstyle: cstyle, _bash: bash, _docker: docker, _sql: sql };
  if (typeof module !== 'undefined') module.exports = root.Fmt;
})();
