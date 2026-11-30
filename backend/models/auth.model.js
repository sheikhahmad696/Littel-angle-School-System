const db = require('../config/db');
const bcrypt = require('bcryptjs');

class AuthModel {
    static async findUserByEmailOrUsername(identifier) {
        const [rows] = await db.query(
            'SELECT * FROM users WHERE email = ? OR username = ?',
            [identifier, identifier]
        );
        return rows[0] || null;
    }

    static async createUser(userData) {
        const hashedPassword = bcrypt.hashSync(userData.password || 'password123', 10);
        const newUser = {
            ...userData,
            password: hashedPassword,
            created_at: new Date()
        };
        const [result] = await db.query('INSERT INTO users SET ?', [newUser]);
        return { id: result.insertId, username: newUser.username, role: newUser.role };
    }

    static async verifyPassword(plainPassword, hashedPassword) {
        if (!plainPassword || !hashedPassword) return false;
        // In case password in mock data is plain text
        if (plainPassword === hashedPassword) return true;
        try {
            return bcrypt.compareSync(plainPassword, hashedPassword);
        } catch (e) {
            return false;
        }
    }
}

// Backward compatibility
AuthModel.findUserByEmail = (email, cb) => db.query('SELECT * FROM users WHERE email = ?', [email], cb);
AuthModel.createUserCb = (userData, cb) => {
    const hashedPassword = bcrypt.hashSync(userData.password, 10);
    const newUser = { ...userData, password: hashedPassword };
    db.query('INSERT INTO users SET ?', newUser, cb);
};

module.exports = AuthModel;
