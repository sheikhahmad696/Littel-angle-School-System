/* Tasks + Attendance Task (Sofia, 2026-12-24).
   Shared by admin + coordinator Task Management / Attendance Task pages
   and the teacher My Tasks page. Same design as the rest of the portals;
   the global loader in app.js covers every API call automatically. */
(function () {
  'use strict';

  function initials(name) {
    return String(name || '').split(/\s+/).filter(Boolean)
      .map(function (n) { return n[0]; }).join('').toUpperCase().substring(0, 2) || 'T';
  }
  function avatar(photo, name) {
    return photo
      ? '<span class="las-entity-tile las-entity-tile-round"><img src="' + esc(photo) + '" alt=""></span>'
      : '<span class="las-entity-tile las-entity-tile-round">' + esc(initials(name)) + '</span>';
  }
  function todayPKT() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  }
  function fmtDay(d) {
    if (!d) return '—';
    var s = String(d).slice(0, 10);
    var dt = new Date(s + 'T00:00:00');
    return isNaN(dt) ? s : dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  function fmtDateTime(d) {
    if (!d) return '—';
    var dt = new Date(d);
    if (isNaN(dt)) return String(d);
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true
    }).format(dt);
  }
  function roleLabel(role) {
    if (!role) return '';
    return role.charAt(0).toUpperCase() + role.slice(1);
  }
  function statusPill(task) {
    if (task.is_overdue) return '<span class="las-pill" style="background:#fee2e2;color:#b91c1c;border-color:#fecaca"><i class="fas fa-triangle-exclamation"></i>Overdue</span>';
    if (task.status === 'Completed') return '<span class="las-pill" style="background:#dcfce7;color:#15803d;border-color:#bbf7d0"><i class="fas fa-circle-check"></i>Completed</span>';
    if (task.status === 'In Progress') return '<span class="las-pill" style="background:#fef9c3;color:#a16207;border-color:#fde68a"><i class="fas fa-spinner"></i>In Progress</span>';
    return '<span class="las-pill" style="background:#e0e7ff;color:#3730a3;border-color:#c7d2fe"><i class="fas fa-clock"></i>Pending</span>';
  }
  async function fetchTeachers() {
    var rows = await apiList('/teachers?limit=100');
    return rows || [];
  }

  /* ================= Task Management (admin / coordinator) ================= */
  var allTasks = [], filteredTasks = [], taskTeachers = [];
  var taskPage = 1, editingTaskId = null, detailTaskId = null;
  var TASKS_PER_PAGE = 10;

  async function loadTasksPage() {
    try {
      var results = await Promise.all([
        apiList('/tasks?limit=100'),
        fetchTeachers().catch(function () { return []; }),
        api('/tasks/stats').catch(function () { return null; })
      ]);
      allTasks = results[0] || [];
      taskTeachers = results[1] || [];
      fillTaskTeacherFilter();
      updateTaskStats(results[2] && results[2].data);
      applyTaskFilters();
      if (new URLSearchParams(location.search).get('add') === '1') openTaskModal();
    } catch (e) {
      var tb = document.getElementById('tasksTableBody');
      if (tb) tb.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">Could not load tasks.</td></tr>';
    }
  }

  function updateTaskStats(stats) {
    var s = stats || {
      total: allTasks.length,
      pending: allTasks.filter(function (t) { return t.status === 'Pending'; }).length,
      in_progress: allTasks.filter(function (t) { return t.status === 'In Progress'; }).length,
      completed: allTasks.filter(function (t) { return t.status === 'Completed'; }).length,
      overdue: allTasks.filter(function (t) { return t.is_overdue; }).length
    };
    var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
    set('statTotal', s.total); set('statPending', s.pending);
    set('statInProgress', s.in_progress); set('statCompleted', s.completed);
    set('statOverdue', s.overdue);
  }

  function fillTaskTeacherFilter() {
    var sel = document.getElementById('teacherFilter');
    if (!sel) return;
    var current = sel.value;
    sel.innerHTML = '<option value="">All Teachers</option>' + taskTeachers.map(function (t) {
      return '<option value="' + t.teacher_id + '">' + esc(t.name) + '</option>';
    }).join('');
    sel.value = current;
  }

  function applyTaskFilters() {
    var status = (document.getElementById('statusFilter') || {}).value || '';
    var teacherId = (document.getElementById('teacherFilter') || {}).value || '';
    var q = ((document.getElementById('searchBox') || {}).value || '').toLowerCase().trim();
    filteredTasks = allTasks.filter(function (t) {
      if (status === 'Overdue' && !t.is_overdue) return false;
      if (status && status !== 'Overdue' && t.status !== status) return false;
      if (teacherId && String(t.assigned_teacher_id) !== teacherId) return false;
      if (q && ((t.task_name || '') + ' ' + (t.description || '') + ' ' + (t.teacher_name || ''))
        .toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    taskPage = 1;
    displayTasks();
  }

  function displayTasks() {
    var tbody = document.getElementById('tasksTableBody');
    if (!tbody) return;
    if (!filteredTasks.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">'
        + (allTasks.length ? 'No tasks match the current filters.'
          : 'No tasks yet — click Add New to create a task and assign it to a teacher.')
        + '</td></tr>';
      document.getElementById('pagination').innerHTML = '';
      updateTaskShowing();
      return;
    }
    var start = (taskPage - 1) * TASKS_PER_PAGE;
    tbody.innerHTML = filteredTasks.slice(start, start + TASKS_PER_PAGE).map(function (t) {
      return '<tr>'
        + '<td><div class="las-entity-cell"><span class="las-entity-tile"><i class="fas fa-list-check"></i></span>'
        + '<span><span class="las-entity-name">' + esc(t.task_name) + '</span>'
        + (t.description ? '<br><span class="las-entity-sub">' + esc(String(t.description).slice(0, 60)) + '</span>' : '')
        + '</span></div></td>'
        + '<td><div class="las-entity-cell">' + avatar(t.teacher_photo, t.teacher_name)
        + '<span><span class="las-entity-name">' + esc(t.teacher_name) + '</span>'
        + (t.teacher_specialization ? '<br><span class="las-entity-sub">' + esc(t.teacher_specialization) + '</span>' : '')
        + '</span></div></td>'
        + '<td>' + esc(fmtDay(t.due_date)) + (t.is_overdue ? ' <span class="text-danger fw-bold small">(overdue)</span>' : '') + '</td>'
        + '<td>' + statusPill(t) + '</td>'
        + '<td><div class="action-icons">'
        + '<a href="#" class="action-icon" onclick="viewTask(' + t.task_id + ');return false;" title="View"><i class="fas fa-eye"></i></a>'
        + '<a href="#" class="action-icon" onclick="openTaskModal(' + t.task_id + ');return false;" title="Edit"><i class="fas fa-edit"></i></a>'
        + '<a href="task-history.html?task_id=' + t.task_id + '" class="action-icon" title="Task History"><i class="fas fa-clock-rotate-left"></i></a>'
        + '<a href="#" class="action-icon" onclick="delTask(' + t.task_id + ');return false;" title="Delete"><i class="fas fa-trash"></i></a>'
        + '</div></td></tr>';
    }).join('');
    updateTaskPagination();
    updateTaskShowing();
  }

  function updateTaskShowing() {
    var el = document.getElementById('showingInfo');
    if (!el) return;
    if (!filteredTasks.length) { el.textContent = 'Showing 0 entries'; return; }
    var start = (taskPage - 1) * TASKS_PER_PAGE + 1;
    var end = Math.min(taskPage * TASKS_PER_PAGE, filteredTasks.length);
    el.textContent = 'Showing ' + start + ' to ' + end + ' of ' + filteredTasks.length + ' entries';
  }
  function updateTaskPagination() {
    var ul = document.getElementById('pagination');
    if (!ul) return;
    var pages = Math.ceil(filteredTasks.length / TASKS_PER_PAGE);
    var html = '<li class="page-item' + (taskPage === 1 ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="goTaskPage(' + (taskPage - 1) + ');return false;">Previous</a></li>';
    for (var i = 1; i <= pages; i++) {
      html += '<li class="page-item' + (i === taskPage ? ' active' : '') + '"><a class="page-link" href="#" onclick="goTaskPage(' + i + ');return false;">' + i + '</a></li>';
    }
    html += '<li class="page-item' + (taskPage === pages ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="goTaskPage(' + (taskPage + 1) + ');return false;">Next</a></li>';
    ul.innerHTML = html;
  }
  window.goTaskPage = function (p) {
    var pages = Math.ceil(filteredTasks.length / TASKS_PER_PAGE);
    if (p < 1 || p > pages) return;
    taskPage = p; displayTasks();
  };
  window.applyTaskFilters = applyTaskFilters;

  async function fillTaskTeacherDropdown(selected) {
    var sel = document.getElementById('f_teacher');
    if (!sel) return;
    sel.innerHTML = '<option value="">Loading teachers…</option>';
    try {
      taskTeachers = await fetchTeachers(); // fresh every modal open
    } catch (e) {
      sel.innerHTML = '<option value="__retry">Could not load teachers — tap to retry</option>';
      return;
    }
    if (!taskTeachers.length) {
      sel.innerHTML = '<option value="">No teachers yet — create a teacher first</option>';
      return;
    }
    sel.innerHTML = '<option value="">Select teacher</option>' + taskTeachers.map(function (t) {
      return '<option value="' + t.teacher_id + '">' + esc(t.name)
        + (t.specialization ? ' (' + esc(t.specialization) + ')' : '') + '</option>';
    }).join('');
    if (selected) sel.value = String(selected);
  }
  window.fillTaskTeacherDropdown = fillTaskTeacherDropdown;

  window.openTaskModal = function (id) {
    editingTaskId = id || null;
    var task = id ? allTasks.find(function (t) { return t.task_id === id; }) : null;
    document.getElementById('taskModalTitle').textContent = task ? 'Edit Task' : 'Create Task';
    document.getElementById('taskSaveBtn').innerHTML = '<i class="fas fa-save me-2"></i>' + (task ? 'Save Changes' : 'Create Task');
    document.getElementById('taskFormError').style.display = 'none';
    document.getElementById('f_task_name').value = task ? task.task_name : '';
    document.getElementById('f_due_date').value = task ? String(task.due_date).slice(0, 10) : todayPKT();
    document.getElementById('f_description').value = task ? (task.description || '') : '';
    fillTaskTeacherDropdown(task ? task.assigned_teacher_id : '');
    new bootstrap.Modal(document.getElementById('taskModal')).show();
  };

  window.submitTaskForm = async function (ev) {
    ev.preventDefault();
    var err = document.getElementById('taskFormError');
    var body = {
      task_name: document.getElementById('f_task_name').value.trim(),
      assigned_teacher_id: parseInt(document.getElementById('f_teacher').value, 10) || null,
      due_date: document.getElementById('f_due_date').value,
      description: document.getElementById('f_description').value.trim()
      // No status: new tasks start Pending and the teacher updates it.
    };
    if (!body.task_name || !body.assigned_teacher_id || !body.due_date) {
      err.textContent = 'Task Name, Assigned To and Due Date are required.';
      err.style.display = 'block';
      return;
    }
    try {
      if (editingTaskId) {
        await api('/tasks/' + editingTaskId, { method: 'PUT', body: JSON.stringify(body) });
        toast('Task updated successfully.');
      } else {
        await api('/tasks', { method: 'POST', body: JSON.stringify(body) });
        toast('Task created and assigned successfully.');
      }
      bootstrap.Modal.getInstance(document.getElementById('taskModal')).hide();
      loadTasksPage();
    } catch (e) {
      err.textContent = e.message;
      err.style.display = 'block';
    }
  };

  window.viewTask = function (id) {
    var t = allTasks.find(function (x) { return x.task_id === id; });
    if (!t) return;
    detailTaskId = id;
    document.getElementById('taskDetailBody').innerHTML =
      '<div class="text-center mb-3"><span class="las-entity-tile" style="width:64px;height:64px;font-size:26px"><i class="fas fa-list-check"></i></span>'
      + '<h5 class="mt-2 mb-1">' + esc(t.task_name) + '</h5>' + statusPill(t) + '</div>'
      + '<table class="table table-borderless mb-0"><tbody>'
      + '<tr><td class="text-muted" style="width:38%">Assigned To</td><td class="fw-bold">' + esc(t.teacher_name)
      + (t.teacher_specialization ? ' <span class="text-muted fw-normal">(' + esc(t.teacher_specialization) + ')</span>' : '') + '</td></tr>'
      + '<tr><td class="text-muted">Due Date</td><td class="fw-bold">' + esc(fmtDay(t.due_date)) + '</td></tr>'
      + '<tr><td class="text-muted">Status</td><td class="fw-bold">' + esc(t.status) + (t.is_overdue ? ' (overdue)' : '') + '</td></tr>'
      + '<tr><td class="text-muted">Description</td><td>' + esc(t.description || '—') + '</td></tr>'
      + '<tr><td class="text-muted">Created By</td><td>' + esc(t.created_by_name || t.created_by_role || '—') + '</td></tr>'
      + '</tbody></table>';
    new bootstrap.Modal(document.getElementById('taskDetailModal')).show();
  };
  window.editTaskFromDetail = function () {
    bootstrap.Modal.getInstance(document.getElementById('taskDetailModal')).hide();
    if (detailTaskId) openTaskModal(detailTaskId);
  };

  window.delTask = async function (id) {
    var t = allTasks.find(function (x) { return x.task_id === id; });
    var okDelete = await showConfirmModal('Delete Task',
      'Delete "' + (t ? t.task_name : 'this task') + '"? This cannot be undone.', 'Delete');
    if (!okDelete) return;
    try {
      await api('/tasks/' + id, { method: 'DELETE' });
      toast('Task deleted successfully.');
      loadTasksPage();
    } catch (e) { toast(e.message, true); }
  };

  window.exportTasks = function () {
    downloadCSV('tasks.csv',
      ['Task Name', 'Assigned To', 'Due Date', 'Status', 'Overdue', 'Description'],
      filteredTasks.map(function (t) {
        return [t.task_name, t.teacher_name, String(t.due_date).slice(0, 10),
          t.status, t.is_overdue ? 'Yes' : 'No', t.description || ''];
      }));
  };


  /* ================= Task History (admin / coordinator) ================= */
  var allHistory = [], histTeachers = [], histPage = 1, histSeq = 0;
  var HIST_PER_PAGE = 10;
  var EVENT_META = {
    created:        { label: 'Created',        icon: 'fa-circle-plus',        bg: '#e0e7ff', fg: '#3730a3', bd: '#c7d2fe' },
    assigned:       { label: 'Assigned',       icon: 'fa-user-check',         bg: '#fef9c3', fg: '#a16207', bd: '#fde68a' },
    reassigned:     { label: 'Reassigned',     icon: 'fa-user-pen',           bg: '#ffedd5', fg: '#c2410c', bd: '#fed7aa' },
    updated:        { label: 'Updated',        icon: 'fa-pen',                bg: '#f1f5f9', fg: '#475569', bd: '#e2e8f0' },
    status_changed: { label: 'Status Changed', icon: 'fa-spinner',            bg: '#dcfce7', fg: '#15803d', bd: '#bbf7d0' },
    remarks:        { label: 'Remarks',        icon: 'fa-comment-dots',       bg: '#fae8ff', fg: '#a21caf', bd: '#f5d0fe' },
    deleted:        { label: 'Deleted',        icon: 'fa-trash',              bg: '#fee2e2', fg: '#b91c1c', bd: '#fecaca' }
  };
  function eventPill(h) {
    var m = EVENT_META[h.event_type] || { label: h.event_type || 'Event', icon: 'fa-clock-rotate-left', bg: '#f1f5f9', fg: '#475569', bd: '#e2e8f0' };
    return '<span class="las-pill" style="background:' + m.bg + ';color:' + m.fg + ';border-color:' + m.bd + '">'
      + '<i class="fas ' + m.icon + '"></i>' + esc(m.label) + '</span>';
  }
  function historyStatusText(h) {
    if (h.from_status && h.to_status && h.from_status !== h.to_status) return h.from_status + ' → ' + h.to_status;
    return h.to_status || h.from_status || '—';
  }
  function histTaskId() {
    return new URLSearchParams(location.search).get('task_id') || '';
  }

  async function loadTaskHistoryPage() {
    try {
      var results = await Promise.all([
        fetchTeachers().catch(function () { return []; }),
        api('/tasks/history/stats' + (histTaskId() ? '?task_id=' + encodeURIComponent(histTaskId()) : ''))
          .catch(function () { return null; })
      ]);
      histTeachers = results[0] || [];
      var sel = document.getElementById('histTeacherFilter');
      if (sel) {
        sel.innerHTML = '<option value="">All Teachers</option>' + histTeachers.map(function (t) {
          return '<option value="' + t.teacher_id + '">' + esc(t.name) + '</option>';
        }).join('');
      }
      var st = (results[1] && results[1].data) || {};
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v != null ? v : '—'; };
      set('statHistTotal', st.total); set('statHistCreated', st.created);
      set('statHistAssigned', st.assigned); set('statHistStatus', st.status_changed);
      set('statHistCompleted', st.completed);
      var note = document.getElementById('histTaskFilterNote');
      if (note && histTaskId()) note.textContent = 'Showing history for one task — Clear Filters shows all tasks.';
      await applyHistoryFilters();
    } catch (e) {
      var tb = document.getElementById('historyTableBody');
      if (tb) tb.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Could not load task history.</td></tr>';
    }
  }

  var histDebounce = null;
  window.applyHistoryFilters = function () {
    clearTimeout(histDebounce);
    histDebounce = setTimeout(fetchHistory, 250);
  };
  async function fetchHistory() {
    var seq = ++histSeq;
    var params = new URLSearchParams({ limit: '100' });
    var val = function (id) { var el = document.getElementById(id); return el ? el.value : ''; };
    if (histTaskId()) params.set('task_id', histTaskId());
    if (val('histEventFilter')) params.set('event_type', val('histEventFilter'));
    if (val('histStatusFilter')) params.set('status', val('histStatusFilter'));
    if (val('histTeacherFilter')) params.set('teacher_id', val('histTeacherFilter'));
    if (val('histSearchBox').trim()) params.set('search', val('histSearchBox').trim());
    if (val('histFromDate')) params.set('date_from', val('histFromDate'));
    if (val('histToDate')) params.set('date_to', val('histToDate'));
    try {
      allHistory = await apiList('/tasks/history?' + params.toString()) || [];
    } catch (e) {
      if (seq !== histSeq) return;
      var tb = document.getElementById('historyTableBody');
      if (tb) tb.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">Could not load task history.</td></tr>';
      return;
    }
    if (seq !== histSeq) return; // a newer filter already answered
    histPage = 1;
    displayHistory();
  }
  window.clearHistoryFilters = function () {
    ['histEventFilter', 'histStatusFilter', 'histTeacherFilter', 'histSearchBox', 'histFromDate', 'histToDate']
      .forEach(function (id) { var el = document.getElementById(id); if (el) el.value = ''; });
    if (histTaskId()) history.replaceState(null, '', location.pathname);
    var note = document.getElementById('histTaskFilterNote');
    if (note) note.textContent = '';
    loadTaskHistoryPage();
  };

  function displayHistory() {
    var tbody = document.getElementById('historyTableBody');
    if (!tbody) return;
    if (!allHistory.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted py-4">'
        + 'No task history matches the current filters.</td></tr>';
      document.getElementById('pagination').innerHTML = '';
      updateHistoryShowing();
      return;
    }
    var start = (histPage - 1) * HIST_PER_PAGE;
    tbody.innerHTML = allHistory.slice(start, start + HIST_PER_PAGE).map(function (h) {
      return '<tr>'
        + '<td class="text-nowrap">' + esc(fmtDateTime(h.created_at)) + '</td>'
        + '<td><div class="las-entity-cell"><span class="las-entity-tile"><i class="fas fa-list-check"></i></span>'
        + '<span><span class="las-entity-name">' + esc(h.task_name) + '</span>'
        + (h.details ? '<br><span class="las-entity-sub">' + esc(h.details) + '</span>' : '')
        + '</span></div></td>'
        + '<td>' + eventPill(h) + '</td>'
        + '<td>' + esc(h.teacher_name || '—') + '</td>'
        + '<td>' + esc(h.actor_name || '—')
        + (h.actor_role ? '<br><span class="las-entity-sub">' + esc(roleLabel(h.actor_role)) + '</span>' : '') + '</td>'
        + '<td>' + esc(historyStatusText(h)) + '</td>'
        + '<td>' + (h.remarks ? esc(h.remarks) : '<span class="text-muted">—</span>') + '</td>'
        + '<td><div class="action-icons">'
        + '<a href="#" class="action-icon" onclick="viewTaskHistory(' + h.task_id + ');return false;" title="View Timeline"><i class="fas fa-eye"></i></a>'
        + '</div></td></tr>';
    }).join('');
    updateHistoryPagination();
    updateHistoryShowing();
  }
  function updateHistoryShowing() {
    var el = document.getElementById('showingInfo');
    if (!el) return;
    if (!allHistory.length) { el.textContent = 'Showing 0 entries'; return; }
    var start = (histPage - 1) * HIST_PER_PAGE + 1;
    var end = Math.min(histPage * HIST_PER_PAGE, allHistory.length);
    el.textContent = 'Showing ' + start + ' to ' + end + ' of ' + allHistory.length + ' entries';
  }
  function updateHistoryPagination() {
    var ul = document.getElementById('pagination');
    if (!ul) return;
    var pages = Math.ceil(allHistory.length / HIST_PER_PAGE);
    var html = '<li class="page-item' + (histPage === 1 ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="goHistoryPage(' + (histPage - 1) + ');return false;">Previous</a></li>';
    for (var i = 1; i <= pages; i++) {
      html += '<li class="page-item' + (i === histPage ? ' active' : '') + '"><a class="page-link" href="#" onclick="goHistoryPage(' + i + ');return false;">' + i + '</a></li>';
    }
    html += '<li class="page-item' + (histPage === pages ? ' disabled' : '') + '"><a class="page-link" href="#" onclick="goHistoryPage(' + (histPage + 1) + ');return false;">Next</a></li>';
    ul.innerHTML = html;
  }
  window.goHistoryPage = function (p) {
    var pages = Math.ceil(allHistory.length / HIST_PER_PAGE);
    if (p < 1 || p > pages) return;
    histPage = p; displayHistory();
  };

  window.viewTaskHistory = async function (taskId) {
    var body = document.getElementById('taskHistoryDetailBody');
    if (!body) return;
    body.innerHTML = '<p class="text-muted text-center py-4">Loading timeline…</p>';
    new bootstrap.Modal(document.getElementById('taskHistoryDetailModal')).show();
    try {
      var r = await api('/tasks/' + taskId + '/history');
      var events = (r && r.data) || [];
      if (!events.length) {
        body.innerHTML = '<p class="text-muted text-center py-4">No history recorded for this task yet.</p>';
        return;
      }
      var first = events[0];
      body.innerHTML =
        '<div class="text-center mb-3"><span class="las-entity-tile" style="width:64px;height:64px;font-size:26px"><i class="fas fa-list-check"></i></span>'
        + '<h5 class="mt-2 mb-1">' + esc(first.task_name) + '</h5>'
        + '<p class="text-muted small mb-0">Assigned to ' + esc(first.teacher_name || '—') + '</p></div>'
        + '<div class="task-history-timeline">' + events.map(function (h) {
            var m = EVENT_META[h.event_type] || { label: h.event_type, icon: 'fa-clock-rotate-left' };
            return '<div class="task-history-item">'
              + '<span class="task-history-dot"><i class="fas ' + m.icon + '"></i></span>'
              + '<div class="task-history-content">'
              + '<div class="d-flex justify-content-between align-items-start flex-wrap gap-2">'
              + '<strong>' + esc(m.label) + '</strong>'
              + '<span class="text-muted small">' + esc(fmtDateTime(h.created_at)) + '</span></div>'
              + '<div class="text-muted small">By ' + esc(h.actor_name || '—')
              + (h.actor_role ? ' (' + esc(roleLabel(h.actor_role)) + ')' : '')
              + ' · Teacher: ' + esc(h.teacher_name || '—')
              + ' · Status: ' + esc(historyStatusText(h)) + '</div>'
              + (h.details ? '<div>' + esc(h.details) + '</div>' : '')
              + (h.remarks ? '<div class="task-history-remarks"><i class="fas fa-comment-dots me-1"></i>' + esc(h.remarks) + '</div>' : '')
              + '</div></div>';
          }).join('') + '</div>';
    } catch (e) {
      body.innerHTML = '<p class="text-danger text-center py-4">' + esc(e.message) + '</p>';
    }
  };

  window.exportTaskHistory = function () {
    downloadCSV('task-history.csv',
      ['Date & Time', 'Task', 'Event', 'Assigned Teacher', 'By', 'Role', 'Status', 'Details', 'Remarks'],
      allHistory.map(function (h) {
        var m = EVENT_META[h.event_type] || { label: h.event_type };
        return [fmtDateTime(h.created_at), h.task_name, m.label, h.teacher_name || '',
          h.actor_name || '', roleLabel(h.actor_role), historyStatusText(h),
          h.details || '', h.remarks || ''];
      }));
  };

  /* ================= Attendance Task (admin / coordinator) ================= */
  var attTeachers = [], currentAssignment = null, attHistory = [];
  // Both Attendance Task tables paginate at 10 rows, like the other lists.
  var ATT_PAGE_SIZE = 10, attTeacherPage = 1, attHistoryPage = 1, attFilteredCount = 0;

  function selectedAttDate() {
    var el = document.getElementById('attDate');
    return (el && el.value) || todayPKT();
  }

  async function loadAttendanceTaskPage(resetPages) {
    if (resetPages) { attTeacherPage = 1; attHistoryPage = 1; }
    var dateEl = document.getElementById('attDate');
    if (dateEl && !dateEl.value) dateEl.value = todayPKT();
    try {
      var results = await Promise.all([
        fetchTeachers().catch(function () { return []; }),
        api('/attendance-assignments?date=' + selectedAttDate()).catch(function () { return null; }),
        api('/attendance-assignments?limit=100').catch(function () { return null; })
      ]);
      attTeachers = results[0] || [];
      currentAssignment = results[1] ? results[1].data : null;
      attHistory = (results[2] && results[2].data) || [];
      renderAssignmentBanner();
      renderAttTeachers();
      renderAttHistory();
    } catch (e) {
      var tb = document.getElementById('attTeachersBody');
      if (tb) tb.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">Could not load teachers.</td></tr>';
    }
  }
  window.loadAttendanceTaskPage = loadAttendanceTaskPage;

  function renderAssignmentBanner() {
    var box = document.getElementById('assigneeBanner');
    if (!box) return;
    var date = selectedAttDate();
    var isToday = date === todayPKT();
    if (currentAssignment) {
      box.innerHTML = '<div class="lecture-note" style="margin-bottom:0"><i class="fas fa-user-check"></i><div>'
        + '<strong>' + esc(currentAssignment.teacher_name) + '</strong> is assigned to mark attendance on '
        + '<strong>' + esc(fmtDay(date)) + '</strong>' + (isToday ? ' (today)' : '') + '. '
        + 'Only this teacher will see the Attendance option in the teacher portal'
        + (isToday ? ' today' : ' on that date') + '; every other teacher\'s Attendance option stays hidden.'
        + '<div class="mt-2"><button type="button" class="btn btn-sm btn-outline-danger" onclick="removeAssignment()">'
        + '<i class="fas fa-trash me-1"></i>Remove Assignment</button></div></div></div>';
    } else {
      box.innerHTML = '<div class="lecture-note" style="margin-bottom:0"><i class="fas fa-circle-info"></i><div>'
        + 'No teacher is assigned to mark attendance on <strong>' + esc(fmtDay(date)) + '</strong>'
        + (isToday ? ' (today)' : '') +  (isToday ? ' today' : ' on that date') + '.</div></div>';
    }
  }

  function renderAttTeachers(resetPage) {
    var tbody = document.getElementById('attTeachersBody');
    if (!tbody) return;
    if (resetPage) attTeacherPage = 1;
    var q = ((document.getElementById('attSearch') || {}).value || '').toLowerCase().trim();
    var list = attTeachers.filter(function (t) {
      return !q || ((t.name || '') + ' ' + (t.specialization || '') + ' ' + (t.email || '')).toLowerCase().indexOf(q) !== -1;
    });
    attFilteredCount = list.length;
    var paged = paginateItems(list, attTeacherPage, ATT_PAGE_SIZE);
    attTeacherPage = renderPaginationControls('attTeachersPagination', 'attTeachersShowing',
      list.length, paged.page, ATT_PAGE_SIZE, 'changeAttTeacherPage');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted py-4">'
        + (attTeachers.length ? 'No teachers match the search.' : 'No teachers yet — create a teacher first.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = paged.items.map(function (t) {
      var assigned = currentAssignment && currentAssignment.teacher_id === t.teacher_id;
      var classes = (t.classes && t.classes.length) ? t.classes.join(', ') : '—';
      return '<tr' + (assigned ? ' style="background:#fff5f5"' : '') + '>'
        + '<td><div class="las-entity-cell">' + avatar(t.photo, t.name)
        + '<span><span class="las-entity-name">' + esc(t.name) + '</span>'
        + '<br><span class="las-entity-sub">' + esc(t.email || '') + '</span></span></div></td>'
        + '<td>' + esc(t.specialization || '—') + '</td>'
        + '<td>' + esc(classes) + '</td>'
        + '<td>' + (assigned
          ? '<span class="las-pill" style="background:#dcfce7;color:#15803d;border-color:#bbf7d0"><i class="fas fa-circle-check"></i>Assigned</span>'
          : '<button type="button" class="btn btn-sm btn-primary" onclick="assignAttendanceTeacher(' + t.teacher_id + ')">'
            + '<i class="fas fa-user-check me-1"></i>Assign</button>')
        + '</td></tr>';
    }).join('');
  }
  window.renderAttTeachers = renderAttTeachers;
  window.changeAttTeacherPage = function (page) {
    var totalPages = Math.max(1, Math.ceil(attFilteredCount / ATT_PAGE_SIZE));
    if (page === 'prev') attTeacherPage = Math.max(1, attTeacherPage - 1);
    else if (page === 'next') attTeacherPage = Math.min(totalPages, attTeacherPage + 1);
    else attTeacherPage = page;
    renderAttTeachers();
  };

  window.assignAttendanceTeacher = async function (teacherId) {
    var date = selectedAttDate();
    var teacher = attTeachers.find(function (t) { return t.teacher_id === teacherId; });
    if (currentAssignment && currentAssignment.teacher_id !== teacherId) {
      var okReplace = await showConfirmModal('Replace Attendance Teacher',
        currentAssignment.teacher_name + ' is already assigned for ' + fmtDay(date)
        + '. Only one teacher can mark attendance per day — replace with '
        + (teacher ? teacher.name : 'the selected teacher') + '?', 'Replace');
      if (!okReplace) return;
    }
    try {
      var r = await api('/attendance-assignments', {
        method: 'PUT',
        body: JSON.stringify({ assignment_date: date, teacher_id: teacherId })
      });
      toast(r.message || 'Attendance teacher assigned.');
      loadAttendanceTaskPage();
    } catch (e) { toast(e.message, true); }
  };

  window.removeAssignment = async function () {
    var date = selectedAttDate();
    var okDelete = await showConfirmModal('Remove Assignment',
      'Remove the attendance assignment for ' + fmtDay(date)
      + '? No teacher will see the Attendance option' + (date === todayPKT() ? ' today' : ' on that date') + '.', 'Remove');
    if (!okDelete) return;
    try {
      await api('/attendance-assignments/' + date, { method: 'DELETE' });
      toast('Attendance assignment removed.');
      loadAttendanceTaskPage();
    } catch (e) { toast(e.message, true); }
  };

  function renderAttHistory() {
    var tbody = document.getElementById('attHistoryBody');
    if (!tbody) return;
    var paged = paginateItems(attHistory, attHistoryPage, ATT_PAGE_SIZE);
    attHistoryPage = renderPaginationControls('attHistoryPagination', 'attHistoryShowing',
      attHistory.length, paged.page, ATT_PAGE_SIZE, 'changeAttHistoryPage');
    if (!attHistory.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted py-4">No attendance assignments yet.</td></tr>';
      return;
    }
    tbody.innerHTML = paged.items.map(function (a) {
      var d = String(a.assignment_date).slice(0, 10);
      return '<tr><td><a href="#" onclick="jumpAttDate(\'' + d + '\');return false;">' + esc(fmtDay(d)) + '</a>'
        + (d === todayPKT() ? ' <span class="las-pill" style="background:#ffe8e8;color:#b81717;border-color:#fecaca">Today</span>' : '') + '</td>'
        + '<td><div class="las-entity-cell">' + avatar(a.teacher_photo, a.teacher_name)
        + '<span class="las-entity-name">' + esc(a.teacher_name) + '</span></div></td>'
        + '<td>' + esc(a.assigned_by_name || a.assigned_by_role || '—') + '</td></tr>';
    }).join('');
  }
  window.changeAttHistoryPage = function (page) {
    var totalPages = Math.max(1, Math.ceil(attHistory.length / ATT_PAGE_SIZE));
    if (page === 'prev') attHistoryPage = Math.max(1, attHistoryPage - 1);
    else if (page === 'next') attHistoryPage = Math.min(totalPages, attHistoryPage + 1);
    else attHistoryPage = page;
    renderAttHistory();
  };
  window.jumpAttDate = function (d) {
    var el = document.getElementById('attDate');
    if (el) el.value = d;
    loadAttendanceTaskPage(true);
  };

  /* ================= My Tasks (teacher) ================= */
  var myTasks = [];

  async function loadMyTasksPage() {
    try {
      var results = await Promise.all([
        apiList('/tasks?limit=100'),
        api('/tasks/stats').catch(function () { return null; })
      ]);
      myTasks = results[0] || [];
      var s = (results[1] && results[1].data) || {};
      var set = function (id, v) { var el = document.getElementById(id); if (el) el.textContent = v; };
      set('statTotal', s.total != null ? s.total : myTasks.length);
      set('statPending', s.pending || 0);
      set('statInProgress', s.in_progress || 0);
      set('statCompleted', s.completed || 0);
      set('statOverdue', s.overdue || 0);
      renderMyTasks();
    } catch (e) {
      var tb = document.getElementById('myTasksBody');
      if (tb) tb.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">Could not load your tasks.</td></tr>';
    }
  }

  function renderMyTasks() {
    var tbody = document.getElementById('myTasksBody');
    if (!tbody) return;
    var status = (document.getElementById('myStatusFilter') || {}).value || '';
    var q = ((document.getElementById('mySearch') || {}).value || '').toLowerCase().trim();
    var list = myTasks.filter(function (t) {
      if (status === 'Overdue' && !t.is_overdue) return false;
      if (status && status !== 'Overdue' && t.status !== status) return false;
      if (q && ((t.task_name || '') + ' ' + (t.description || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted py-4">'
        + (myTasks.length ? 'No tasks match the current filters.' : 'No tasks assigned to you yet.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (t) {
      return '<tr>'
        + '<td><span class="fw-bold">' + esc(t.task_name) + '</span>'
        + '<br><span class="text-muted small">' + esc(t.description || 'No description') + '</span></td>'
        + '<td>' + esc(fmtDay(t.created_at)) + '</td>'
        + '<td>' + esc(fmtDay(t.due_date)) + (t.is_overdue ? ' <span class="text-danger fw-bold small">(overdue)</span>' : '') + '</td>'
        + '<td>' + statusPill(t) + '</td>'
        + '<td><div class="d-flex align-items-center gap-2"><select class="form-select form-select-sm" style="min-width:140px" onchange="openTaskStatusModal(' + t.task_id + ', this.value)">'
        + ['Pending', 'In Progress', 'Completed'].map(function (s) {
            return '<option value="' + s + '"' + (t.status === s ? ' selected' : '') + '>' + s + '</option>';
          }).join('')
        + '</select><button type="button" class="btn btn-sm btn-outline-secondary" title="Update status with remarks" onclick="openTaskStatusModal(' + t.task_id + ', \'' + t.status + '\')"><i class="fas fa-comment-dots"></i></button></div></td></tr>';
    }).join('');
  }
  window.renderMyTasks = renderMyTasks;

  window.updateMyTaskStatus = async function (id, status, remarks) {
    try {
      await api('/tasks/' + id + '/status', {
        method: 'PATCH',
        body: JSON.stringify({ status: status, remarks: remarks || undefined })
      });
      toast('Task status updated to ' + status + '.');
      loadMyTasksPage();
      return true;
    } catch (e) { toast(e.message, true); loadMyTasksPage(); return false; }
  };

  // Status + optional remarks modal (Sofia, 2026-12-31): choosing a
  // status opens it so the teacher can add remarks for Task History;
  // cancelling restores the select to the saved status.
  var pendingStatusTaskId = null;
  window.openTaskStatusModal = function (id, status) {
    var modalEl = document.getElementById('taskStatusModal');
    if (!modalEl) { updateMyTaskStatus(id, status); return; }
    pendingStatusTaskId = id;
    var task = myTasks.find(function (t) { return t.task_id === id; });
    var nameEl = document.getElementById('taskStatusTaskName');
    if (nameEl) nameEl.textContent = task ? task.task_name : '';
    document.getElementById('taskStatusSelect').value = status;
    document.getElementById('taskStatusRemarks').value = '';
    new bootstrap.Modal(modalEl).show();
  };
  window.cancelTaskStatusModal = function () {
    pendingStatusTaskId = null;
    renderMyTasks(); // revert the select to the saved status
  };
  window.submitTaskStatusModal = async function (ev) {
    ev.preventDefault();
    if (!pendingStatusTaskId) return;
    var status = document.getElementById('taskStatusSelect').value;
    var remarks = document.getElementById('taskStatusRemarks').value.trim();
    var btn = document.getElementById('taskStatusSaveBtn');
    if (btn) btn.disabled = true;
    var okSave = await updateMyTaskStatus(pendingStatusTaskId, status, remarks);
    if (btn) btn.disabled = false;
    if (okSave) {
      pendingStatusTaskId = null;
      var inst = bootstrap.Modal.getInstance(document.getElementById('taskStatusModal'));
      if (inst) inst.hide();
    }
  };

  /* ================= boot ================= */
  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('tasksTableBody')) loadTasksPage();
    if (document.getElementById('historyTableBody')) loadTaskHistoryPage();
    if (document.getElementById('attTeachersBody')) loadAttendanceTaskPage();
    if (document.getElementById('myTasksBody')) loadMyTasksPage();
    var statusModal = document.getElementById('taskStatusModal');
    if (statusModal) {
      statusModal.addEventListener('hidden.bs.modal', function () {
        if (pendingStatusTaskId !== null) { pendingStatusTaskId = null; renderMyTasks(); }
      });
    }
  });
})();
