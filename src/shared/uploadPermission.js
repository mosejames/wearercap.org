// One-time "I have permission to share" step before any photo or video upload.
//
// Call withUploadPermission(open) from a click handler, where `open` opens the
// file picker. If this device already agreed, `open` runs at once. Otherwise a
// short notice appears, and `open` runs inside the "I agree" click, so phones
// still treat the picker as a tap the person made.
//
// Plain DOM on purpose: every vault and trip app can use it, whatever it is
// built with. Acceptance is remembered per device in localStorage.

const KEY = 'rcap-upload-permission-v1';
let memory = false;

export function hasUploadPermission() {
  if (memory) return true;
  if (import.meta.env?.MODE === 'test') return true; // unit tests exercise uploads directly
  try { return localStorage.getItem(KEY) !== null; } catch { return false; }
}

function remember() {
  memory = true;
  try { localStorage.setItem(KEY, new Date().toISOString()); } catch { /* private mode: keep for this visit */ }
}

const CSS = `
.rcap-perm{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:20px;background:rgba(16,22,38,.62)}
.rcap-perm-card{width:min(440px,100%);max-height:calc(100vh - 40px);overflow:auto;background:#faf4ea;color:#1a1613;border-radius:18px;padding:26px 24px 22px;box-shadow:0 24px 60px rgba(0,0,0,.35);font:16px/1.55 system-ui,-apple-system,sans-serif}
.rcap-perm-card h2{margin:0 0 10px;font-size:22px;line-height:1.25}
.rcap-perm-card ul{margin:0 0 14px;padding-left:20px}
.rcap-perm-card li{margin:6px 0}
.rcap-perm-card label{display:flex;gap:10px;align-items:flex-start;margin:6px 0 18px;font-weight:600}
.rcap-perm-card input{width:20px;height:20px;margin-top:2px;flex:none;accent-color:#f26a1b}
.rcap-perm-row{display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap}
.rcap-perm-row button{font:inherit;font-weight:700;border-radius:999px;padding:11px 20px;border:2px solid #1a1613;cursor:pointer}
.rcap-perm-cancel{background:transparent;color:#1a1613}
.rcap-perm-ok{background:#1a1613;color:#faf4ea}
.rcap-perm-ok:disabled{opacity:.4;cursor:not-allowed}
.rcap-perm-card a{color:#164a96}
`;

export function withUploadPermission(open) {
  if (hasUploadPermission()) { open(); return; }
  if (typeof document === 'undefined') return;
  if (document.querySelector('.rcap-perm')) return;

  if (!document.getElementById('rcap-perm-style')) {
    const style = document.createElement('style');
    style.id = 'rcap-perm-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const wrap = document.createElement('div');
  wrap.className = 'rcap-perm';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'rcap-perm-title');
  wrap.innerHTML = `
    <div class="rcap-perm-card">
      <h2 id="rcap-perm-title">Before you share</h2>
      <ul>
        <li>Share only photos and videos you took or have permission to share.</li>
        <li>They may show children. Other families and volunteers can see them, and some galleries are public.</li>
        <li>You can remove your uploads, or ask us at <a href="mailto:hello@wearercap.org">hello@wearercap.org</a>.</li>
      </ul>
      <label><input type="checkbox" class="rcap-perm-check"/><span>I have permission to share what I upload, and I agree to the <a href="/terms/" target="_blank" rel="noopener">terms</a>.</span></label>
      <div class="rcap-perm-row">
        <button type="button" class="rcap-perm-cancel">Not now</button>
        <button type="button" class="rcap-perm-ok" disabled>I agree</button>
      </div>
    </div>`;

  const check = wrap.querySelector('.rcap-perm-check');
  const ok = wrap.querySelector('.rcap-perm-ok');
  const cancel = wrap.querySelector('.rcap-perm-cancel');
  const before = document.activeElement;
  const close = () => {
    wrap.remove();
    document.removeEventListener('keydown', onKey);
    if (before && typeof before.focus === 'function') before.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };

  check.addEventListener('change', () => { ok.disabled = !check.checked; });
  cancel.addEventListener('click', close);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  ok.addEventListener('click', () => {
    if (!check.checked) return;
    remember();
    close();
    open();
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  check.focus();
}

// For a visible <input type="file">: pass as its onClick.
export function guardFileInput(e) {
  if (hasUploadPermission()) return;
  e.preventDefault();
  const el = e.currentTarget;
  withUploadPermission(() => el.click());
}
