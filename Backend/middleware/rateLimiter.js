import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const WINDOW_MS = 15 * 60 * 1000;
const isTest = () => process.env.NODE_ENV === 'test';

// Key by client IP plus the targeted account (when one is supplied) so that one noisy
// client cannot lock out everyone behind the same NAT, and one account cannot be
// brute-forced from a single IP.
const ipAndEmailKey = (req) => {
  const email = req.body && typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : '';
  return `${ipKeyGenerator(req.ip)}|${email}`;
};

const make = (opts) =>
  rateLimit({
    windowMs: WINDOW_MS,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest() && process.env.ENABLE_RATE_LIMIT_IN_TESTS !== 'true',
    message: { error: 'Too many requests - please try again later.', message: 'Too many requests - please try again later.' },
    ...opts,
  });

// Credential guessing: only failed attempts count.
export const loginLimiter = make({ max: 10, keyGenerator: ipAndEmailKey, skipSuccessfulRequests: true });
// Sending emails: every request counts (prevents mail bombing a mailbox).
export const sendOtpLimiter = make({ max: 5, keyGenerator: ipAndEmailKey });
// OTP guessing: only failed attempts count (the service also locks per account).
export const verifyOtpLimiter = make({ max: 15, keyGenerator: ipAndEmailKey, skipSuccessfulRequests: true });
// Password change / reset endpoints.
export const passwordLimiter = make({ max: 10, keyGenerator: ipAndEmailKey, skipSuccessfulRequests: true });
// Admin / debug lookups.
export const adminLimiter = make({ max: 20 });
// General authenticated API traffic.
export const authLimiter = make({ max: 300 });

// Backwards-compatible alias (strict limiter used to be shared by every sensitive route).
export const sensitiveLimiter = adminLimiter;

export default { loginLimiter, sendOtpLimiter, verifyOtpLimiter, passwordLimiter, adminLimiter, authLimiter, sensitiveLimiter };
