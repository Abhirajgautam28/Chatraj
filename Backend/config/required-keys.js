export const requiredKeys = {
    MONGODB_URI: {
        name: "MongoDB Connection String",
        description: "Your MongoDB Atlas connection string",
        example: "mongodb+srv://<username>:<password>@<cluster-host>/ChatRaj?retryWrites=true&w=majority"
    },
    JWT_SECRET: {
        name: "JWT Secret Key",
        description: "Secret key for JWT authentication (min 32 characters)",
        example: "<generate with: node -e \"console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))\">"
    },
    GOOGLE_AI_KEY: {
        name: "Google AI API Key",
        description: "API key from Google Cloud Console",
        example: "<your Gemini API key>"
    }
};
