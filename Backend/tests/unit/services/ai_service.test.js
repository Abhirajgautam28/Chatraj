import * as aiService from '../../../services/ai.service.js';
import { GoogleGenerativeAI } from "@google/generative-ai";

jest.mock("@google/generative-ai");

describe('AI Service', () => {
    beforeEach(() => {
        process.env.GOOGLE_AI_KEY = 'test-key';
    });

    test('generateResult should reject with 503 if key is missing', async () => {
        process.env.GOOGLE_AI_KEY = 'YOUR_API_KEY_HERE';
        await expect(aiService.generateResult('hi')).rejects.toMatchObject({ status: 503 });
    });

    test('generateResult should call Gemini and return text', async () => {
        const mockModel = {
            generateContent: jest.fn().mockResolvedValue({
                response: { text: () => '{"text": "hello"}' }
            })
        };
        GoogleGenerativeAI.prototype.getGenerativeModel = jest.fn().mockReturnValue(mockModel);

        const res = await aiService.generateResult('hi');
        expect(res).toBe('{"text": "hello"}');
        expect(GoogleGenerativeAI).toHaveBeenCalledWith('test-key');
    });

    test('generateResult should reject with 503 for provider failures', async () => {
        GoogleGenerativeAI.prototype.getGenerativeModel = jest.fn().mockImplementation(() => {
            throw new Error('API down');
        });
        await expect(aiService.generateResult('hi')).rejects.toMatchObject({
            status: 503,
            message: expect.stringContaining('temporarily unavailable'),
        });
    });
});
