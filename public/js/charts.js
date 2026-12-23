// Shared chart helper for every graph in the project (ApexCharts).
// One place for: empty states (no fake data, no blank broken canvas),
// dark-mode label colours, PKR/% formatting, destroy-before-recreate on
// filter changes, and a guard when the CDN library failed to load.
(function () {
  var instances = {};

  function isDark() { return document.body.classList.contains('dark-mode'); }
  function labelColor() { return isDark() ? '#cbd5e1' : '#6b7280'; }
  function gridColor() { return isDark() ? 'rgba(148,163,184,.25)' : '#e5e7eb'; }

  function seriesHasData(series) {
    if (!Array.isArray(series) || !series.length) return false;
    return series.some(function (s) {
      var data = (s && typeof s === 'object' && Array.isArray(s.data)) ? s.data : [s];
      return data.some(function (v) { return Number(v) > 0; });
    });
  }

  function emptyState(el, message) {
    el.innerHTML = '<div class="las-chart-empty" style="display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;gap:8px;min-height:220px;text-align:center;padding:24px;">'
      + '<i class="fas fa-chart-line" style="font-size:34px;color:#e31b23;opacity:.55;"></i>'
      + '<p class="text-muted mb-0" style="max-width:340px;">' + message + '</p></div>';
  }

  // renderChart('#feeChart', apexOptions, 'No fee collection yet — …')
  // Returns true when a real chart was drawn, false for the empty state.
  window.renderChart = function (selector, options, emptyMessage) {
    var el = typeof selector === 'string' ? document.querySelector(selector) : selector;
    if (!el) return false;
    var key = el.id || selector;
    if (instances[key]) {
      try { instances[key].destroy(); } catch (e) { /* already gone */ }
      delete instances[key];
    }
    if (!seriesHasData(options.series)) {
      emptyState(el, emptyMessage || 'No data yet — this chart will appear when records exist.');
      return false;
    }
    if (typeof ApexCharts === 'undefined') {
      emptyState(el, 'Chart could not load. Please check your connection and refresh.');
      return false;
    }
    el.innerHTML = '';
    options.chart = Object.assign({
      height: 280,
      toolbar: { show: false },
      foreColor: labelColor(),
      fontFamily: 'inherit',
      animations: { enabled: true, easing: 'easeinout', speed: 700 },
      redrawOnParentResize: true,
      redrawOnWindowResize: true,
    }, options.chart || {});
    options.grid = Object.assign(
      { borderColor: gridColor(), strokeDashArray: 4, padding: { left: 10, right: 10 } },
      options.grid || {});
    options.tooltip = Object.assign({ theme: isDark() ? 'dark' : 'light' }, options.tooltip || {});
    if (options.xaxis) {
      options.xaxis.labels = Object.assign(
        { style: { colors: labelColor(), fontSize: '12px' } }, options.xaxis.labels || {});
    }
    if (options.yaxis && !Array.isArray(options.yaxis)) {
      options.yaxis.labels = Object.assign(
        { style: { colors: [labelColor()], fontSize: '12px' } }, options.yaxis.labels || {});
      if (options.yaxis.min === undefined) options.yaxis.min = 0;
    }
    if (options.legend) {
      options.legend.labels = Object.assign({ colors: labelColor() }, options.legend.labels || {});
    }
    var chart = new ApexCharts(el, options);
    instances[key] = chart;
    chart.render();
    return true;
  };

  window.chartPKR = function (val) { return 'PKR ' + Number(val || 0).toLocaleString(); };
  window.chartPKRShort = function (val) {
    val = Number(val || 0);
    return val >= 1000 ? 'PKR ' + Math.round(val / 100) / 10 + 'k' : 'PKR ' + val;
  };
  window.chartPercent = function (val) { return Math.round(Number(val || 0)) + '%'; };
})();
