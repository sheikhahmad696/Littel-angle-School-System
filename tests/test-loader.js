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
check('navy gradient background, not white', app.includes('linear-gradient(160deg,#070d1f') && app.includes('#0f172a'));
check('css mirror navy', css.includes('#las-loader') && css.includes('#070d1f'));
check('full screen fixed inset 0', app.includes('position:fixed;inset:0'));
check('above modals z-index', app.includes('z-index:99999'));
check('spinner ring red/white', app.includes('border-top-color:#e31b23') && app.includes('las-loader-spin'));
check('brand text', app.includes('The Little Angel'));
check('role status aria-live', app.includes("setAttribute('role', 'status')") && app.includes('aria-live'));
check('reduced motion', app.includes('prefers-reduced-motion'));
check('fetch wrapped once guard', app.includes('__lasWrapped') && app.includes('__lasLoaderInstalled'));
check('only /api/ requests', app.includes("u.pathname.indexOf('/api/') === 0"));
check('counter all-in-flight', app.includes('activeCount'));
check('show delay 150ms', app.includes('SHOW_DELAY_MS = 150'));
check('min visible 300ms', app.includes('MIN_VISIBLE_MS = 300'));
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
  const documentStub = {
    body, head, cookie: '',
    createElement() { return makeEl(); },
    getElementById(id) { return byId[id] || null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const origAppend = body.appendChild.bind(body);
  body.appendChild = (c) => { if (c.id) byId[c.id] = c; return origAppend(c); };
  const headAppend = head.appendChild.bind(head);
  head.appendChild = (c) => { if (c.id) byId[c.id] = c; return headAppend(c); };

  let fetchDelay = 400;
  const windowStub = {
    location: { href: 'https://school.test/admin/students.html', pathname: '/admin/students.html', origin: 'https://school.test', replace() {} },
    addEventListener() {},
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
  await p1;
  await sleep(400);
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
  await sleep(400);
  check('hidden after both finish', !byId['las-loader'].classList.contains('show'));

  // Non-API fetch not wrapped in loader
  fetchDelay = 300;
  const pc = windowStub.fetch('https://cdn.example.com/lib.js');
  await sleep(200);
  check('non-api fetch no loader', !byId['las-loader'].classList.contains('show'));
  await pc;

  // Manual API
  windowStub.showLoader('Please wait...');
  await sleep(200);
  check('manual show', byId['las-loader'].classList.contains('show') && byId['las-loader']._textEl.textContent === 'Please wait...');
  windowStub.hideLoader();
  await sleep(400);
  check('manual hide', !byId['las-loader'].classList.contains('show'));
}

behaviour().then(() => {
  console.log(`test-loader: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
