// Guard test: Sofia commented out the sidebar dropdown sub-items on the
// admin pages (her commits 8a29a401 / ed1c1c58 / 49ee398c) and explicitly
// said: do not remove that code, do not uncomment it. This test FAILS if
// any commented sub-item becomes visible again, or if the commented code
// is deleted. Only the "... Management" items (+ Assign Classes to
// Teacher, + settings page items) may be visible in the admin sidebar.
const fs = require('fs');
const path = require('path');

const ADMIN_PAGES = [
  'academic-year', 'admin-dashboard', 'assign-classes', 'attendance',
  'classes', 'exams', 'fees', 'payroll', 'settings', 'students',
  'subjects', 'teachers', 'coordinators', 'tasks', 'attendance-task', 'leave-requests', 'task-history',
];

// The only sidebar link labels allowed to be VISIBLE (not commented).
const ALLOWED_VISIBLE = new Set([
  'Student Management', 'Teacher Management', 'Coordinator Management',
  'Subject Management',
  'Class Management', 'Assign Classes to Teacher', 'Fee Management',
  'Attendance Management',
  // Tasks dropdown (Sofia, 2026-12-24) — intentionally visible:
  'Task Management', 'Attendance Task',
  // Leave Requests in Tasks dropdown (Sofia, 2026-12-27) — intentionally visible:
  'Leave Requests',
  // Task History in Tasks dropdown (Sofia, 2026-12-31) — intentionally visible:
  'Task History',
  // settings.html only:
  'System Settings', 'Attendance Configuration', 'School Timings',
  'Late Threshold', 'Working Hours',
]);

// Commented sub-items that must still exist inside HTML comments
// (present on every admin page; proves the code was kept, not deleted).
const REQUIRED_COMMENTED = [
  'All Students', 'Student Details', 'All Teachers', 'Teacher Details',
  'All Subjects', 'Assign Teacher', 'All Classes', 'Assign Academic Year',
  'Exam Management', 'Result Analytics', 'Fee Structure', 'Track Payments',
  'Attendance Summary', 'Student Attendance',
];

let passed = 0, failed = 0;
function check(name, ok, extra) {
  if (ok) { passed++; }
  else { failed++; console.error('FAIL:', name, extra || ''); }
}

function sidebarRegion(html) {
  const m = html.match(/<div class="admin-sidebar"[^>]*>([\s\S]*?)<div class="main-wrapper"/);
  return m ? m[1] : null;
}
function labels(fragment) {
  const out = [];
  const re = /class="nxl-link[^"]*"[^>]*>(?:<i[^>]*><\/i>)?\s*([^<>]{2,45})<\/a>/g;
  let m;
  while ((m = re.exec(fragment))) out.push(m[1].trim());
  return out;
}

for (const page of ADMIN_PAGES) {
  const file = path.join(__dirname, '..', 'public', 'admin', page + '.html');
  const html = fs.readFileSync(file, 'utf8');
  const region = sidebarRegion(html);
  check(page + ': sidebar found', !!region);
  if (!region) continue;

  const comments = [...region.matchAll(/<!--([\s\S]*?)-->/g)].map(m => m[1]);
  const commented = comments.flatMap(c =>
    [...c.matchAll(/>([^<>]{2,45})<\/a>/g)].map(m => m[1].trim()));
  const visibleHtml = region.replace(/<!--[\s\S]*?-->/g, '');
  const visible = labels(visibleHtml);

  const badVisible = visible.filter(v => !ALLOWED_VISIBLE.has(v));
  check(page + ': no uncommented sub-items visible', badVisible.length === 0,
    'visible: ' + badVisible.join(', '));

  const missing = REQUIRED_COMMENTED.filter(r => !commented.includes(r));
  check(page + ': commented code kept (not deleted)', missing.length === 0,
    'missing from comments: ' + missing.join(', '));
}

// Coordinator portal mirrors the admin sidebar (minus Coordinator
// Management) with the same commented sub-items + visible Tasks dropdown.
const COORDINATOR_PAGES = [
  'coordinator-dashboard', 'students', 'teachers', 'subjects', 'classes',
  'assign-classes', 'fees', 'attendance', 'tasks', 'attendance-task', 'leave-requests', 'task-history',
];
for (const page of COORDINATOR_PAGES) {
  const file = path.join(__dirname, '..', 'public', 'coordinator', page + '.html');
  const html = fs.readFileSync(file, 'utf8');
  const region = sidebarRegion(html);
  check('coordinator/' + page + ': sidebar found', !!region);
  if (!region) continue;
  const comments = [...region.matchAll(/<!--([\s\S]*?)-->/g)].map(m => m[1]);
  const commented = comments.flatMap(c =>
    [...c.matchAll(/>([^<>]{2,45})<\/a>/g)].map(m => m[1].trim()));
  const visibleHtml = region.replace(/<!--[\s\S]*?-->/g, '');
  const visible = labels(visibleHtml);
  const badVisible = visible.filter(v => !ALLOWED_VISIBLE.has(v) || v === 'Coordinator Management');
  check('coordinator/' + page + ': no uncommented sub-items visible', badVisible.length === 0,
    'visible: ' + badVisible.join(', '));
  // Frozen students page keeps its sidebar as Sofia left it (no Task
  // History link added there); every other page carries the full dropdown.
  check('coordinator/' + page + ': Tasks dropdown visible',
    visible.includes('Task Management') && visible.includes('Attendance Task')
    && (page === 'students' || visible.includes('Task History')));
  const missing = REQUIRED_COMMENTED.filter(r => !commented.includes(r));
  check('coordinator/' + page + ': commented code kept (not deleted)', missing.length === 0,
    'missing from comments: ' + missing.join(', '));
}

console.log(`test-sidebar-comments: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
