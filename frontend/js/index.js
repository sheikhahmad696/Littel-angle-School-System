let currentPage = '';

const dataStore = {
  student: JSON.parse(localStorage.getItem('student')) || [
    {name: 'Ali', email: 'ali@gmail.com'}
  ],
  teacher: JSON.parse(localStorage.getItem('teacher')) || [
    {name: 'Sara', subject: 'Math'}
  ],
  class: JSON.parse(localStorage.getItem('class')) || [
    {name: 'BSCS', section: 'A'}
  ]
};

function loadPage(page) {
  currentPage = page;
  document.getElementById('pageTitle').innerText = page.toUpperCase();
  renderForm(page);
  renderTable(page);
}

function renderForm(page) {
  let formHTML = '';

  if (page === 'student') {
    formHTML = `
      <input id="name" placeholder="Name">
      <input id="email" placeholder="Email">
      <button onclick="saveData()">Save</button>
    `;
  }

  if (page === 'teacher') {
    formHTML = `
      <input id="name" placeholder="Name">
      <input id="subject" placeholder="Subject">
      <button onclick="saveData()">Save</button>
    `;
  }

  if (page === 'class') {
    formHTML = `
      <input id="name" placeholder="Class Name">
      <input id="section" placeholder="Section">
      <button onclick="saveData()">Save</button>
    `;
  }

  document.getElementById('formContainer').innerHTML = formHTML;
}

function saveData() {
  let obj = {};
  const inputs = document.querySelectorAll('#formContainer input');

  inputs.forEach(input => {
    obj[input.id] = input.value;
  });

  dataStore[currentPage].push(obj);
  localStorage.setItem(currentPage, JSON.stringify(dataStore[currentPage]));

  renderTable(currentPage);
}

function renderTable(page) {
  let tableHTML = '<table border="1"><tr>';

  const data = dataStore[page];

  if (data.length === 0) return;

  Object.keys(data[0]).forEach(key => {
    tableHTML += `<th>${key}</th>`;
  });

  tableHTML += '</tr>';

  data.forEach(row => {
    tableHTML += '<tr>';
    Object.values(row).forEach(val => {
      tableHTML += `<td>${val}</td>`;
    });
    tableHTML += '</tr>';
  });

  tableHTML += '</table>';

  document.getElementById('tableContainer').innerHTML = tableHTML;
}

function toggleTheme() {
  document.body.classList.toggle('dark');
}

// default load
loadPage('student');