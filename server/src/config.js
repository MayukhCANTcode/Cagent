import 'dotenv/config';

const required = (key, fallback) => {
  const v = process.env[key] ?? fallback;
  if (v === undefined || v === '') {
    throw new Error(`Missing required env var: ${key}`);
  }
  return v;
};

const renderUrl = process.env.RENDER_EXTERNAL_URL?.replace(/\/$/, '');

export const config = {
  port: Number(process.env.PORT || 4100),
  clientOrigin: process.env.CLIENT_ORIGIN || renderUrl || 'http://localhost:5173',
  jwtSecret: required('JWT_SECRET', 'campusbuddy-dev-secret'),
  mongoUri: required('MONGODB_URI', 'mongodb://127.0.0.1:27017/campusbuddy'),
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    get enabled() {
      return Boolean(process.env.GEMINI_API_KEY);
    },
  },
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI ||
      (renderUrl
        ? `${renderUrl}/api/calendar/callback`
        : 'http://localhost:4100/api/calendar/callback'),
    get enabled() {
      return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    },
  },
};
