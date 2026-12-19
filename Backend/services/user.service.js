import userModel from '../models/user.model.js';
import projectModel from '../models/project.model.js';
import redisClient from './redis.service.js';
import { normalizeEmail } from '../utils/email.js';
import { generateOTP } from '../utils/otp.js';
import { sendMailWithRetry } from '../utils/mailer.js';
import { getPasswordResetHtml } from '../utils/templates.js';
import { logger } from '../utils/logger.js';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { secureCompare } from '../utils/security.js';
import { encryptSecret, decryptSecret } from '../utils/encryption.js';

/** Error carrying an HTTP status so controllers can map it without guessing. */
export class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
    }
}

const OTP_LENGTH = 7;
const MAX_OTP_ATTEMPTS = () => parseInt(process.env.OTP_MAX_ATTEMPTS || '5', 10);
const OTP_ATTEMPT_WINDOW_SECONDS = 15 * 60;
const RESET_OTP_TTL_MS = () => parseInt(process.env.RESET_OTP_TTL_SECONDS || '600', 10) * 1000;
const pendingKeyFor = (email) => `pending:registration:${email}`;
const attemptsKeyFor = (id) => `otp:attempts:${id}`;

const fromAddress = () => process.env.SMTP_FROM || 'ChatRaj <no-reply@chatraj.com>';

// ---- OTP attempt limiting (fails open if Redis is unavailable) -------------
async function assertNotLocked(id) {
    try {
        const n = Number(await redisClient.get(attemptsKeyFor(id))) || 0;
        if (n >= MAX_OTP_ATTEMPTS()) {
            throw new HttpError(429, 'Too many invalid attempts. Please request a new OTP.');
        }
    } catch (err) {
        if (err instanceof HttpError) throw err;
        logger.warn('OTP attempt check failed:', err && err.message ? err.message : err);
    }
}
async function recordFailure(id) {
    try {
        const n = await redisClient.incr(attemptsKeyFor(id));
        if (n === 1) await redisClient.expire(attemptsKeyFor(id), OTP_ATTEMPT_WINDOW_SECONDS);
    } catch (err) {
        logger.warn('OTP attempt record failed:', err && err.message ? err.message : err);
    }
}
async function clearFailures(id) {
    try { await redisClient.del(attemptsKeyFor(id)); } catch (err) { /* ignore */ }
}

const otpMatches = (stored, supplied) =>
    typeof stored === 'string' && stored.length > 0 && typeof supplied === 'string' && secureCompare(stored, supplied);

/** Strip every secret field before a user document leaves the service. */
export const toPublicUser = (doc) => {
    const obj = doc && typeof doc.toObject === 'function' ? doc.toObject() : { ...(doc || {}) };
    delete obj.password;
    delete obj.googleApiKey;
    delete obj.otp;
    delete obj.resetPasswordOtp;
    delete obj.otpExpiresAt;
    return obj;
};

// ---- Email -----------------------------------------------------------------
const sendOtpEmail = async (email, otp, purpose = 'registration') => {
    if (process.env.NODE_ENV === 'test') return;
    const isReset = purpose === 'reset';
    const minutes = Math.round((isReset ? RESET_OTP_TTL_MS() : parseInt(process.env.REGISTRATION_OTP_TTL_SECONDS || '900', 10) * 1000) / 60000);
    await sendMailWithRetry({
        from: fromAddress(),
        to: email,
        subject: isReset ? 'Your ChatRaj password reset code' : 'Your ChatRaj OTP Verification',
        text: `${isReset ? 'Use this code to reset your ChatRaj password' : 'Welcome to ChatRaj! Use this code to activate your account'}:\n\n${otp}\n\nThis code expires in ${minutes} minutes. If you did not request it, you can ignore this email.`,
    });
};

/** Best-effort background retries for a pending registration whose first email failed. */
function scheduleBackgroundResend(email) {
    const maxAttempts = parseInt(process.env.REGISTRATION_SEND_RETRY_ATTEMPTS || '5', 10);
    const initialBackoff = parseInt(process.env.REGISTRATION_SEND_RETRY_BACKOFF_MS || '2000', 10);
    const key = pendingKeyFor(email);
    const attempt = async (n) => {
        if (n > maxAttempts) {
            logger.error(`Background resend exhausted for ${email}`);
            return;
        }
        try {
            const json = await redisClient.get(key);
            if (!json) return; // verified or expired meanwhile
            const pending = JSON.parse(json);
            await sendOtpEmail(pending.email, pending.otp);
            pending.lastSentAt = Date.now();
            pending.sentCount = (pending.sentCount || 0) + 1;
            await redisClient.set(key, JSON.stringify(pending), 'KEEPTTL');
            logger.info(`Background resend succeeded for ${email}`);
        } catch (err) {
            logger.error('Background resend attempt failed:', err && err.message ? err.message : err);
            const t = setTimeout(() => attempt(n + 1), initialBackoff * Math.pow(2, n - 1));
            if (typeof t.unref === 'function') t.unref();
        }
    };
    const t = setTimeout(() => attempt(1), 0);
    if (typeof t.unref === 'function') t.unref();
}

// ---- Registration ----------------------------------------------------------
export const registerUser = async (userData) => {
    const { firstName, lastName, email, password, googleApiKey } = userData;
    const { value: normalizedEmail, isValid } = normalizeEmail(email);
    if (!isValid) throw new HttpError(400, 'Valid email is required');

    const existing = await userModel.findOne({ email: normalizedEmail }).select('+isVerified');
    if (existing && existing.isVerified) throw new HttpError(409, 'Email already registered');
    if (existing && !existing.isVerified) await userModel.deleteOne({ _id: existing._id });

    const hashedPassword = await userModel.hashPassword(password);
    const otp = generateOTP(OTP_LENGTH);
    const pending = { firstName, lastName, email: normalizedEmail, passwordHash: hashedPassword, googleApiKey: encryptSecret(googleApiKey), otp, createdAt: Date.now() };

    const ttl = parseInt(process.env.REGISTRATION_OTP_TTL_SECONDS || '900', 10);
    await redisClient.set(pendingKeyFor(normalizedEmail), JSON.stringify(pending), 'EX', ttl);
    await clearFailures(normalizedEmail);

    try {
        await sendOtpEmail(normalizedEmail, otp);
        return { message: 'OTP sent to email. Please verify.', email: normalizedEmail, queued: false };
    } catch (err) {
        logger.error('sendOtpEmail error (will retry in background):', err && err.message ? err.message : err);
        scheduleBackgroundResend(normalizedEmail);
        return {
            message: 'OTP delivery queued. If you do not receive the email shortly, please check spam or try again.',
            email: normalizedEmail,
            queued: true,
        };
    }
};

// ---- Password-reset OTP ----------------------------------------------------
/** Always resolves with the same message so callers cannot probe which emails exist. */
export const sendOtp = async (email) => {
    const { value: normalizedEmail, isValid } = normalizeEmail(email);
    if (!isValid) throw new HttpError(400, 'Valid email is required');
    const generic = { message: 'OTP sent to email.' };

    const user = await userModel.findOne({ email: normalizedEmail });
    if (!user) return generic;

    const otp = generateOTP(OTP_LENGTH);
    if (user.isVerified) {
        user.resetPasswordOtp = otp;
        user.otpExpiresAt = new Date(Date.now() + RESET_OTP_TTL_MS());
    } else {
        user.otp = otp;
    }
    await user.save();
    await clearFailures(normalizedEmail);
    await sendOtpEmail(user.email, otp, user.isVerified ? 'reset' : 'registration');
    return generic;
};

const signResetToken = (email) =>
    jwt.sign({ email, purpose: 'password-reset' }, process.env.JWT_SECRET, { expiresIn: '15m' });

const resetOtpIsValid = (user, otp) =>
    user.isVerified &&
    otpMatches(user.resetPasswordOtp, otp) &&
    user.otpExpiresAt instanceof Date && user.otpExpiresAt.getTime() > Date.now();

// ---- OTP verification (registration + password reset) ----------------------
export const verifyOtp = async ({ userId, email, otp }) => {
    // Legacy path (clients that verify by userId).
    if (userId) {
        if (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId)) throw new HttpError(400, 'Invalid User ID');
        if (typeof otp !== 'string' || !otp) throw new HttpError(400, 'User ID or email and OTP required');
        const lockId = `uid:${userId}`;
        await assertNotLocked(lockId);
        const user = await userModel.findById(userId).select('+otp');
        if (!user) throw new HttpError(404, 'User not found');
        if (!otpMatches(user.otp, otp)) {
            await recordFailure(lockId);
            throw new HttpError(401, 'Invalid OTP');
        }
        user.isVerified = true;
        user.otp = undefined;
        await user.save();
        await clearFailures(lockId);
        return { message: 'Verified successfully', token: await user.generateJWT(), user: toPublicUser(user) };
    }

    if (typeof otp !== 'string' || !otp) throw new HttpError(400, 'User ID or email and OTP required');
    const { value: normalizedEmail, isValid } = normalizeEmail(email);
    if (!isValid) throw new HttpError(400, 'Valid email is required');
    await assertNotLocked(normalizedEmail);

    const user = await userModel.findOne({ email: normalizedEmail }).select('+otp +resetPasswordOtp +otpExpiresAt');

    if (user) {
        if (resetOtpIsValid(user, otp)) {
            user.resetPasswordOtp = undefined;
            user.otpExpiresAt = undefined;
            await user.save();
            await clearFailures(normalizedEmail);
            return { message: 'OTP verified successfully', token: signResetToken(user.email), user: toPublicUser(user) };
        }
        if (!user.isVerified && otpMatches(user.otp, otp)) {
            user.isVerified = true;
            user.otp = undefined;
            await user.save();
            await clearFailures(normalizedEmail);
            return { message: 'Verified successfully', token: await user.generateJWT(), user: toPublicUser(user) };
        }
        await recordFailure(normalizedEmail);
        throw new HttpError(401, 'Invalid OTP');
    }

    // No DB user: this may be a pending registration held in Redis.
    const pendingKey = pendingKeyFor(normalizedEmail);
    const pendingJson = await redisClient.get(pendingKey);
    if (!pendingJson) throw new HttpError(404, 'User not found');
    let pending;
    try {
        pending = JSON.parse(pendingJson);
    } catch (err) {
        logger.error('Corrupt pending registration for', pendingKey);
        throw new HttpError(500, 'Corrupt pending registration data');
    }
    if (!otpMatches(pending.otp, otp)) {
        await recordFailure(normalizedEmail);
        throw new HttpError(401, 'Invalid OTP');
    }

    let created;
    try {
        created = await userModel.create({
            firstName: pending.firstName,
            lastName: pending.lastName,
            email: pending.email,
            password: pending.passwordHash,
            googleApiKey: pending.googleApiKey,
            isVerified: true,
        });
    } catch (err) {
        if (err && err.code === 11000) {
            // Lost a race with a concurrent verification of the same email: the caller has proven
            // ownership of the mailbox, so return the account that already exists.
            created = await userModel.findOne({ email: normalizedEmail });
            if (!created) throw new HttpError(500, 'Failed to create account');
            if (!created.isVerified) { created.isVerified = true; await created.save(); }
        } else {
            logger.error('Error creating user from pending registration:', err && err.message ? err.message : err);
            throw new HttpError(500, 'Failed to create account');
        }
    }
    await redisClient.del(pendingKey);
    await clearFailures(normalizedEmail);
    return { message: 'Verified successfully', token: await created.generateJWT(), user: toPublicUser(created) };
};

export const adminGetOtp = async (adminKey, { email, userId }) => {
    if (!process.env.ADMIN_API_KEY) throw new Error('Admin API key not configured');
    if (!adminKey || !secureCompare(adminKey, process.env.ADMIN_API_KEY)) throw new Error('Forbidden');

    let user;
    if (userId) {
        if (typeof userId !== 'string' || !mongoose.Types.ObjectId.isValid(userId)) throw new Error('Invalid userId');
        user = await userModel.findById(userId).select('+otp');
    } else {
        const { value: normalizedEmail, isValid } = normalizeEmail(email);
        if (!isValid) throw new Error('Valid email is required');
        user = await userModel.findOne({ email: normalizedEmail }).select('+otp');
        if (!user) {
            const pendingJson = await redisClient.get(pendingKeyFor(normalizedEmail));
            if (pendingJson) {
                const pending = JSON.parse(pendingJson);
                user = { _id: null, email: normalizedEmail, otp: pending.otp };
            }
        }
    }

    if (!user) throw new Error('User not found');
    const otp = user.otp;
    const masked = typeof otp === 'string' && otp.length > 2 ? `${otp[0]}***${otp[otp.length - 1]}` : '<redacted>';
    return { userId: user._id, email: user.email, maskedOtp: masked };
};

// ---- Login / profile / passwords -------------------------------------------
export const loginUser = async (email, password) => {
    if (typeof email !== 'string' || typeof password !== 'string') throw new HttpError(400, 'Invalid credentials');
    const user = await userModel.findOne({ email: email.trim().toLowerCase() }).select('+password +googleApiKey');
    if (!user || !user.password || !(await user.isValidPassword(password))) throw new HttpError(401, 'Invalid credentials');
    if (!user.isVerified) throw new HttpError(403, 'Account not verified');

    const token = await user.generateJWT();
    return { user: toPublicUser(user), token };
};

export const getAllUsers = async ({ userId }) => {
    return await userModel.find({ _id: { $ne: userId } });
};

const assertPasswordOk = (newPassword) => {
    if (typeof newPassword !== 'string' || newPassword.trim().length < 8) {
        throw new HttpError(400, 'Valid email and a new password (min 8 chars) required');
    }
};

const notifyPasswordChanged = async (user) => {
    try {
        await sendMailWithRetry({
            from: fromAddress(),
            to: user.email,
            subject: 'Your ChatRaj Password Has Been Reset',
            html: getPasswordResetHtml(user.firstName || user.email),
            text: `Hi ${user.firstName || user.email},\n\nYour ChatRaj password has been reset successfully.\n\nYou can now login with your new password at: https://chatraj.vercel.app/login\n\nIf you did not request this change, please contact our support team immediately.\n\nThank you,\nAbhiraj Gautam\nChatRaj Developer`,
        });
    } catch (err) {
        // The password is already changed; a failed notification must not fail the request.
        logger.warn('Password-changed notification failed:', err && err.message ? err.message : err);
    }
};

export const updatePassword = async (email, newPassword) => {
    const { value: normalizedEmail, isValid } = normalizeEmail(email);
    if (!isValid) throw new HttpError(400, 'Valid email and a new password (min 8 chars) required');
    assertPasswordOk(newPassword);

    const user = await userModel.findOne({ email: normalizedEmail });
    if (!user) throw new HttpError(404, 'User not found');

    user.password = await userModel.hashPassword(newPassword.trim());
    await user.save();
    await notifyPasswordChanged(user);
    return { message: 'Password updated successfully' };
};

/** Single-call reset: email + OTP + new password. */
export const resetPasswordWithOtp = async ({ email, otp, password }) => {
    if (typeof otp !== 'string' || !otp) throw new HttpError(400, 'OTP is required');
    const { value: normalizedEmail, isValid } = normalizeEmail(email);
    if (!isValid) throw new HttpError(400, 'Valid email is required');
    assertPasswordOk(password);
    await assertNotLocked(normalizedEmail);

    const user = await userModel.findOne({ email: normalizedEmail }).select('+resetPasswordOtp +otpExpiresAt');
    if (!user || !resetOtpIsValid(user, otp)) {
        await recordFailure(normalizedEmail);
        throw new HttpError(401, 'Invalid or expired OTP');
    }
    user.password = await userModel.hashPassword(password.trim());
    user.resetPasswordOtp = undefined;
    user.otpExpiresAt = undefined;
    await user.save();
    await clearFailures(normalizedEmail);
    await notifyPasswordChanged(user);
    return { message: 'Password reset successfully' };
};

/** Public leaderboard: names and project counts only (never email or ids). */
export const getLeaderboard = async () => {
    const counts = await projectModel.aggregate([
        { $unwind: '$users' },
        { $group: { _id: '$users', projects: { $sum: 1 } } },
        { $sort: { projects: -1 } },
        { $limit: 10 },
    ]);
    if (!counts.length) return [];
    const users = await userModel.find({ _id: { $in: counts.map((c) => c._id) } }, 'firstName lastName');
    const byId = new Map(users.map((u) => [String(u._id), u]));
    return counts
        .map((c) => {
            const u = byId.get(String(c._id));
            return u ? { firstName: u.firstName, lastName: u.lastName, projects: c.projects } : null;
        })
        .filter(Boolean);
};

/** The user's stored Gemini key (never sent to clients); undefined when none/unknown user. */
export const getUserGoogleApiKey = async (userId) => {
    if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) return undefined;
    const user = await userModel.findById(userId).select('+googleApiKey');
    return user && user.googleApiKey ? decryptSecret(user.googleApiKey) : undefined;
};
