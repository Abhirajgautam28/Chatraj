import * as ai from '../services/ai.service.js';
import { logger } from '../utils/logger.js';
import response from '../utils/response.js';
import { getUserGoogleApiKey } from '../services/user.service.js';

const lookupKey = async (req) => {
    try { return await getUserGoogleApiKey(req.user && req.user._id); } catch (e) { return undefined; }
};

const MAX_PROMPT_LENGTH = 8000;


export const getResult = async (req, res) => {
    try {
        const { prompt } = req.query;
        if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > MAX_PROMPT_LENGTH) {
            return response.error(res, 'Prompt is required', 400);
        }
        const result = await ai.generateResult(prompt, await lookupKey(req));
        // If result is a stringified object, parse it
        let responseText;
        try {
            const parsed = typeof result === 'string' ? JSON.parse(result) : result;
            // If parsed has a 'text' property, use it; else, use the whole parsed object as string
            responseText = parsed.text || JSON.stringify(parsed);
        } catch (e) {
            responseText = typeof result === 'string' ? result : JSON.stringify(result);
        }
        response.success(res, { response: responseText });
    } catch (error) {
        logger.error('getResult error:', error);
        if (error && error.status) return response.error(res, error.message, error.status);
        response.error(res, 'Internal server error');
    }
}

export const postResult = async (req, res) => {
    try {
        const { prompt } = req.body || {};
        if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > MAX_PROMPT_LENGTH) {
            return response.error(res, 'Prompt is required', 400);
        }
        // The key comes from the stored profile, never from the request body.
        const result = await ai.generateResult(prompt, await lookupKey(req));
        // If result is a stringified object, parse it
        let responseText;
        try {
            const parsed = typeof result === 'string' ? JSON.parse(result) : result;
            // If parsed has a 'text' property, use it; else, use the whole parsed object as string
            responseText = parsed.text || JSON.stringify(parsed);
        } catch (e) {
            responseText = typeof result === 'string' ? result : JSON.stringify(result);
        }
        response.success(res, { response: responseText });
    } catch (error) {
        logger.error('postResult error:', error);
        if (error && error.status) return response.error(res, error.message, error.status);
        response.error(res, 'Internal server error');
    }
}