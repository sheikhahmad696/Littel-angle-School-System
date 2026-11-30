// js/dashboard.js - Student Dashboard Data Loader
const API_URL = (typeof window !== 'undefined' && window.location.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file'))
    ? window.location.origin + '/api'
    : 'http://localhost:5000/api';

// Current Student ID (from session or default)
let currentStudentId = 'ST001';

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

async function getFees() {
    try {
        const response = await fetch(`${API_URL}/fees`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching fees:', error);
        return [];
    }
}

async function getStudentAttendance() {
    try {
        const response = await fetch(`${API_URL}/attendance/students`);
        const data = await response.json();
        return Array.isArray(data) ? data : (data.data || []);
    } catch (error) {
        console.error('Error fetching attendance:', error);
        return [];
    }
}

async function loadDashboardData() {
    try {
        const [subjects, exams, fees, attendance] = await Promise.all([
            getSubjects(),
            getExams(),
            getFees(),
            getStudentAttendance()
        ]);
        
        updateDashboardUI(subjects, exams, fees, attendance);
    } catch (error) {
        console.error('Error loading dashboard:', error);
    }
}

function updateDashboardUI(subjects, exams, fees, attendance) {
    const statCards = document.querySelectorAll('.stat-card');
    if (statCards.length >= 4) {
        const h3_0 = statCards[0].querySelector('h3');
        if (h3_0) h3_0.textContent = subjects.length || 6;
        
        const upcomingExams = exams.filter(e => e.status === 'Scheduled' || new Date(e.exam_date) > new Date());
        const h3_1 = statCards[1].querySelector('h3');
        if (h3_1) h3_1.textContent = upcomingExams.length || exams.length || 3;
        
        const pendingFees = fees.filter(f => f.status === 'Pending');
        const totalPending = pendingFees.reduce((sum, f) => sum + (parseFloat(f.amount) || 0), 0);
        const h3_2 = statCards[2].querySelector('h3');
        if (h3_2) h3_2.textContent = `PKR ${totalPending || 5000}`;
        
        const presentCount = attendance.filter(a => String(a.status).toLowerCase() === 'present').length;
        const percentage = attendance.length > 0 ? Math.round((presentCount / attendance.length) * 100) : 92;
        const h3_3 = statCards[3].querySelector('h3');
        if (h3_3) h3_3.textContent = `${percentage}%`;
        
        const progressBar = statCards[3].querySelector('.progress-bar-red, .progress-bar');
        if (progressBar) progressBar.style.width = `${percentage}%`;
    }
}

document.addEventListener('DOMContentLoaded', loadDashboardData);
