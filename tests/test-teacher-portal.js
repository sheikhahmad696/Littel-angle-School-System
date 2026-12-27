// Teacher portal design consistency (Sofia, 2026-12-27): every teacher page
// matches the admin/coordinator design — same sidebar header, shared CSS,
// one correct active nav item, My Tasks in the menu, breadcrumb Home goes to
// the teacher dashboard, no dummy numbers, links point at real pages.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; } else { failed++; console.error('FAIL:', name); }
}

const dir = path.join(__dirname, '..', 'public', 'teacher');
const allFiles = fs.readdirSync(dir).filter(f => f.endsWith('.html')).sort();
// Exams + Salary & Payroll + Study Material removed from teacher portal
// (Sofia, 2026-12-27): those files are redirect stubs, not real pages.
const stubs = ['exams.html', 'salary.html', 'materials.html'];
const pages = allFiles.filter(f => !stubs.includes(f));
ok(pages.length === 7, 'teacher portal has 7 pages');
for (const stub of stubs) {
  const html = fs.readFileSync(path.join(dir, stub), 'utf8');
  ok(html.includes('/teacher/teacher-dashboard.html') && html.includes('location.replace'),
    stub + ' redirects to teacher dashboard');
}

for (const page of pages) {
  const html = fs.readFileSync(path.join(dir, page), 'utf8');
  ok(html.includes('/css/portal-design.css'), page + ' loads shared portal-design.css');
  ok(html.includes('/js/app.js'), page + ' loads shared app.js');
  ok(html.includes('class="admin-sidebar teacher-sidebar" id="sidebar"'),
    page + ' sidebar carries teacher-sidebar (My Tasks/attendance logic hooks)');
  ok(html.includes('class="profile-upload"') && html.includes('Signed in'),
    page + ' sidebar header matches admin/coordinator');
  ok(!html.includes('sidebar-profile'), page + ' old sidebar-profile block gone');
  // Exactly one active sidebar item, and it is this page
  const actives = [...html.matchAll(/<a href="(\/teacher\/[^"]+)" class="sidebar-menu-item active">/g)];
  ok(actives.length === 1 && actives[0][1] === '/teacher/' + page,
    page + ' exactly one active nav item = itself');
  ok(html.includes('href="/teacher/my-tasks.html"'), page + ' My Tasks in sidebar');
  ok(!html.includes('href="/teacher/exams.html"') && !html.includes('href="/teacher/salary.html"') && !html.includes('href="/teacher/materials.html"') && !html.includes('Study Material'),
    page + ' no Exams/Salary/Study Material links (removed 2026-12-27)');
  ok(html.includes('<a href="/teacher/teacher-dashboard.html">Home</a>'),
    page + ' breadcrumb Home -> teacher dashboard');
  ok(!html.includes('<span data-user-name>Admin</span>'), page + ' no Admin name fallback');
  ok(!/function openSearch\(e\)\{ if\(e\) e\.stopPropagation\(\); \}/.test(html),
    page + ' no dead search stub overriding app.js');
  ok(!/lorem|John Doe|123 Street|example\.com/i.test(html), page + ' no dummy content');
  // Every internal teacher link exists on disk
  for (const m of html.matchAll(/href="\/teacher\/([a-z-]+\.html)"/g)) {
    ok(fs.existsSync(path.join(dir, m[1])), page + ' link exists: ' + m[1]);
  }
  // Inline scripts parse
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
    try { new vm.Script(m[1]); ok(true, page + ' inline script parses'); }
    catch (e) { ok(false, page + ' inline script parses: ' + e.message); }
  }
}

// My Tasks: five stat cards incl. Overdue (tasks.js sets statOverdue)
const myTasks = fs.readFileSync(path.join(dir, 'my-tasks.html'), 'utf8');
for (const id of ['statTotal', 'statPending', 'statInProgress', 'statCompleted', 'statOverdue']) {
  ok(myTasks.includes('id="' + id + '"'), 'my-tasks has ' + id + ' card');
}
ok((myTasks.match(/teacher-stat-card/g) || []).length >= 5, 'my-tasks uses stat-card design');

// Subjects: removed admin fields stay removed
const subjects = fs.readFileSync(path.join(dir, 'subjects.html'), 'utf8');
ok(!subjects.includes('Credit Hours') && !subjects.includes('credit_hours'),
  'teacher subjects has no Credit Hours column');

// List pages: search filter + showing count + correct colspan
for (const [page, cols] of [['classes.html', 5], ['subjects.html', 4]]) {
  const html = fs.readFileSync(path.join(dir, page), 'utf8');
  ok(html.includes('id="listSearch"') && html.includes('id="showingInfo"'),
    page + ' has search filter + showing count');
  ok(html.includes('colspan="' + cols + '"'), page + ' colspan matches columns');
}

// Dashboard: no hardcoded zero stats, honest quick actions
const dash = fs.readFileSync(path.join(dir, 'teacher-dashboard.html'), 'utf8');
ok(!/id="stat(Classes|Students|MarkedToday)">0</.test(dash), 'dashboard stats start as —, not dummy 0');
ok(!dash.includes('Enter Marks') && !dash.includes('Upload Material'),
  'dashboard quick actions do not promise unavailable features');

// Attendance assignment visibility + teacher task status preserved in app.js
const appJs = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
ok(appJs.includes('/attendance-assignments/me/today'), 'attendance visibility check preserved');

console.log(`test-teacher-portal: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
