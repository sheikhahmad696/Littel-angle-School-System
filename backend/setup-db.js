const mysql = require('mysql2');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

console.log('================================================================');
console.log('  School Management System - Database Initializer');
console.log('================================================================');
console.log(`Host:     ${process.env.DB_HOST || 'localhost'}`);
console.log(`User:     ${process.env.DB_USER || 'root'}`);
console.log(`Port:     ${process.env.DB_PORT || 3306}`);
console.log(`Database: ${process.env.DB_NAME || 'student_management'}`);
console.log('----------------------------------------------------------------');

const host = process.env.DB_HOST || 'localhost';
const user = process.env.DB_USER || 'root';
const password = process.env.DB_PASSWORD || process.env.DB_PASS || 'admin';
const port = parseInt(process.env.DB_PORT || '3306');

const connection = mysql.createConnection({
    host,
    user,
    password,
    port,
    multipleStatements: true
});

connection.connect((err) => {
    if (err) {
        console.warn('⚠️  Could not connect to live MySQL:', err.message);
        console.log('\n💡 Note: The application includes a high-performance built-in Standalone');
        console.log('   Data Engine that activates automatically when MySQL is offline.');
        console.log('   You can still start and use the entire project with: npm start\n');
        process.exit(0);
    }

    console.log(' Connected to MySQL successfully!');
    console.log('📦 Creating database and executing schema...');

    const sqlPath = path.join(__dirname, 'database.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    connection.query(sql, (err, results) => {
        if (err) {
            console.error('❌ Error executing SQL schema:', err.message);
            process.exit(1);
        }

        console.log('✅ All tables and sample seed data initialized successfully!');
        console.log('\n🎉 You can now start the server:');
        console.log('   npm start');

        connection.end();
    });
});
