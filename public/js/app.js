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
function setUserChip() {
  const user = getUser();
  document.querySelectorAll('[data-user-name]').forEach((el) => { el.textContent = user ? (user.name || user.username) : ''; });
  document.querySelectorAll('[data-user-role]').forEach((el) => { el.textContent = user ? user.role : ''; });
  document.querySelectorAll('[data-user-email]').forEach((el) => { el.textContent = user ? (user.email || '') : ''; });
  document.querySelectorAll('[data-user-ref]').forEach((el) => { el.textContent = user ? (user.ref_id || '') : ''; });
}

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
  if (!el) { alert('Login created.\nUsername: ' + username + '\nPassword: ' + password + '\n' + (note||'')); return; }
  el.style.display = 'block';
  el.innerHTML = '<strong>Login created — share these with the user:</strong><br>Username: <strong>' + esc(username) + '</strong><br>Password: <strong>' + esc(password) + '</strong><br><small class="text-muted">' + esc(note || 'They must change this password on first sign-in.') + '</small>';
}
async function resetUserPassword(username, label) {
  var pw = prompt('New temporary password for ' + (label || username) + ' (min 8 characters):', genPassword());
  if (!pw) return;
  if (pw.length < 8) { toast('Password must be at least 8 characters.', true); return; }
  try {
    await api('/auth/reset-password', { method:'POST', body: JSON.stringify({ username: username, temporaryPassword: pw }) });
    alert('Temporary password set for ' + username + ':\n' + pw + '\nThey must change it on first sign-in.');
  } catch(e){ toast(e.message, true); }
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
// Shared header/sidebar helpers. Pages that define their own versions later
// in the page override these; these fallbacks exist so header buttons and
// sidebar dropdowns work on pages that do not define them (e.g. teachers).
if (typeof window.toggleFullScreen === 'undefined') {
  window.toggleFullScreen = function () {
    if (!document.fullscreenElement) { document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }
    else if (document.exitFullscreen) { document.exitFullscreen(); }
  };
}
if (typeof window.toggleDarkMode === 'undefined') {
  window.toggleDarkMode = function () {
    document.body.classList.toggle('dark-mode');
    try { localStorage.setItem('theme', document.body.classList.contains('dark-mode') ? 'dark' : 'light'); } catch (e) {}
    var icon = document.querySelector('.dark-toggle i');
    if (icon) icon.className = document.body.classList.contains('dark-mode') ? 'fas fa-sun' : 'fas fa-moon';
  };
}
if (typeof window.toggleDropdown === 'undefined') {
  window.toggleDropdown = function (e, el) {
    if (e) e.stopPropagation();
    if (!el) return;
    el.classList.toggle('open');
    var sub = el.nextElementSibling;
    if (sub && sub.classList.contains('nxl-submenu')) {
      sub.style.maxHeight = el.classList.contains('open') ? sub.scrollHeight + 'px' : '0px';
    }
  };
}
if (typeof window.toggleSidebar === 'undefined') {
  window.toggleSidebar = function () { var s = document.getElementById('sidebar'); if (s) s.classList.toggle('show'); };
}
if (typeof window.toggleProfileDropdown === 'undefined') {
  window.toggleProfileDropdown = function (e) { if (e) e.stopPropagation(); var d = document.getElementById('profileDropdown'); if (d) d.classList.toggle('show'); };
}
if (typeof window.toggleNotifications === 'undefined') {
  window.toggleNotifications = function (e) { if (e) e.stopPropagation(); var d = document.getElementById('notificationsDropdown'); if (d) d.classList.toggle('show'); };
}
if (typeof window.openSearch === 'undefined') {
  window.openSearch = function (e) { if (e) e.stopPropagation(); var m = document.getElementById('searchModal'); if (m) { m.classList.add('show'); var i = document.getElementById('searchInput'); if (i) i.focus(); } };
}
if (typeof window.closeSearch === 'undefined') {
  window.closeSearch = function () { var m = document.getElementById('searchModal'); if (m) m.classList.remove('show'); };
}
if (typeof window.markAllAsRead === 'undefined') {
  window.markAllAsRead = function (e) {
    if (e) e.preventDefault();
    document.querySelectorAll('.notification-item.unread').forEach(function (it) { it.classList.remove('unread'); });
    var c = document.getElementById('notificationCount'); if (c) c.textContent = '0';
    var n = document.getElementById('newNotifications'); if (n) n.textContent = '0 New';
  };
}

// Sidebar "School Overview" capacity card: fill from the real dashboard
// summary (students across classes) instead of a hardcoded 75%.
document.addEventListener('DOMContentLoaded', function () {
  var bar = document.querySelector('[data-capacity-bar]');
  if (!bar || !getToken()) return;
  api('/dashboard/summary').then(function (r) {
    var d = r.data || r;
    var students = d.students || 0, classes = d.classes || 0;
    var pct = classes > 0 ? Math.min(100, Math.round(100 * students / (classes * 30))) : 0;
    bar.style.width = pct + '%';
    document.querySelectorAll('[data-capacity-label]').forEach(function (el) {
      el.textContent = students + ' students across ' + classes + ' classes';
    });
  }).catch(function () {});
});
