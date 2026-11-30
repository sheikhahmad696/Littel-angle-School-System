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
function logout() { clearSession(); window.location.href = '/'; }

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
