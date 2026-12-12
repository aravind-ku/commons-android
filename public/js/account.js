// Account security: email verification, two-step verification (authenticator app), password change and reset
(() => {
  const { api, h, toast } = window.Commons;
  const $ = (s) => document.querySelector(s);
  let dlg = null, setup = null;

  const field = (label, attrs = {}) => { const input = h('input', attrs); return [h('label', {}, label, input), input]; };

  function dialog(title, body) {
    dlg?.remove();
    dlg = h('dialog', { class: 'secdlg' }, h('div', { class: 'dlg' }, h('h3', {}, title), ...body,
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'ghost', onclick: () => dlg.close() }, 'Close'))));
    document.body.append(dlg);
    dlg.addEventListener('close', () => { refreshBar(); });
    dlg.showModal();
    return dlg;
  }

  const run = async (btn, fn) => {
    btn.disabled = true;
    try { await fn(); } catch (err) { toast(err.message); } finally { btn.disabled = false; }
  };

  // ---------- "Verify your email" bar in the sidebar ----------
  async function refreshBar() {
    const bar = $('#verifyBar');
    try {
      const s = await api('GET', '/api/account/security');
      bar.hidden = !!s.emailVerified;
      if (!s.emailVerified) bar.replaceChildren(s.email ? `Confirm ${s.email} to apply for jobs and secure your account.` : 'Add your email address to secure your account.',
        h('button', { type: 'button', onclick: openSecurity }, s.email ? 'Enter code' : 'Add email'));
    } catch { bar.hidden = true; }
  }

  // ---------- Security centre ----------
  async function openSecurity() {
    let s;
    try { s = await api('GET', '/api/account/security'); } catch (err) { return toast(err.message); }
    const reopen = () => openSecurity();
    const parts = [];

    // Email
    const email = h('div', { class: 'sec-sec' }, h('h4', {}, 'Email address', s.email ? h('span', { class: s.emailVerified ? 'badge-ok' : 'badge-no' }, s.emailVerified ? 'Verified ✓' : 'Not verified') : ''));
    if (s.email) email.append(h('p', { class: 'hint' }, s.email));
    if (s.email && !s.emailVerified) {
      const [lab, code] = field('6-digit code from your email', { inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code' });
      const ok = h('button', { type: 'button', class: 'primary' }, 'Verify');
      ok.onclick = () => run(ok, async () => { await api('POST', '/api/account/email/verify', { code: code.value }); toast('Email verified'); reopen(); });
      const again = h('button', { type: 'button', class: 'ghost' }, 'Send a new code');
      again.onclick = () => run(again, async () => { await api('POST', '/api/account/email/send', {}); toast('A new code is on its way'); });
      email.append(h('div', { class: 'inline' }, lab, ok), h('p', {}, again));
    }
    const [eLab, eIn] = field(s.email ? 'Change email address' : 'Your email address', { type: 'email', maxlength: '120', autocomplete: 'email' });
    const [pLab, pIn] = field('Your password', { type: 'password', autocomplete: 'current-password' });
    const save = h('button', { type: 'button', class: 'ghost' }, s.email ? 'Change and verify' : 'Save and send code');
    save.onclick = () => run(save, async () => { await api('POST', '/api/account/email', { email: eIn.value, password: pIn.value }); toast('We sent a 6-digit code to your email'); reopen(); });
    email.append(eLab, pLab, save);
    parts.push(email);

    // Two-step verification
    const two = h('div', { class: 'sec-sec' }, h('h4', {}, 'Two-step verification', h('span', { class: s.totpEnabled ? 'badge-ok' : 'badge-no' }, s.totpEnabled ? 'On ✓' : 'Off')),
      h('p', { class: 'hint' }, 'Adds a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) every time you sign in. ' +
        (s.requireHr2fa ? 'Recruiters must turn this on before publishing jobs.' : 'Recommended, and required for recruiters on some communities.')));
    if (s.totpEnabled) {
      const [pl, pw] = field('Password', { type: 'password', autocomplete: 'current-password' });
      const [cl, cd] = field('Current 6-digit code or backup code', { autocomplete: 'one-time-code' });
      const off = h('button', { type: 'button', class: 'ghost' }, 'Turn off');
      off.onclick = () => run(off, async () => { await api('POST', '/api/account/2fa/disable', { password: pw.value, code: cd.value }); toast('Two-step verification is off'); reopen(); });
      two.append(h('p', { class: 'hint' }, `${s.backupLeft} backup code${s.backupLeft === 1 ? '' : 's'} left.`), pl, cl, off);
    } else if (setup) {
      const [cl, cd] = field('Enter the 6-digit code shown in your app', { inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code' });
      const on = h('button', { type: 'button', class: 'primary' }, 'Turn on');
      on.onclick = () => run(on, async () => {
        const r = await api('POST', '/api/account/2fa/enable', { code: cd.value });
        setup = null;
        showBackup(r.backupCodes);
      });
      two.append(h('p', {}, '1. Scan this QR code with your authenticator app.'), h('img', { class: 'qr', src: setup.qr, alt: 'QR code for your authenticator app', width: '220', height: '220' }),
        h('p', { class: 'hint' }, 'Cannot scan? Type this key into the app instead:'), h('div', { class: 'secret' }, setup.secret.replace(/(.{4})/g, '$1 ').trim()),
        h('p', {}, '2. Enter the code the app shows.'), h('div', { class: 'inline' }, cl, on));
    } else {
      const start = h('button', { type: 'button', class: 'primary' }, 'Set up two-step verification');
      start.onclick = () => run(start, async () => { setup = await api('POST', '/api/account/2fa/setup', {}); reopen(); });
      two.append(start);
    }
    parts.push(two);

    // Password
    const [c1, cur] = field('Current password', { type: 'password', autocomplete: 'current-password' });
    const [c2, nxt] = field('New password (10 characters or more)', { type: 'password', autocomplete: 'new-password', minlength: '10', maxlength: '128' });
    const change = h('button', { type: 'button', class: 'ghost' }, 'Change password');
    change.onclick = () => run(change, async () => { await api('POST', '/api/account/password/change', { current: cur.value, next: nxt.value }); toast('Password changed. Your other devices were signed out.'); cur.value = nxt.value = ''; });
    parts.push(h('div', { class: 'sec-sec' }, h('h4', {}, 'Password'), c1, c2, change));

    dialog('Account security', parts);
  }

  function showBackup(codes) {
    const text = 'Commons backup codes (each works once)\n\n' + codes.join('\n') + '\n';
    const download = h('a', { class: 'ghost', download: 'commons-backup-codes.txt', href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })) }, 'Download codes');
    dialog('Two-step verification is on', [
      h('p', {}, 'Save these backup codes somewhere safe. If you lose your phone, each one lets you sign in once. They will not be shown again.'),
      h('div', { class: 'backup' }, ...codes.map((c) => h('span', {}, c))),
      h('div', { class: 'row' }, download)]);
  }

  // ---------- Forgot password (signed out) ----------
  function forgot() {
    const [el, em] = field('Your account email address', { type: 'email', autocomplete: 'email' });
    const send = h('button', { type: 'button', class: 'primary' }, 'Email me a code');
    const step2 = h('div', { hidden: '' });
    const [cl, cd] = field('6-digit code', { inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code' });
    const [pl, pw] = field('New password (10 characters or more)', { type: 'password', autocomplete: 'new-password', minlength: '10', maxlength: '128' });
    const reset = h('button', { type: 'button', class: 'primary' }, 'Set new password');
    step2.append(cl, pl, reset);
    send.onclick = () => run(send, async () => {
      await api('POST', '/api/auth/password/forgot', { email: em.value });
      toast('If that email has an account, a code is on its way.');
      step2.hidden = false;
    });
    reset.onclick = () => run(reset, async () => {
      await api('POST', '/api/auth/password/reset', { email: em.value, code: cd.value, password: pw.value });
      toast('Password updated. Please sign in.');
      dlg.close();
    });
    dialog('Reset your password', [h('p', { class: 'hint' }, 'Only accounts with a verified email can be reset this way.'), el, send, step2]);
  }

  $('#secBtn').onclick = openSecurity;
  $('#forgotBtn').onclick = forgot;

  window.Account = {
    onEnter: refreshBar,
    close: () => { dlg?.remove(); dlg = null; setup = null; $('#verifyBar').hidden = true; },
    openSecurity,
  };
})();
