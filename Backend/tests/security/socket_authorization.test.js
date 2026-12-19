import http from 'http';
import { io as Client } from 'socket.io-client';
import jwt from 'jsonwebtoken';

const MEMBER = '65f000000000000000000001';
const OUTSIDER = '65f000000000000000000002';
const PROJECT = '65f0000000000000000000aa';

const savedMessages = [];
jest.mock('../../models/project.model.js', () => ({
    __esModule: true,
    default: { findById: jest.fn(() => ({ select: jest.fn().mockResolvedValue({ _id: '65f0000000000000000000aa', users: ['65f000000000000000000001'] }) })) },
}));
jest.mock('../../models/message.model.js', () => ({
    __esModule: true,
    default: { create: jest.fn(async (doc) => { const m = { ...doc, _id: '65f0000000000000000000bb' }; savedMessages.push(m); return m; }), updateOne: jest.fn().mockResolvedValue({ modifiedCount: 0 }), findOne: jest.fn().mockResolvedValue(null) },
}));
jest.mock('../../services/redis.service.js', () => ({ __esModule: true, default: { get: jest.fn().mockResolvedValue(null) } }));
jest.mock('../../services/ai.service.js', () => ({ __esModule: true, generateResult: jest.fn().mockResolvedValue(JSON.stringify({ text: 'hi', fileTree: null })) }));
jest.mock('../../services/user.service.js', () => ({ __esModule: true, getUserGoogleApiKey: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../services/project.service.js', () => ({ __esModule: true, mergeFileTree: jest.fn() }));

describe('socket authorization & identity', () => {
    let server; let port; let initializeSocket;
    const sign = (claims) => jwt.sign(claims, process.env.JWT_SECRET);
    const connect = (token, projectId = PROJECT) => new Promise((resolve) => {
        const s = Client(`http://localhost:${port}`, { auth: { token }, query: { projectId }, transports: ['websocket'], reconnection: false });
        s.on('connect', () => resolve({ s, ok: true }));
        s.on('connect_error', (e) => { s.close(); resolve({ ok: false, error: e.message }); });
    });

    beforeAll(async () => {
        process.env.JWT_SECRET = 'socket-test-secret';
        ({ initializeSocket } = await import('../../services/socket.service.js'));
        server = http.createServer();
        initializeSocket(server);
        await new Promise((r) => server.listen(0, r));
        port = server.address().port;
    });
    afterAll(async () => { await new Promise((r) => server.close(r)); });

    test('rejects a missing token', async () => {
        expect((await connect(undefined)).ok).toBe(false);
    });

    test('rejects an authenticated user who is NOT a project member', async () => {
        const res = await connect(sign({ _id: OUTSIDER, email: 'o@x.com' }));
        expect(res.ok).toBe(false);
        expect(res.error).toMatch(/access denied/i);
    });

    test('rejects password-reset tokens', async () => {
        expect((await connect(sign({ email: 'm@x.com', purpose: 'password-reset' }))).ok).toBe(false);
    });

    test('rejects a malformed projectId', async () => {
        const res = await connect(sign({ _id: MEMBER }), 'nope');
        expect(res.error).toBe('Invalid projectId');
    });

    test('members connect and the sender is taken from the token, never from the client', async () => {
        const { s, ok } = await connect(sign({ _id: MEMBER, email: 'm@x.com', firstName: 'Real', lastName: 'Member' }));
        expect(ok).toBe(true);
        const received = new Promise((r) => s.on('project-message', r));
        s.emit('project-message', { message: 'hi', sender: { _id: 'Chatraj', email: 'Chatraj', firstName: 'Forged' } });
        const msg = await received;
        expect(msg.sender).toEqual({ _id: MEMBER, email: 'm@x.com', firstName: 'Real', lastName: 'Member' });
        s.close();
    });

    test('oversized and non-string messages are ignored', async () => {
        const { s } = await connect(sign({ _id: MEMBER, email: 'm@x.com' }));
        const before = savedMessages.length;
        s.emit('project-message', { message: 'x'.repeat(5001) });
        s.emit('project-message', { message: { $ne: 1 } });
        await new Promise((r) => setTimeout(r, 300));
        expect(savedMessages.length).toBe(before);
        s.close();
    });
});
