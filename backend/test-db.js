const mysql = require('mysql2');
require('dotenv').config();

const passwords = [
  '',  // blank password (XAMPP default)
  'root',  // common password
  'password',  // another common
  'mysql',  // another
  process.env.DB_PASS  // your .env password
];

console.log('🔍 Testing MySQL connections with different passwords...\n');

function testConnection(password, index) {
  const connection = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: password,
    port: 3306
  });
  
  connection.connect((err) => {
    if (err) {
      console.log(`❌ Password "${password || '(blank)'}" - Failed`);
    } else {
      console.log(`✅ SUCCESS! Password is: "${password || '(blank)'}"`);
      console.log('\n📝 Add this to your .env file:');
      console.log(`DB_PASS=${password}`);
      connection.end();
      process.exit(0);
    }
    
    // Last password tested
    if (index === passwords.length - 1) {
      console.log('\n❌ Could not connect with any common password');
      console.log('\n💡 Try these solutions:');
      console.log('1. Reset MySQL root password (see instructions below)');
      console.log('2. If using XAMPP, make sure MySQL is started in XAMPP Control Panel');
      console.log('3. Check if MySQL is running on port 3306');
    }
  });
}

passwords.forEach((pass, index) => {
  setTimeout(() => testConnection(pass, index), index * 1000);
});