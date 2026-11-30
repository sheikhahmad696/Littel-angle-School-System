let teachers = JSON.parse(localStorage.getItem("teachers")) || [
  {name:"Sara", subject:"Math"}
];

function render() {
  let table = document.getElementById("table");
  table.innerHTML = "<tr><th>Name</th><th>Subject</th><th>Action</th></tr>";

  teachers.forEach((t,i)=>{
    table.innerHTML += `
      <tr>
        <td>${t.name}</td>
        <td>${t.subject}</td>
        <td><button onclick="del(${i})">Delete</button></td>
      </tr>`;
  });
}

function addTeacher() {
  let name = document.getElementById("name").value;
  let subject = document.getElementById("subject").value;

  teachers.push({name,subject});
  localStorage.setItem("teachers", JSON.stringify(teachers));
  render();
}

function del(i){
  teachers.splice(i,1);
  localStorage.setItem("teachers", JSON.stringify(teachers));
  render();
}


render();