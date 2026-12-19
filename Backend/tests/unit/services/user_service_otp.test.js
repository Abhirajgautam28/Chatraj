import * as userService from '../../../services/user.service.js';
import userModel from '../../../models/user.model.js';
import redisClient from '../../../services/redis.service.js';

jest.mock('../../../models/user.model.js');
jest.mock('../../../models/project.model.js');
jest.mock('../../../services/redis.service.js');
jest.mock('../../../utils/mailer.js', () => ({ sendMailWithRetry: jest.fn().mockResolvedValue({}) }));

const chain = (value) => ({ select: jest.fn().mockResolvedValue(value) });

describe('user.service OTP hardening', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-secret';
        redisClient.get.mockResolvedValue(null);
    });

    test('toPublicUser strips every secret field', () => {
        const out = userService.toPublicUser({ toObject: () => ({ email: 'a@b.com', password: 'h', googleApiKey: 'k', otp: '1', resetPasswordOtp: '2', otpExpiresAt: new Date() }) });
        expect(out).toEqual({ email: 'a@b.com' });
    });

    test('sendOtp answers identically for unknown email (no account enumeration)', async () => {
        userModel.findOne.mockResolvedValue(null);
        await expect(userService.sendOtp('ghost@example.com')).resolves.toEqual({ message: 'OTP sent to email.' });
    });

    test('sendOtp stores a reset OTP with an expiry for verified users', async () => {
        const user = { email: 'a@b.com', isVerified: true, save: jest.fn().mockResolvedValue(true) };
        userModel.findOne.mockResolvedValue(user);
        await userService.sendOtp('a@b.com');
        expect(user.resetPasswordOtp).toHaveLength(7);
        expect(user.otpExpiresAt.getTime()).toBeGreaterThan(Date.now());
        expect(user.save).toHaveBeenCalled();
    });

    test('verifyOtp rejects an expired reset OTP', async () => {
        const user = { email: 'a@b.com', isVerified: true, resetPasswordOtp: 'ABCDEFG', otpExpiresAt: new Date(Date.now() - 1000), save: jest.fn() };
        userModel.findOne.mockImplementation(() => chain(user));
        await expect(userService.verifyOtp({ email: 'a@b.com', otp: 'ABCDEFG' })).rejects.toMatchObject({ status: 401 });
        expect(user.save).not.toHaveBeenCalled();
    });

    test('verifyOtp treats a reset OTP without expiry as expired', async () => {
        const user = { email: 'a@b.com', isVerified: true, resetPasswordOtp: 'ABCDEFG', save: jest.fn() };
        userModel.findOne.mockImplementation(() => chain(user));
        await expect(userService.verifyOtp({ email: 'a@b.com', otp: 'ABCDEFG' })).rejects.toMatchObject({ status: 401 });
    });

    test('valid reset OTP returns a purpose-scoped reset token and consumes the OTP', async () => {
        const user = { email: 'a@b.com', isVerified: true, resetPasswordOtp: 'ABCDEFG', otpExpiresAt: new Date(Date.now() + 60000), save: jest.fn().mockResolvedValue(true), toObject: () => ({ email: 'a@b.com' }) };
        userModel.findOne.mockImplementation(() => chain(user));
        const res = await userService.verifyOtp({ email: 'a@b.com', otp: 'ABCDEFG' });
        const decoded = JSON.parse(Buffer.from(res.token.split('.')[1], 'base64url').toString());
        expect(decoded.purpose).toBe('password-reset');
        expect(user.resetPasswordOtp).toBeUndefined();
    });

    test('verifyOtp locks out after too many failed attempts (429)', async () => {
        redisClient.get.mockResolvedValue('5');
        await expect(userService.verifyOtp({ email: 'a@b.com', otp: 'WRONG' })).rejects.toMatchObject({ status: 429 });
        expect(userModel.findOne).not.toHaveBeenCalled();
    });

    test('a wrong OTP records a failed attempt', async () => {
        userModel.findOne.mockImplementation(() => chain({ email: 'a@b.com', isVerified: false, otp: 'RIGHT12' }));
        redisClient.incr.mockResolvedValue(1);
        await expect(userService.verifyOtp({ email: 'a@b.com', otp: 'WRONG12' })).rejects.toMatchObject({ status: 401 });
        expect(redisClient.incr).toHaveBeenCalledWith('otp:attempts:a@b.com');
    });

    test('registration verification by email creates the user without exposing secrets', async () => {
        userModel.findOne.mockImplementation(() => chain(null));
        redisClient.get.mockImplementation(async (k) => (k.startsWith('pending:') ? JSON.stringify({ firstName: 'F', lastName: 'L', email: 'n@b.com', passwordHash: 'h', googleApiKey: 'k', otp: 'ABCDEFG' }) : null));
        const created = { isVerified: true, generateJWT: jest.fn().mockResolvedValue('jwt'), toObject: () => ({ email: 'n@b.com', password: 'h', googleApiKey: 'k' }) };
        userModel.create.mockResolvedValue(created);
        const res = await userService.verifyOtp({ email: 'n@b.com', otp: 'ABCDEFG' });
        expect(res.token).toBe('jwt');
        expect(res.user).toEqual({ email: 'n@b.com' });
        expect(redisClient.del).toHaveBeenCalledWith('pending:registration:n@b.com');
    });

    test('resetPasswordWithOtp enforces password length and OTP validity', async () => {
        await expect(userService.resetPasswordWithOtp({ email: 'a@b.com', otp: 'X', password: 'short' })).rejects.toMatchObject({ status: 400 });
        userModel.findOne.mockImplementation(() => chain(null));
        await expect(userService.resetPasswordWithOtp({ email: 'a@b.com', otp: 'X', password: 'long-enough-pw' })).rejects.toMatchObject({ status: 401 });
    });

    test('loginUser normalises email case and never returns secrets', async () => {
        const doc = { password: 'h', isVerified: true, isValidPassword: jest.fn().mockResolvedValue(true), generateJWT: jest.fn().mockResolvedValue('t'), toObject: () => ({ email: 'a@b.com', password: 'h', googleApiKey: 'k' }) };
        userModel.findOne.mockImplementation(() => chain(doc));
        const res = await userService.loginUser(' A@B.com ', 'pw');
        expect(userModel.findOne).toHaveBeenCalledWith({ email: 'a@b.com' });
        expect(res.user).toEqual({ email: 'a@b.com' });
        await expect(userService.loginUser('a@b.com', 5)).rejects.toMatchObject({ status: 400 });
    });
});
