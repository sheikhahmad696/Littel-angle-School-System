// Single login guard (Sofia, 2026-12-31): no Teacher/Coordinator/Admin
// role buttons — the account itself decides the portal after sign-in.
const fs = require('fs');
const path = require('path');
let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; } else { failed++; console.log('FAIL:', label); }
}
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const login = read('public/student/login.html');
const auth = read('src/routes/auth.js');

// 1. No role selector UI or role-selection JS anywhere on the login page.
for (const gone of ['role-selector', 'role-btn', 'selectRole', 'currentRole',
  'btnStudent', 'btnTeacher', 'btnCoordinator', 'btnAdmin',
  'Choose your user role', "params.get('role')"]) {
  ok(!login.includes(gone), 'login page has no ' + gone);
}
// Login request sends only username + password (no client-chosen role).
ok(login.includes("body: JSON.stringify({ username:"), 'login posts username');
ok(!/role:\s*currentRole/.test(login), 'login does not post a role');
// One identifier field for every account type; other controls unchanged.
ok(login.includes('Email / Username / Roll Number'), 'identifier label covers all accounts');
for (const kept of ['Remember me', 'Forgot Password?', 'Request an Account',
  'Welcome Back!', 'must_change_password', 'changePwView']) {
  ok(login.includes(kept), 'login keeps ' + kept);
}

// 2. Redirect mapping for all four roles, frontend fallback + backend.
const dashboards = {
  admin: '/admin/admin-dashboard.html',
  coordinator: '/coordinator/coordinator-dashboard.html',
  teacher: '/teacher/teacher-dashboard.html',
  student: '/student/student-dashboard.html',
};
for (const [role, url] of Object.entries(dashboards)) {
  ok(login.includes(role + ": '" + url + "'"), 'frontend maps ' + role + ' -> ' + url);
  ok(auth.includes("'" + url + "'"), 'backend redirectFor has ' + url);
}
ok(login.includes('data.redirectUrl'), 'frontend follows server redirectUrl');

// 3. Backend: role comes from the account, never the request.
ok(!auth.includes('Access denied for role'), 'no role-mismatch rejection');
ok(auth.includes('redirectUrl: redirectFor(user.role)'), 'redirect from account role');
ok(auth.includes('role: user.role'), 'login response returns account role');
ok(auth.includes("fail(res, 401, 'Invalid username or password.')"),
  'wrong credentials error unchanged');

console.log(`test-single-login: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
