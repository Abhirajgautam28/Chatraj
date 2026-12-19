# Testing

## Quick reference

| What | Command | Needs |
|---|---|---|
| Backend unit + integration (Jest) | `cd Backend && npm test` | nothing (in-memory mocks) |
| Backend live end-to-end (real DB, Redis, sockets, OTP) | `cd Backend && npm run e2e:live` | running API, MongoDB, Redis, `ADMIN_API_KEY`, `EMAIL_TRANSPORT=log`, `NODE_ENV!=production` |
| Backend production-safe smoke / e2e | `cd Backend && npm run smoke && npm run e2e` | running API (`BASE_URL`) |
| Frontend unit (Vitest) | `cd frontend && npx vitest run` | nothing |
| Browser end-to-end (Playwright) | `npx playwright test e2e-tests/production-gate.spec.js --headed --project=chromium` | running frontend (:5173), API (:8080), MongoDB, Redis, test credentials |
| Browser smoke (Cypress) | `cd frontend && npx cypress run` | running frontend (:5173), installed Cypress binary |
| Touched frontend lint | `cd frontend && npx eslint src/auth/UserAuth.jsx src/config/axios.js src/config/socket.js src/routes/AppRoutes.jsx src/screens/Login.jsx src/screens/Logout.jsx src/screens/Register.jsx src/screens/Project.jsx` | nothing |
| Automation agent (Python) | `python -m pytest .github/agents/chatraj_agent/tests -q` | `pytest requests pymongo` |

CI (`.github/workflows/ci.yml`) runs all of the above on every pull request.

## Running the live and browser suites locally
```bash
# Backend/.env (see .env.example) — note EMAIL_TRANSPORT=log prints OTP emails to the console
EMAIL_TRANSPORT=log ADMIN_API_KEY=dev-admin-key NODE_ENV=development node Backend/server.js
cd frontend && npx vite --port 5173
ADMIN_API_KEY=dev-admin-key npx playwright test        # from frontend/
ADMIN_API_KEY=dev-admin-key node Backend/scripts/live-e2e.mjs
```
## Health and keep-alive checks

Use these public GET endpoints:

- `/health/live` — process liveness. It should always return 200 while the Express process can respond.
- `/health/ready` — dependency readiness. It returns 200 when MongoDB and Redis are ready, or 503 otherwise.
- `/api/health` and `/api/health/ready` — API-prefixed aliases for platforms or proxies that prefer `/api` URLs.

For Cron-job.org:

1. Create a job for `https://chatraj-backend.onrender.com/health/live`.
2. Set method to `GET`.
3. Set schedule to every `10 minutes`.
4. Set timeout to at least `30 seconds`.
5. Expect HTTP `200`.
6. Set `KEEP_ALIVE_ENABLED=false` if the backend already uses Cron-job.org, preventing unnecessary internal and external duplicate pings.

Render uses `/health/live` from `render.yaml`; Docker Compose uses `/health/ready` for backend dependency readiness, and Docker has separate MongoDB and Redis health checks.

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` (and optionally `PLAYWRIGHT_CHROMIUM_ARGS`) to use an existing Chromium binary.

For Cypress, run `npx cypress install` once if the browser binary is missing, then `npx cypress run` from `frontend/`.

## Notes
- Tests never connect to a real Redis (`NODE_ENV=test` always uses the in-memory mock).
- Rate limiting is skipped under `NODE_ENV=test` unless `ENABLE_RATE_LIMIT_IN_TESTS=true`.
- Cypress specs live in `cypress/e2e` (run with `npx cypress run` after installing the Cypress binary).
