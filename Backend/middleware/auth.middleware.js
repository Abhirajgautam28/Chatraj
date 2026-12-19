import jwt from "jsonwebtoken";
import redisClient from "../services/redis.service.js";
import { logger } from "../utils/logger.js";

export const authUser = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        const token = req.cookies.token || (authHeader && authHeader.split(' ')[1]);

        if (!token) {
            return res.status(401).json({ error: 'Unauthorized User' });
        }

        const isBlackListed = await redisClient.get(token);
        if (isBlackListed) {
            res.cookie('token', '');
            return res.status(401).json({ error: 'Unauthorized User' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        // Password-reset tokens are single-purpose and must never act as a login session.
        if (decoded && decoded.purpose) {
            return res.status(401).json({ error: 'Unauthorized User' });
        }
        req.user = decoded;
        next();
    } catch (error) {
        logger.error("Auth middleware error:", error);
        res.status(401).json({ error: 'Unauthorized User' });
    }
}

export const authResetPassword = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        const token = authHeader && authHeader.split(' ')[1];

        if (!token) {
            return res.status(401).json({ error: 'Unauthorized Request' });
        }

        const isBlackListed = await redisClient.get(token);
        if (isBlackListed) {
            return res.status(401).json({ error: 'Unauthorized Request' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (decoded.purpose !== 'password-reset') {
            return res.status(401).json({ error: 'Invalid Token Purpose' });
        }

        req.user = decoded;
        next();
    } catch (error) {
        logger.error("Auth reset password middleware error:", error);
        res.status(401).json({ error: 'Unauthorized Request' });
    }
}