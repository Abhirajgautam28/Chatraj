# ChatRaj production hardening - detailed update

## What changed and why

### Authentication and session handling

Before: the frontend stored the JWT in `localStorage`, and API/socket requests used it as a bearer token.

Now:
- The backend sets an HTTP-only session cookie.
- The Axios client no longer stores or reads the JWT from `localStorage`.
- Socket.IO authenticates with the HTTP-only cookie and with the project ID.
- Logout is available only through authenticated `POST /api/users/logout`; the state-changing GET logout route was removed.
- `401` responses redirect only; they do not manage bearer-token storage.

Why: `localStorage` authentication is readable by injected JavaScript. HTTP-only cookies keep the session out of script storage and reduce XSS account takeover risk.

### reCAPTCHA

Before: the frontend showed reCAPTCHA, but the backend did not verify the token.

Now:
- Login and registration send the reCAPTCHA token to the backend.
- The backend verifies the token with Google reCAPTCHA.
- Invalid or missing production tokens return 403.
- Development explicitly allows only the test bypass token or local development behavior.

Why: client-widget completion does not prove server-side verification and can be bypassed by direct API calls.

### Redis and logout revocation

Before: production could use an in-memory Redis-compatible `Map` when `REDIS_URL` was absent. HTTP auth and sockets used different Redis-failure behavior.

Now:
- Production startup requires `REDIS_URL`, `CSRF_SIGNING_SECRET`, `DATA_ENCRYPTION_KEY`, and `RECAPTCHA_SECRET_KEY`.
- Production performs a Redis ping before listening.
- Socket authentication fails closed on Redis outages in production.
- Logout and reset-token revocation use Redis consistently.

Why: process-local security state is lost on restart or differs across instances. Shared Redis is required for logout, OTP limits, pending registrations, and distributed instances.

### CSRF fallback

Before: a signed CSRF fallback token could be used for one hour without a session binding.

Now:
- The fallback is bound to a server-set `CSRF-SESSION` cookie.
- Verification requires both the signed token and matching session cookie.
- Cross-origin and same-origin fallback behavior remains supported.

Why: replay and cross-session reuse are reduced while retaining support for browsers that block third-party cookies.

### Per-user Gemini key encryption

Before: `googleApiKey` was stored as plaintext in MongoDB and included in pending-registration Redis JSON.

Now:
- Per-user Gemini keys are AES-256-GCM encrypted at rest.
- Pending registration Redis JSON uses the encrypted value.
- The key is decrypted only inside the server when calling Gemini.
- `toPublicUser` continues to remove the key from API responses.

Why: database or Redis disclosure should not immediately expose reusable Gemini credentials.

### Project persistence

Before:
- Duplicate project names could return 500 instead of 409.
- Project routes relied on navigation state and could lose the project on refresh.
- Autosave marked edits clean before a successful request.
- Read receipts inserted a fake `other-user` value.
- Messages were stored but had no member-authorized history endpoint.

Now:
- Duplicate project names are detected before insert and translated to 409; duplicate-key races are normalized to 409.
- Project URLs use `/project/:projectId` and fetch from the URL.
- Message history is fetched from `/api/projects/messages/:projectId` with membership checks and pagination.
- Autosave retries with exponential backoff and flushes pending edits on leave/beforeunload.
- Read receipt rendering uses only server-provided delivery/read fields.
- Project settings use deep merging and only save after server settings load.

Why: refresh, duplicate insertion, network failures, collaboration reload, and receipt accuracy need server-authoritative behavior.

### Socket scaling and authorization

Before:
- Socket.IO ran on a single process with no Redis adapter.
- Messages and AI replies were not available through a history API.

Now:
- Socket.IO uses `@socket.io/redis-adapter` when Redis is configured.
- Project rooms and socket connections remain membership-authorized.
- Socket identity is read from the verified JWT/cookie, not client payloads.
- Message history is scoped to project members.

Why: multi-instance deployments need Redis broadcast propagation, and reloading a project must restore chat history.

### Blog likes

Before: blog likes used `indexOf(user._id)`, which can compare distinct ObjectId instances incorrectly.

Now: likes use MongoDB `$addToSet` and `$pull` with idempotent toggle behavior.

Why: repeated or concurrent requests should not append duplicate user IDs.

### AI provider behavior

Before: missing keys and provider failures were converted into 200 text responses.

Now:
- Missing or failed AI configuration throws an explicit 503 `AiServiceError`.
- Gemini uses `gemini-2.5-flash` with `gemini-2.0-flash` fallback.
- AI HTTP controllers return the provider status instead of pretending success occurred.

Why: clients and monitoring must distinguish unavailable AI from successful generated content.

### MongoDB reconnection

Before: SRV DNS fallback returned a connected Mongoose instance without installing disconnect/reconnect handlers.

Now:
- Normal and resolved-host MongoDB connections share lifecycle handler setup.
- Disconnection schedules reconnection for both paths.

Why: fallback connections must recover in the same way as the normal connection path.

### Docker/CORS

Before: Docker published frontend port 3080 was not in the backend CORS allowlist.

Now: CORS includes localhost/127.0.0.1 on Docker port 3080.

Why: local Compose frontend requests must reach the Docker backend.

### Frontend cleanup

Before: several touched components used random values during React render and stale imports/references remained after receipt changes.

Now:
- Animation values are deterministic.
- Touched auth, Axios, Socket, route, project, login, logout, and register files pass ESLint.
- The stale `patchedMessages` receipt reference was removed.

## Health and keep-alive changes

Before: `/health` existed as a basic process response, but there was no separate liveness/readiness contract or API-prefixed cron alias.

Now:
- `/health/live` and `/api/health` return process liveness with uptime and `Cache-Control: no-store`.
- `/health/ready` and `/api/health/ready` return 200 only when MongoDB and Redis are ready; otherwise they return 503.
- Render health checks use `/health/live` so dependency hiccups do not trigger process restarts.
- Docker health checks cover the backend, MongoDB, and Redis.
- The internal HTTPS keep-alive ping uses `/health/live` and can be disabled with `KEEP_ALIVE_ENABLED=false` when Cron-job.org performs external pings.

For Cron-job.org, call `https://chatraj-backend.onrender.com/health/live` every 10 minutes using GET and expect 200.

## Test commands

```powershell
cd D:\ChatRaj\Backend
npm test -- --runInBand

cd D:\ChatRaj\frontend
npx vitest run
npx cypress run
npm run build
npx eslint src/auth/UserAuth.jsx src/config/axios.js src/config/socket.js src/routes/AppRoutes.jsx src/screens/Login.jsx src/screens/Logout.jsx src/screens/Register.jsx src/screens/Project.jsx

cd D:\ChatRaj
python -m pytest .github/agents/chatraj_agent/tests -q
node --env-file=Backend/.env Backend/scripts/live-e2e.mjs
npx playwright test e2e-tests/production-gate.spec.js --headed --project=chromium
```

## Verified locally

- Backend Jest: 133/133
- Frontend Vitest: 55/55 from the earlier complete run; a later resource-heavy rerun lost a worker under Node heap pressure
- Automation agent: 7/7
- Production build: passed
- Live E2E: 69/69
- Headed Playwright: 7/7
- Cypress: 3/3
- Touched frontend ESLint: passed
- Backend health: 200
- Frontend: 200

## Required production configuration

```env
NODE_ENV=production
MONGODB_URI=
JWT_SECRET=
REDIS_URL=
CSRF_SIGNING_SECRET=
DATA_ENCRYPTION_KEY=
RECAPTCHA_SECRET_KEY=
VITE_RECAPTCHA_SITE_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_FALLBACK_MODEL=gemini-2.0-flash
CORS_ALLOWED_ORIGINS=
EMAIL_TRANSPORT=
SENDGRID_API_KEY=
SMTP_HOST=
SMTP_PORT=
SMTP_USER=
SMTP_PASS=
SMTP_FROM=
```

## Manual checks

1. Confirm no JWT is stored under `localStorage` after login.
2. Confirm the session cookie is HTTP-only; confirm Secure/SameSite=None in production.
3. Attempt GET logout and confirm it is not a logout operation.
4. Use POST logout and confirm Redis revocation and cookie clearing.
5. Refresh `/project/:projectId` and confirm chat/history/file tree load.
6. Create the same project name twice and confirm the second response is 409.
7. Repeat a blog like and confirm one user ID remains.
8. Test AI with valid credentials and confirm success; test unavailable credentials and confirm 503.
9. Verify registration/login reCAPTCHA server rejection by direct API calls.
10. Restart the backend and confirm Redis-backed login/security state remains correct.
