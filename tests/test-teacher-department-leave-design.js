// Sofia 2026-12-28: Department removed from the Teachers section (backend
// column/payload compatibility kept) + Leave Management stat cards design.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0, failed = 0;
const check = (name, cond) => { if (cond) passed++; else { failed++; console.log('FAIL:', name); } };

const teacherSurfaces = [
  'public/admin/teachers.html', 'public/coordinator/teachers.html',
  'public/admin/classes.html', 'public/coordinator/classes.html',
  'public/admin/subjects.html', 'public/coordinator/subjects.html',
  'public/admin/assign-classes.html', 'public/coordinator/assign-classes.html',
  'public/admin/attendance-task.html', 'public/coordinator/attendance-task.html',
  'public/js/tasks.js', 'public/js/leave.js', 'public/teacher/profile.html',
  'src/routes/search.js',
];
teacherSurfaces.forEach((p) => {
  check(p + ' has no Department display', !/department/i.test(read(p)));
});
['public/admin/teachers.html', 'public/coordinator/teachers.html'].forEach((p) => {
  const s = read(p);
  check(p + ' no dept filter/field, 7-col table', !s.includes('deptFilter')
    && !s.includes('teacherDepartment') && s.includes('colspan="7"')
    && !s.includes('<th>Department</th>'));
  check(p + ' specialization kept', s.includes('teacherSpecialization'));
});
// Coordinator management keeps its Department (Sofia said teachers section).
check('coordinator management department untouched',
  read('public/admin/coordinators.html').includes('coordinatorDepartment'));
// Backend compatibility: column + old payloads still accepted, edit preserves.
const teachersRoute = read('src/routes/teachers.js');
check('backend department column/payload kept',
  teachersRoute.includes("'department'") && teachersRoute.includes('cleanText(b.department)'));
check('teacher notification uses specialization',
  teachersRoute.includes("teacher.specialization || 'Teacher'"));
// Dropdown/list subtitles now specialization.
check('tasks dropdown specialization', read('public/js/tasks.js').includes('t.specialization'));
check('leave subtitle specialization', read('public/js/leave.js').includes('teacher_specialization'));

// Leave design: shared stat-card CSS + responsive 5-card grid on all pages.
const css = read('public/css/portal-design.css');
check('shared lecture-stat card CSS', css.includes('.lecture-stat {')
  && css.includes('.lecture-stat-icon') && css.includes('border-radius: 18px'));
check('leave stat grid 5/3/2 responsive', css.includes('.lecture-stat-grid.leave-stat-grid { grid-template-columns: repeat(5, 1fr); }')
  && css.includes('@media (max-width: 1200px)') && css.includes('@media (max-width: 640px)'));
check('leave detail/timeline panels', css.includes('.leave-detail-box') && css.includes('.leave-timeline'));
['public/teacher/leave.html', 'public/admin/leave-requests.html', 'public/coordinator/leave-requests.html']
  .forEach((p) => {
    const s = read(p);
    check(p + ' leave-stat-grid, no inline 5-col override',
      s.includes('lecture-stat-grid leave-stat-grid') && !s.includes('grid-template-columns:repeat(5,1fr)'));
    check(p + ' five stat cards with icons', (s.match(/<span class="lecture-stat-icon">/g) || []).length === 5
      && s.includes('statLeaveTotal') && s.includes('statLeaveRejected'));
    check(p + ' filter + table + showing info', s.includes('filter-section')
      && s.includes('leaveTableBody') && s.includes('leaveShowingInfo'));
  });
check('leave.js detail boxes + timeline panel',
  read('public/js/leave.js').includes('leave-detail-box')
  && read('public/js/leave.js').includes('leave-timeline'));

const leaveJs = read('public/js/leave.js');
check('leave list actions labeled uniform buttons',
  leaveJs.includes('leave-actions') && leaveJs.includes('leave-action-btn leave-action-view')
  && leaveJs.includes('leave-action-approve') && leaveJs.includes('>Approve</button>')
  && leaveJs.includes('leave-action-reject') && leaveJs.includes('>Reject</button>')
  && leaveJs.includes('leave-action-cancel') && !leaveJs.includes('btn btn-sm btn-success')
  && !leaveJs.includes('btn btn-sm btn-danger'));
check('leave modal footer buttons uniform classes',
  leaveJs.includes("btn.className = 'leave-action-btn '")
  && css.includes('.leave-modal-footer .leave-action-btn { height: 44px')
  && css.includes('.leave-action-btn {') && css.includes('height: 38px')
  && css.includes('.leave-action-approve') && css.includes('.leave-action-reject:hover')
  && css.includes('@media (max-width: 640px)'));
['public/admin/leave-requests.html', 'public/coordinator/leave-requests.html']
  .forEach((p) => {
    const s = read(p);
    check(p + ' leave modal footers + decision note styling',
      (s.match(/leave-modal-footer/g) || []).length >= 2
      && s.includes('leave-action-close') && s.includes('leave-decision-summary')
      && s.includes('leave-action-btn leave-action-approve" id="leaveDecisionBtn"'));
  });
check('teacher leave detail footer uniform',
  read('public/teacher/leave.html').includes('leave-modal-footer')
  && read('public/teacher/leave.html').includes('leave-action-close'));

console.log(`test-teacher-department-leave-design: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
