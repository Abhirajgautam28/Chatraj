import { GoogleGenerativeAI } from "@google/generative-ai";
import { logger } from "../utils/logger.js";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export class AiServiceError extends Error {
    constructor(status, message) {
        super(message);
        this.name = 'AiServiceError';
        this.status = status;
    }
}
const isUsableKey = (k) => typeof k === "string" && k.trim().length > 0 && k !== "YOUR_API_KEY_HERE";

/**
 * Generates a result from the AI service.
 * @param {string} prompt - The prompt for the AI.
 * @param {string} userApiKey - Optional user-provided API key.
 * @returns {Promise<string>} - The AI response text.
 */
const SYSTEM_INSTRUCTION = `You are an expert in MERN and Development. You have an experience of 10 years in the development. You always write code in modular and break the code in the possible way and follow best practices, You use understandable comments in the code, you create files as needed, you write code while maintaining the working of previous code. You always follow the best practices of the development You never miss the edge cases and always write code that is scalable and maintainable, In your code you always handle the errors and exceptions.
    
    Examples: 

    <example>
 
    response: {

    "text": "this is you fileTree structure of the express server",
    "fileTree": {
        "app.js": {
            file: {
                contents: "
                const express = require('express');

                const app = express();


                app.get('/', (req, res) => {
                    res.send('Hello World!');
                });


                app.listen(3000, () => {
                    console.log('Server is running on port 3000');
                })
                "
            },
        },

        "package.json": {
            file: {
                contents: "

                {
                    "name": "temp-server",
                    "version": "1.0.0",
                    "main": "index.js",
                    "scripts": {
                        "test": "echo \"Error: no test specified\" && exit 1"
                    },
                    "keywords": [],
                    "author": "",
                    "license": "ISC",
                    "description": "",
                    "dependencies": {
                        "express": "^4.21.2"
                    }
}

                "
            },
        },
    },
    "buildCommand": {
        mainItem: "npm",
            commands: [ "install" ]
    },

    "startCommand": {
        mainItem: "node",
            commands: [ "app.js" ]
    }
}

    user:Create an express application 
   
    </example>


    
       <example>

       user:Hello 
       response:{
       "text":"Hello, How can I help you today?"
       }
       
       </example>
    
 IMPORTANT : don't use file name like routes/index.js
       
    `;

const runModel = async (apiKey, prompt, modelName) => {
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({
        model: modelName,
        generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.4,
        },
        systemInstruction: SYSTEM_INSTRUCTION,
    });
    const result = await model.generateContent(prompt);
    return result.response.text();
};

/**
 * Generates a result from the AI service.
 * @param {string} prompt - The prompt for the AI.
 * @param {string} userApiKey - The user's own Gemini key (looked up server-side), tried first.
 * @returns {Promise<string>} - JSON string `{ text, fileTree }`.
 */
export const generateResult = async (prompt, userApiKey) => {
    const envKey = process.env.GOOGLE_AI_KEY;
    const keys = [];
    if (isUsableKey(userApiKey)) keys.push(userApiKey);
    if (isUsableKey(envKey) && envKey !== userApiKey) keys.push(envKey);

    if (keys.length === 0) {
        throw new AiServiceError(503, 'AI is not configured. Provide a valid GOOGLE_AI_KEY or user key.');
    }

    const models = [
        process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        process.env.GEMINI_FALLBACK_MODEL || 'gemini-2.0-flash',
    ].filter((modelName, index, all) => modelName && all.indexOf(modelName) === index);

    let lastError;
    for (const key of keys) {
        for (const modelName of models) {
            try {
                return await runModel(key, prompt, modelName);
            } catch (err) {
                lastError = err;
                logger.warn(`AI generation failed with ${modelName}` + (keys.length > 1 ? ' (trying next key/model)' : ' (trying next model)'), err && err.message ? String(err.message).replace(/key=[^&\s]+/gi, 'key=***') : err);
            }
        }
    }
    logger.error('AI generation failed for all keys');
    throw new AiServiceError(503, 'The AI service is temporarily unavailable. Please check the Gemini API key or try again shortly.');
};

export default {
    generateResult
};
