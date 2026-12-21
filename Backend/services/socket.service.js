import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import projectModel from '../models/project.model.js';
import Message from '../models/message.model.js';
import redisClient from './redis.service.js';
import { generateResult } from './ai.service.js';
import { getUserGoogleApiKey } from './user.service.js';
import { mergeFileTree } from './project.service.js';
import { normalizeAiFileTree } from '../utils/fileTree.js';
import { isOriginAllowed } from '../utils/cors.js';
import { logger } from '../utils/logger.js';
import { createAdapter } from '@socket.io/redis-adapter';

const MAX_MESSAGE_LENGTH = 5000;
const MAX_EMOJI_LENGTH = 16;
const RATE_WINDOW_MS = 10 * 1000;
const RATE_MAX_MESSAGES = 20;
const AI_MENTION = /@chatraj/i;

const isObjectId = (v) => typeof v === 'string' && mongoose.Types.ObjectId.isValid(v);

const parseAiResult = (raw) => {
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
};

export const initializeSocket = (server) => {
    const io = new Server(server, {
        cors: {
            origin: (origin, callback) => callback(null, isOriginAllowed(origin)),
            credentials: true,
        },
        maxHttpBufferSize: 1e6,
    });

    if (process.env.REDIS_URL && typeof redisClient.duplicate === 'function') {
        const pubClient = redisClient.duplicate();
        const subClient = redisClient.duplicate();
        io.adapter(createAdapter(pubClient, subClient));
    }

    // Authentication + authorization: a socket may only join the room of a project it belongs to.
    io.use(async (socket, next) => {
        try {
            const projectId = socket.handshake.query && socket.handshake.query.projectId;
            if (typeof projectId !== 'string' || !mongoose.Types.ObjectId.isValid(projectId)) {
                return next(new Error('Invalid projectId'));
            }

            const authHeader = socket.handshake.headers && socket.handshake.headers.authorization;
            const cookieHeader = socket.handshake.headers && socket.handshake.headers.cookie;
            const cookies = {};
            if (cookieHeader) {
                for (const part of cookieHeader.split(';')) {
                    const separator = part.indexOf('=');
                    if (separator > -1) cookies[part.slice(0, separator).trim()] = decodeURIComponent(part.slice(separator + 1).trim());
                }
            }
            const token = cookies.token || (socket.handshake.auth && socket.handshake.auth.token) || (authHeader && authHeader.split(' ')[1]);
            if (!token) return next(new Error('Authentication error'));

            let blacklisted = null;
            try {
                blacklisted = await redisClient.get(token);
            } catch (e) {
                logger.warn('Socket blacklist check failed:', e && e.message);
                if (process.env.NODE_ENV === 'production') return next(new Error('Authentication service unavailable'));
            }
            if (blacklisted) return next(new Error('Authentication error'));

            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            // Password-reset tokens must never open a session.
            if (!decoded || !decoded._id || decoded.purpose) return next(new Error('Authentication error'));

            const project = await projectModel.findById(projectId).select('users');
            const isMember = project && Array.isArray(project.users) && project.users.some((u) => String(u) === String(decoded._id));
            if (!isMember) return next(new Error('Project not found or access denied'));

            socket.projectId = String(project._id);
            // Identity comes from the verified token only; nothing the client sends can change it.
            socket.user = {
                _id: String(decoded._id),
                email: decoded.email,
                firstName: decoded.firstName,
                lastName: decoded.lastName,
            };
            next();
        } catch (error) {
            next(new Error('Authentication error'));
        }
    });

    io.on('connection', (socket) => {
        socket.roomId = socket.projectId;
        socket.join(socket.roomId);

        let windowStart = Date.now();
        let sentInWindow = 0;
        const allowed = () => {
            const now = Date.now();
            if (now - windowStart > RATE_WINDOW_MS) { windowStart = now; sentInWindow = 0; }
            sentInWindow += 1;
            return sentInWindow <= RATE_MAX_MESSAGES;
        };

        socket.on('project-message', async (data) => {
            try {
                if (!data || typeof data !== 'object') return;
                const messageText = typeof data.message === 'string' ? data.message.trim() : '';
                if (!messageText || messageText.length > MAX_MESSAGE_LENGTH) return;
                if (!allowed()) { socket.emit('rate-limited', { message: 'You are sending messages too quickly.' }); return; }
                const parentMessageId = isObjectId(data.parentMessageId) ? data.parentMessageId : null;
                const sender = { ...socket.user };

                let savedMessage;
                try {
                    savedMessage = await Message.create({
                        conversationId: socket.projectId,
                        sender,
                        message: messageText,
                        parentMessageId,
                        createdAt: new Date(),
                        deliveredTo: [],
                        readBy: [],
                    });
                } catch (err) {
                    logger.error('Error saving message:', err);
                    savedMessage = {
                        _id: new mongoose.Types.ObjectId().toString(),
                        sender, message: messageText, parentMessageId,
                        createdAt: new Date().toISOString(), deliveredTo: [], readBy: [], reactions: [],
                    };
                }
                io.to(socket.roomId).emit('project-message', savedMessage);

                if (!AI_MENTION.test(messageText)) return;

                const prompt = messageText.replace(/@chatraj/gi, '').trim();
                const aiSender = { _id: 'Chatraj', email: 'Chatraj' };
                let result;
                try {
                    const userKey = await getUserGoogleApiKey(socket.user._id);
                    result = await generateResult(prompt || 'Hello', userKey);
                } catch (err) {
                    logger.error('AI generation error:', err && err.message ? err.message : err);
                    result = JSON.stringify({ text: 'The AI service is temporarily unavailable.', fileTree: null });
                }

                // Persist generated files on the server (once), then tell everyone in the room.
                let mergedTree = null;
                const parsed = parseAiResult(result);
                if (parsed.fileTree && typeof parsed.fileTree === 'object') {
                    const patch = normalizeAiFileTree(parsed.fileTree);
                    if (Object.keys(patch).length > 0) {
                        try {
                            mergedTree = await mergeFileTree({ projectId: socket.projectId, patch, userId: socket.user._id });
                        } catch (err) {
                            logger.error('Failed to persist AI file tree:', err && err.message ? err.message : err);
                        }
                    }
                }

                let savedAIMessage;
                try {
                    savedAIMessage = await Message.create({
                        conversationId: socket.projectId,
                        sender: aiSender,
                        message: result,
                        parentMessageId: null,
                        createdAt: new Date(),
                    });
                } catch (err) {
                    logger.error('Error saving AI message:', err);
                    savedAIMessage = { _id: new mongoose.Types.ObjectId().toString(), message: result, sender: aiSender, createdAt: new Date().toISOString() };
                }
                io.to(socket.roomId).emit('project-message', savedAIMessage);
                if (mergedTree) io.to(socket.roomId).emit('file-tree-updated', { fileTree: mergedTree });
            } catch (err) {
                logger.error('project-message handler error:', err && err.message ? err.message : err);
            }
        });

        const receipt = (field, eventName) => async (payload) => {
            try {
                const messageId = payload && payload.messageId;
                if (!isObjectId(messageId)) return;
                const result = await Message.updateOne(
                    { _id: messageId, conversationId: socket.projectId },
                    { $addToSet: { [field]: socket.user._id } }
                );
                if (result.modifiedCount > 0) {
                    io.to(socket.roomId).emit(eventName, { messageId, userId: socket.user._id });
                }
            } catch (err) {
                logger.error(`Error updating ${field}:`, err);
            }
        };
        socket.on('message-delivered', receipt('deliveredTo', 'message-delivered'));
        socket.on('message-read', receipt('readBy', 'message-read'));

        socket.on('message-reaction', async (data) => {
            try {
                if (!data || !isObjectId(data.messageId)) return;
                const emoji = typeof data.emoji === 'string' ? data.emoji.trim() : '';
                if (emoji.length > MAX_EMOJI_LENGTH) return;
                const message = await Message.findOne({ _id: data.messageId, conversationId: socket.projectId });
                if (!message) return;

                message.reactions = (message.reactions || []).filter((r) => String(r.userId) !== socket.user._id);
                if (emoji) message.reactions.push({ emoji, userId: socket.user._id });
                await message.save();
                io.to(socket.roomId).emit('message-reaction', message);
            } catch (error) {
                logger.error('Error handling reaction:', error && error.message);
            }
        });

        socket.on('typing', () => {
            socket.to(socket.roomId).emit('typing', { userId: socket.user._id, projectId: socket.projectId });
        });

        socket.on('stop-typing', () => {
            socket.to(socket.roomId).emit('stop-typing', { userId: socket.user._id, projectId: socket.projectId });
        });

        socket.on('disconnect', () => {
            logger.info('user disconnected');
            socket.leave(socket.roomId);
        });
    });

    return io;
};
