import { isOriginAllowed, getAllowedOrigins } from '../../../utils/cors.js';

describe('cors origin policy', () => {
    const OLD = { ...process.env };
    afterEach(() => { process.env = { ...OLD }; });

    test('allows requests without an Origin header (curl, server-to-server)', () => expect(isOriginAllowed(undefined)).toBe(true));
    test('allows the production frontend and rejects unknown origins', () => {
        expect(isOriginAllowed('https://chatraj.vercel.app')).toBe(true);
        expect(isOriginAllowed('https://evil.example.com')).toBe(false);
        expect(isOriginAllowed('https://chatraj-evil.vercel.app')).toBe(false);
    });
    test('allows the owner preview deployments only', () => {
        expect(isOriginAllowed('https://chatraj-git-fix-abhiraj-gautams-projects.vercel.app')).toBe(true);
    });
    test('CORS_ALLOWED_ORIGINS extends the list', () => {
        process.env.CORS_ALLOWED_ORIGINS = 'https://app.example.org, https://x.example.org';
        expect(isOriginAllowed('https://app.example.org')).toBe(true);
        expect(isOriginAllowed('https://x.example.org')).toBe(true);
    });
    test('127.0.0.1 dev origins are disabled in production', () => {
        process.env.NODE_ENV = 'production';
        expect(getAllowedOrigins()).not.toContain('http://127.0.0.1:5173');
        process.env.NODE_ENV = 'development';
        expect(getAllowedOrigins()).toContain('http://127.0.0.1:5173');
    });
});
