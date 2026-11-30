// API Base URL - Dynamically detects current server or falls back to port 5000
const API_URL = (typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file'))
    ? window.location.origin + '/api'
    : 'http://localhost:5000/api';

// Current Student ID (from session or default)
let currentStudentId = 1;

// ==================== STUDENT APIs ====================
async function getStudents(filters = {}) {
    try {
        let url = `${API_URL}/students`;
        const params = new URLSearchParams(filters);
        if (params.toString()) url += `?${params.toString()}`;
        const response = await fetch(url);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching students:', error);
        return [];
    }
}

async function getStudentById(id) {
    try {
        const response = await fetch(`${API_URL}/students/${id}`);
        const data = await response.json();
        return data.data || data;
    } catch (error) {
        console.error('Error fetching student:', error);
        return null;
    }
}

async function getStudentStats() {
    try {
        const response = await fetch(`${API_URL}/students/stats`);
        const data = await response.json();
        return data.data || data;
    } catch (error) {
        console.error('Error fetching student stats:', error);
        return null;
    }
}

// ==================== TEACHER APIs ====================
async function getTeachers(filters = {}) {
    try {
        let url = `${API_URL}/teachers`;
        const params = new URLSearchParams(filters);
        if (params.toString()) url += `?${params.toString()}`;
        const response = await fetch(url);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching teachers:', error);
        return [];
    }
}

async function getTeacherById(id) {
    try {
        const response = await fetch(`${API_URL}/teachers/${id}`);
        const data = await response.json();
        return data.data || data;
    } catch (error) {
        console.error('Error fetching teacher:', error);
        return null;
    }
}

// ==================== EXAM APIs ====================
async function getExams() {
    try {
        const response = await fetch(`${API_URL}/exams`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching exams:', error);
        return [];
    }
}

async function addExam(examData) {
    try {
        const response = await fetch(`${API_URL}/exams`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(examData)
        });
        return await response.json();
    } catch (error) {
        console.error('Error adding exam:', error);
        return null;
    }
}

// ==================== ATTENDANCE APIs ====================
async function getStudentAttendance(studentId = null) {
    try {
        let url = `${API_URL}/attendance/students`;
        if (studentId) url += `?student_id=${studentId}`;
        const response = await fetch(url);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching student attendance:', error);
        return [];
    }
}

async function getTeacherAttendance(teacherId = null) {
    try {
        let url = `${API_URL}/attendance/teachers`;
        if (teacherId) url += `?teacher_id=${teacherId}`;
        const response = await fetch(url);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching teacher attendance:', error);
        return [];
    }
}

async function markAttendance(attendanceData) {
    try {
        const response = await fetch(`${API_URL}/attendance/students`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(attendanceData)
        });
        return await response.json();
    } catch (error) {
        console.error('Error marking attendance:', error);
        return null;
    }
}

// ==================== FEE APIs ====================
async function getFees(studentId = null) {
    try {
        let url = `${API_URL}/fees`;
        if (studentId) url += `?student_id=${studentId}`;
        const response = await fetch(url);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching fees:', error);
        return [];
    }
}

async function addFee(feeData) {
    try {
        const response = await fetch(`${API_URL}/fees`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(feeData)
        });
        return await response.json();
    } catch (error) {
        console.error('Error adding fee:', error);
        return null;
    }
}

// ==================== SUBJECT APIs ====================
async function getSubjects() {
    try {
        const response = await fetch(`${API_URL}/subjects`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching subjects:', error);
        return [];
    }
}

// ==================== CLASS APIs ====================
async function getClasses() {
    try {
        const response = await fetch(`${API_URL}/classes`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching classes:', error);
        return [];
    }
}

// ==================== PAYROLL APIs ====================
async function getPayroll() {
    try {
        const response = await fetch(`${API_URL}/payroll`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching payroll:', error);
        return [];
    }
}

// ==================== DASHBOARD SUMMARY API ====================
async function getDashboardSummary() {
    try {
        const response = await fetch(`${API_URL}/dashboard/summary`);
        const data = await response.json();
        return data.data || data;
    } catch (error) {
        console.error('Error fetching dashboard summary:', error);
        return null;
    }
}
