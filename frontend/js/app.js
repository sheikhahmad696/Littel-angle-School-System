let students = JSON.parse(localStorage.getItem("students")) || [];
let teachers = JSON.parse(localStorage.getItem("teachers")) || [];
let classes = JSON.parse(localStorage.getItem("classes")) || [];

document.getElementById("studentCount").innerText = students.length;
document.getElementById("teacherCount").innerText = teachers.length;
document.getElementById("classCount").innerText = classes.length;