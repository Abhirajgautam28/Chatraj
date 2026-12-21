import express from 'express';
import fs from 'fs';
import morgan from 'morgan';
import connect from './db/db.js';
import userRoutes from './routes/user.routes.js';
import projectRoutes from './routes/project.routes.js';
import aiRoutes from './routes/ai.routes.js';
import setupRoutes from './routes/setup.routes.js';
import newsletterRoutes from './routes/newsletter.routes.js';
import blogRoutes from './routes/blog.routes.js';
import diagnosticRoutes from './routes/diagnostic.routes.js';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import csurf from 'csurf';
import helmet from 'helmet';
import mongoSanitize from 'express-mongo-sanitize';
import { dynamicCors } from './utils/cors.js';
import { errorHandler } from './middleware/error.middleware.js';
import { validateFileTree } from './utils/fileTree.js';
import { logger } from './utils/logger.js';
import crypto from 'node:crypto';

const randomUUIDForCsrf = () => crypto.randomBytes(24).toString('base64url');
import { logSanitizeError } from './utils/sanitizer.js';
import mongoose from 'mongoose';
import redisClient from './services/redis.service.js';
import {
  verifySignedCsrfToken,
  createSignedCsrf,
  isSecureFromRequest
} from './utils/security.js';


const app = express();

// Trust the first proxy (e.g. Vercel, Render) to allow Express to correctly
// extract the client's real IP from X-Forwarded-For and detect HTTPS.
app.set('trust proxy', 1);

// CORS debug logger
const corsErrorLogger = (err, req, res, next) => {
  if (err && err.message && err.message.includes('CORS')) {
    logger.error('CORS error:', err.message, 'Origin:', req.headers.origin);
    res.status(403).json({ error: 'CORS error', details: err.message });
  } else {
    next(err);
  }
};

// Apply CORS as the very first middleware
app.use(cors({
  origin: dynamicCors,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  // Allow the signed CSRF header used as a stateless fallback (X-CSRF-SIGNED)
  // so cross-origin frontends (Vercel) can include it during preflight checks.
  allowedHeaders: [
    'Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin',
    'X-XSRF-TOKEN', 'X-CSRF-Token', 'X-CSRF-SIGNED'
  ],
  exposedHeaders: ['Set-Cookie', 'Access-Control-Allow-Origin']
}));

// CORS preflight is handled by the global CORS middleware above

app.use(corsErrorLogger);

app.use(helmet({ crossOriginResourcePolicy: false }));


app.use(morgan('dev'));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Custom mongo-sanitize usage: call the library's `sanitize` function on
// individual request containers rather than using the default middleware
// which attempts to reassign `req.query`/`req.body` etc. In some runtimes
// these properties are getter-only and assignment throws (observed with
// certain proxies). Calling `sanitize()` mutates objects in-place and
// avoids reassigning the parent `req` properties.
// The middleware centralizes error logging and supports a fail-fast mode
// controlled by `SANITIZE_FAIL_FAST=true` (defaults to non-failing/lenient).
// Reject an invalid file tree outright *before* sanitisation: sanitising would otherwise silently
// strip offending keys and the project could end up saved with a partial or empty tree.
app.use((req, res, next) => {
  if (req.method === 'PUT' && req.path === '/api/projects/update-file-tree' && req.body && req.body.fileTree !== undefined) {
    try {
      validateFileTree(req.body.fileTree);
    } catch (e) {
      return res.status(400).json({ success: false, message: 'Invalid fileTree', error: 'Invalid fileTree' });
    }
  }
  next();
});

app.use((req, res, next) => {
  const scopes = ['query', 'body', 'params'];
  const failFast = process.env.SANITIZE_FAIL_FAST === 'true';

  // use helper from utils/sanitizer.js to keep logging consistent

  try {
    for (const scope of scopes) {
      const obj = req[scope];
      if (obj && typeof obj === 'object') {
        try {
          // File trees legitimately contain dotted filenames (app.js); they are validated and
          // key-encoded in the project service, and '$' keys are still stripped here.
          const allowDots = scope === 'body' && req.path === '/api/projects/update-file-tree';
          mongoSanitize.sanitize(obj, { allowDots });
        } catch (e) {
          logSanitizeError(e, req, scope);
          if (failFast) {
            return res.status(400).json({ error: 'Invalid request payload' });
          }
        }
      }
    }
  } catch (err) {
    logSanitizeError(err, req, 'middleware');
    if (failFast) {
      return res.status(500).json({ error: 'Server error during request sanitization' });
    }
  }
  next();
});

// CSRF protection middleware using cookies
const csrfProtection = csurf({
  cookie: true,
  ignoreMethods: ['GET', 'HEAD', 'OPTIONS']
});

// Endpoint to retrieve CSRF token for clients (e.g., SPA frontends)
// Endpoint to retrieve CSRF token for clients (e.g., SPA frontends)
// Expose `/csrf-token` in non-test environments so clients can obtain a
// browser-readable token (and a signed fallback) when CSRF protection is
// enabled. In test runs we skip CSRF entirely to avoid test flakiness.
if (process.env.NODE_ENV !== 'test') {
  app.get('/csrf-token', csrfProtection, (req, res) => {
    try {
      const token = req.csrfToken();
      // Determine secure cookie settings from runtime request (handles proxies/CDNs)
      const isSecureRequest = isSecureFromRequest(req);
      const cookieOptions = {
        httpOnly: false,
        secure: Boolean(isSecureRequest),
        sameSite: isSecureRequest ? 'None' : 'Lax'
      };
      // csurf will set its own `_csrf` cookie when configured with `cookie: true`;
      // set a browser-friendly `XSRF-TOKEN` cookie too so axios can read it.
      res.cookie('XSRF-TOKEN', token, cookieOptions);
      // Also provide a signed, stateless CSRF token in the response body so
      // clients that cannot reliably use cookies (third-party cookie blocks,
      // strict privacy modes, etc.) can use this token as a fallback. The
      // signed token is time-limited and verified server-side.
      const csrfSession = req.cookies['CSRF-SESSION'] || randomUUIDForCsrf();
      res.cookie('CSRF-SESSION', csrfSession, { ...cookieOptions, httpOnly: true, sameSite: cookieOptions.sameSite });
      const signed = createSignedCsrf(csrfSession);
      res.status(200).json({ csrfToken: token, signedCsrf: signed });
    } catch (err) {
      res.status(500).json({ error: 'Failed to generate CSRF token' });
    }
  });
}

const healthPayload = (overrides = {}) => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    ...overrides,
});

app.get(['/health', '/health/live', '/api/health'], (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(200).json(healthPayload());
});

app.get(['/health/ready', '/api/health/ready'], async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const mongoReady = mongoose.connection.readyState === 1;
    let redisReady = true;

    if (process.env.REDIS_URL || process.env.NODE_ENV === 'production') {
        try {
            if (typeof redisClient.ping !== 'function') redisReady = false;
            else redisReady = (await redisClient.ping()) === 'PONG';
        } catch (error) {
            redisReady = false;
        }
    }

    const ready = mongoReady && redisReady;
    res.status(ready ? 200 : 503).json(healthPayload({
        status: ready ? 'ok' : 'not_ready',
        dependencies: {
            mongo: mongoReady ? 'ready' : 'not_ready',
            redis: redisReady ? 'ready' : 'not_ready',
        },
    }));
});

// Conditional CSRF middleware. For test runs we skip CSRF entirely to keep
// unit and integration tests deterministic and avoid having to fetch/attach
// tokens in every test. In non-test environments we apply the standard
// behavior: generate tokens for safe methods, validate for unsafe methods
// and accept a signed stateless fallback when present.
if (process.env.NODE_ENV === 'test') {
  app.use((req, res, next) => next());
} else {
  app.use((req, res, next) => {
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
    if (safeMethods.includes(req.method)) {
      // run csrfProtection to generate token for safe requests
      csrfProtection(req, res, (err) => {
        if (!err) {
          try {
            const token = req.csrfToken && req.csrfToken();
            if (token) {
              const isSecureRequest = isSecureFromRequest(req);
              const cookieOptions = {
                httpOnly: false,
                secure: Boolean(isSecureRequest),
                sameSite: isSecureRequest ? 'None' : 'Lax'
              };
              res.cookie('XSRF-TOKEN', token, cookieOptions);
            }
          } catch (e) {
            // ignore token generation errors for safe methods
          }
        }
        next(err);
      });
    } else {
      // For unsafe methods, allow either the standard csurf validation or a
      // server-signed stateless CSRF token provided by trusted clients. This
      // helps support cross-origin frontends (e.g., Vercel) that cannot
      // persist third-party cookies in some browsers.
      try {
        const signedHeader = req.headers['x-csrf-signed'] || req.headers['x-csrf-signed-token'];
        const csrfSession = req.cookies['CSRF-SESSION'];
        if (signedHeader && csrfSession && verifySignedCsrfToken(signedHeader, csrfSession)) {
          // Signed token valid — bypass csurf validation for this request.
          return next();
        }
      } catch (e) {
        // ignore and fall through to regular csurf validation
      }
      // validate token for unsafe methods using csurf
      csrfProtection(req, res, next);
    }
  });
}

app.use('/api/setup', setupRoutes);
app.use('/api/users', userRoutes);
app.use('/api/projects', projectRoutes);
app.use("/api/ai", aiRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/blogs', blogRoutes);
app.use('/api/diagnostics', diagnosticRoutes);

app.use(errorHandler);

export default app;
