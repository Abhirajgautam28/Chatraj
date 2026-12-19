import request from 'supertest';
import express from 'express';

describe('rate limiters', () => {
    let app;
    beforeAll(async () => {
        process.env.ENABLE_RATE_LIMIT_IN_TESTS = 'true';
        const { loginLimiter } = await import('../../middleware/rateLimiter.js');
        app = express();
        app.use(express.json());
        app.post('/login', loginLimiter, (req, res) => (req.body.password === 'good' ? res.json({ ok: true }) : res.status(401).json({ error: 'bad' })));
    });
    afterAll(() => { delete process.env.ENABLE_RATE_LIMIT_IN_TESTS; });

    test('blocks repeated failures for ONE account after 10 attempts', async () => {
        let last;
        for (let i = 0; i < 11; i++) last = await request(app).post('/login').send({ email: 'victim@example.com', password: 'bad' });
        expect(last.status).toBe(429);
    });

    test('does not lock out other accounts from the same IP', async () => {
        const res = await request(app).post('/login').send({ email: 'someone-else@example.com', password: 'good' });
        expect(res.status).toBe(200);
    });

    test('successful logins are not counted', async () => {
        for (let i = 0; i < 15; i++) {
            const res = await request(app).post('/login').send({ email: 'happy@example.com', password: 'good' });
            expect(res.status).toBe(200);
        }
    });
});
