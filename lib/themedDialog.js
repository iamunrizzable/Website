'use client';
// Sunset-neon replacements for window.alert / confirm / prompt.
// Promise-based: `await themedConfirm('...')`, `await themedPrompt('...')`.
// Colors follow the site theme; never white or near-white.

// Styles live in app/globals.css (the CSP blocks styles injected from script).

function open({ message, pre, input, password, cancel }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'tjb-dlg-back';
    const box = document.createElement('div');
    box.className = 'tjb-dlg';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const msg = document.createElement('div');
    msg.className = 'tjb-dlg-msg';
    msg.textContent = message;
    box.appendChild(msg);
    if (pre) {
      const p = document.createElement('pre');
      p.className = 'tjb-dlg-pre';
      p.textContent = pre;
      box.appendChild(p);
    }
    let field = null;
    if (input) {
      field = document.createElement('input');
      field.className = 'tjb-dlg-in';
      field.type = password ? 'password' : 'text';
      field.autocomplete = 'off';
      field.autocapitalize = 'off';
      box.appendChild(field);
    }
    const row = document.createElement('div');
    row.className = 'tjb-dlg-row';
    const done = (v) => { document.removeEventListener('keydown', onKey, true); back.remove(); resolve(v); };
    if (cancel) {
      const c = document.createElement('button');
      c.type = 'button'; c.className = 'tjb-dlg-btn tjb-dlg-cancel'; c.textContent = 'Cancel';
      c.onclick = () => done(input ? null : false);
      row.appendChild(c);
    }
    const ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'tjb-dlg-btn tjb-dlg-ok'; ok.textContent = 'OK';
    ok.onclick = () => done(input ? field.value : true);
    row.appendChild(ok);
    box.appendChild(row);
    back.appendChild(box);
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); done(input ? null : false); }
      else if (e.key === 'Enter' && e.target !== ok) { e.preventDefault(); ok.click(); }
    }
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    (field || ok).focus();
  });
}

export const themedConfirm = (message) => open({ message, cancel: true });
export const themedPrompt = (message, { password = false } = {}) => open({ message, input: true, password, cancel: true });
export const themedAlert = (message, pre) => open({ message, pre });
