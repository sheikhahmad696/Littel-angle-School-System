// QR ID-card attendance scanning — shared by the Admin and Teacher
// attendance pages. Renders into <div id="qrScanSection"></div>.
// Uses the html5-qrcode CDN for camera scanning, with a manual
// roll-number fallback (typing LA-0001 also marks the student present).
// Server endpoint: POST /api/attendance/scan { payload }.
(function () {
  var mount = document.getElementById('qrScanSection');
  if (!mount) return;

  mount.innerHTML =
    '<div class="table-container fadeInUp" style="margin-bottom:24px"><div style="padding:24px">'
    + '<h6 class="fw-bold mb-1"><i class="fas fa-qrcode me-2" style="color:var(--primary-red,#e31b23)"></i>Scan Student ID Card (QR Attendance)</h6>'
    + '<p class="text-muted small mb-3">Point the camera at the QR code on the back of the student ID card — the student is marked present for today. Scanning the same card again is safe.</p>'
    + '<div class="row g-3">'
    + '  <div class="col-md-5">'
    + '    <div id="qrReader" style="width:100%;max-width:340px;border-radius:12px;overflow:hidden;background:#0f172a;min-height:60px"></div>'
    + '    <div class="mt-2 d-flex gap-2">'
    + '      <button type="button" class="btn btn-primary" id="qrStartBtn"><i class="fas fa-camera me-1"></i>Start Camera</button>'
    + '      <button type="button" class="btn btn-outline-secondary" id="qrStopBtn" style="display:none">Stop</button>'
    + '    </div>'
    + '    <div id="qrCameraMsg" class="small mt-2"></div>'
    + '  </div>'
    + '  <div class="col-md-7">'
    + '    <label class="form-label">No camera? Type the roll number</label>'
    + '    <div class="input-group" style="max-width:420px">'
    + '      <input type="text" class="form-control" id="qrManualInput" placeholder="e.g. LA-0001" autocomplete="off">'
    + '      <button type="button" class="btn btn-danger" id="qrManualBtn">Mark Present</button>'
    + '    </div>'
    + '    <div id="qrResult" class="mt-3"></div>'
    + '    <h6 class="fw-bold mt-4 mb-2">Scanned today (<span id="qrScanCount">0</span>)</h6>'
    + '    <ul class="list-group" id="qrScanList" style="max-width:560px">'
    + '      <li class="list-group-item text-muted" id="qrScanEmpty">No cards scanned yet.</li>'
    + '    </ul>'
    + '  </div>'
    + '</div>'
    + '</div></div>';

  var scanner = null;
  var scanning = false;
  var lastPayload = '';
  var lastAt = 0;
  var scannedIds = {};

  function beep(ok) {
    try {
      var ctx = new (window.AudioContext || window.webkitAudioContext)();
      var osc = ctx.createOscillator();
      osc.frequency.value = ok ? 880 : 220;
      osc.connect(ctx.destination);
      osc.start();
      setTimeout(function () { osc.stop(); ctx.close(); }, ok ? 140 : 260);
    } catch (e) { /* sound is optional */ }
  }

  function showResult(data) {
    var st = data.student || {};
    var already = data.already_marked;
    document.getElementById('qrResult').innerHTML =
      '<div class="alert ' + (already ? 'alert-warning' : 'alert-success') + ' d-flex align-items-center gap-3 mb-0" role="alert">'
      + (st.photo
          ? '<img src="' + st.photo + '" alt="" style="width:64px;height:64px;border-radius:50%;object-fit:cover;flex:none">'
          : '<span style="width:64px;height:64px;border-radius:50%;background:#e5e7eb;display:flex;align-items:center;justify-content:center;font-size:26px;color:#94a3b8;flex:none"><i class="fas fa-user"></i></span>')
      + '<div><div style="font-size:20px;font-weight:700;line-height:1.2">' + esc(st.name || '') + '</div>'
      + '<div>Class ' + esc(st.class || '') + ' &middot; Roll No ' + esc(st.roll_no || '') + '</div>'
      + '<div class="fw-bold">' + (already ? 'Already marked present today' : 'Marked present ✓') + '</div></div></div>';

    if (!scannedIds[st.student_id]) {
      scannedIds[st.student_id] = true;
      var empty = document.getElementById('qrScanEmpty');
      if (empty) empty.remove();
      var li = document.createElement('li');
      li.className = 'list-group-item d-flex justify-content-between align-items-center';
      li.innerHTML = '<span><strong>' + esc(st.name || '') + '</strong> — Class ' + esc(st.class || '')
        + ' &middot; ' + esc(st.roll_no || '') + '</span>'
        + '<span class="badge bg-success">Present</span>';
      var list = document.getElementById('qrScanList');
      list.insertBefore(li, list.firstChild);
      document.getElementById('qrScanCount').textContent = Object.keys(scannedIds).length;
    }
  }

  async function submitPayload(payload) {
    payload = String(payload || '').trim();
    if (!payload) return;
    var now = Date.now();
    // Camera decoders fire many times per second — ignore repeats briefly.
    if (payload === lastPayload && now - lastAt < 3000) return;
    lastPayload = payload; lastAt = now;
    try {
      var r = await api('/attendance/scan', { method: 'POST', body: JSON.stringify({ payload: payload }) });
      var data = r.data || r;
      showResult(data);
      beep(true);
      toast(data.message || 'Marked present.');
      // Refresh the page's own attendance lists when they expose a loader.
      if (typeof window.loadMarked === 'function') window.loadMarked();
    } catch (e) {
      beep(false);
      document.getElementById('qrResult').innerHTML =
        '<div class="alert alert-danger mb-0" role="alert">' + esc(e.message || 'Scan failed.') + '</div>';
      toast(e.message || 'Scan failed.', true);
    }
  }

  document.getElementById('qrManualBtn').addEventListener('click', function () {
    var input = document.getElementById('qrManualInput');
    submitPayload(input.value);
    input.value = '';
    input.focus();
  });
  document.getElementById('qrManualInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); document.getElementById('qrManualBtn').click(); }
  });

  function cameraMsg(html, isError) {
    var el = document.getElementById('qrCameraMsg');
    el.innerHTML = html;
    el.className = 'small mt-2 ' + (isError ? 'text-danger' : 'text-muted');
  }

  function loadScannerLib() {
    return new Promise(function (resolve, reject) {
      if (window.Html5Qrcode) return resolve();
      var s = document.createElement('script');
      s.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
      s.onload = resolve;
      s.onerror = function () { reject(new Error('Scanner library could not be loaded.')); };
      document.head.appendChild(s);
    });
  }

  async function startCamera() {
    var startBtn = document.getElementById('qrStartBtn');
    var stopBtn = document.getElementById('qrStopBtn');
    startBtn.disabled = true;
    cameraMsg('Starting camera…');
    try {
      await loadScannerLib();
      scanner = new window.Html5Qrcode('qrReader');
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        function (decoded) { submitPayload(decoded); },
        function () { /* per-frame decode misses are normal */ }
      );
      scanning = true;
      startBtn.style.display = 'none';
      stopBtn.style.display = 'inline-block';
      cameraMsg('Camera on — hold the ID card QR inside the box.');
    } catch (e) {
      startBtn.disabled = false;
      var denied = /permission|denied|notallowed/i.test(String(e && (e.name + ' ' + e.message)));
      cameraMsg(denied
        ? 'Camera permission was denied. Allow camera access in the browser, or type the roll number on the right instead.'
        : 'Camera could not be started (' + esc(e.message || e) + '). Type the roll number on the right instead.', true);
    }
  }

  async function stopCamera() {
    if (scanner && scanning) {
      try { await scanner.stop(); } catch (e) { /* already stopped */ }
      try { scanner.clear(); } catch (e) { /* ignore */ }
    }
    scanning = false;
    document.getElementById('qrStartBtn').style.display = 'inline-block';
    document.getElementById('qrStartBtn').disabled = false;
    document.getElementById('qrStopBtn').style.display = 'none';
    cameraMsg('');
  }

  document.getElementById('qrStartBtn').addEventListener('click', startCamera);
  document.getElementById('qrStopBtn').addEventListener('click', stopCamera);
  window.addEventListener('pagehide', function () { if (scanning) stopCamera(); });
})();
