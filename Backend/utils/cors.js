// Single source of truth for which browser origins may call the API (HTTP and Socket.IO).
const baseOrigins = [
  'https://chatraj-frontend.vercel.app',
  'https://chatraj.vercel.app',
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3080',
  'https://chatraj-fpo1pa3bz-abhiraj-gautams-projects.vercel.app',
];
const vercelRegex = /^https:\/\/chatraj(-[a-zA-Z0-9-]+)?-abhiraj-gautams-projects\.vercel\.app$/;

export const getAllowedOrigins = () => {
  const extra = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const dev = process.env.NODE_ENV === 'production'
    ? ['http://localhost:3080', 'http://127.0.0.1:3080']
    : ['http://127.0.0.1:5173', 'http://127.0.0.1:5174', 'http://localhost:3080', 'http://127.0.0.1:3080'];
  return [...baseOrigins, ...extra, ...dev];
};

export const isOriginAllowed = (origin) => !origin || getAllowedOrigins().includes(origin) || vercelRegex.test(origin);

export const dynamicCors = (origin, callback) =>
  isOriginAllowed(origin) ? callback(null, true) : callback(new Error('Not allowed by CORS'));
