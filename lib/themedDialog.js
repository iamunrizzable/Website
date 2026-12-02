'use client';
// Sunset-neon replacements for window.alert / confirm / prompt.
// Promise-based: `await themedConfirm('...')`, `await themedPrompt('...')`.
// Colors follow the site theme; never white or near-white.

const CSS = `
.tjb-dlg-back{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(10,4,22,0.72);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.tjb-dlg{width:100%;max-width:420px;max-height:85vh;overflow:auto;border-radius:20px;padding:22px 20px 18px;background:linear-gradient(160deg,#1a0b2e,#2a0f3d 60%,#3a1233);border:1px solid rgba(255,46,147,0.55);box-shadow:0 0 0 1px rgba(123,47,247,0.4),0 0 32px rgba(255,46,147,0.35),0 0 80px rgba(255,138,61,0.18)}
.tjb-dlg-msg{color:#ff8cc6;font-size:17px;line-height:1.45;white-space:pre-wrap;word-break:break-word;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
.tjb-dlg-pre{margin-top:12px;color:#c4b5fd;font-size:12px;text-align:left}
.tjb-dlg-in{display:block;width:100%;margin-top:14px;padding:12px 14px;font-size:16px;border-radius:12px;color:#ff8cc6;background:rgba(10,4,22,0.7);border:1px solid rgba(123,47,247,0.6);outline:none}
.tjb-dlg-in::placeholder{color:#a855f7}
.tjb-dlg-in:focus{border-color:#ff2e93;box-shadow:0 0 0 2px rgba(255,46,147,0.35),0 0 16px rgba(255,138,61,0.35)}
.tjb-dlg-row{display:flex;gap:10px;justify-content:flex-end;margin-top:18px}
.tjb-dlg-btn{padding:11px 20px;border-radius:12px;font-size:16px;font-weight:700;cursor:pointer;font-family:inherit}
.tjb-dlg-cancel{color:#14e0c4;background:transparent;border:1px solid rgba(20,224,196,0.55)}
.tjb-dlg-ok{color:#1a0b2e;background:linear-gradient(90deg,#ff2e93,#ff8a3d,#ffb347);border:none;box-shadow:0 0 16px rgba(255,46,147,0.45)}
`;

function open({ message, pre, input, password, cancel }) {
  return new Promise((resolve) => {
    if (!document.getElementById('tjb-dlg-css')) {
      const st = document.createElement('style');
      st.id = 'tjb-dlg-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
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
