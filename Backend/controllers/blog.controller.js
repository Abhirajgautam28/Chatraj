import mongoose from 'mongoose';
import * as blogService from '../services/blog.service.js';
import { getUserGoogleApiKey } from '../services/user.service.js';
import { logger } from '../utils/logger.js';

const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 200000;
const MAX_COMMENT_LENGTH = 1000;

const isValidId = (id) => typeof id === 'string' && mongoose.Types.ObjectId.isValid(id);

const handleError = (res, error, label) => {
    if (error && error.message === 'Blog not found') return res.status(404).json({ error: 'Blog not found' });
    if (error && error.message === 'User not found') return res.status(401).json({ error: 'Unauthorized User' });
    if (error && error.status) return res.status(error.status).json({ error: error.message });
    logger.error(`${label} error:`, error);
    return res.status(500).json({ error: 'Internal server error' });
};

export const createBlog = async (req, res) => {
    try {
        const { title, content } = req.body || {};
        if (typeof title !== 'string' || title.trim().length === 0 || title.trim().length > MAX_TITLE_LENGTH) {
            return res.status(400).json({ error: `Title is required (max ${MAX_TITLE_LENGTH} characters)` });
        }
        if (typeof content !== 'string' || content.trim().length === 0 || content.length > MAX_CONTENT_LENGTH) {
            return res.status(400).json({ error: 'Content is required' });
        }
        const newBlog = await blogService.createBlog({ title: title.trim(), content, userEmail: req.user.email });
        return res.status(201).json(newBlog);
    } catch (error) {
        return handleError(res, error, 'createBlog');
    }
};

export const getAllBlogs = async (req, res) => {
    try {
        const blogs = await blogService.getAllBlogs();
        return res.status(200).json(blogs);
    } catch (error) {
        return handleError(res, error, 'getAllBlogs');
    }
};

export const getBlogById = async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidId(id)) return res.status(400).json({ error: 'Invalid blog id' });
        const blog = await blogService.getBlogById(id);
        if (!blog) return res.status(404).json({ error: 'Blog not found' });
        return res.status(200).json(blog);
    } catch (error) {
        return handleError(res, error, 'getBlogById');
    }
};

export const likeBlog = async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidId(id)) return res.status(400).json({ error: 'Invalid blog id' });
        await blogService.likeBlog(id, req.user.email);
        const blog = await blogService.getBlogById(id);
        return res.status(200).json(blog);
    } catch (error) {
        return handleError(res, error, 'likeBlog');
    }
};

export const commentOnBlog = async (req, res) => {
    try {
        const id = req.params.id;
        if (!isValidId(id)) return res.status(400).json({ error: 'Invalid blog id' });
        const text = req.body && typeof req.body.text === 'string' ? req.body.text.trim() : '';
        if (!text || text.length > MAX_COMMENT_LENGTH) {
            return res.status(400).json({ error: `Comment is required (max ${MAX_COMMENT_LENGTH} characters)` });
        }
        await blogService.commentOnBlog(id, req.user.email, text);
        const blog = await blogService.getBlogById(id);
        return res.status(201).json(blog);
    } catch (error) {
        return handleError(res, error, 'commentOnBlog');
    }
};

export const generateBlogContent = async (req, res) => {
    try {
        const topic = req.body && req.body.topic;
        if (typeof topic !== 'string' || topic.trim().length === 0 || topic.trim().length > 200) {
            return res.status(400).json({ error: 'Invalid topic' });
        }
        let userKey;
        try { userKey = await getUserGoogleApiKey(req.user._id); } catch (e) { /* fall back to server key */ }
        const content = await blogService.generateBlogContent(topic, userKey);
        return res.status(200).json({ content });
    } catch (error) {
        return handleError(res, error, 'generateBlogContent');
    }
};
