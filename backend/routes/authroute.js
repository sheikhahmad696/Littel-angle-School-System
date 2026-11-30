const express = require('express');
const router = express.Router();
const authController = require('../controllers/authcontroller');
const { verifyToken } = require('../middlewares/auth.middleware');

router.post('/login', authController.login);
router.post('/register', authController.register);
router.post('/signup', authController.register);
router.get('/me', verifyToken, authController.me);
router.post('/logout', authController.logout);

module.exports = router;
