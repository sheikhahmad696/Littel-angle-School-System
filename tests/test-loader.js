/* Full-screen loader: static checks + behaviour simulation of app.js. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
let passed = 0, failed = 0;
function check(name, ok) {
  if (ok) { passed++; } else { failed++; console.log('FAIL:', name); }
}

const app = fs.readFileSync(path.join(root, 'public/js/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'public/css/portal-design.css'), 'utf8');

// Static: overlay design + wrapper machinery
check('loader overlay id', app.includes("overlay.id = 'las-loader'"));
check('semi-transparent navy rgba background, not white', app.includes('rgba(7,13,31,.64)') && app.includes('rgba(15,23,42,.60)') && app.includes('rgba(30,41,59,.58)'));
check('css mirror semi-transparent navy', css.includes('#las-loader') && css.includes('rgba(15,23,42,.60)'));
check('backdrop blur', app.includes('backdrop-filter:blur(2px)') && css.includes('backdrop-filter:blur(2px)'));
check('text shadow readability', app.includes('text-shadow'));
check('full viewport fixed 0/0/0/0', app.includes('#las-loader{position:fixed;top:0;left:0;right:0;bottom:0') && css.includes('#las-loader{position:fixed;top:0;left:0;right:0;bottom:0'));
check('no content-area measuring (sidebar/header rect gone)', !app.includes("'.admin-sidebar, .teacher-sidebar, .student-sidebar'") && !app.includes("'.main-wrapper .header'") && !app.includes('positionLoader'));
check('no modal-bounds sizing', !app.includes("querySelectorAll('.modal.show .modal-dialog')") && !app.includes('modalRadius') && !app.includes('requestModal'));
check('no inline bounds set by JS', !app.includes('overlay.style.left') && !app.includes('overlay.style.top') && !app.includes('overlay.style.width') && !app.includes('overlay.style.borderRadius'));
check('opacity-only transition', app.includes('transition:opacity .25s ease;') && css.includes('transition:opacity .25s ease;') && !app.includes('width .25s ease') && !css.includes('width .25s ease'));
check('centered spinner/text', app.includes('align-items:center;justify-content:center'));
check('hidden state does not block clicks', app.includes('opacity:0;pointer-events:none') && app.includes('#las-loader.show{opacity:1;pointer-events:all}'));
check('above modals z-index', app.includes('z-index:99999'));
check('spinner ring red/white', app.includes('border-top-color:#e31b23') && app.includes('las-loader-spin'));
check('brand text', app.includes('The Little Angel'));
check('role status aria-live', app.includes("setAttribute('role', 'status')") && app.includes('aria-live'));
check('reduced motion', app.includes('prefers-reduced-motion'));
check('fetch wrapped once guard', app.includes('__lasWrapped') && app.includes('__lasLoaderInstalled'));
check('only /api/ requests', app.includes("u.pathname.indexOf('/api/') === 0"));
check('counter all-in-flight', app.includes('apiCount') && app.includes('manualCount'));
check('show delay 150ms', app.includes('SHOW_DELAY_MS = 150'));
check('min visible 300ms', app.includes('MIN_VISIBLE_MS = 300'));
check('hide grace 550ms debounce', app.includes('HIDE_GRACE_MS = 550') && app.includes('Math.max(HIDE_GRACE_MS'));
check('begin cancels pending hide', app.includes('cancel the pending hide'));
check('safety hide 30s', app.includes('SAFETY_HIDE_MS = 30000'));
check('manual show/hide', app.includes('window.showLoader') && app.includes('window.hideLoader'));
for (const t of ['Loading data...', 'Creating...', 'Updating...', 'Deleting...', 'Signing in...']) {
  check('text ' + t, app.includes(t));
}

// Coverage: every portal page loads app.js
const portalDirs = ['admin', 'coordinator', 'teacher', 'student'];
let pages = 0;
for (const dir of portalDirs) {
  for (const f of fs.readdirSync(path.join(root, 'public', dir))) {
    if (!f.endsWith('.html')) continue;
    // Teacher Exams/Salary are redirect stubs (removed 2026-12-27), not pages.
    if (dir === 'teacher' && (f === 'exams.html' || f === 'salary.html' || f === 'materials.html')) continue;
    pages++;
    const html = fs.readFileSync(path.join(root, 'public', dir, f), 'utf8');
    check(`${dir}/${f} includes app.js`, html.includes('js/app.js'));
  }
}
check('portal pages counted >= 40', pages >= 40);

// Behaviour: run app.js with DOM stubs, slow mock fetch
function makeEl() {
  const el = {
    children: [], style: {}, className: '', id: '', textContent: '', innerHTML: '',
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); }, toggle() {} },
    setAttribute() {}, getAttribute() { return null; },
    appendChild(c) { this.children.push(c); return c; },
    querySelector() { return this._textEl || (this._textEl = makeEl()); },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  return el;
}
async function behaviour() {
  const body = makeEl(); const head = makeEl();
  const byId = {};
  // Fake layout: sidebar 300px wide, header bar bottom at 90px.
  let sidebarRect = { width: 300, right: 300, left: 0, height: 900, top: 0, bottom: 900 };
  let headerRect = { width: 1200, right: 1500, left: 300, height: 90, top: 0, bottom: 90 };
  let hasLayout = true;
  let modalDialogs = []; // visible .modal.show .modal-dialog elements
  function makeDialog(rect, radius) {
    const content = makeEl(); content._radius = radius;
    const d = makeEl();
    d.getBoundingClientRect = () => rect;
    d.querySelector = (sel) => (sel.includes('modal-content') ? content : null);
    return d;
  }
  const sidebarEl = Object.assign(makeEl(), { getBoundingClientRect: () => sidebarRect });
  const headerEl = Object.assign(makeEl(), { getBoundingClientRect: () => headerRect });
  const documentStub = {
    body, head, cookie: '',
    createElement() { return makeEl(); },
    getElementById(id) { return byId[id] || null; },
    querySelector(sel) {
      if (!hasLayout) return null;
      if (sel.includes('sidebar')) return sidebarEl;
      if (sel.includes('.header')) return headerEl;
      return null;
    },
    querySelectorAll(sel) { return sel.includes('modal-dialog') ? modalDialogs : []; },
    addEventListener() {},
  };
  const origAppend = body.appendChild.bind(body);
  body.appendChild = (c) => { if (c.id) byId[c.id] = c; return origAppend(c); };
  const headAppend = head.appendChild.bind(head);
  head.appendChild = (c) => { if (c.id) byId[c.id] = c; return headAppend(c); };

  let fetchDelay = 400;
  const windowHandlers = {};
  const windowStub = {
    location: { href: 'https://school.test/admin/students.html', pathname: '/admin/students.html', origin: 'https://school.test', replace() {} },
    innerWidth: 1500, innerHeight: 900,
    addEventListener(type, fn) { (windowHandlers[type] = windowHandlers[type] || []).push(fn); },
    getComputedStyle(el) { return { borderRadius: (el && el._radius) || '0px' }; },
    requestAnimationFrame(fn) { return setTimeout(() => fn(Date.now()), 16); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    fetch(url) {
      return new Promise((resolve) => setTimeout(() => resolve({ ok: true, status: 200, json: async () => ({}) }), fetchDelay));
    },
  };
  windowStub.window = windowStub;
  const sandbox = {
    window: windowStub, document: documentStub, console,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { clear() {} },
    setTimeout, clearTimeout, URL, Promise, Date, Math, JSON,
    MutationObserver: class { constructor(cb) { this.cb = cb; } observe() {} disconnect() {} },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(app, sandbox);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // GET shows after delay with Loading text, hides after finish + min visible
  const p1 = windowStub.fetch('/api/students');
  await sleep(60);
  check('not shown before 150ms delay', !byId['las-loader'] || !byId['las-loader'].classList.contains('show'));
  await sleep(200);
  check('shown during GET', !!(byId['las-loader'] && byId['las-loader'].classList.contains('show')));
  check('GET text', byId['las-loader']._textEl.textContent === 'Loading data...');
  check('full page: no inline bounds (CSS 0/0/0/0 covers sidebar+header)', byId['las-loader'].style.left === undefined && byId['las-loader'].style.top === undefined && byId['las-loader'].style.width === undefined);
  // Sidebar collapse / resize / mobile drawer: loader stays full page
  sidebarRect = { width: 90, right: 90, left: 0, height: 900, top: 0, bottom: 900 };
  (windowHandlers.resize || []).forEach((fn) => fn());
  check('collapse/resize: still full page, still shown', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.left === undefined);
  sidebarRect = { width: 300, right: 0, left: -300, height: 900, top: 0, bottom: 900 };
  (windowHandlers.resize || []).forEach((fn) => fn());
  check('mobile drawer closed: still full page', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.top === undefined);
  sidebarRect = { width: 300, right: 300, left: 0, height: 900, top: 0, bottom: 900 };
  await p1;
  await sleep(700); // > 550ms hide grace
  check('hidden after GET completes', !byId['las-loader'].classList.contains('show'));

  // Two parallel: stays until BOTH finish; DELETE text on top
  fetchDelay = 300;
  const pa = windowStub.fetch('/api/students', { method: 'POST' });
  await sleep(200);
  check('POST text Creating', byId['las-loader']._textEl.textContent === 'Creating...');
  fetchDelay = 600;
  const pb = windowStub.fetch('/api/students/1', { method: 'DELETE' });
  check('DELETE text on top', byId['las-loader']._textEl.textContent === 'Deleting...');
  await pa;
  check('still shown while second in flight', byId['las-loader'].classList.contains('show'));
  await pb;
  await sleep(700); // > 550ms hide grace
  check('hidden after both finish', !byId['las-loader'].classList.contains('show'));

  // Sequential section calls with a 200ms gap: loader must NEVER hide
  // between them (single continuous show, no fade restart).
  let hideCount = 0;
  const origRemove = byId['las-loader'].classList.remove.bind(byId['las-loader'].classList);
  byId['las-loader'].classList.remove = (c) => { if (c === 'show') hideCount++; origRemove(c); };
  fetchDelay = 300;
  const ps1 = windowStub.fetch('/api/students');
  await sleep(200);
  check('sequential: shown during first GET', byId['las-loader'].classList.contains('show'));
  await ps1;                       // counter 0 -> hide grace starts
  await sleep(200);                // 200ms gap between section calls
  check('sequential: still shown in 200ms gap', byId['las-loader'].classList.contains('show'));
  check('sequential: no hide during gap', hideCount === 0);
  fetchDelay = 300;
  const ps2 = windowStub.fetch('/api/classes', { method: 'POST' });
  check('sequential: text transitions to Creating in grace', byId['las-loader']._textEl.textContent === 'Creating...');
  check('sequential: still shown, no re-fade', byId['las-loader'].classList.contains('show') && hideCount === 0);
  await ps2;
  await sleep(300);                // inside grace after final call
  check('sequential: still shown inside grace', byId['las-loader'].classList.contains('show') && hideCount === 0);
  await sleep(400);                // total quiet 700ms > grace
  check('sequential: hides once after quiet > grace', !byId['las-loader'].classList.contains('show') && hideCount === 1);

  // Rapid burst: 5 sequential calls, 100ms gaps, one continuous loader
  hideCount = 0;
  fetchDelay = 200;
  for (let i = 0; i < 5; i++) {
    await windowStub.fetch('/api/section-' + i);
    if (i < 4) {
      await sleep(100);
      check('rapid ' + i + ': shown in gap', byId['las-loader'].classList.contains('show'));
    }
  }
  check('rapid: never hid during burst', hideCount === 0);
  await sleep(700);
  check('rapid: hides once after burst', !byId['las-loader'].classList.contains('show') && hideCount === 1);
  byId['las-loader'].classList.remove = origRemove;

  // Manual/API interplay: hideLoader must not cancel an API loader,
  // and an API finishing must not hide a manual loader.
  fetchDelay = 400;
  const pm = windowStub.fetch('/api/students');
  await sleep(200);
  windowStub.hideLoader();         // no manual show active
  check('manual hide does not cancel API loader', byId['las-loader'].classList.contains('show'));
  windowStub.showLoader('Please wait...');
  await pm;                        // API done, manual still active
  await sleep(700);                // beyond grace: manual keeps it up
  check('API end does not hide manual loader', byId['las-loader'].classList.contains('show'));
  windowStub.hideLoader();
  await sleep(700);
  check('manual hide after grace hides', !byId['las-loader'].classList.contains('show'));

  // Non-API fetch not wrapped in loader
  fetchDelay = 300;
  const pc = windowStub.fetch('https://cdn.example.com/lib.js');
  await sleep(200);
  check('non-api fetch no loader', !byId['las-loader'].classList.contains('show'));
  await pc;

  // Manual API + login fallback (no sidebar/header -> full screen)
  hasLayout = false;
  windowStub.showLoader('Please wait...');
  await sleep(200);
  check('manual show', byId['las-loader'].classList.contains('show') && byId['las-loader']._textEl.textContent === 'Please wait...');
  check('login full screen same as everywhere', byId['las-loader'].style.left === undefined && byId['las-loader'].style.top === undefined);
  hasLayout = true;
  windowStub.hideLoader();
  await sleep(700); // > 550ms hide grace
  check('manual hide', !byId['las-loader'].classList.contains('show'));

  // Modal open: loader covers COMPLETE page over the modal too
  // (z-index 99999 above Bootstrap modal/backdrop), same full-page
  // bounds before/during/after; success popup shows once the hide
  // grace ends and the loader lifts.
  const dialog1 = makeDialog({ left: 270, top: 60, width: 960, height: 780, right: 1230, bottom: 840 }, '18px');
  const dialog2 = makeDialog({ left: 550, top: 300, width: 400, height: 260, right: 950, bottom: 560 }, '16px');
  fetchDelay = 900;
  const pModal = windowStub.fetch('/api/teachers'); // dropdown fetch, no modal yet
  await sleep(200);
  check('modal seq: full page before modal', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.left === undefined);
  modalDialogs = [dialog1];       // modal opens while loader active
  await sleep(60);
  check('modal open: loader still full page over modal', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.width === undefined && byId['las-loader'].style.borderRadius === undefined);
  modalDialogs = [dialog1, dialog2]; // stacked modal
  await sleep(60);
  check('stacked modal: still full page', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.left === undefined);
  modalDialogs = [];
  await sleep(60);
  check('modal close: no flicker hide, still full page', byId['las-loader'].classList.contains('show') && byId['las-loader'].style.top === undefined);
  await pModal;
  await sleep(700);
  check('modal seq hidden after finish', !byId['las-loader'].classList.contains('show'));

  // Save inside modal, then success popup opens during hide grace:
  // loader lifts after the grace, popup then fully visible/clickable.
  modalDialogs = [dialog1];
  fetchDelay = 300;
  const pSave = windowStub.fetch('/api/lecture-assignments', { method: 'POST' });
  await sleep(200);
  check('save: Creating text, full page over modal', byId['las-loader']._textEl.textContent === 'Creating...' && byId['las-loader'].style.width === undefined);
  await pSave;                    // count 0, grace starts
  check('save: grace keeps one continuous loader', byId['las-loader'].classList.contains('show'));
  modalDialogs = [dialog2];       // form closes, success popup opens
  await sleep(700);               // grace ends
  check('success popup uncovered after grace (loader hidden, no block)', !byId['las-loader'].classList.contains('show'));
  modalDialogs = [];
}

behaviour().then(() => {
  console.log(`test-loader: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
