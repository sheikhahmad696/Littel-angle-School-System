// Code-quality refactor guard: shared CSS/JS helpers live in ONE place.
// Per-page copies of these helpers (and the 1,220-line inline style block
// 28 pages carried) must not creep back. Student pages (students.html)
// are frozen by Sofia and exempt.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let passed = 0, failed = 0;
function ok(cond, label) {
  if (cond) { passed++; } else { failed++; console.log('FAIL:', label); }
}
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
function htmlFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? htmlFiles(path.join(dir, e.name))
      : e.name.endsWith('.html') ? [path.join(dir, e.name)] : []);
}
const pages = htmlFiles('public').filter((f) => !f.endsWith('students.html'));

// 1. Canonical helpers exist once, in app.js.
const appJs = read('public/js/app.js');
for (const name of ['setStat', 'emptyRow', 'summary', 'fillUser', 'detailItem',
  'detailSection', 'renderPagination', 'updateShowing', 'changeListPage']) {
  ok(new RegExp('function ' + name + '\\b').test(appJs), 'app.js defines ' + name);
}
for (const name of ['toggleDarkMode', 'toggleFullScreen', 'toggleProfileDropdown']) {
  ok(appJs.includes('window.' + name + ' = las'), 'app.js canonical ' + name);
}

// 2. No per-page copies of the shared helpers.
const copies = /function (fillUser|toggleDarkMode|toggleFullScreen|toggleProfileDropdown|toggleNotifications|markAllAsRead|openSearch|closeSearch|toggleSidebar|setStat|emptyRow|summary|detailItem|detailSection)\b/;
for (const f of pages) {
  ok(!copies.test(read(f)), f + ' has no per-page shared-helper copy');
}

// 3. Shared stylesheets exist and every linked /css file resolves.
for (const css of ['portal-base', 'dashboard', 'teachers', 'attendance', 'fees', 'student-card']) {
  ok(fs.existsSync(path.join(root, 'public/css', css + '.css')), css + '.css exists');
}
let baseLinks = 0;
const seenStyles = new Set();
for (const f of pages) {
  const html = read(f);
  for (const m of html.matchAll(/href="\/css\/([\w-]+)\.css"/g)) {
    ok(fs.existsSync(path.join(root, 'public/css', m[1] + '.css')), f + ' -> /css/' + m[1] + '.css exists');
    if (m[1] === 'portal-base') baseLinks++;
  }
  // No two pages may carry the same large inline style block again
  // (unique page styles, e.g. academic-year/coordinators, are fine).
  for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    if (m[1].split('\n').length < 100) continue;
    const h = require('crypto').createHash('sha256').update(m[1]).digest('hex');
    ok(!seenStyles.has(h), f + ' large inline style is not duplicated elsewhere');
    seenStyles.add(h);
  }
}
ok(baseLinks >= 25, 'portal-base.css linked by the shared pages (' + baseLinks + ')');

// 4. Lecture-system CSS canonical in portal-design.css.
const design = read('public/css/portal-design.css');
ok(design.includes('.lecture-note') && design.includes('.lecture-schedule'),
  'lecture CSS in portal-design.css');

// 5. Pagination wrappers on the six list pages delegate to shared helpers.
for (const f of ['public/admin/classes.html', 'public/coordinator/classes.html',
  'public/admin/subjects.html', 'public/coordinator/subjects.html',
  'public/admin/assign-classes.html', 'public/coordinator/assign-classes.html']) {
  const html = read(f);
  ok(/renderPagination\(filtered\w+\.length\)/.test(html)
    && /changeListPage\(page, filtered\w+\.length, display\w+\)/.test(html),
    f + ' pagination delegates to shared helpers');
}

// 6. Every inline script on every portal page parses.
let scripts = 0;
for (const f of htmlFiles('public')) {
  const html = read(f);
  for (const m of html.matchAll(/<script(?![^>]*src)[^>]*>([\s\S]*?)<\/script>/g)) {
    if (!m[1].trim()) continue;
    scripts++;
    try { new vm.Script(m[1]); } catch (e) { ok(false, f + ' inline script parses: ' + e.message); }
  }
}
ok(scripts > 40, 'inline scripts checked (' + scripts + ')');

console.log(`test-shared-helpers: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
