let students = JSON.parse(localStorage.getItem("students")) || [
  {name:"Ali", email:"ali@gmail.com"}
];

function render() {
  let table = document.getElementById("table");
  table.innerHTML = "<tr><th>Name</th><th>Email</th><th>Action</th></tr>";

  students.forEach((s,i)=>{
    table.innerHTML += `
      <tr>
        <td>${s.name}</td>
        <td>${s.email}</td>
        <td><button onclick="del(${i})">Delete</button></td>
      </tr>`;
  });
}

function addStudent() {
  let name = document.getElementById("name").value;
  let email = document.getElementById("email").value;

  students.push({name,email});
  localStorage.setItem("students", JSON.stringify(students));
  render();
}

function del(i){
  students.splice(i,1);
  localStorage.setItem("students", JSON.stringify(students));
  render();
}

render();