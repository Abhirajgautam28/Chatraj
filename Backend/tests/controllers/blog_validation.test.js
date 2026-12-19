import request from 'supertest';
import express from 'express';
import * as blogService from '../../services/blog.service.js';

jest.mock('../../services/blog.service.js');
jest.mock('../../services/user.service.js', () => ({ __esModule: true, getUserGoogleApiKey: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../middleware/auth.middleware.js', () => ({ __esModule: true, authUser: (req, res, next) => { req.user = { _id: '65f000000000000000000001', email: 'a@b.com' }; next(); } }));

describe('blog controller validation', () => {
    let app;
    beforeAll(async () => {
        const { default: blogRoutes } = await import('../../routes/blog.routes.js');
        app = express(); app.use(express.json()); app.use('/api/blogs', blogRoutes);
    });
    afterEach(() => jest.clearAllMocks());
    const auth = (r) => r;

    test('GET /:id returns the blog (regression: was a ReferenceError -> 500)', async () => {
        blogService.getBlogById.mockResolvedValue({ _id: '65f0000000000000000000cc', title: 'T' });
        const res = await request(app).get('/api/blogs/65f0000000000000000000cc');
        expect(res.status).toBe(200);
        expect(res.body.title).toBe('T');
    });
    test('GET /:id with an invalid id is a 400, unknown is a 404', async () => {
        expect((await request(app).get('/api/blogs/not-an-id')).status).toBe(400);
        blogService.getBlogById.mockResolvedValue(null);
        expect((await request(app).get('/api/blogs/65f0000000000000000000cc')).status).toBe(404);
    });
    test('create validates title and content, supports the /create alias', async () => {
        expect((await auth(request(app).post('/api/blogs')).send({ title: '  ', content: 'x' })).status).toBe(400);
        expect((await auth(request(app).post('/api/blogs')).send({ title: 't', content: '' })).status).toBe(400);
        expect((await auth(request(app).post('/api/blogs')).send({ title: 'x'.repeat(201), content: 'c' })).status).toBe(400);
        blogService.createBlog.mockResolvedValue({ _id: '1', title: 't' });
        expect((await auth(request(app).post('/api/blogs')).send({ title: 't', content: 'c' })).status).toBe(201);
        expect((await auth(request(app).post('/api/blogs/create')).send({ title: 't', content: 'c' })).status).toBe(201);
    });
    test('comment validates text', async () => {
        const id = '65f0000000000000000000cc';
        expect((await auth(request(app).post(`/api/blogs/comment/${id}`)).send({ text: '   ' })).status).toBe(400);
        expect((await auth(request(app).post(`/api/blogs/comment/${id}`)).send({ text: 'x'.repeat(1001) })).status).toBe(400);
    });
});
