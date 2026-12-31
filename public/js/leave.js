/* Teacher Leave Management (Sofia, 2026-12-27).
   Teacher: request form + own requests with approval timeline.
   Coordinator: approve (forward to admin) or reject with reason.
   Admin: final approve/reject, only after coordinator approval.
   Mode comes from <body data-leave-mode="teacher|coordinator|admin">. */
(function () {
  'use strict';
  var mode = (document.body && document.body.getAttribute('data-leave-mode')) || 'teacher';
  var all = [];
  var LEAVE_PAGE_SIZE = 10;
  var leavePage = 1;
  var leaveFilteredTotal = 0;
  var detailId = null;
  var decision = null; // { id, action }

  function initials(name) {
    return String(name || '').split(/\s+/).filter(Boolean)
      .map(function (n) { return n[0]; }).join('').toUpperCase().substring(0, 2) || 'T';
  }
  function avatar(photo, name) {
    return photo
      ? '<span class="las-entity-tile las-entity-tile-round"><img src="' + esc(photo) + '" alt=""></span>'
      : '<span class="las-entity-tile las-entity-tile-round">' + esc(initials(name)) + '</span>';
  }
  function fmtDay(d) {
    if (!d) return '—';
    var s = String(d).slice(0, 10);
    var dt = new Date(s + 'T00:00:00');
    return isNaN(dt) ? s : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtWhen(d) {
    if (!d) return '';
    var dt = new Date(d);
    return isNaN(dt) ? '' : dt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }
  function rangeText(l) {
    var f = fmtDay(l.from_date), t = fmtDay(l.to_date);
    var range = f === t ? f : f + ' – ' + t;
    var time = '';
    if (l.start_time || l.end_time) time = ' · ' + (l.start_time || '') + (l.end_time ? '–' + l.end_time : '');
    return range + time;
  }
  function statusPill(l) {
    var map = {
      'Pending Coordinator': ['#fef9c3', '#a16207', '#fde68a', 'fa-user-tie', 'Pending Coordinator'],
      'Pending Admin': ['#e0e7ff', '#3730a3', '#c7d2fe', 'fa-user-shield', 'Pending Admin'],
      'Approved': ['#dcfce7', '#15803d', '#bbf7d0', 'fa-circle-check', 'Approved'],
      'Rejected': ['#fee2e2', '#b91c1c', '#fecaca', 'fa-circle-xmark',
        'Rejected' + (l.rejected_by_role ? ' by ' + (l.rejected_by_role === 'admin' ? 'Admin' : 'Coordinator') : '')],
      'Cancelled': ['#f1f5f9', '#64748b', '#e2e8f0', 'fa-ban', 'Cancelled'],
    };
    var m = map[l.status] || map.Cancelled;
    return '<span class="las-pill" style="background:' + m[0] + ';color:' + m[1] + ';border-color:' + m[2]
      + '"><i class="fas ' + m[3] + '"></i>' + esc(m[4]) + '</span>';
  }
  function timeline(l) {
    function step(icon, title, sub, state) {
      var colors = {
        done: 'background:#dcfce7;color:#15803d;border-color:#bbf7d0',
        current: 'background:#fef9c3;color:#a16207;border-color:#fde68a',
        rejected: 'background:#fee2e2;color:#b91c1c;border-color:#fecaca',
        waiting: 'background:#f1f5f9;color:#94a3b8;border-color:#e2e8f0',
      };
      return '<div class="d-flex gap-3 mb-3"><span class="las-entity-tile" style="border:1px solid;' + colors[state]
        + '"><i class="fas ' + icon + '"></i></span><div><div class="fw-bold">' + esc(title) + '</div>'
        + (sub ? '<div class="text-muted small">' + sub + '</div>' : '') + '</div></div>';
    }
    var html = step('fa-paper-plane', 'Request submitted',
      esc(fmtWhen(l.created_at)) + ' · ' + esc(l.leave_type) + ' (' + esc(l.duration_type) + ')', 'done');
    if (l.status === 'Cancelled') {
      html += step('fa-ban', 'Cancelled by teacher', '', 'rejected');
      return html;
    }
    if (l.coordinator_decision) {
      html += step(l.coordinator_decision === 'Approved' ? 'fa-user-tie' : 'fa-circle-xmark',
        'Coordinator ' + l.coordinator_decision.toLowerCase() + (l.coordinator_name ? ' — ' + l.coordinator_name : ''),
        esc(fmtWhen(l.coordinator_at)) + (l.coordinator_note ? '<br>Note: ' + esc(l.coordinator_note) : ''),
        l.coordinator_decision === 'Approved' ? 'done' : 'rejected');
    } else if (l.status === 'Pending Admin' && !l.coordinator_decision) {
      html += step('fa-user-tie', 'Coordinator step skipped', 'No coordinator account exists.', 'waiting');
    } else {
      html += step('fa-user-tie', 'Waiting for coordinator', 'Coordinator approves or rejects first.',
        l.status === 'Pending Coordinator' ? 'current' : 'waiting');
    }
    if (l.status === 'Rejected' && l.rejected_by_role === 'coordinator') return html;
    if (l.admin_decision) {
      html += step(l.admin_decision === 'Approved' ? 'fa-circle-check' : 'fa-circle-xmark',
        'Admin ' + l.admin_decision.toLowerCase() + (l.admin_name ? ' — ' + l.admin_name : '') + ' (final)',
        esc(fmtWhen(l.admin_at)) + (l.admin_note ? '<br>Note: ' + esc(l.admin_note) : ''),
        l.admin_decision === 'Approved' ? 'done' : 'rejected');
    } else {
      html += step('fa-user-shield', 'Waiting for admin final approval', '',
        l.status === 'Pending Admin' ? 'current' : 'waiting');
    }
    return html;
  }
  function canDecide(l) {
    return (mode === 'coordinator' && l.status === 'Pending Coordinator')
      || (mode === 'admin' && l.status === 'Pending Admin');
  }
  function actions(l) {
    var html = '<span class="leave-actions">'
      + '<button type="button" class="leave-action-btn leave-action-view" title="View details" aria-label="View details" onclick="viewLeave(' + l.leave_id + ')"><i class="fas fa-eye"></i></button>';
    if (canDecide(l)) {
      html += '<button type="button" class="leave-action-btn leave-action-approve" title="Approve this leave request" onclick="openLeaveDecision(' + l.leave_id + ',\'approve\')"><i class="fas fa-check"></i>Approve</button>'
        + '<button type="button" class="leave-action-btn leave-action-reject" title="Reject this leave request" onclick="openLeaveDecision(' + l.leave_id + ',\'reject\')"><i class="fas fa-xmark"></i>Reject</button>';
    }
    if (mode === 'teacher' && ['Pending Coordinator', 'Pending Admin'].includes(l.status)) {
      html += '<button type="button" class="leave-action-btn leave-action-cancel" title="Cancel this request" onclick="cancelLeave(' + l.leave_id + ')"><i class="fas fa-ban"></i>Cancel</button>';
    }
    return html + '</span>';
  }
  function render() {
    var status = (document.getElementById('leaveStatusFilter') || {}).value || '';
    var q = ((document.getElementById('leaveSearchBox') || {}).value || '').trim().toLowerCase();
    var rows = all.filter(function (l) {
      if (status && l.status !== status) return false;
      if (q && !(String(l.teacher_name || '') + ' ' + l.leave_type + ' ' + l.reason).toLowerCase().includes(q)) return false;
      return true;
    });
    var tb = document.getElementById('leaveTableBody');
    if (!tb) return;
    leaveFilteredTotal = rows.length;
    var paged = paginateItems(rows, leavePage, LEAVE_PAGE_SIZE);
    leavePage = paged.page;
    var cols = mode === 'teacher' ? 4 : 5;
    if (!rows.length) {
      tb.innerHTML = '<tr><td colspan="' + cols + '"><div class="empty-state"><i class="fas fa-calendar-alt"></i>'
        + '<p class="mb-1">' + (all.length ? 'No leave requests match your filters.'
          : mode === 'teacher' ? 'No leave requests yet. Use Request Leave to apply.'
          : 'No leave requests yet.') + '</p></div></td></tr>';
    } else {
      tb.innerHTML = paged.items.map(function (l) {
        var teacherCell = mode === 'teacher' ? '' :
          '<td><div class="las-entity-cell">' + avatar(l.teacher_photo, l.teacher_name)
          + '<span><span class="las-entity-name">' + esc(l.teacher_name) + '</span>'
          + (l.teacher_specialization ? '<br><span class="las-entity-sub">' + esc(l.teacher_specialization) + '</span>' : '')
          + '</span></div></td>';
        var note = l.status === 'Rejected'
          ? '<br><span class="las-entity-sub text-danger">' + esc(l.rejected_by_role === 'admin' ? (l.admin_note || '') : (l.coordinator_note || '')) + '</span>' : '';
        return '<tr>'
          + '<td><div class="las-entity-cell"><span class="las-entity-tile"><i class="fas fa-calendar-alt"></i></span>'
          + '<span><span class="las-entity-name">' + esc(l.leave_type) + '</span>'
          + '<br><span class="las-entity-sub">' + esc(l.duration_type) + ' · ' + esc(String(l.reason || '').slice(0, 60)) + '</span></span></div></td>'
          + teacherCell
          + '<td>' + esc(rangeText(l)) + '<br><span class="las-entity-sub">' + esc(l.days || 1) + ' day' + ((l.days || 1) > 1 ? 's' : '') + '</span></td>'
          + '<td>' + statusPill(l) + note + '</td>'
          + '<td class="leave-actions-cell">' + actions(l) + '</td></tr>';
      }).join('');
    }
    leavePage = renderPaginationControls('leavePagination', 'leaveShowingInfo',
      rows.length, leavePage, LEAVE_PAGE_SIZE, 'changeLeavePage');
  }
  window.changeLeavePage = function (page) {
    if (page === 'prev') leavePage = clampListPage(leavePage - 1, leaveFilteredTotal, LEAVE_PAGE_SIZE);
    else if (page === 'next') leavePage = clampListPage(leavePage + 1, leaveFilteredTotal, LEAVE_PAGE_SIZE);
    else leavePage = clampListPage(page, leaveFilteredTotal, LEAVE_PAGE_SIZE);
    render();
  };
  function setStats(d) {
    if (!d) return;
    var map = {
      statLeaveTotal: d.total,
      statLeaveAwaiting: mode === 'teacher' ? (d.pending_coordinator + d.pending_admin) : d.awaiting_me,
      statLeavePendingCoord: d.pending_coordinator,
      statLeavePendingAdmin: d.pending_admin,
      statLeaveApproved: d.approved,
      statLeaveRejected: d.rejected,
    };
    Object.keys(map).forEach(function (id) {
      var el = document.getElementById(id);
      if (el && map[id] != null) el.textContent = map[id];
    });
  }
  async function load() {
    try {
      var results = await Promise.all([
        apiList('/leaves?limit=100'),
        api('/leaves/stats').catch(function () { return null; }),
      ]);
      all = results[0] || [];
      setStats(results[1] && results[1].data);
      render();
    } catch (e) {
      var tb = document.getElementById('leaveTableBody');
      if (tb) tb.innerHTML = '<tr><td colspan="' + (mode === 'teacher' ? 4 : 5) + '" class="text-center text-muted py-4">Could not load leave requests.</td></tr>';
      leaveFilteredTotal = 0;
      leavePage = renderPaginationControls('leavePagination', 'leaveShowingInfo',
        0, 1, LEAVE_PAGE_SIZE, 'changeLeavePage');
    }
  }
  window.applyLeaveFilters = function () { leavePage = 1; render(); };

  window.viewLeave = function (id) {
    var l = all.find(function (x) { return x.leave_id === id; });
    if (!l) return;
    detailId = id;
    var body = document.getElementById('leaveDetailBody');
    if (body) {
      body.innerHTML = '<div class="text-center mb-3"><span class="las-entity-tile" style="width:64px;height:64px;font-size:26px"><i class="fas fa-calendar-alt"></i></span>'
        + '<h5 class="mt-2 mb-1">' + esc(l.leave_type) + ' — ' + esc(l.teacher_name || '') + '</h5>' + statusPill(l) + '</div>'
        + '<div class="row g-3 mb-3">'
        + '<div class="col-md-6"><div class="leave-detail-box"><div class="text-muted small">Dates</div><div class="fw-bold">' + esc(rangeText(l)) + '</div></div></div>'
        + '<div class="col-md-6"><div class="leave-detail-box"><div class="text-muted small">Duration</div><div class="fw-bold">' + esc(l.duration_type) + ' · ' + esc(l.days || 1) + ' day(s)</div></div></div>'
        + '<div class="col-md-12"><div class="leave-detail-box"><div class="text-muted small">Reason</div><div>' + esc(l.reason) + '</div></div></div></div>'
        + '<h6 class="fw-bold mb-3">Approval Progress</h6><div class="leave-timeline">' + timeline(l) + '</div>';
    }
    var footer = document.getElementById('leaveDetailActions');
    if (footer) {
      footer.innerHTML = canDecide(l)
        ? '<button type="button" class="leave-action-btn leave-action-reject" title="Reject this leave request" onclick="openLeaveDecision(' + id + ',\'reject\')"><i class="fas fa-xmark"></i>Reject</button>'
          + '<button type="button" class="leave-action-btn leave-action-approve" title="Approve this leave request" onclick="openLeaveDecision(' + id + ',\'approve\')"><i class="fas fa-check"></i>'
          + (mode === 'coordinator' ? 'Approve &amp; Send to Admin' : 'Approve (Final)') + '</button>'
        : '';
    }
    var m = document.getElementById('leaveDetailModal');
    if (m && window.bootstrap) bootstrap.Modal.getOrCreateInstance(m).show();
  };

  window.openLeaveDecision = function (id, action) {
    decision = { id: id, action: action };
    var l = all.find(function (x) { return x.leave_id === id; });
    var title = document.getElementById('leaveDecisionTitle');
    if (title) title.textContent = action === 'approve'
      ? (mode === 'coordinator' ? 'Approve & Send to Admin' : 'Approve Leave (Final)')
      : 'Reject Leave Request';
    var summary = document.getElementById('leaveDecisionSummary');
    if (summary && l) summary.textContent = (l.teacher_name || '') + ' — ' + l.leave_type + ', ' + rangeText(l) + '. Reason: ' + l.reason;
    var note = document.getElementById('leaveDecisionNote');
    if (note) { note.value = ''; note.required = action === 'reject'; }
    var label = document.getElementById('leaveDecisionNoteLabel');
    if (label) label.textContent = action === 'reject' ? 'Reason for rejection *' : 'Note (optional)';
    var btn = document.getElementById('leaveDecisionBtn');
    if (btn) {
      btn.className = 'leave-action-btn ' + (action === 'approve' ? 'leave-action-approve' : 'leave-action-reject');
      btn.innerHTML = action === 'approve' ? '<i class="fas fa-check"></i>Approve' : '<i class="fas fa-xmark"></i>Reject';
    }
    var err = document.getElementById('leaveDecisionError');
    if (err) err.style.display = 'none';
    var detail = document.getElementById('leaveDetailModal');
    if (detail && window.bootstrap) bootstrap.Modal.getOrCreateInstance(detail).hide();
    var m = document.getElementById('leaveDecisionModal');
    if (m && window.bootstrap) bootstrap.Modal.getOrCreateInstance(m).show();
  };

  window.submitLeaveDecision = async function (e) {
    e.preventDefault();
    if (!decision) return;
    var note = (document.getElementById('leaveDecisionNote') || {}).value || '';
    var err = document.getElementById('leaveDecisionError');
    if (decision.action === 'reject' && !note.trim()) {
      if (err) { err.textContent = 'Please write the reason for rejecting this leave request.'; err.style.display = ''; }
      return;
    }
    try {
      var endpoint = mode === 'coordinator' ? 'coordinator-decision' : 'admin-decision';
      await api('/leaves/' + decision.id + '/' + endpoint, {
        method: 'POST',
        body: JSON.stringify({ action: decision.action, note: note.trim() }),
      });
      var m = document.getElementById('leaveDecisionModal');
      if (m && window.bootstrap) bootstrap.Modal.getOrCreateInstance(m).hide();
      toast(decision.action === 'approve'
        ? (mode === 'coordinator' ? 'Approved and sent to admin for final approval.' : 'Leave approved.')
        : 'Leave request rejected. The teacher can see your reason.');
      if (window.refreshNotifications) refreshNotifications();
      await load();
    } catch (ex) {
      if (err) { err.textContent = ex.message; err.style.display = ''; }
    }
  };

  /* ---- Teacher request form ---- */
  window.openLeaveModal = function () {
    var err = document.getElementById('leaveFormError');
    if (err) err.style.display = 'none';
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
    ['f_leave_from', 'f_leave_to'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && !el.value) el.value = today;
    });
    var m = document.getElementById('leaveModal');
    if (m && window.bootstrap) bootstrap.Modal.getOrCreateInstance(m).show();
  };
  window.submitLeaveForm = async function (e) {
    e.preventDefault();
    var err = document.getElementById('leaveFormError');
    var val = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    try {
      var r = await api('/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leave_type: val('f_leave_type'),
          duration_type: val('f_leave_duration'),
          from_date: val('f_leave_from'),
          to_date: val('f_leave_to'),
          start_time: val('f_leave_start') || null,
          end_time: val('f_leave_end') || null,
          reason: val('f_leave_reason'),
        }),
      });
      var m = document.getElementById('leaveModal');
      if (m && window.bootstrap) bootstrap.Modal.getOrCreateInstance(m).hide();
      toast(r.message || 'Leave request submitted.');
      if (window.refreshNotifications) refreshNotifications();
      await load();
    } catch (ex) {
      if (err) { err.textContent = ex.message; err.style.display = ''; }
      else toast(ex.message, true);
    }
  };
  window.cancelLeave = async function (id) {
    var okCancel = await showConfirmModal('Cancel leave request?',
      'This request will be cancelled and the coordinator/admin will be notified.', 'Cancel Request');
    if (!okCancel) return;
    try {
      await api('/leaves/' + id + '/cancel', { method: 'PATCH' });
      toast('Leave request cancelled.');
      await load();
    } catch (ex) { toast(ex.message, true); }
  };

  document.addEventListener('DOMContentLoaded', function () {
    if (!document.getElementById('leaveTableBody')) return;
    load();
  });
})();
