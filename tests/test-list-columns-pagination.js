// Sofia 2026-12-31: Leave applied-date column removed, Subjects teacher
// column removed, Attendance Task both tables paginated (10/page).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; } else { failed++; console.error('FAIL:', label); }
}

// ---- 1) Leave: no Applied column anywhere, headers match row cells ----
const leaveJs = read('public/js/leave.js');
ok(!leaveJs.includes('fmtDay(l.created_at)'), 'leave rows render no applied-date cell');
ok(leaveJs.includes("var cols = mode === 'teacher' ? 4 : 5;"), 'leave empty-state colspan 4/5');
for (const [file, cols] of [
  ['public/admin/leave-requests.html', 5],
  ['public/coordinator/leave-requests.html', 5],
  ['public/teacher/leave.html', 4],
]) {
  const html = read(file);
  ok(!html.includes('<th>Applied</th>'), file + ' has no Applied header');
  const thead = html.match(/<thead><tr>(.*?)<\/tr><\/thead>/s);
  ok(!!thead && (thead[1].match(/<th>/g) || []).length === cols,
    file + ' header has ' + cols + ' columns matching rows');
  ok(thead && thead[1].includes('<th>Dates</th>') && thead[1].includes('<th>Actions</th>'),
    file + ' keeps Dates + Actions columns');
}

// ---- 2) Subjects: no teacher column/details/export/search reference ----
for (const file of ['public/admin/subjects.html', 'public/coordinator/subjects.html']) {
  const html = read(file);
  ok(!html.includes('<th>Teacher</th>'), file + ' no Teacher column header');
  ok(!html.includes('teacherCell'), file + ' no teacher cell renderer');
  ok(!html.includes('teacher_name'), file + ' no teacher_name in list/details/export/search');
  ok(!html.includes('teacher_specialization'), file + ' no teacher specialization in details');
  ok(html.includes('placeholder="Search by subject name, code, class..."'),
    file + ' search placeholder has no teacher');
  ok(html.includes("(s.class_name || '').toLowerCase().indexOf(q)"),
    file + ' search matches class instead');
  ok(html.includes("var rows = [['Subject', 'Code', 'Class']]"), file + ' export has no Teacher column');
  ok(!html.includes('colspan="5"') && html.includes('colspan="4"'),
    file + ' table colspan is 4');
  const thead = html.match(/<thead>\s*<tr>(.*?)<\/tr>/s);
  ok(!!thead && (thead[1].match(/<th>/g) || []).length === 4,
    file + ' header has 4 columns (Subject/Code/Class/Actions)');
  // Backend compatibility: save still sends no teacher_id, edit preserves it.
  ok(!/teacher_id\s*:/.test(html), file + ' save payload sends no teacher_id');
}

// ---- 3) Attendance Task pagination, both tables, both portals ----
for (const file of ['public/admin/attendance-task.html', 'public/coordinator/attendance-task.html']) {
  const html = read(file);
  for (const id of ['attTeachersShowing', 'attTeachersPagination',
                    'attHistoryShowing', 'attHistoryPagination']) {
    ok(html.includes('id="' + id + '"'), file + ' has #' + id);
  }
  ok(html.includes('onkeyup="renderAttTeachers(true)"'), file + ' search resets teacher page');
  ok(html.includes('onchange="loadAttendanceTaskPage(true)"'), file + ' date change resets pages');
}
const tasksJs = read('public/js/tasks.js');
ok(tasksJs.includes('var ATT_PAGE_SIZE = 10'), 'attendance page size is 10');
ok(tasksJs.includes("paginateItems(list, attTeacherPage, ATT_PAGE_SIZE)"),
  'teachers table paginates filtered list');
ok(tasksJs.includes("paginateItems(attHistory, attHistoryPage, ATT_PAGE_SIZE)"),
  'history table paginates');
ok(tasksJs.includes("'changeAttTeacherPage'") && tasksJs.includes("'changeAttHistoryPage'"),
  'both tables render shared pagination controls');
ok(tasksJs.includes('window.changeAttTeacherPage') && tasksJs.includes('window.changeAttHistoryPage'),
  'both page-change handlers exist');
ok(tasksJs.includes("api('/attendance-assignments?limit=100')"),
  'history fetch widened so pagination has rows to page through');

const appJs = read('public/js/app.js');
for (const fn of ['clampListPage', 'paginateItems', 'renderPaginationControls']) {
  ok(new RegExp('function ' + fn + '\\(').test(appJs), 'app.js shared helper ' + fn);
}
ok(appJs.includes("' of ' + totalItems + ' entries'"), 'shared showing-entries text');

// Behaviour of the shared helpers, evaluated directly.
const helpers = appJs.slice(appJs.indexOf('function clampListPage'),
  appJs.indexOf('// Shared header helpers'));
const { paginateItems, clampListPage } = new Function(
  helpers + '; return { paginateItems, clampListPage };')();
const rows = Array.from({ length: 25 }, (_, i) => i + 1);
ok(paginateItems(rows, 1, 10).items.length === 10, 'page 1 shows 10');
ok(paginateItems(rows, 3, 10).items.join() === '21,22,23,24,25', 'page 3 shows last 5');
ok(paginateItems(rows, 99, 10).page === 3, 'page clamps to last page');
ok(paginateItems([], 5, 10).page === 1 && paginateItems([], 5, 10).items.length === 0,
  'empty list stays page 1 with no rows');
ok(clampListPage(0, 25, 10) === 1, 'page clamps to first page');

console.log(`test-list-columns-pagination: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
