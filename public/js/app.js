/* Shared client for The Little Angel School System.
   - Stores the JWT in localStorage after a real login.
   - Sends Authorization: Bearer <token> on every API call.
   - Redirects to /student/login.html on 401.
   - Shows a proper empty state when a list has no rows (no fake data). */
const API_URL = '/api';
const TOKEN_KEY = 'auth_token';
const USER_KEY = 'current_user';

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function getUser() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; } }
function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}
function clearSession() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
function requireAuth() {
  if (!getToken()) { window.location.href = '/student/login.html'; return false; }
  return true;
}
function logout() {
  try {
    clearSession();
    try { sessionStorage.clear(); } catch (e) {}
    try {
      document.cookie.split(';').forEach(function (c) {
        var n = c.split('=')[0].trim();
        if (n) document.cookie = n + '=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/';
      });
    } catch (e) {}
  } catch (e) {}
  // replace() so the browser Back button cannot restore the dashboard page.
  window.location.replace('/');
}
window.doLogout = logout;
// Back/forward-cache guard: a dashboard restored from the bfcache after logout
// must not be viewable without a session — re-check on every restore.
window.addEventListener('pageshow', function (e) {
  if (e.persisted && !getToken() && window.location.pathname !== '/student/login.html') {
    window.location.replace('/student/login.html');
  }
});
// Delegated backup binding: every [data-logout] link logs out even if its
// inline handler is ever lost or another script swallows the click.
document.addEventListener('click', function (e) {
  var t = e.target && e.target.closest ? e.target.closest('[data-logout]') : null;
  if (t) { e.preventDefault(); logout(); }
});

/* ---------- Loading system (content area / modal bounds) ----------
   Semi-transparent navy overlay (never white) shown while any /api/
   request is in flight: data fetching, create, update and delete. It
   covers ONLY the main content area — right of the sidebar, below the
   top header bar — so sidebar and header stay visible; pages without
   them (login) get a full-screen loader. When a modal is open it
   instead covers exactly that modal dialog (header/body/footer,
   matching border-radius), so it never cuts across the modal edge;
   hides only after ALL in-flight API requests finish
   AND a short quiet grace period passes with no new request, so
   pages that load section-by-section with sequential calls keep one
   continuous loader instead of flickering off/on between calls. The
   toast after a save then shows on top of the page, not under it.
   Manual use: showLoader('...') / hideLoader(). */
(function () {
  if (window.__lasLoaderInstalled) return;
  window.__lasLoaderInstalled = true;
  var SHOW_DELAY_MS = 150;      // avoid flicker on instant calls
  var MIN_VISIBLE_MS = 300;     // once shown, stay at least this long
  var HIDE_GRACE_MS = 550;      // quiet period after last request before hiding:
                                // bridges gaps between sequential section calls
                                // (typically <500ms) without feeling laggy once
                                // the final data has arrived
  var SAFETY_HIDE_MS = 30000;   // never get stuck on screen
  var apiCount = 0;             // in-flight API requests
  var manualCount = 0;          // manual showLoader() calls (separate counter,
                                // so hideLoader() can never cancel an API
                                // request's loader, or vice versa)
  function activeCount() { return apiCount + manualCount; }
  var textStack = [];           // entries: { text, manual }
  var overlay = null, textEl = null;
  var showTimer = null, hideTimer = null, safetyTimer = null, shownAt = 0;
  var rafId = null, observersReady = false;
  var requestModal = null;      // modal dialog the current work belongs to

  /* Topmost visible Bootstrap modal dialog, if any. */
  function topModalDialog() {
    if (!document.querySelectorAll) return null;
    var dialogs = document.querySelectorAll('.modal.show .modal-dialog');
    for (var i = dialogs.length - 1; i >= 0; i--) {
      var d = dialogs[i];
      if (d && d.getBoundingClientRect) {
        var r = d.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) return { el: d, rect: r };
      }
    }
    return null;
  }
  function modalRadius(dialog) {
    try {
      var content = dialog.querySelector ? dialog.querySelector('.modal-content') : null;
      var target = content || dialog;
      if (typeof window.getComputedStyle === 'function') {
        var radius = window.getComputedStyle(target).borderRadius;
        if (radius && radius !== '0px') return radius;
      }
    } catch (e) { /* fall through to default */ }
    return '18px';
  }

  /* Modal open: cover exactly the modal dialog. Otherwise cover only
     the main content area: left edge at the sidebar's right edge, top
     edge at the top header bar's bottom. Measured live from the
     actual elements (no hardcoded widths), so collapsed sidebar,
     mobile off-canvas drawer (closed = off-screen = left 0) and pages
     without sidebar/header (login = full screen) all come out right. */
  function positionLoader() {
    if (!overlay) return;
    var modal = topModalDialog();
    if (modal) {
      if (activeCount() > 0) requestModal = modal.el;
      else if (hideTimer && requestModal && modal.el !== requestModal) {
        // Work finished and a DIFFERENT modal (e.g. success popup)
        // opened during the hide grace: don't cover it, hide now.
        clearTimeout(hideTimer); hideTimer = null;
        doHide();
        return;
      }
      overlay.style.left = modal.rect.left + 'px';
      overlay.style.top = modal.rect.top + 'px';
      overlay.style.width = modal.rect.width + 'px';
      overlay.style.height = modal.rect.height + 'px';
      overlay.style.right = 'auto';
      overlay.style.bottom = 'auto';
      overlay.style.borderRadius = modalRadius(modal.el);
      return;
    }
    var left = 0, top = 0;
    var sb = document.querySelector('.admin-sidebar, .teacher-sidebar, .student-sidebar');
    if (sb && sb.getBoundingClientRect) {
      var r = sb.getBoundingClientRect();
      if (r.width > 0 && r.right > 0) left = Math.min(r.right, window.innerWidth || r.right);
    }
    var hd = document.querySelector('.main-wrapper .header') || document.querySelector('.header');
    if (hd && hd.getBoundingClientRect) {
      var h = hd.getBoundingClientRect();
      if (h.height > 0 && h.bottom > 0) top = Math.min(h.bottom, window.innerHeight || h.bottom);
    }
    overlay.style.left = left + 'px';
    overlay.style.top = top + 'px';
    overlay.style.width = 'auto';
    overlay.style.height = 'auto';
    overlay.style.right = '0';
    overlay.style.bottom = '0';
    overlay.style.borderRadius = '0px';
  }
  function isShown() { return !!(overlay && overlay.classList.contains('show')); }
  function trackPosition() {
    // Follow sidebar collapse/drawer transitions frame by frame while visible.
    if (!isShown() || typeof window.requestAnimationFrame !== 'function') { rafId = null; return; }
    positionLoader();
    rafId = window.requestAnimationFrame(trackPosition);
  }
  function setupPositionWatchers() {
    if (observersReady) return;
    observersReady = true;
    window.addEventListener('resize', function () { if (isShown()) positionLoader(); });
    window.addEventListener('scroll', function () { if (isShown()) positionLoader(); }, { passive: true, capture: true });
    if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () { if (isShown()) positionLoader(); });
      var sb = document.querySelector('.admin-sidebar, .teacher-sidebar, .student-sidebar');
      var main = document.querySelector('.main-wrapper');
      if (sb) mo.observe(sb, { attributes: true, attributeFilter: ['class'] });
      if (main) mo.observe(main, { attributes: true, attributeFilter: ['class'] });
      // Modal open/close is a class change somewhere in the body:
      // watch the subtree so the loader follows the dialog promptly
      // (the rAF loop while visible also tracks it frame by frame).
      if (document.body) mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });
    }
  }

  function ensureOverlay() {
    if (overlay) return overlay;
    if (!document.body) return null;
    if (!document.getElementById('las-loader-style')) {
      var style = document.createElement('style');
      style.id = 'las-loader-style';
      style.textContent = [
        '#las-loader{position:fixed;top:0;left:0;right:0;bottom:0;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:linear-gradient(160deg,rgba(7,13,31,.64) 0%,rgba(15,23,42,.60) 55%,rgba(30,41,59,.58) 100%);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);opacity:0;pointer-events:none;overflow:hidden;border-radius:0;transition:opacity .25s ease,left .25s ease,top .25s ease,width .25s ease,height .25s ease,border-radius .25s ease;font-family:Inter,system-ui,sans-serif;text-align:center;padding:24px;box-sizing:border-box}',
        '#las-loader.show{opacity:1;pointer-events:all}',
        '#las-loader .las-loader-brand{color:#fff;font-family:"Plus Jakarta Sans",Inter,sans-serif;font-weight:800;font-size:15px;letter-spacing:.14em;text-transform:uppercase;opacity:.95;max-width:100%;text-shadow:0 1px 8px rgba(2,6,23,.65)}',
        '#las-loader .las-loader-brand span{color:#ff4d55}',
        '#las-loader .las-loader-ring{width:58px;height:58px;border-radius:50%;border:5px solid rgba(255,255,255,.28);border-top-color:#e31b23;border-right-color:#fff;box-shadow:0 2px 14px rgba(2,6,23,.35);animation:las-loader-spin .8s linear infinite}',
        '#las-loader .las-loader-text{color:#f1f5f9;font-size:17px;font-weight:600;letter-spacing:.01em;text-shadow:0 1px 8px rgba(2,6,23,.7)}',
        '@keyframes las-loader-spin{to{transform:rotate(360deg)}}',
        '@media (prefers-reduced-motion:reduce){#las-loader .las-loader-ring{animation-duration:2.4s}#las-loader{transition:none}}'
      ].join('');
      document.head.appendChild(style);
    }
    overlay = document.createElement('div');
    overlay.id = 'las-loader';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');
    overlay.setAttribute('aria-hidden', 'true');
    overlay.innerHTML = '<div class="las-loader-brand">The Little Angel <span>School System</span></div>' +
      '<div class="las-loader-ring" aria-hidden="true"></div>' +
      '<div class="las-loader-text">Loading data...</div>';
    document.body.appendChild(overlay);
    textEl = overlay.querySelector('.las-loader-text');
    setupPositionWatchers();
    positionLoader();
    return overlay;
  }
  function currentText() { return textStack.length ? textStack[textStack.length - 1].text : 'Loading data...'; }
  function render() {
    var el = ensureOverlay();
    if (!el) { document.addEventListener('DOMContentLoaded', render, { once: true }); return; }
    if (textEl) textEl.textContent = currentText();
    positionLoader();
    el.classList.add('show');
    el.setAttribute('aria-hidden', 'false');
    if (!shownAt) shownAt = Date.now();
    if (rafId === null) trackPosition();
  }
  function doHide() {
    shownAt = 0;
    requestModal = null;
    if (safetyTimer) { clearTimeout(safetyTimer); safetyTimer = null; }
    if (rafId !== null && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
    rafId = null;
    if (overlay) { overlay.classList.remove('show'); overlay.setAttribute('aria-hidden', 'true'); }
  }
  function scheduleShow() {
    if (showTimer || shownAt) { if (shownAt) render(); return; }
    showTimer = setTimeout(function () {
      showTimer = null;
      if (activeCount() > 0) {
        render();
        if (safetyTimer) clearTimeout(safetyTimer);
        safetyTimer = setTimeout(function () {
          console.warn('[loader] Safety hide after 30s — request still running in background.');
          doHide();
        }, SAFETY_HIDE_MS);
      }
    }, SHOW_DELAY_MS);
  }
  function scheduleHide() {
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }
    if (!shownAt) return;
    // Debounced hide: wait out the grace period (and the minimum
    // visible time, whichever is longer). A new request starting
    // during the grace cancels this timer in begin(), so the loader
    // stays continuously visible — no fade-out/in, no spinner restart.
    var wait = Math.max(HIDE_GRACE_MS, MIN_VISIBLE_MS - (Date.now() - shownAt));
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { hideTimer = null; if (activeCount() === 0) doHide(); }, wait);
  }
  function begin(text, manual) {
    if (manual) manualCount++; else apiCount++;
    textStack.push({ text: text || 'Loading data...', manual: !!manual });
    // New work during the hide grace: cancel the pending hide. The
    // overlay never lost its 'show' class, so render() below only
    // updates the text — no re-fade, spinner keeps spinning.
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    scheduleShow();
    if (shownAt) render(); // update text immediately if already visible/in grace
  }
  function end(manual) {
    if (manual) manualCount = Math.max(0, manualCount - 1);
    else apiCount = Math.max(0, apiCount - 1);
    // Remove the newest entry of the same kind, so interleaved
    // manual/API use keeps the other one's text on screen.
    for (var i = textStack.length - 1; i >= 0; i--) {
      if (textStack[i].manual === !!manual) { textStack.splice(i, 1); break; }
    }
    if (activeCount() === 0) { textStack = []; scheduleHide(); }
    else if (shownAt) render();
  }
  window.showLoader = function (text) { begin(text || 'Loading data...', true); };
  window.hideLoader = function () { end(true); };

  function loaderTextFor(url, method) {
    if (/\/api\/auth\/login/.test(url)) return 'Signing in...';
    if (/\/api\/auth\/change-password/.test(url)) return 'Updating password...';
    switch ((method || 'GET').toUpperCase()) {
      case 'POST': return 'Creating...';
      case 'PUT': case 'PATCH': return 'Updating...';
      case 'DELETE': return 'Deleting...';
      default: return 'Loading data...';
    }
  }
  function isApiUrl(url) {
    try {
      var u = new URL(url, window.location.href);
      if (u.pathname === '/api/attendance-assignments/me/today') return false; // silent visibility check
      if (u.pathname === '/api/search') return false; // search modal has its own loading state
      if (u.pathname === '/api/auth/me') return false; // silent identity refresh
      if (u.pathname.indexOf('/api/notifications') === 0) return false; // silent bell poll
      return u.origin === window.location.origin && u.pathname.indexOf('/api/') === 0;
    } catch (e) { return false; }
  }
  var nativeFetch = window.fetch;
  if (typeof nativeFetch === 'function' && !nativeFetch.__lasWrapped) {
    var wrappedFetch = function (input, init) {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var method = (init && init.method) || (input && input.method) || 'GET';
      if (!isApiUrl(url)) return nativeFetch.apply(this, arguments);
      begin(loaderTextFor(url, method));
      var self = this, args = arguments;
      return nativeFetch.apply(self, args).then(
        function (res) { end(); return res; },
        function (err) { end(); throw err; }
      );
    };
    wrappedFetch.__lasWrapped = true;
    window.fetch = wrappedFetch;
  }
})();

async function api(path, options = {}) {
  const res = await fetch(API_URL + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', Authorization: getToken() ? `Bearer ${getToken()}` : '', ...(options.headers || {}) },
  });
  if (res.status === 401) { clearSession(); window.location.href = '/student/login.html'; throw new Error('Session expired. Please sign in again.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status}).`);
  return data;
}
async function apiList(path) {
  const data = await api(path);
  return Array.isArray(data) ? data : (data.data || []);
}

function toast(msg, isError = false) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'show' + (isError ? ' error' : '');
  setTimeout(() => { el.className = ''; }, 3000);
}

function emptyState(tbody, cols, message) {
  tbody.innerHTML = `<tr><td colspan="${cols}" class="empty-cell">
    <div class="empty-state"><i class="fas fa-inbox"></i><p>${message}</p>
    <small>Nothing has been added yet. Add a record above and it will appear here.</small></div></td></tr>`;
}
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtDate(d) { return d ? new Date(d).toLocaleDateString() : '—'; }
function money(n) { return 'PKR ' + Number(n || 0).toLocaleString(); }

async function loadMe() {
  const data = await api('/auth/me');
  return data.data || data.user;
}
function guardRole(roles) {
  const user = getUser();
  if (!user) { window.location.href = '/student/login.html'; return null; }
  if (roles && !roles.includes(user.role)) {
    document.body.innerHTML = '<div class="empty-state" style="margin:80px auto;max-width:480px"><h2>Access denied</h2><p>Your account does not have permission to view this page.</p><a class="btn btn-danger" href="/student/login.html">Back to sign in</a></div>';
    return null;
  }
  return user;
}
function userInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'LA';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
function roleLabel(role) {
  const r = String(role || '');
  return r ? r[0].toUpperCase() + r.slice(1) : '';
}
// One identity everywhere: full name + photo (or initials avatar) in the
// sidebar, header and profile dropdown on every portal page.
function setUserChip() {
  const user = getUser();
  const fullName = user ? (user.name || user.username || '') : '';
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = fullName; });
  document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = user ? roleLabel(user.role) : ''; });
  document.querySelectorAll('[data-user-email]').forEach((el) => { el.textContent = user ? (user.email || '') : ''; });
  document.querySelectorAll('[data-user-ref]').forEach((el) => { el.textContent = user ? (user.ref_id || '') : ''; });
  if (user) {
    const avatar = user.photo
      || 'https://ui-avatars.com/api/?name=' + encodeURIComponent(userInitials(fullName))
        + '&background=e31b23&color=fff&size=100&bold=true';
    document.querySelectorAll('#profileImage, #headerProfileImage, [data-user-avatar]')
      .forEach((img) => { if (img.tagName === 'IMG') { img.src = avatar; img.alt = fullName; } });
  }
}
// Refresh the stored identity from /api/auth/me once per page so a name or
// photo changed by the office shows everywhere (never first-name-only).
document.addEventListener('DOMContentLoaded', function () {
  if (!getToken() || window.location.pathname === '/student/login.html') return;
  setUserChip();
  loadMe().then(function (me) {
    if (!me) return;
    const merged = Object.assign({}, getUser() || {}, me);
    delete merged.must_change_password;
    localStorage.setItem(USER_KEY, JSON.stringify(merged));
    setUserChip();
  }).catch(function () {});
});

function genPassword() {
  var chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789!@#';
  var s = '';
  var cryptoObj = window.crypto || window.msCrypto;
  var arr = new Uint32Array(12);
  if (cryptoObj && cryptoObj.getRandomValues) { cryptoObj.getRandomValues(arr); for (var i=0;i<12;i++) s += chars[arr[i] % chars.length]; }
  else { for (var j=0;j<12;j++) s += chars[Math.floor(Math.random()*chars.length)]; }
  return s;
}
function showCredentials(el, username, password, note) {
  if (!el) { showCredentialsModal(username, password, note); return; }
  el.style.display = 'block';
  el.innerHTML = '<strong>Login created — share these with the user:</strong><br>Username: <strong>' + esc(username) + '</strong><br>Password: <strong>' + esc(password) + '</strong><br><small class="text-muted">' + esc(note || 'They must change this password on first sign-in.') + '</small>';
}

/* ---- Shared modals (plain DOM, no Bootstrap dependency) ----
   Replaces every native browser dialog in the project.
   showConfirmModal(title, message) -> Promise<boolean>
   showInfoModal(title, message) -> shows an info modal
   showInputModal(title, label, defaultValue) -> Promise<string|null>
   showCredentialsModal(username, password, note) -> shows login credentials */
function _lasModalShell(id) {
  var m = document.getElementById(id);
  if (m) return m;
  m = document.createElement('div');
  m.id = id;
  m.style.cssText = 'display:none;position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,.6);align-items:center;justify-content:center;padding:16px;';
  m.innerHTML = '<div style="background:#fff;color:#0f172a;border-radius:16px;max-width:480px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.35);">'
    + '<h5 id="' + id + '-title" style="font-weight:700;margin:0 0 12px;"></h5>'
    + '<div id="' + id + '-body" style="font-size:15px;color:#475569;"></div>'
    + '<div id="' + id + '-actions" style="display:flex;gap:10px;justify-content:flex-end;margin-top:20px;"></div></div>';
  document.body.appendChild(m);
  return m;
}
function _lasModalOpen(id) { var m = _lasModalShell(id); m.style.display = 'flex'; return m; }
function _lasModalClose(id) { var m = document.getElementById(id); if (m) m.style.display = 'none'; }
function _lasModalBtn(label, cls, onClick) {
  var b = document.createElement('button');
  b.type = 'button'; b.className = 'btn ' + (cls || 'btn-secondary'); b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}
function showInfoModal(title, message) {
  var m = _lasModalOpen('lasInfoModal');
  document.getElementById('lasInfoModal-title').textContent = title;
  document.getElementById('lasInfoModal-body').textContent = message;
  var a = document.getElementById('lasInfoModal-actions'); a.innerHTML = '';
  a.appendChild(_lasModalBtn('OK', 'btn-danger', function () { _lasModalClose('lasInfoModal'); }));
}
function showConfirmModal(title, message, confirmLabel) {
  return new Promise(function (resolve) {
    var m = _lasModalOpen('lasConfirmModal');
    document.getElementById('lasConfirmModal-title').textContent = title;
    document.getElementById('lasConfirmModal-body').textContent = message;
    var a = document.getElementById('lasConfirmModal-actions'); a.innerHTML = '';
    a.appendChild(_lasModalBtn('Cancel', 'btn-secondary', function () { _lasModalClose('lasConfirmModal'); resolve(false); }));
    a.appendChild(_lasModalBtn(confirmLabel || 'Delete', 'btn-danger', function () { _lasModalClose('lasConfirmModal'); resolve(true); }));
  });
}
function showInputModal(title, label, defaultValue) {
  return new Promise(function (resolve) {
    var m = _lasModalOpen('lasInputModal');
    document.getElementById('lasInputModal-title').textContent = title;
    var body = document.getElementById('lasInputModal-body'); body.innerHTML = '';
    var lab = document.createElement('label'); lab.className = 'form-label'; lab.textContent = label; body.appendChild(lab);
    var wrap = document.createElement('div'); wrap.className = 'input-group';
    var input = document.createElement('input'); input.type = 'text'; input.className = 'form-control'; input.value = defaultValue || '';
    var gen = document.createElement('button'); gen.type = 'button'; gen.className = 'btn btn-outline-secondary'; gen.textContent = 'Generate';
    gen.addEventListener('click', function () { input.value = genPassword(); });
    wrap.appendChild(input); wrap.appendChild(gen); body.appendChild(wrap);
    var a = document.getElementById('lasInputModal-actions'); a.innerHTML = '';
    a.appendChild(_lasModalBtn('Cancel', 'btn-secondary', function () { _lasModalClose('lasInputModal'); resolve(null); }));
    a.appendChild(_lasModalBtn('Save', 'btn-danger', function () { var v = input.value.trim(); _lasModalClose('lasInputModal'); resolve(v || null); }));
    setTimeout(function () { input.focus(); input.select(); }, 50);
  });
}
function showCredentialsModal(username, password, note) {
  var m = _lasModalOpen('lasCredsModal');
  document.getElementById('lasCredsModal-title').textContent = 'Login created';
  document.getElementById('lasCredsModal-body').innerHTML =
    '<p class="mb-1">Share these credentials with the user:</p>'
    + '<p class="mb-1">Username: <strong>' + esc(username) + '</strong></p>'
    + '<p class="mb-1">Password: <strong>' + esc(password) + '</strong></p>'
    + '<p class="text-muted small mb-0">' + esc(note || 'They must change this password on first sign-in.') + '</p>';
  var a = document.getElementById('lasCredsModal-actions'); a.innerHTML = '';
  a.appendChild(_lasModalBtn('Copy password', 'btn-outline-secondary', function () {
    try { navigator.clipboard.writeText(password); toast('Password copied.'); } catch (e) { toast('Copy failed — select the password manually.', true); }
  }));
  a.appendChild(_lasModalBtn('Done', 'btn-danger', function () { _lasModalClose('lasCredsModal'); }));
}
async function resetUserPassword(username, label) {
  var pw = await showInputModal('Reset password', 'New temporary password for ' + (label || username) + ' (min 8 characters):', genPassword());
  if (!pw) return;
  if (pw.length < 8) { toast('Password must be at least 8 characters.', true); return; }
  try {
    await api('/auth/reset-password', { method:'POST', body: JSON.stringify({ username: username, temporaryPassword: pw }) });
    showCredentialsModal(username, pw, 'They must change it on first sign-in.');
  } catch(e){ toast(e.message, true); }
}
/* Loading row for tables/lists while an API call is in flight. */
function setTableLoading(tbody, cols, text) {
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="' + (cols || 9) + '" class="text-center text-muted py-4"><span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>' + esc(text || 'Loading…') + '</td></tr>';
}

function downloadCSV(filename, headers, rows) {
  var escCsv = function (v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  var csv = [headers.map(escCsv).join(',')]
    .concat(rows.map(function (r) { return r.map(escCsv).join(','); })).join('\n');
  var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
/* ---- Shared list/detail helpers (were copied per page; one copy here) ---- */
// Set a stat-card number by its label text.
function setStat(label, value) {
  var els = document.querySelectorAll('span');
  for (var i = 0; i < els.length; i++) {
    if (els[i].textContent.trim() === label) {
      var p = els[i].parentElement;
      var h = p ? p.querySelector('h3') : null;
      if (h) { h.textContent = value; return true; }
    }
  }
  return false;
}
function emptyRow(tb, cols, msg) {
  if (tb) tb.innerHTML = '<tr><td colspan="' + cols + '" class="text-center text-muted py-4">' + msg + '</td></tr>';
}
// Dashboard summary payload, or null when the call fails.
async function summary() {
  try { var r = await api('/dashboard/summary'); return r.data || r; } catch (e) { return null; }
}
// Identity chip refresh used by every portal page header/sidebar.
function fillUser() {
  try { setUserChip(); } catch (e) {}
  var u = getUser();
  if (u) {
    document.querySelectorAll('[data-user-email]').forEach(function (el) { el.textContent = u.email || ''; });
    document.querySelectorAll('[data-user-ref]').forEach(function (el) { el.textContent = u.ref_id || ''; });
  }
  return u;
}
// Details-modal building blocks (section panel + label/value item).
function detailItem(label, value, wide) {
  var empty = value === null || value === undefined || value === '';
  return '<div class="detail-item' + (wide ? ' detail-item-wide' : '') + '">'
    + '<span class="detail-label">' + esc(label) + '</span>'
    + '<span class="detail-value' + (empty ? ' detail-empty' : '') + '">' + (empty ? '—' : esc(value)) + '</span></div>';
}
function detailSection(letter, icon, title, subtitle, inner) {
  return '<div class="form-section"><div class="form-section-header">'
    + '<span class="form-section-badge">' + letter + '</span>'
    + '<span class="form-section-icon"><i class="fas ' + icon + '"></i></span>'
    + '<span class="form-section-heading"><span class="form-section-title">' + esc(title) + '</span>'
    + '<span class="form-section-subtitle">' + esc(subtitle) + '</span></span></div>'
    + '<div class="form-section-body"><div class="detail-grid">' + inner + '</div></div></div>';
}
/* List pagination shared by the Classes/Subjects/Assign-Classes pages.
   Those pages keep their own filtered array + display function and their
   currentPage/itemsPerPage globals; these helpers do the identical math
   and markup. Page wrappers stay one line each. */
function renderPagination(totalItems) {
  var totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
  var html = '<li class="page-item' + (currentPage <= 1 ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="changePage(\'prev\');return false;">Previous</a></li>';
  for (var i = 1; i <= totalPages; i++) {
    html += '<li class="page-item' + (i === currentPage ? ' active' : '') + '"><a class="page-link" href="#" onclick="changePage(' + i + ');return false;">' + i + '</a></li>';
  }
  html += '<li class="page-item' + (currentPage >= totalPages ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="changePage(\'next\');return false;">Next</a></li>';
  document.getElementById('pagination').innerHTML = html;
}
function updateShowing(totalItems) {
  var el = document.getElementById('showingInfo');
  if (!el) return;
  if (!totalItems) { el.textContent = 'Showing 0 entries'; return; }
  var start = (currentPage - 1) * itemsPerPage + 1;
  var end = Math.min(currentPage * itemsPerPage, totalItems);
  el.textContent = 'Showing ' + start + ' to ' + end + ' of ' + totalItems + ' entries';
}
function changeListPage(page, totalItems, render) {
  var totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));
  if (page === 'prev') currentPage = Math.max(1, currentPage - 1);
  else if (page === 'next') currentPage = Math.min(totalPages, currentPage + 1);
  else currentPage = page;
  render();
}
// Shared header helpers — THE single canonical implementations (per-page
// copies removed; assigned on DOMContentLoaded below so they always win,
// like toggleSidebar/search/notifications).
var lasToggleFullScreen = function () {
  if (!document.fullscreenElement) {
    if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  } else if (document.exitFullscreen) document.exitFullscreen();
};
var lasToggleDarkMode = function () {
  document.body.classList.toggle('dark-mode');
  var dark = document.body.classList.contains('dark-mode');
  var studentBtn = document.getElementById('themeToggleBtn');
  try { localStorage.setItem(studentBtn ? 'studentTheme' : 'theme', dark ? 'dark' : 'light'); } catch (e) {}
  var icon = studentBtn ? studentBtn.querySelector('i') : document.querySelector('.dark-toggle i');
  if (icon) icon.className = dark ? 'fas fa-sun' : 'fas fa-moon';
};
var lasToggleProfileDropdown = function (e) {
  if (e && e.stopPropagation) e.stopPropagation();
  var d = document.getElementById('profileDropdown');
  if (d) d.classList.toggle('show');
  var n = document.getElementById('notificationsDropdown');
  if (n) n.classList.remove('show');
};
window.toggleFullScreen = lasToggleFullScreen;
window.toggleDarkMode = lasToggleDarkMode;
window.toggleProfileDropdown = lasToggleProfileDropdown;
document.addEventListener('DOMContentLoaded', function () {
  window.toggleFullScreen = lasToggleFullScreen;
  window.toggleDarkMode = lasToggleDarkMode;
  window.toggleProfileDropdown = lasToggleProfileDropdown;
});
// Sidebar accordion — THE single canonical implementation. Per-page copies
// were removed: several of them only toggled the clicked section, and the
// accordion ones "closed" others with submenu.style.maxHeight = null, which
// the browser ignores as an invalid value, so the old section stayed open.
// Closing now uses maxHeight = '' (empty string removes the inline style)
// and the .open class, which the CSS sibling rule
// (.nxl-hasmenu.open + .nxl-submenu) also honours. Handles both call
// shapes: toggleDropdown(event, el) from onclick, and toggleDropdown(el).
window.toggleDropdown = function (a, b) {
  var el = null;
  if (a && a.nodeType === 1) el = a;
  else if (b && b.nodeType === 1) el = b;
  else if (a && a.currentTarget) el = a.currentTarget;
  if (!el) return;
  if (a && a.stopPropagation) a.stopPropagation();
  var wasOpen = el.classList.contains('open');
  document.querySelectorAll('.nxl-hasmenu').forEach(function (item) {
    item.classList.remove('open');
    var sub = item.nextElementSibling;
    if (sub && sub.classList.contains('nxl-submenu')) sub.style.maxHeight = '';
  });
  if (!wasOpen) {
    el.classList.add('open');
    var sub = el.nextElementSibling;
    if (sub && sub.classList.contains('nxl-submenu')) sub.style.maxHeight = sub.scrollHeight + 'px';
  }
};
/* ---- Mobile sidebar drawer — THE single canonical implementation ----
   Root cause of "sidebar does not open on mobile": admin-dashboard.html
   and students.html each defined toggleSidebar() TWICE; the second
   definition (desktop .collapsed toggle) silently overrode the first
   (mobile .show toggle), so the hamburger never added .show and the
   off-canvas sidebar stayed hidden. Other pages had their own copies.
   This version is (re)assigned on DOMContentLoaded — after every inline
   page script has been parsed — so it always wins over per-page copies,
   and onclick="toggleSidebar()" resolves it at click time.
   Mobile (<=992px): toggles .show drawer + dim overlay + body scroll lock.
   Desktop (>992px): toggles .collapsed exactly as before (pages without
   collapsed CSS simply see no visual change, as with the old .show). */
function lasSidebarEl() { return document.getElementById('sidebar'); }
function lasIsMobileNav() { return window.innerWidth <= 992; }
function lasOverlayEl(create) {
  var o = document.querySelector('.las-overlay');
  if (!o && create) {
    o = document.createElement('div');
    o.className = 'las-overlay';
    o.setAttribute('aria-hidden', 'true');
    document.body.appendChild(o);
  }
  return o;
}
function lasSyncNav() {
  var s = lasSidebarEl();
  var open = !!(s && s.classList.contains('show') && lasIsMobileNav());
  var o = lasOverlayEl(false);
  if (o) o.classList.toggle('show', open);
  document.body.classList.toggle('las-nav-open', open);
  document.querySelectorAll('.hamburger-menu').forEach(function (h) {
    h.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}
function lasCloseNav() {
  var s = lasSidebarEl();
  if (s) s.classList.remove('show');
  lasSyncNav();
}
var lasToggleSidebar = function () {
  var s = lasSidebarEl();
  if (!s) return;
  if (lasIsMobileNav()) {
    s.classList.remove('collapsed');
    var main = document.getElementById('mainWrapper');
    if (main) main.classList.remove('collapsed');
    s.classList.toggle('show');
    lasSyncNav();
  } else {
    s.classList.remove('show');
    s.classList.toggle('collapsed');
    var m = document.getElementById('mainWrapper');
    if (m) m.classList.toggle('collapsed');
    lasSyncNav();
  }
};
window.toggleSidebar = lasToggleSidebar;
window.closeSidebar = lasCloseNav;
document.addEventListener('DOMContentLoaded', function () {
  // Re-assign after inline page scripts: beats duplicate per-page copies.
  window.toggleSidebar = lasToggleSidebar;
  var s = lasSidebarEl();
  if (!s) return;
  var overlay = lasOverlayEl(true);
  overlay.addEventListener('click', lasCloseNav);
  // Close (X) button inside the drawer, mobile only (CSS hides it >992px).
  if (!s.querySelector('.las-nav-close')) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'las-nav-close';
    btn.setAttribute('aria-label', 'Close menu');
    btn.innerHTML = '<i class="fas fa-times" aria-hidden="true"></i>';
    btn.addEventListener('click', lasCloseNav);
    s.appendChild(btn);
  }
  document.querySelectorAll('.hamburger-menu').forEach(function (h) {
    h.setAttribute('role', 'button');
    h.setAttribute('aria-label', 'Open menu');
    h.setAttribute('aria-expanded', 'false');
  });
  s.querySelectorAll('a[href]').forEach(function (a) {
    a.addEventListener('click', function () { if (lasIsMobileNav()) lasCloseNav(); });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') lasCloseNav(); });
  window.addEventListener('resize', function () { if (!lasIsMobileNav()) lasCloseNav(); else lasSyncNav(); });
  lasSyncNav();
});
/* ---- Global search — THE single canonical implementation ----
   Queries GET /api/search (role-scoped server-side) with a debounce and
   renders clickable results. Reassigned on DOMContentLoaded so per-page
   openSearch() stubs that only opened the modal can never win. */
(function () {
  var timer = null;
  var seq = 0;
  function resultsEl() { return document.getElementById('searchResults'); }
  function showMessage(icon, text) {
    var el = resultsEl();
    if (el) el.innerHTML = '<div class="no-results"><i class="fas ' + icon + '"></i><p>' + esc(text) + '</p></div>';
  }
  function render(results, q) {
    var el = resultsEl();
    if (!el) return;
    if (!results.length) {
      showMessage('fa-search', 'No results for "' + q + '".');
      return;
    }
    var labels = { student: 'Student', teacher: 'Teacher', class: 'Class', subject: 'Subject', task: 'Task', leave: 'Leave' };
    el.innerHTML = results.map(function (r) {
      return '<a class="search-result-item" href="' + esc(r.url) + '">'
        + '<span class="search-result-icon"><i class="fas ' + esc(r.icon || 'fa-search') + '"></i></span>'
        + '<span class="search-result-main"><span class="search-result-title">' + esc(r.title) + '</span>'
        + (r.subtitle ? '<span class="search-result-sub">' + esc(r.subtitle) + '</span>' : '')
        + '</span><span class="search-result-type">' + esc(labels[r.type] || r.type || '') + '</span></a>';
    }).join('');
  }
  function runSearch(q) {
    var mySeq = ++seq;
    if (q.length < 2) { showMessage('fa-search', 'Type to start searching...'); return; }
    var el = resultsEl();
    if (el) el.innerHTML = '<div class="no-results"><span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span><p>Searching...</p></div>';
    api('/search?q=' + encodeURIComponent(q)).then(function (r) {
      if (mySeq !== seq) return; // a newer keystroke already superseded this
      render((r.data && r.data.results) || [], q);
    }).catch(function () {
      if (mySeq !== seq) return;
      showMessage('fa-triangle-exclamation', 'Search could not be completed. Please try again.');
    });
  }
  function bindSearch() {
    var input = document.getElementById('searchInput');
    if (!input || input.__lasSearchBound) return;
    input.__lasSearchBound = true;
    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(timer);
      timer = setTimeout(function () { runSearch(q); }, 300);
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        var first = document.querySelector('#searchResults .search-result-item');
        if (first) window.location.href = first.getAttribute('href');
      }
    });
    var modal = document.getElementById('searchModal');
    if (modal && !modal.__lasSearchBound) {
      modal.__lasSearchBound = true;
      modal.addEventListener('click', function (e) { if (e.target === modal) window.closeSearch(); });
    }
  }
  var lasOpenSearch = function (e) {
    if (e) e.stopPropagation();
    bindSearch();
    var m = document.getElementById('searchModal');
    if (m) {
      m.classList.add('show');
      var i = document.getElementById('searchInput');
      if (i) { i.focus(); if (i.value.trim().length >= 2) runSearch(i.value.trim()); }
    }
  };
  var lasCloseSearch = function () {
    var m = document.getElementById('searchModal');
    if (m) m.classList.remove('show');
  };
  window.openSearch = lasOpenSearch;
  window.closeSearch = lasCloseSearch;
  document.addEventListener('DOMContentLoaded', function () {
    // Beat per-page openSearch/closeSearch stubs parsed after app.js.
    window.openSearch = lasOpenSearch;
    window.closeSearch = lasCloseSearch;
    bindSearch();
  });
})();


/* ---- Header-bell notifications — THE single canonical implementation ----
   Real per-user notifications from GET /api/notifications (tasks, leave,
   attendance task, events, fees, admissions). Reassigned on
   DOMContentLoaded so per-page toggleNotifications/markAllAsRead stubs
   that only flipped the badge can never win. Polls quietly every 60s;
   the loader ignores /api/notifications. */
(function () {
  var items = [];
  var unread = 0;
  var loaded = false;
  function bellEl() {
    var icon = document.querySelector('.header-icon .fa-bell, .header-icon .fa-solid.fa-bell');
    return icon ? icon.closest('.header-icon') : null;
  }
  function ensureDropdown() {
    var bell = bellEl();
    if (!bell) return null;
    bell.style.position = bell.style.position || 'relative';
    if (!bell.getAttribute('onclick')) bell.setAttribute('onclick', 'toggleNotifications(event)');
    var badge = bell.querySelector('.notification-badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'notification-badge';
      bell.appendChild(badge);
    }
    badge.id = 'notificationCount';
    var d = document.getElementById('notificationsDropdown');
    if (!d) {
      d = document.createElement('div');
      d.className = 'notifications-dropdown';
      d.id = 'notificationsDropdown';
      d.innerHTML = '<div class="notifications-header"><h6>Notifications</h6>'
        + '<span id="newNotifications">0 New</span></div>'
        + '<div class="notifications-list" id="notificationsList"></div>'
        + '<div class="notifications-footer"><a href="#" onclick="markAllAsRead(event)">Mark all as read '
        + '<i class="fas fa-arrow-right ms-2"></i></a></div>';
      bell.appendChild(d);
    }
    var list = d.querySelector('.notifications-list');
    if (list && !list.id) list.id = 'notificationsList';
    var head = d.querySelector('.notifications-header span');
    if (head && !head.id) head.id = 'newNotifications';
    return d;
  }
  function relTime(iso) {
    var t = Date.parse(iso);
    if (!t) return '';
    var mins = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (mins < 1) return 'Just now';
    if (mins < 60) return mins + ' min ago';
    var hrs = Math.round(mins / 60);
    if (hrs < 24) return hrs + (hrs === 1 ? ' hour ago' : ' hours ago');
    var days = Math.round(hrs / 24);
    if (days < 7) return days + (days === 1 ? ' day ago' : ' days ago');
    return new Date(t).toLocaleDateString();
  }
  function render() {
    ensureDropdown();
    var badge = document.getElementById('notificationCount');
    if (badge) {
      badge.textContent = unread > 99 ? '99+' : String(unread);
      badge.style.display = unread ? '' : 'none';
    }
    var head = document.getElementById('newNotifications');
    if (head) head.textContent = unread + ' New';
    var list = document.getElementById('notificationsList');
    if (!list) return;
    if (!loaded) {
      list.innerHTML = '<div class="notification-item"><div class="notification-content">'
        + '<h6>Loading notifications…</h6></div></div>';
      return;
    }
    if (!items.length) {
      list.innerHTML = '<div class="notification-item"><div class="notification-content">'
        + '<h6>No new notifications</h6><p>Nothing new yet.</p></div></div>';
      return;
    }
    list.innerHTML = items.map(function (n) {
      return '<a href="' + esc(n.url || '#') + '" class="notification-item' + (n.is_read ? '' : ' unread')
        + '" data-notification-id="' + n.notification_id + '">'
        + '<span class="notification-icon"><i class="fas ' + esc(n.icon || 'fa-bell') + '"></i></span>'
        + '<span class="notification-content"><h6>' + esc(n.title) + '</h6>'
        + (n.message ? '<p>' + esc(n.message) + '</p>' : '')
        + '<span class="notification-time"><i class="far fa-clock"></i> ' + esc(relTime(n.created_at)) + '</span>'
        + '</span></a>';
    }).join('');
    list.querySelectorAll('[data-notification-id]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        var id = a.getAttribute('data-notification-id');
        var href = a.getAttribute('href');
        api('/notifications/' + id + '/read', { method: 'PATCH' }).catch(function () {}).then(function () {
          if (href && href !== '#') window.location.href = href;
          else refresh();
        });
      });
    });
  }
  function refresh() {
    if (!getToken() || !bellEl()) return Promise.resolve();
    return api('/notifications?limit=30').then(function (r) {
      var d = r.data || {};
      items = d.notifications || [];
      unread = d.unread_count || 0;
      loaded = true;
      render();
    }).catch(function () { loaded = true; render(); });
  }
  var lasToggleNotifications = function (e) {
    if (e) e.stopPropagation();
    var d = ensureDropdown();
    if (!d) return;
    var opening = !d.classList.contains('show');
    d.classList.toggle('show');
    if (opening) refresh();
  };
  var lasMarkAllAsRead = function (e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if (!getToken()) return;
    api('/notifications/read-all', { method: 'POST' }).then(function () {
      items.forEach(function (n) { n.is_read = true; });
      unread = 0;
      render();
    }).catch(function () {});
  };
  window.toggleNotifications = lasToggleNotifications;
  window.markAllAsRead = lasMarkAllAsRead;
  window.refreshNotifications = refresh;
  document.addEventListener('DOMContentLoaded', function () {
    window.toggleNotifications = lasToggleNotifications;
    window.markAllAsRead = lasMarkAllAsRead;
    if (!getToken() || !bellEl()) return;
    ensureDropdown();
    render();
    refresh();
    setInterval(refresh, 60000);
    document.addEventListener('click', function (e) {
      var d = document.getElementById('notificationsDropdown');
      var bell = bellEl();
      if (d && bell && !bell.contains(e.target)) d.classList.remove('show');
    });
  });
})();

// Sidebar: on page load, open ONLY the dropdown section that owns the
// current page (e.g. Teachers stays open on the Teachers page), and keep it
// open until the user clicks another section. The old logic took the LAST
// submenu link matching the page URL, so cross-links in later sections won:
// "Assign Teacher" (in Subjects) opened Subjects on the Teachers page, and
// "Assign Subjects" (in Classes) opened Classes on the Subjects page. Now
// the section that owns the page wins, then its "… Management" link, then
// "All …", then the first match. Hardcoded copy-pasted `active` classes in
// page markup (e.g. "Class Management" active on 7 pages) are cleared so
// exactly one link is highlighted.
document.addEventListener('DOMContentLoaded', function () {
  try {
    var path = window.location.pathname.replace(/\/$/, '') || '/';
    var links = document.querySelectorAll('.nxl-submenu a.nxl-link');
    if (!links.length) return;
    var sectionByPage = {
      'students.html': 'Students', 'teachers.html': 'Teachers', 'coordinators.html': 'Coordinators',
      'coordinator-dashboard.html': 'Dashboard',
      'subjects.html': 'Subjects', 'classes.html': 'Classes',
      'assign-classes.html': 'Classes',
      'exams.html': 'Exams', 'fees.html': 'Fee',
      'attendance.html': 'Attendance', 'payroll.html': 'Teachers',
      'tasks.html': 'Tasks', 'attendance-task.html': 'Tasks', 'leave-requests.html': 'Tasks',
      'academic-year.html': 'Classes'
    };
    var wanted = sectionByPage[path.split('/').pop()] || null;
    var current = null;
    var bestScore = -1;
    links.forEach(function (a) {
      var href = (a.getAttribute('href') || '').split('?')[0].split('#')[0];
      if (!href || href !== path) return;
      var ul = a.closest('.nxl-submenu');
      var head = ul && ul.previousElementSibling;
      var labelEl = head && head.querySelector ? head.querySelector('span') : null;
      var label = labelEl ? labelEl.textContent.trim() : '';
      var text = (a.textContent || '').trim();
      var score = 0;
      if (wanted && label === wanted) score += 100;
      if (/Management$/.test(text)) score += 40;
      else if (/^All /.test(text)) score += 20;
      if (score > bestScore) { bestScore = score; current = a; }
    });
    document.querySelectorAll('.nxl-hasmenu.open').forEach(function (el) { el.classList.remove('open'); });
    document.querySelectorAll('.nxl-submenu').forEach(function (ul) { ul.style.maxHeight = ''; });
    links.forEach(function (a) { a.classList.remove('active'); });
    if (!current) return;
    var ul = current.closest('.nxl-submenu');
    if (!ul) return;
    var head = ul.previousElementSibling;
    if (head && head.classList && head.classList.contains('nxl-hasmenu')) {
      head.classList.add('open');
      ul.style.maxHeight = ul.scrollHeight + 'px';
    }
    current.classList.add('active');
  } catch (e) {}
});

// Sidebar "School Overview" card: fill the Students / Teachers / Classes
// counters AND the capacity bar from the real dashboard summary (the same
// source as the dashboard cards), instead of hardcoded 0s / 75%. The static
// markup starts at '—'; on any failure the counters stay '—' rather than
// showing a wrong 0.
document.addEventListener('DOMContentLoaded', function () {
  var bar = document.querySelector('[data-capacity-bar]');
  var counters = document.querySelectorAll('[data-sidebar-count]');
  function setCounter(key, val) {
    document.querySelectorAll('[data-sidebar-count="' + key + '"]').forEach(function (el) {
      el.textContent = val;
    });
  }
  function setAllCounters(val) {
    ['students', 'teachers', 'classes'].forEach(function (k) { setCounter(k, val); });
  }
  if ((!bar && !counters.length) || !getToken()) return;
  api('/dashboard/summary').then(function (r) {
    var d = r.data || r;
    var students = typeof d.students === 'number' ? d.students : '—';
    var teachers = typeof d.teachers === 'number' ? d.teachers : '—';
    var classes = typeof d.classes === 'number' ? d.classes : '—';
    setCounter('students', students);
    setCounter('teachers', teachers);
    setCounter('classes', classes);
    if (bar) {
      var sNum = typeof students === 'number' ? students : 0;
      var cNum = typeof classes === 'number' ? classes : 0;
      var pct = cNum > 0 ? Math.min(100, Math.round(100 * sNum / (cNum * 30))) : 0;
      bar.style.width = pct + '%';
      document.querySelectorAll('[data-capacity-label]').forEach(function (el) {
        el.textContent = sNum + ' students across ' + cNum + ' classes';
      });
    }
  }).catch(function () { setAllCounters('—'); });
});


/* ---- Teacher portal: My Tasks + daily Attendance Task visibility ----
   Sofia (2026-12-24): coordinator assigns ONE teacher per day to mark
   attendance. Only that teacher sees the Attendance option in the teacher
   portal; for everyone else it stays hidden (fail-closed: hidden until
   the check confirms assignment, and hidden on any error). The backend
   enforces the same rule on marking/scanning. My Tasks is added to the
   teacher sidebar here so every teacher page gets it. */
(function () {
  var user = getUser();
  if (!user || user.role !== 'teacher' || !getToken()) return;
  // Hide attendance links immediately (no flash) until assignment confirmed.
  var style = document.createElement('style');
  style.id = 'las-attendance-visibility';
  style.textContent = 'a[href="/teacher/attendance.html"]{display:none!important}';
  (document.head || document.documentElement).appendChild(style);

  document.addEventListener('DOMContentLoaded', function () {
    // My Tasks sidebar item, right after Attendance.
    try {
      var menu = document.querySelector('.teacher-sidebar .sidebar-menu');
      if (menu && !menu.querySelector('a[href="/teacher/my-tasks.html"]')) {
        var item = document.createElement('a');
        item.href = '/teacher/my-tasks.html';
        item.className = 'sidebar-menu-item' +
          (window.location.pathname === '/teacher/my-tasks.html' ? ' active' : '');
        item.innerHTML = '<i class="fas fa-list-check"></i><span>My Tasks</span>';
        var att = menu.querySelector('a[href="/teacher/attendance.html"]');
        if (att && att.nextSibling) menu.insertBefore(item, att.nextSibling);
        else if (att) menu.appendChild(item);
        else menu.appendChild(item);
        // Other pages hardcode a wrong `active` item; keep only ours here.
        if (window.location.pathname === '/teacher/my-tasks.html') {
          menu.querySelectorAll('.sidebar-menu-item.active').forEach(function (el) {
            if (el !== item) el.classList.remove('active');
          });
        }
      }
    } catch (e) {}

    api('/attendance-assignments/me/today').then(function (r) {
      var d = (r && r.data) || {};
      window.__lasAttendanceAssignedToday = !!d.assigned;
      if (d.assigned) {
        var st = document.getElementById('las-attendance-visibility');
        if (st) st.remove();
        return;
      }
      if (window.location.pathname === '/teacher/attendance.html') {
        var main = document.getElementById('mainWrapper');
        if (main) {
          main.innerHTML = '<div style="padding:60px 30px;text-align:center">'
            + '<i class="fas fa-user-check" style="font-size:44px;color:#e31b23"></i>'
            + '<h4 class="mt-3 fw-bold">Attendance is not assigned to you today</h4>'
            + '<p class="text-muted">Only the teacher assigned by the coordinator can mark attendance today. '
            + 'Taking you back to your dashboard…</p></div>';
        }
        setTimeout(function () { window.location.replace('/teacher/teacher-dashboard.html'); }, 2200);
      }
    }).catch(function () {
      // Fail closed: attendance stays hidden; marking is blocked server-side.
      window.__lasAttendanceAssignedToday = false;
      if (window.location.pathname === '/teacher/attendance.html') {
        setTimeout(function () { window.location.replace('/teacher/teacher-dashboard.html'); }, 800);
      }
    });
  });
})();
