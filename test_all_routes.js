const http = require('http');

// Start the server in-process for testing
process.env.PORT = '5055';
const app = require('./backend/server');

const BASE_URL = 'http://localhost:5055';

function request(method, path, body = null) {
    return new Promise((resolve, reject) => {
        const url = new URL(path, BASE_URL);
        const options = {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            method: method,
            headers: {
                'Content-Type': 'application/json'
            }
        };

        const req = http.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                let parsed = null;
                try {
                    parsed = JSON.parse(data);
                } catch (e) {
                    parsed = data;
                }
                resolve({ status: res.statusCode, data: parsed, headers: res.headers });
            });
        });

        req.on('error', reject);

        if (body) {
            req.write(JSON.stringify(body));
        }
        req.end();
    });
}

async function runTests() {
    console.log('\n🧪 ================================================================');
    console.log('   RUNNING COMPREHENSIVE API & ROUTE TEST SUITE');
    console.log('================================================================\n');

    let passed = 0;
    let failed = 0;

    async function test(name, fn) {
        try {
            await fn();
            console.log(`  \x1b[32m✔ PASS\x1b[0m: ${name}`);
            passed++;
        } catch (err) {
            console.log(`  \x1b[31m✖ FAIL\x1b[0m: ${name} -> ${err.message}`);
            failed++;
        }
    }

    // 1. Health
    await test('Health check endpoint returns 200 OK', async () => {
        const res = await request('GET', '/api/health');
        if (res.status !== 200 || res.data.status !== 'OK') throw new Error(`Status: ${res.status}`);
    });

    // 2. Dashboard
    await test('Dashboard summary returns stats', async () => {
        const res = await request('GET', '/api/dashboard/summary');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 3. Students
    await test('GET /api/students returns student list', async () => {
        const res = await request('GET', '/api/students');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/students/stats returns student statistics', async () => {
        const res = await request('GET', '/api/students/stats');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/students/:id returns single student', async () => {
        const res = await request('GET', '/api/students/ST001');
        if (res.status !== 200 || !res.data.success || !res.data.data) throw new Error(`Status: ${res.status}`);
    });

    await test('POST /api/students creates a new student', async () => {
        const newStudent = {
            name: 'Test Student',
            class: '5A',
            roll_no: '9999',
            parent_name: 'Test Parent',
            contact: '+92 300 0000000'
        };
        const res = await request('POST', '/api/students', newStudent);
        if (res.status !== 201 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 4. Teachers
    await test('GET /api/teachers returns teacher list', async () => {
        const res = await request('GET', '/api/teachers');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/teachers/stats returns teacher stats', async () => {
        const res = await request('GET', '/api/teachers/stats');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    await test('POST /api/teachers creates a new teacher', async () => {
        const res = await request('POST', '/api/teachers', {
            name: 'New Test Teacher',
            email: 'test.teacher@school.edu',
            phone: '+92 300 5554433',
            department: 'Computer Science'
        });
        if (res.status !== 201 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 5. Classes
    await test('GET /api/classes returns classes list', async () => {
        const res = await request('GET', '/api/classes');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('POST /api/classes creates a new class', async () => {
        const res = await request('POST', '/api/classes', {
            class_name: '9A',
            grade_level: 'Grade 9',
            section: 'A',
            capacity: 35
        });
        if (res.status !== 201 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 6. Subjects
    await test('GET /api/subjects returns subjects list', async () => {
        const res = await request('GET', '/api/subjects');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    // 7. Exams
    await test('GET /api/exams returns exams list', async () => {
        const res = await request('GET', '/api/exams');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    // 8. Fees
    await test('GET /api/fees returns fee vouchers list', async () => {
        const res = await request('GET', '/api/fees');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/fees/stats returns fee stats', async () => {
        const res = await request('GET', '/api/fees/stats');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 9. Attendance
    await test('GET /api/attendance/students returns student attendance', async () => {
        const res = await request('GET', '/api/attendance/students');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/attendance/teachers returns teacher attendance', async () => {
        const res = await request('GET', '/api/attendance/teachers');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/attendance/stats returns attendance stats', async () => {
        const res = await request('GET', '/api/attendance/stats');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 10. Payroll
    await test('GET /api/payroll returns staff payroll records', async () => {
        const res = await request('GET', '/api/payroll');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/payroll/stats returns payroll stats', async () => {
        const res = await request('GET', '/api/payroll/stats');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 11. Academic Year
    await test('GET /api/academic-year returns academic years', async () => {
        const res = await request('GET', '/api/academic-year');
        if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Status: ${res.status}`);
    });

    await test('GET /api/academic-year/current returns current active year', async () => {
        const res = await request('GET', '/api/academic-year/current');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 12. Auth
    await test('POST /api/auth/login logs in admin successfully', async () => {
        const res = await request('POST', '/api/auth/login', {
            username: 'admin',
            password: 'password123',
            role: 'admin'
        });
        if (res.status !== 200 || !res.data.success || !res.data.token) throw new Error(`Status: ${res.status}, msg: ${res.data.message}`);
    });

    await test('POST /api/auth/login logs in student successfully', async () => {
        const res = await request('POST', '/api/auth/login', {
            username: 'ali.khan',
            password: 'password123',
            role: 'student'
        });
        if (res.status !== 200 || !res.data.success || !res.data.token) throw new Error(`Status: ${res.status}, msg: ${res.data.message}`);
    });

    // 13. Settings
    await test('GET /api/settings returns school configuration', async () => {
        const res = await request('GET', '/api/settings');
        if (res.status !== 200 || !res.data.success) throw new Error(`Status: ${res.status}`);
    });

    // 14. Static Portals Serving
    await test('GET / serves Portal Landing Hub HTML', async () => {
        const res = await request('GET', '/');
        if (res.status !== 200 || typeof res.data !== 'string' || !res.data.includes('The Little Angel School')) {
            throw new Error(`Status: ${res.status}`);
        }
    });

    await test('GET /admin redirects to /admin/admin-dashboard.html', async () => {
        const res = await request('GET', '/admin');
        if (res.status !== 302 || res.headers.location !== '/admin/admin-dashboard.html') {
            throw new Error(`Status: ${res.status}, location: ${res.headers.location}`);
        }
    });

    await test('GET /teacher redirects to /teacher/teacher-dashboard.html', async () => {
        const res = await request('GET', '/teacher');
        if (res.status !== 302 || res.headers.location !== '/teacher/teacher-dashboard.html') {
            throw new Error(`Status: ${res.status}, location: ${res.headers.location}`);
        }
    });

    await test('GET /student redirects to /student/student-dashboard.html', async () => {
        const res = await request('GET', '/student');
        if (res.status !== 302 || res.headers.location !== '/student/student-dashboard.html') {
            throw new Error(`Status: ${res.status}, location: ${res.headers.location}`);
        }
    });

    await test('GET /school/index.html serves School website', async () => {
        const res = await request('GET', '/school/index.html');
        if (res.status !== 200 || typeof res.data !== 'string') {
            throw new Error(`Status: ${res.status}`);
        }
    });

    console.log('\n================================================================');
    console.log(`  TEST RESULTS: ${passed} PASSED, ${failed} FAILED (TOTAL: ${passed + failed})`);
    console.log('================================================================\n');

    process.exit(failed > 0 ? 1 : 0);
}

// Give server time to listen
setTimeout(runTests, 500);
