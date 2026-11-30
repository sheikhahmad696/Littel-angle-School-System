const jwt = require('jsonwebtoken');
const AuthModel = require('../models/auth.model');

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-here';

exports.login = async (req, res) => {
    try {
        const { username, password, role } = req.body;

        if (!username || !password) {
            return res.status(400).json({ success: false, message: 'Please provide username and password' });
        }

        const user = await AuthModel.findUserByEmailOrUsername(username);

        if (!user) {
            return res.status(401).json({ success: false, message: 'Invalid username or password' });
        }

        const isMatch = await AuthModel.verifyPassword(password, user.password);
        if (!isMatch) {
            return res.status(401).json({ success: false, message: 'Invalid username or password' });
        }

        if (role && user.role && user.role.toLowerCase() !== role.toLowerCase()) {
            return res.status(403).json({ success: false, message: `Access denied for role ${role}` });
        }

        const token = jwt.sign(
            { id: user.id, username: user.username, role: user.role, name: user.name, ref_id: user.ref_id },
            JWT_SECRET,
            { expiresIn: '24h' }
        );

        let redirectUrl = '/student/student-dashboard.html';
        if (user.role === 'admin') redirectUrl = '/admin/admin-dashboard.html';
        if (user.role === 'teacher') redirectUrl = '/teacher/teacher-dashboard.html';

        res.json({
            success: true,
            message: 'Login successful',
            token,
            user: {
                id: user.id,
                username: user.username,
                name: user.name,
                role: user.role,
                ref_id: user.ref_id
            },
            redirectUrl
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.register = async (req, res) => {
    try {
        const { username, email, password, role = 'student', name } = req.body;

        if (!username || !email || !password) {
            return res.status(400).json({ success: false, message: 'Username, email and password are required' });
        }

        const existing = await AuthModel.findUserByEmailOrUsername(email);
        if (existing) {
            return res.status(400).json({ success: false, message: 'User with this email or username already exists' });
        }

        const newUser = await AuthModel.createUser({ username, email, password, role, name });
        res.status(201).json({ success: true, message: 'Account registered successfully', user: newUser });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false, error: err.message });
    }
};

exports.me = (req, res) => {
    if (!req.user) {
        return res.status(401).json({ success: false, message: 'Not authenticated' });
    }
    res.json({ success: true, user: req.user });
};

exports.logout = (req, res) => {
    res.json({ success: true, message: 'Logged out successfully' });
};
