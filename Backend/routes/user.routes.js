import { Router } from 'express';
import * as userController from '../controllers/user.controller.js';
import { body } from 'express-validator';
import * as authMiddleware from '../middleware/auth.middleware.js';
import { loginLimiter, sendOtpLimiter, verifyOtpLimiter, passwordLimiter, adminLimiter, authLimiter } from '../middleware/rateLimiter.js';
import rateLimit from 'express-rate-limit';

const router = Router();

const leaderboardLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 leaderboard requests per windowMs
});

// Slightly higher limit for registration to reduce false positives
// during legitimate user signups (e.g., when users retry due to client-side
// behavior). Keep `sensitiveLimiter` unchanged for login and other sensitive
// endpoints to preserve stricter throttling there.
const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: parseInt(process.env.REGISTRATION_RATE_LIMIT_MAX || '12', 10),
  standardHeaders: true,
  legacyHeaders: false,
});

// Send OTP for password reset (used in Login.jsx)
router.post('/send-otp', sendOtpLimiter, userController.sendOtpController);

router.post('/register',
  body('firstName').isLength({ min: 2 }).withMessage('First name is required'),
  body('lastName').isLength({ min: 2 }).withMessage('Last name is required'),
  body('email').isEmail().withMessage('Email must be a valid email address'),
  body('password').isLength({ min: 8, max: 128 }).withMessage('Password must be at least 8 characters long'),
  body('googleApiKey').isLength({ min: 10 }).withMessage('Google API Key is required'),
  registrationLimiter,
  userController.createUserController
);

router.post('/verify-otp', verifyOtpLimiter, userController.verifyOtpController);

// Admin-only endpoint to fetch masked OTPs for debugging. Requires ADMIN_API_KEY header `x-admin-key`.
router.get('/admin/otp', adminLimiter, userController.adminGetOtpController);

// Dev-only raw OTP retrieval for local automated tests. Disabled in production.
router.get('/debug/raw-otp', adminLimiter, userController.debugGetRawOtpController);

router.post('/login',
  body('email').isEmail().withMessage('Email must be a valid email address'),
  body('password').isLength({ min: 3 }).withMessage('Password must be at least 3 characters long'),
  loginLimiter,
  userController.loginController
);

router.post('/reset-password', passwordLimiter, userController.resetPasswordController);
router.post('/update-password', passwordLimiter, authMiddleware.authResetPassword, userController.updatePasswordController);

router.get('/profile', authLimiter, authMiddleware.authUser, userController.profileController);

router.post('/logout', authLimiter, userController.logoutController);
// GET kept for older clients that still call it; prefer POST (CSRF protected).
router.get('/logout', authLimiter, userController.logoutController);

router.get('/all', authLimiter, authMiddleware.authUser, userController.getAllUsersController);

router.get('/leaderboard', leaderboardLimiter, userController.getLeaderboardController);

export default router;
