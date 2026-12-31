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
  ok(!!thead && (thead[1].match(/<th[ >]/g) || []).length === cols,
    file + ' header has ' + cols + ' columns matching rows');
  ok(thead && thead[1].includes('<th>Dates</th>') && thead[1].includes('>Actions</th>'),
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

// ---- 4) Leave Actions: one neat nowrap row, right-aligned, equal buttons ----
const portalCss = read('public/css/portal-design.css');
ok(portalCss.includes('.leave-actions { display: flex;') &&
   portalCss.includes('flex-wrap: nowrap; justify-content: flex-end; width: max-content; margin-left: auto;'),
  'leave actions one nowrap right-aligned row (Reject never wraps below)');
ok(portalCss.includes('.leave-actions-cell { text-align: right; vertical-align: middle; white-space: nowrap; width: 1%; }'),
  'actions cell right-aligned, column sized to buttons');
ok(portalCss.includes('.leave-action-approve, .leave-action-reject, .leave-action-cancel { min-width: 104px; }'),
  'Approve/Reject/Cancel equal width, same 38px height');
ok(leaveJs.includes('<td class="leave-actions-cell">'), 'leave rows use actions cell class');
for (const file of ['public/admin/leave-requests.html',
                    'public/coordinator/leave-requests.html',
                    'public/teacher/leave.html']) {
  ok(read(file).includes('<th class="leave-actions-head">Actions</th>'),
    file + ' Actions header right-aligned over buttons');
}

// ---- 5) Fees: no Voucher No column in list (challan keeps its number) ----
for (const file of ['public/admin/fees.html', 'public/coordinator/fees.html']) {
  const html = read(file);
  ok(!html.includes('<th>Voucher No</th>'), file + ' no Voucher No header');
  ok(!html.includes('badge bg-info'), file + ' no voucher-number badge cell');
  ok(!html.includes("'Voucher No'"), file + ' export has no Voucher No column');
  ok(html.includes('placeholder="Search by student name or ID..."'),
    file + ' search placeholder has no challan no');
  ok(!html.includes('colspan="9"') && html.includes('colspan="8"') &&
     html.includes('setTableLoading(tb, 8,'), file + ' table colspan is 8');
  const thead = html.match(/<thead>\s*<tr>(.*?)<\/tr>/s);
  ok(!!thead && (thead[1].match(/<th>/g) || []).length === 8,
    file + ' header has 8 columns');
}
ok(read('public/student/challan.html').includes('challan_no'),
  'printable challan still shows its voucher number');

// ---- 6) Leave pagination: admin + coordinator + teacher, 10/page ----
for (const file of ['public/admin/leave-requests.html',
                    'public/coordinator/leave-requests.html',
                    'public/teacher/leave.html']) {
  const html = read(file);
  ok(html.includes('id="leaveShowingInfo"') && html.includes('id="leavePagination"'),
    file + ' has showing-info + pagination footer');
  ok(html.includes('<nav aria-label="Leave request pages"><ul class="pagination" id="leavePagination"></ul></nav>'),
    file + ' pagination markup matches other lists');
  ok(html.includes('onchange="applyLeaveFilters()"') && html.includes('onkeyup="applyLeaveFilters()"'),
    file + ' status filter + search go through applyLeaveFilters (page reset)');
}
ok(leaveJs.includes('var LEAVE_PAGE_SIZE = 10'), 'leave page size is 10');
ok(leaveJs.includes('paginateItems(rows, leavePage, LEAVE_PAGE_SIZE)'),
  'leave list paginates the filtered rows');
ok(leaveJs.includes('tb.innerHTML = paged.items.map('),
  'only the current page rows render');
ok(leaveJs.includes("renderPaginationControls('leavePagination', 'leaveShowingInfo'"),
  'leave renders shared Previous/numbered/Next + Showing entries controls');
ok(leaveJs.includes('window.changeLeavePage') &&
   leaveJs.includes("page === 'prev'") && leaveJs.includes("page === 'next'"),
  'leave page-change handler covers prev/next/numbered');
ok(leaveJs.includes('window.applyLeaveFilters = function () { leavePage = 1; render(); };'),
  'filters/search reset leave list to page 1');
ok(!leaveJs.includes("' leave requests'"),
  'old Showing X of Y leave requests text replaced by entries text');
ok(leaveJs.includes('<span class="leave-actions">') &&
   leaveJs.includes('leave-action-approve') && leaveJs.includes('leave-action-reject'),
  'actions row design unchanged by pagination');

console.log(`test-list-columns-pagination: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
