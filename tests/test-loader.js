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
check('fixed, JS sets left/top (no loader inset 0)', app.includes('#las-loader{position:fixed;top:0;left:0;right:0;bottom:0') && css.includes('#las-loader{position:fixed;top:0;left:0;right:0;bottom:0') && !app.includes('#las-loader{position:fixed;inset:0'));
check('measures sidebar rect', app.includes("'.admin-sidebar, .teacher-sidebar, .student-sidebar'") && app.includes('getBoundingClientRect'));
check('measures header rect', app.includes("'.main-wrapper .header'"));
check('position sets left/top px', app.includes("overlay.style.left = left + 'px'") && app.includes("overlay.style.top = top + 'px'"));
check('resize recompute', app.includes("addEventListener('resize'"));
check('scroll recompute', app.includes("addEventListener('scroll'"));
check('MutationObserver class watch', app.includes('MutationObserver') && app.includes("attributeFilter: ['class']"));
check('rAF tracks transitions while visible', app.includes('requestAnimationFrame(trackPosition)'));
check('modal dialog selector topmost', app.includes("querySelectorAll('.modal.show .modal-dialog')"));
check('modal bounds width/height set', app.includes("overlay.style.width = modal.rect.width + 'px'") && app.includes("overlay.style.height = modal.rect.height + 'px'"));
check('modal radius from computed style', app.includes('getComputedStyle') && app.includes("querySelector('.modal-content')") && app.includes('overlay.style.borderRadius = modalRadius(modal.el)'));
check('no-modal resets width/height/radius', app.includes("overlay.style.width = 'auto'") && app.includes("overlay.style.borderRadius = '0px'"));
check('bounds transition smooth', app.includes('left .25s ease,top .25s ease,width .25s ease,height .25s ease,border-radius .25s ease') && css.includes('width .25s ease'));
check('different modal in grace hides promptly', app.includes('modal.el !== requestModal'));
check('modal class subtree observer', app.includes('subtree: true'));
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
  check('loader left = sidebar right (300px)', byId['las-loader'].style.left === '300px');
  check('loader top = header bottom (90px)', byId['las-loader'].style.top === '90px');
  check('loader right/bottom pinned', byId['las-loader'].style.right === '0' && byId['las-loader'].style.bottom === '0');
  // Sidebar collapses to 90px + resize: loader follows
  sidebarRect = { width: 90, right: 90, left: 0, height: 900, top: 0, bottom: 900 };
  (windowHandlers.resize || []).forEach((fn) => fn());
  check('resize/collapse recompute left 90px', byId['las-loader'].style.left === '90px');
  // Mobile drawer closed (off-canvas, right edge at 0): full width below header
  sidebarRect = { width: 300, right: 0, left: -300, height: 900, top: 0, bottom: 900 };
  (windowHandlers.resize || []).forEach((fn) => fn());
  check('mobile drawer closed left 0', byId['las-loader'].style.left === '0px' && byId['las-loader'].style.top === '90px');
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
  check('login fallback full screen 0/0', byId['las-loader'].style.left === '0px' && byId['las-loader'].style.top === '0px');
  hasLayout = true;
  windowStub.hideLoader();
  await sleep(700); // > 550ms hide grace
  check('manual hide', !byId['las-loader'].classList.contains('show'));

  // Modal open: loader = exact dialog rect + computed radius.
  // Modal opens while loader active (content -> modal), closes while
  // request finishing (modal -> content), success popup (different
  // modal) during grace hides promptly instead of being covered.
  const dialog1 = makeDialog({ left: 270, top: 60, width: 960, height: 780, right: 1230, bottom: 840 }, '18px');
  const dialog2 = makeDialog({ left: 550, top: 300, width: 400, height: 260, right: 950, bottom: 560 }, '16px');
  fetchDelay = 900;
  const pModal = windowStub.fetch('/api/teachers'); // dropdown fetch, no modal yet
  await sleep(200);
  check('modal seq: content bounds before modal', byId['las-loader'].style.left === '300px' && byId['las-loader'].style.top === '90px');
  modalDialogs = [dialog1];       // modal opens while loader active
  await sleep(60);                // rAF recompute
  check('modal bounds left/top', byId['las-loader'].style.left === '270px' && byId['las-loader'].style.top === '60px');
  check('modal bounds width/height', byId['las-loader'].style.width === '960px' && byId['las-loader'].style.height === '780px');
  check('modal bounds right/bottom auto', byId['las-loader'].style.right === 'auto' && byId['las-loader'].style.bottom === 'auto');
  check('modal radius matched', byId['las-loader'].style.borderRadius === '18px');
  check('modal loader still shown', byId['las-loader'].classList.contains('show'));
  // Stacked modal: topmost dialog wins
  modalDialogs = [dialog1, dialog2];
  await sleep(60);
  check('stacked modal topmost bounds', byId['las-loader'].style.left === '550px' && byId['las-loader'].style.width === '400px' && byId['las-loader'].style.borderRadius === '16px');
  modalDialogs = [dialog1];
  await sleep(60);
  // Modal closes while request still finishing: back to content area
  modalDialogs = [];
  await sleep(60);
  check('modal close returns to content bounds', byId['las-loader'].style.left === '300px' && byId['las-loader'].style.top === '90px' && byId['las-loader'].style.right === '0' && byId['las-loader'].style.width === 'auto' && byId['las-loader'].style.borderRadius === '0px');
  check('modal close no flicker hide', byId['las-loader'].classList.contains('show'));
  await pModal;
  await sleep(700);
  check('modal seq hidden after finish', !byId['las-loader'].classList.contains('show'));

  // Save inside modal, then success popup (different modal) opens
  // during hide grace: loader hides promptly, popup not covered.
  modalDialogs = [dialog1];
  fetchDelay = 300;
  const pSave = windowStub.fetch('/api/lecture-assignments', { method: 'POST' });
  await sleep(200);
  check('save: Creating text in modal bounds', byId['las-loader']._textEl.textContent === 'Creating...' && byId['las-loader'].style.width === '960px');
  await pSave;                    // count 0, grace starts, still over dialog1
  check('save: grace still over form modal', byId['las-loader'].classList.contains('show'));
  modalDialogs = [dialog2];       // form closes, success popup opens
  await sleep(60);                // rAF sees different modal
  check('success popup not covered (prompt hide)', !byId['las-loader'].classList.contains('show'));
  modalDialogs = [];
}

behaviour().then(() => {
  console.log(`test-loader: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
