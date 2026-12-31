const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { loginAdmin } = require('../controllers/adminController');
const { protect } = require("../middleware/authMiddleware");

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 attempts per window per IP
  standardHeaders: true, // Sets RateLimit-* headers used by AdminLogin.tsx
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again after 15 minutes." },
});

router.post('/login', loginLimiter, loginAdmin);

router.get("/dashboard", protect, (req, res) => {
    res.json({ message: `Welcome ${req.admin.username}` });
});

module.exports = router;