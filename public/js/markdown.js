(() => {
  const { h, toast } = window.Commons;

  // ---------- Syntax colouring like VS Code: rainbow brackets, coloured tags, indent guides, line numbers ----------
  const R = (re) => re.source;
  const SET = (s, ci) => new Set((ci ? s.toLowerCase() : s).split(' '));
  const SLASH = R(/\/\/[^\n]*|\/\*[\s\S]*?\*\//);
  const HASH = R(/#[^\n]*/);
  const STR = R(/'''[\s\S]*?'''|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/);
  const STR2 = R(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/);
  const SHSTR = R(/"(?:\\.|[^"\\])*"|'[^']*'/);
  const NUM = R(/\b(?:0x[\da-fA-F]+|\d[\d_]*(?:\.\d+)?)(?:[eE][+-]?\d+)?\b/);
  const WORD = R(/[A-Za-z_$][\w$]*/), DASH = R(/[A-Za-z_][\w-]*/);
  const OP = R(/=>|->|==|!=|<=|>=|&&|\|\||\+\+|--|[+\-*/%=<>!&|^~?:]+/);
  const DEC = R(/@[A-Za-z_][\w.]*/);
  const VAR = R(/\$\{[^}\n]*\}|\$[A-Za-z_]\w*/);

  const CTL = 'if else for while do switch case default break continue return try catch finally throw throws yield in of when match select go defer';
  const DECL = 'class interface enum struct extends implements import package export from public private protected static final abstract const let var def function func fun new void async await namespace using type typeof instanceof extern override virtual readonly synchronized volatile transient native with as is';
  const TYPES = 'int long short byte double float char boolean bool string String Object Integer Long Double Float Boolean List Map Set Array any number object unknown never Date Promise';
  const CONSTS = 'true false null undefined nil this super NaN';
  const clike = { c: SLASH, s: STR, dec: DEC, w: WORD, op: OP, ctl: SET(CTL), decl: SET(DECL), types: SET(TYPES), cn: SET(CONSTS) };

  const LANGS = {
    clike,
    groovy: { ...clike, v: VAR, key: R(/\b[A-Za-z_]\w*(?=[ \t]*:(?!:))/),
      decl: SET(DECL + ' pipeline agent stages stage steps sh script node post always success failure unstable changed environment parameters tools options triggers input withCredentials build job echo error timeout retry parallel any none label credentials') },
    python: { c: HASH, s: STR2, dec: DEC, w: WORD, op: OP, ctl: SET('if elif else for while return try except finally break continue yield in is not and or'),
      decl: SET('def class import from as with lambda global nonlocal async await pass del assert raise'), types: SET('int str float bool list dict set tuple bytes object'), cn: SET('None True False self cls') },
    bash: { c: HASH, s: SHSTR, v: VAR, w: DASH, op: R(/&&|\|\||[|<>]+|=/), plain: 1, noPascal: 1,
      ctl: SET('if then else elif fi for do done while until case esac in select return exit break continue'), decl: SET('function export local readonly declare alias source'),
      fn: SET('echo cd ls cat mkdir rm cp mv docker kubectl git npm npx yarn pip sudo apt apt-get curl wget chmod chown grep sed awk tar ssh scp kill ps trivy helm terraform aws java python node'), cn: SET('') },
    yaml: { key: R(/(?<=^[ \t-]*)[\w."\/@$-]+(?=[ \t]*:(?:\s|$))/), c: HASH, s: STR2, v: VAR, w: DASH, op: R(/[|>&*!]/), plain: 1, noPascal: 1, cn: SET('true false null yes no on off ~') },
    json: { key: R(/"(?:\\.|[^"\\\n])*"(?=[ \t]*:)/), s: STR2, w: WORD, plain: 1, noPascal: 1, cn: SET('true false null') },
    docker: { c: HASH, s: SHSTR, v: VAR, w: DASH, op: R(/&&|\|\||[|<>]+|=/), plain: 1, noPascal: 1,
      decl: SET('FROM RUN CMD LABEL EXPOSE ENV ADD COPY ENTRYPOINT VOLUME USER WORKDIR ARG ONBUILD STOPSIGNAL HEALTHCHECK SHELL AS') },
    sql: { c: R(/--[^\n]*|\/\*[\s\S]*?\*\//), s: R(/'(?:''|[^'])*'|"[^"\n]*"/), w: WORD, op: OP, ci: 1, plain: 1, noPascal: 1,
      decl: SET('select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset as distinct union all primary key foreign references default view database add column constraint unique', 1),
      ctl: SET('and or not in is like between case when then else end exists null', 1), types: SET('int integer varchar char text date datetime timestamp boolean decimal float double bigint', 1), fn: SET('count sum avg min max coalesce now', 1) },
    html: { tag: R(/<!DOCTYPE[^>]*>|<\/?[A-Za-z][\w:-]*|\/?>/i), key: R(/[A-Za-z_:@][\w:.-]*(?=[ \t\n]*=)/), c: R(/<!--[\s\S]*?-->/), s: STR2, w: DASH, plain: 1, noPascal: 1, rb: 0 },
    css: { c: R(/\/\*[\s\S]*?\*\//), s: STR2, n: R(/#[0-9a-fA-F]{3,8}\b|-?\d*\.?\d+(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?/), dec: R(/@[\w-]+/), sel: R(/[.#][A-Za-z_][\w-]*/),
      key: R(/[A-Za-z-]+(?=[ \t]*:)/), w: DASH, plain: 1, noPascal: 1 },
  };
  const ALIAS = { groovy: 'groovy', jenkinsfile: 'groovy', gradle: 'groovy', js: 'clike', javascript: 'clike', jsx: 'clike', ts: 'clike', typescript: 'clike', tsx: 'clike', java: 'clike', go: 'clike', golang: 'clike',
    c: 'clike', cpp: 'clike', cs: 'clike', csharp: 'clike', php: 'clike', rust: 'clike', kotlin: 'clike', swift: 'clike', scala: 'clike', dart: 'clike', py: 'python', python: 'python',
    sh: 'bash', bash: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', yml: 'yaml', yaml: 'yaml', json: 'json', dockerfile: 'docker', docker: 'docker', sql: 'sql',
    html: 'html', xml: 'html', svg: 'html', css: 'css', scss: 'css', less: 'css' };
  const PAIR = { '(': ')', '[': ']', '{': '}' };
  const BR = R(/[()[\]{}]/), PUNCT = R(/[;,.]/);

  function classify(word, next, cfg) {
    const w = cfg.ci ? word.toLowerCase() : word;
    if (cfg.ctl && cfg.ctl.has(w)) return 'kc';
    if (cfg.decl && cfg.decl.has(w)) return 'k';
    if (cfg.cn && cfg.cn.has(w)) return 'cn';
    if (next === '(' && !cfg.plain) return /^[A-Z]/.test(word) ? 't' : 'f'; // calls are functions; Capitalised( is a class
    if (cfg.types && cfg.types.has(w)) return 't';
    if (cfg.fn && cfg.fn.has(w)) return 'f';
    if (/^[A-Z][A-Z0-9_]+$/.test(word) && !cfg.plain) return 'cn';
    if (/^[A-Z][a-z]/.test(word) && !cfg.noPascal) return 't';
    return cfg.plain ? '' : 'id';
  }

  // Code -> [[className, text], ...]; brackets get a colour by nesting depth, unmatched ones turn red
  function tokenize(code, lang) {
    const cfg = LANGS[ALIAS[(lang || '').toLowerCase()]];
    if (!cfg) return [['', code]];
    const groups = [['g', cfg.tag], ['a', cfg.key], ['c', cfg.c], ['s', cfg.s], ['d', cfg.dec], ['v', cfg.v], ['n', cfg.n || NUM], ['sel', cfg.sel], ['w', cfg.w],
      ['br', cfg.rb === 0 ? null : BR], ['o', cfg.op], ['p', PUNCT]].filter((g) => g[1]);
    const re = new RegExp(groups.map((g) => `(${g[1]})`).join('|'), 'gm');
    const out = [], stack = [];
    let i = 0, m;
    while ((m = re.exec(code))) {
      if (!m[0]) { re.lastIndex++; continue; }
      if (m.index > i) out.push(['', code.slice(i, m.index)]);
      let k = 1; while (m[k] === undefined) k++;
      let cls = groups[k - 1][0];
      if (cls === 'w') cls = classify(m[0], code[re.lastIndex], cfg);
      else if (cls === 'br') {
        if (PAIR[m[0]]) { stack.push(m[0]); cls = 'br' + ((stack.length - 1) % 3); }
        else { const open = stack.pop(); cls = open && PAIR[open] === m[0] ? 'br' + (stack.length % 3) : 'brx'; }
      }
      if (cls === 's' && cfg.v && m[0][0] === '"') { // ${VARIABLES} inside "double quoted" strings get their own colour
        let last = 0;
        for (const v of m[0].matchAll(new RegExp(VAR, 'g'))) {
          if (v.index > last) out.push(['s', m[0].slice(last, v.index)]);
          out.push(['v', v[0]]);
          last = v.index + v[0].length;
        }
        if (last < m[0].length) out.push(['s', m[0].slice(last)]);
      } else out.push([cls, m[0]]);
      i = re.lastIndex;
    }
    if (i < code.length) out.push(['', code.slice(i)]);
    return out;
  }

  function toLines(tokens) { // a comment or string can span lines, so split every token on newlines
    const lines = [[]];
    for (const [c, t] of tokens) t.split('\n').forEach((part, k) => { if (k) lines.push([]); if (part) lines[lines.length - 1].push([c, part]); });
    return lines;
  }

  function lineEl(tokens, unit) {
    const el = h('div', { class: 'cl' });
    let rest = tokens;
    const first = tokens[0];
    if (first && first[0] === '' && /^[ \t]+/.test(first[1])) { // leading spaces become faint vertical indent guides
      const ws = /^[ \t]+/.exec(first[1])[0];
      const width = [...ws].reduce((n, ch) => n + (ch === '\t' ? unit : 1), 0);
      for (let g = 0; g < Math.floor(width / unit); g++) el.append(h('span', { class: 'ig' }, ' '.repeat(unit)));
      el.append(' '.repeat(width % unit));
      rest = [['', first[1].slice(ws.length)], ...tokens.slice(1)];
    }
    for (const [c, t] of rest) if (t) el.append(c ? h('span', { class: 'tk-' + c }, t) : t);
    return el;
  }

  const THEMES = [['dark', 'Dark+'], ['monokai', 'Monokai'], ['dracula', 'Dracula'], ['light', 'Light+']];
  function setCodeTheme(t) {
    document.documentElement.dataset.codeTheme = t;
    try { localStorage.setItem('codeTheme', t); } catch { /* private mode */ }
    document.querySelectorAll('.code-theme').forEach((s) => { s.value = t; });
  }
  let savedTheme = null; try { savedTheme = localStorage.getItem('codeTheme'); } catch { /* ignore */ }
  setCodeTheme(THEMES.some((t) => t[0] === savedTheme) ? savedTheme : 'dark');

  function codeBlock(code, lang, title) {
    const lines = toLines(tokenize(code, lang));
    const spaces = lines.map((l) => (l[0] && l[0][0] === '' ? /^ +/.exec(l[0][1]) : null)).filter(Boolean).map((x) => x[0].length);
    const hasTabs = lines.some((l) => l[0] && l[0][0] === '' && /^\t/.test(l[0][1]));
    const unit = hasTabs ? 4 : spaces.length ? Math.min(8, Math.max(2, Math.min(...spaces))) : 2;
    const pre = h('pre', { tabindex: '0' }, h('code', {}, ...lines.map((l) => lineEl(l, unit))));
    pre.style.setProperty('--u', unit + 'ch');

    const copy = h('button', { type: 'button', class: 'copy' }, 'Copy');
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = 'Copied ✓'; setTimeout(() => { copy.textContent = 'Copy'; }, 1500); }
      catch { toast('Could not copy.'); }
    };
    const wrap = h('button', { type: 'button', class: 'copy', onclick: () => { pre.classList.toggle('wrap'); } }, 'Wrap');
    const theme = h('select', { class: 'code-theme', 'aria-label': 'Code colour theme', onchange: (e) => setCodeTheme(e.target.value) }, ...THEMES.map(([v, l]) => h('option', { value: v }, l)));
    theme.value = document.documentElement.dataset.codeTheme;
    return h('div', { class: 'code' },
      h('div', { class: 'code-bar' },
        h('span', { class: 'dots' }, h('i'), h('i'), h('i')),
        h('span', { class: 'code-name' }, title ? h('b', {}, title) : '', h('span', { class: 'lang' }, lang || 'text')),
        h('span', { class: 'code-tools' }, theme, wrap, copy)),
      pre);
  }

  // ---------- Markdown -> DOM (safe: only builds elements, never inserts HTML) ----------
  const MEDIA_URL = '\\/api\\/blog\\/(?:images|media)\\/\\d+';

  function inline(text) {
    const out = document.createDocumentFragment();
    const re = new RegExp(`(\`[^\`]+\`)|(!\\[([^\\]]*)\\]\\((${MEDIA_URL})\\))|(\\[([^\\]]+)\\]\\(([^)\\s]+)\\))|(\\*\\*([^*]+)\\*\\*)|(\\*([^*]+)\\*)`, 'g');
    let i = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > i) out.append(text.slice(i, m.index));
      if (m[1]) out.append(h('code', {}, m[1].slice(1, -1)));
      else if (m[2]) out.append(h('img', { src: m[4], alt: m[3], loading: 'lazy' }));
      else if (m[5]) out.append(/^https?:\/\//i.test(m[7]) ? h('a', { href: m[7], target: '_blank', rel: 'noopener noreferrer nofollow' }, inline(m[6])) : m[0]);
      else if (m[8]) out.append(h('strong', {}, m[9]));
      else out.append(h('em', {}, m[11]));
      i = re.lastIndex;
    }
    if (i < text.length) out.append(text.slice(i));
    return out;
  }

  const figure = (media, caption) => h('figure', {}, media, caption ? h('figcaption', {}, caption) : '');

  // ---------- Code that was pasted WITHOUT a code block is found automatically ----------
  const HTML_LINE = /^\s*<(?:!doctype|!--|\/?[a-zA-Z][\w:-]*)(?:\s[^<>]*)?\/?>/i;
  const CODE_START = /^\s*(?:import|from\s+\S+\s+import|package|public|private|protected|static|final|class|interface|enum|def|function|const|let|var|return|if\s*\(|else\b|for\s*\(|while\s*\(|switch\s*\(|try\b|catch\s*\(|#include|using\s|namespace\s|stage\s*\(|pipeline\s*\{|steps\s*\{|FROM\s|RUN\s|CMD\s|COPY\s|SELECT\s|INSERT\s|UPDATE\s|DELETE\s|CREATE\s|\$\s|docker\s|kubectl\s|npm\s|git\s|pip\s|sudo\s|cd\s|echo\s)/;
  const PUNCT_CHARS = /[{}()[\];=<>]/;
  const YAML_LINE = /^\s*(?:-\s+)?[\w.-]+:(?:\s.*)?$/;
  const FENCE_LINE = /^(`{3,}|~{3,})/;

  // -2 markdown structure (heading, list, quote), -1 blank, 0 normal text, 1 looks a bit like code, 2 clearly code, 3 YAML-style "key: value"
  const CMD_RE = /^\s*(?:helm|kubectl|docker|docker-compose|git|npm|npx|yarn|pnpm|aws|az|gcloud|terraform|ansible|curl|wget|sudo|apt|apt-get|yum|brew|pip3?|python3?|node|java|mvn|gradle|make|ssh|scp|rsync|tar|unzip|cp|mv|rm|mkdir|chmod|chown|export|source|cat|grep|sed|awk|systemctl|service|cd|ls|echo|sh|bash|trivy)\s+\S/;
  const isProse = (l) => { // a real sentence: many plain words and almost no code characters
    const words = (l.match(/[A-Za-z]{2,}/g) || []).length, punct = (l.match(/[{}[\]();=<>\\$|&*`]/g) || []).length;
    return (words >= 6 && punct <= 1) || (words >= 4 && /[.!?:]\s*$/.test(l) && punct === 0);
  };

  function lineKind(l) {
    if (!l.trim()) return -1;
    if (/^\s{0,3}#{1,6}\s/.test(l) || /^\s*>\s/.test(l) || /^\s*\d+\.\s/.test(l)) return -2;
    if (/^\s*[-*+]\s+(?![\w.-]+:(?:\s|$))/.test(l) && !HTML_LINE.test(l)) return -2;
    if (HTML_LINE.test(l)) return 2;
    if (/[{};]\s*$/.test(l) && PUNCT_CHARS.test(l)) return 2;
    if (CODE_START.test(l) && PUNCT_CHARS.test(l)) return 2;
    if (/^\s*(?:sh|bash|script|echo|println|bat|powershell)\s*(?:\(\s*)?(?:"""|'''|["'])/.test(l)) return 2;      // sh """ ...
    if (CMD_RE.test(l) && /(?:\s-{1,2}[A-Za-z]|\s[.\/~$]|=|\$|\\\s*$)/.test(l)) return 2;                          // helm upgrade --install ...
    if (/^\s*(?:\/\/|\/\*|\*\s|\*\/|#!|#include)/.test(l) || /^[=\-_*~#]{8,}\s*$/.test(l)) return 1;
    if (/^\s*(?:"""|''')\s*[)}]*\s*$/.test(l)) return 1;                                                           // closing triple quotes
    if (/\\\s*$/.test(l) && !isProse(l)) return 1;                                                                  // shell line that continues with \
    if (/^\s*-{1,2}[A-Za-z][\w-]*(?:[= ]|$)/.test(l)) return 1;                                                      // --flag value
    if (/^\s*(?:\.{0,2}\/|~\/)[\w.\/-]*\s*\\?\s*$/.test(l)) return 1;                                                // ./path
    if (/^\s*[}\])]+[;,]?\s*$/.test(l)) return 1;                                                                    // lone closing bracket
    if (YAML_LINE.test(l)) return 3;
    if (/^(?:\s{2,}|\t)\S/.test(l) && PUNCT_CHARS.test(l)) return 1;
    if (/\$\{?[A-Za-z_]\w*\}?/.test(l) && !isProse(l)) return 1;                                                     // ${VARIABLE}
    if (/(?:=>|->|==|!=|&&|\|\||\(\)|\)\s*\{|\w\([^)]*\))/.test(l) && PUNCT_CHARS.test(l)) return 1;
    return 0;
  }

  // Finds runs of lines that are code. Once a run has started it carries on through lines that are not clearly
  // sentences, so one pipeline or script is never cut into pieces.
  function codeRuns(lines) {
    const kinds = lines.map(lineKind), runs = [];
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      if (FENCE_LINE.test(lines[i])) { inFence = !inFence; continue; }
      if (inFence || kinds[i] < 1) continue;
      let j = i, last = i, strong = 0, yaml = 0, indentedYaml = false, gap = false, shell = 0;
      while (j < lines.length && !FENCE_LINE.test(lines[j])) {
        const k = kinds[j];
        if (k === -2) break;
        if (k === -1) { // blank lines (up to two) are fine if more code follows
          let n = j; while (n < lines.length && kinds[n] === -1 && n - j < 3) n++;
          if (n < lines.length && kinds[n] >= 1 && n - j <= 2) { j = n; gap = true; continue; }
          break;
        }
        if (k === 0) { // plain-looking line: keep it only if it sits right under code and is not a sentence
          if (gap || isProse(lines[j])) break;
          last = j; j++; continue;
        }
        gap = false;
        if (k === 2) { strong++; if (CMD_RE.test(lines[j])) shell++; }
        if (k === 3) { yaml++; if (/^\s+|^-\s/.test(lines[j])) indentedYaml = true; }
        last = j; j++;
      }
      let start = i, end = last;
      const rule = (x) => /^[=\-_*~#]{8,}\s*$/.test(x); // a line of ==== or ---- is decoration, not code
      while (start < end && (rule(lines[start]) || !lines[start].trim())) start++;
      while (end > start && (rule(lines[end]) || !lines[end].trim())) end--;
      const size = lines.slice(start, end + 1).filter((x) => x.trim()).length;
      if ((size >= 3 && (strong >= 2 || (yaml >= 3 && yaml >= size * 0.7 && indentedYaml))) || (size >= 2 && shell >= 2 && shell === size)) runs.push([start, end]); // two lines are enough for shell commands
      i = last;
    }
    return runs;
  }

  function autoFence(md) {
    const lines = md.replace(/\r/g, '').split('\n'), runs = codeRuns(lines);
    if (!runs.length) return md;
    const out = [];
    let at = 0;
    for (const [a, b] of runs) {
      out.push(...lines.slice(at, a));
      let part = lines.slice(a, b + 1);
      const filled = part.filter((x) => x.trim()).length;
      // code copied with an empty line after every line ("double spaced") is closed up again
      if (filled > 2 && !part.some((x, i) => i && !x.trim() && !part[i - 1].trim()) && part.length - filled >= (filled - 1) * 0.7) part = part.filter((x) => x.trim());
      const code = part.join('\n').replace(/\s+$/, '');
      let fence = '```';
      while (code.includes(fence)) fence += '`';
      out.push('', fence + ((window.Fmt && window.Fmt.detect(code)) || ''), code, fence, '');
      at = b + 1;
    }
    out.push(...lines.slice(at));
    return out.join('\n');
  }

  // For pasting: is most of this text code?
  function looksLikeCode(text) {
    const lines = String(text).replace(/\r/g, '').split('\n'), real = lines.filter((l) => l.trim()).length;
    if (real < 3) return false;
    const covered = codeRuns(lines).reduce((n, [a, b]) => n + lines.slice(a, b + 1).filter((x) => x.trim()).length, 0);
    return covered / real >= 0.6;
  }

  // Code with no indentation at all is tidied automatically for languages where that is safe (HTML, Java, Jenkinsfile, JS, CSS, JSON ...)
  const TIDY_LANGS = new Set(['html', 'xml', 'svg', 'css', 'scss', 'groovy', 'jenkinsfile', 'gradle', 'java', 'c', 'cpp', 'cs', 'csharp', 'kotlin', 'php', 'rust', 'go', 'golang', 'swift', 'scala', 'dart', 'js', 'javascript', 'jsx', 'ts', 'typescript', 'json']);
  const tidied = new Map();
  const isFlat = (code) => { const l = code.split('\n').filter((x) => x.trim()); return (l.length >= 3 || l.some((x) => (x.match(/\{/g) || []).length >= 2)) && l.every((x) => !/^[ \t]/.test(x)); };

  function makeCode(code, lang, title) {
    const key = (lang || '') + '\u0000' + code;
    if (tidied.has(key)) return codeBlock(tidied.get(key), lang, title);
    const el = codeBlock(code, lang, title), l = (lang || '').toLowerCase();
    if (window.Fmt && TIDY_LANGS.has(l) && isFlat(code)) {
      window.Fmt.format(code, l).then((r) => {
        if (!r.code || r.code === code) return;
        tidied.set(key, r.code);
        if (el.parentNode) el.replaceWith(codeBlock(r.code, lang, title));
      }).catch(() => { /* leave the code as written */ });
    }
    return el;
  }

  function render(md) {
    const root = h('div', { class: 'md' }), toc = [];
    const lines = autoFence(String(md)).split('\n');
    const LI = /^\s*([-*]|\d+\.)\s+/;
    const IMG = new RegExp(`^!\\[([^\\]]*)\\]\\((${MEDIA_URL})\\)\\s*$`);
    const VID = /^!video\[([^\]]*)\]\((\/api\/blog\/media\/\d+)\)\s*$/;
    let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      let m;

      if ((m = /^(`{3,}|~{3,})\s*([^\s`]*)\s*(.*)$/.exec(l))) { // fenced code, any language
        const fence = m[1], close = new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`);
        const buf = [];
        i++;
        while (i < lines.length && !close.test(lines[i])) buf.push(lines[i++]);
        i++;
        root.append(makeCode(buf.join('\n'), m[2], m[3].replace(/^title=/, '').replace(/^"|"$/g, '').slice(0, 60)));
        continue;
      }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) {
        const id = 's' + toc.length;
        toc.push({ lvl: m[1].length, text: m[2], id });
        root.append(h('h' + m[1].length, { id }, inline(m[2])));
        i++; continue;
      }
      if (/^---+\s*$/.test(l)) { root.append(h('hr')); i++; continue; }
      if ((m = IMG.exec(l))) { root.append(figure(h('img', { src: m[2], alt: m[1], loading: 'lazy' }), m[1])); i++; continue; }
      if ((m = VID.exec(l))) { root.append(figure(h('video', { src: m[2], controls: '', preload: 'metadata', playsinline: '' }), m[1])); i++; continue; }
      if (/^>\s?/.test(l)) {
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
        const co = /^\[!(NOTE|TIP|WARNING|IMPORTANT)\]\s*$/i.exec(buf[0]);
        if (co) {
          const kind = co[1].toLowerCase();
          root.append(h('aside', { class: 'callout ' + kind }, h('b', {}, kind[0].toUpperCase() + kind.slice(1)), h('p', {}, inline(buf.slice(1).join(' ')))));
        } else root.append(h('blockquote', {}, inline(buf.join(' '))));
        continue;
      }
      if (LI.test(l)) {
        const list = h(/^\s*\d+\./.test(l) ? 'ol' : 'ul');
        while (i < lines.length && LI.test(lines[i])) list.append(h('li', {}, inline(lines[i++].replace(LI, ''))));
        root.append(list);
        continue;
      }
      if (!l.trim()) { i++; continue; }

      const buf = []; // paragraph: line breaks you type are kept
      while (i < lines.length && lines[i].trim() && !/^(`{3,}|~{3,}|#{1,6}\s|>|---+\s*$|!\[|!video\[)/.test(lines[i]) && !LI.test(lines[i])) buf.push(lines[i++]);
      if (!buf.length) buf.push(lines[i++]);
      const p = h('p');
      buf.forEach((ln, k) => { if (k) p.append(h('br')); p.append(inline(ln)); });
      root.append(p);
    }
    return { root, toc };
  }

  window.MD = { render, tokenize, codeBlock, looksLikeCode, autoFence };
})();
