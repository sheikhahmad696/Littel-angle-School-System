// Vercel serverless entry point. Vercel routes /api/* here (see vercel.json).
require('dotenv').config();
const { createApp } = require('../src/app');
module.exports = createApp();
