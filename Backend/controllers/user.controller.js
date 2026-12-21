import mongoose from 'mongoose';
import response from '../utils/response.js';
import userModel from '../models/user.model.js';
import * as userService from '../services/user.service.js';
import { validationResult } from 'express-validator';
import redisClient from '../services/redis.service.js';
import { normalizeEmail } from '../utils/email.js';
import { logger } from '../utils/logger.js';
import { secureCompare } from '../utils/security.js';
import { verifyRecaptchaToken } from '../utils/captcha.js';

const isProd = () => process.env.NODE_ENV === 'production';

const authCookieOptions = () => ({
    httpOnly: true,
    secure: isProd(),
    sameSite: isProd() ? 'None' : 'Lax',
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
});

/** Map service errors (which carry a status) to responses; anything else is a 500. */
const sendError = (res, err, label) => {
    if (err && err.status && err.status < 500) {
        return res.status(err.status).json({ message: err.message, error: err.message });
    }
    logger.error(`${label} error:`, err && err.message ? err.message : err);
    return res.status(500).json({ message: 'Internal server error', error: 'Internal server error' });
};

const bearerOrCookieToken = (req) =>
    (req.cookies && req.cookies.token) || (req.headers.authorization ? req.headers.authorization.split(' ')[1] : null);

// Send OTP for password reset (used in Login.jsx)
export const sendOtpController = async (req, res) => {
    try {
        const result = await userService.sendOtp(req.body && req.body.email);
        return res.status(200).json(result);
    } catch (err) {
        return sendError(res, err, 'sendOtpController');
    }
};

export const getLeaderboardController = async (req, res) => {
    try {
        const users = await userService.getLeaderboard();
        return response.success(res, { users });
    } catch (err) {
        logger.error('getLeaderboardController error:', err);
        return response.error(res, 'Internal server error');
    }
};

export const createUserController = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return response.error(res, 'Validation failed', 400, errors.array());

    try {
        const captchaValid = await verifyRecaptchaToken(req.body && req.body.recaptchaToken, req.ip);
        if (!captchaValid) return res.status(403).json({ error: 'reCAPTCHA verification failed' });
        const result = await userService.registerUser(req.body);
        return res.status(201).json({ message: result.message, email: result.email });
    } catch (err) {
        if (err && err.status === 409) {
            return res.status(409).json({ message: 'Email already registered. Please login to your existing account.' });
        }
        if (err && (err.code === 11000 || err.name === 'MongoServerError') && err.keyValue && err.keyValue.email) {
            return res.status(409).json({ message: 'Email already registered. Please login to your existing account.' });
        }
        return sendError(res, err, 'createUserController');
    }
};

// OTP verification for registration (email) and password reset (email); userId kept for older clients.
export const verifyOtpController = async (req, res) => {
    try {
        const { userId, email, otp } = req.body || {};
        if ((!userId && !email) || !otp) return res.status(400).json({ message: 'User ID or email and OTP required' });
        const result = await userService.verifyOtp({ userId, email, otp: typeof otp === 'string' ? otp : String(otp) });
        // Only a full login token (not a password-reset token) becomes a session cookie.
        if (result.token && result.message === 'Verified successfully') {
            res.cookie('token', result.token, authCookieOptions());
        }
        return res.status(200).json(result);
    } catch (err) {
        return sendError(res, err, 'verifyOtpController');
    }
};

// Admin-only: retrieve masked OTP for debugging. Requires `ADMIN_API_KEY`
export const adminGetOtpController = async (req, res) => {
    try {
        const adminKey = req.get('x-admin-key');
        if (!process.env.ADMIN_API_KEY) return res.status(403).json({ message: 'Admin API key not configured on server' });
        if (!adminKey || !secureCompare(adminKey, process.env.ADMIN_API_KEY)) return res.status(403).json({ message: 'Forbidden' });

        const { email, userId } = req.query;
        if (!email && !userId) return res.status(400).json({ message: 'Provide email or userId' });
        if (userId && (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId))) return res.status(400).json({ message: 'Invalid userId' });
        if (email && !normalizeEmail(email).isValid) return res.status(400).json({ message: 'Valid email is required' });

        const result = await userService.adminGetOtp(adminKey, { email, userId });
        logger.info('admin-otp-audit', JSON.stringify({ timestamp: new Date().toISOString(), requesterIp: req.ip, queried: { email: result.email, userId: result.userId } }));
        return res.status(200).json(result);
    } catch (err) {
        if (err && err.message === 'User not found') return res.status(404).json({ message: 'User not found' });
        logger.error('adminGetOtpController error:', err);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

// Development-only endpoint to retrieve a raw OTP for automated E2E tests.
// MUST NEVER be enabled in production (hard-disabled below).
export const debugGetRawOtpController = async (req, res) => {
    try {
        if (process.env.NODE_ENV === 'production') return res.status(403).json({ message: 'Disabled in production' });

        const adminKey = req.get('x-admin-key');
        if (!process.env.ADMIN_API_KEY) return res.status(403).json({ message: 'Admin API key not configured on server' });
        if (!adminKey || !secureCompare(adminKey, process.env.ADMIN_API_KEY)) return res.status(403).json({ message: 'Forbidden' });

        const { email, userId } = req.query;
        if (!email && !userId) return res.status(400).json({ message: 'Provide email or userId' });

        let user;
        if (userId) {
            if (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId)) return res.status(400).json({ message: 'Invalid userId' });
            user = await userModel.findById(userId).select('+otp +resetPasswordOtp');
        } else {
            const { value: normalizedEmail, isValid } = normalizeEmail(email);
            if (!isValid) return res.status(400).json({ message: 'Valid email is required' });
            user = await userModel.findOne({ email: normalizedEmail }).select('+otp +resetPasswordOtp');
            if (!user) {
                const pendingJson = await redisClient.get(`pending:registration:${normalizedEmail}`);
                if (pendingJson) {
                    const pending = JSON.parse(pendingJson);
                    user = { _id: null, email: normalizedEmail, otp: pending.otp };
                }
            }
        }

        if (!user) return res.status(404).json({ message: 'User not found' });
        return res.status(200).json({ userId: user._id, email: user.email, otp: user.resetPasswordOtp || user.otp });
    } catch (err) {
        logger.error('debugGetRawOtpController error:', err);
        return res.status(500).json({ message: 'Internal server error' });
    }
};

export const loginController = async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return response.error(res, 'Validation failed', 400, errors.array());

    try {
        const captchaValid = await verifyRecaptchaToken(req.body && req.body.recaptchaToken, req.ip);
        if (!captchaValid) return res.status(403).json({ error: 'reCAPTCHA verification failed' });
        const { email, password } = req.body;
        const result = await userService.loginUser(email, password);
        res.cookie('token', result.token, authCookieOptions());
        return response.success(res, result, 'Login successful');
    } catch (err) {
        if (err && err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
        logger.error('loginController error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const profileController = async (req, res) => {
    return response.success(res, { user: req.user });
};

export const logoutController = async (req, res) => {
    try {
        const token = bearerOrCookieToken(req);
        if (token) await redisClient.set(token, 'logout', 'EX', 60 * 60 * 24);
        res.cookie('token', '', { expires: new Date(0), httpOnly: true, secure: isProd(), sameSite: isProd() ? 'None' : 'Lax' });
        return response.success(res, null, 'Logged out successfully');
    } catch (err) {
        logger.error('logoutController error:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
};

export const getAllUsersController = async (req, res) => {
    try {
        const allUsers = await userService.getAllUsers({ userId: req.user._id });
        const usersWithNames = allUsers.map(u => ({ _id: u._id, firstName: u.firstName, lastName: u.lastName }));
        return response.success(res, { users: usersWithNames });
    } catch (err) {
        logger.error('getAllUsersController error:', err);
        res.status(400).json({ error: 'Unable to fetch users' });
    }
};

export const updatePasswordController = async (req, res) => {
    try {
        const { newPassword } = req.body || {};
        const result = await userService.updatePassword(req.user.email, newPassword);
        // A reset token is single-use: blacklist it for the rest of its lifetime.
        const authHeader = req.headers.authorization;
        const token = authHeader && authHeader.split(' ')[1];
        if (token) {
            try { await redisClient.set(token, 'used', 'EX', 15 * 60); } catch (e) { logger.warn('Failed to blacklist reset token:', e && e.message); }
        }
        return response.success(res, result);
    } catch (err) {
        return sendError(res, err, 'updatePasswordController');
    }
};

export const resetPasswordController = async (req, res) => {
    try {
        const { email, password, otp } = req.body || {};
        await userService.resetPasswordWithOtp({ email, otp, password });
        return response.success(res, null, 'Password reset successfully');
    } catch (err) {
        return sendError(res, err, 'resetPasswordController');
    }
};
