# 🚀 ChatRaj API Documentation

This document outlines the API endpoints available in the ChatRaj backend.

## 🔐 Authentication
Most endpoints require a valid JWT passed in the `Authorization: Bearer <token>` header or in the `token` cookie.
State-changing requests (POST/PUT/DELETE) also need a CSRF token: call `GET /csrf-token` and send the returned
`csrfToken` in the `X-XSRF-TOKEN` header (the `_csrf` cookie it sets must be sent back too).

Responses are usually wrapped as `{ success, message, data: {...} }`. A few endpoints (blogs, `/api/projects/all`,
`/api/projects/showcase`, auth OTP endpoints) return the payload directly; each section below says which.

Rate limits are per client IP **and** target account; only failed attempts count for login/OTP verification.

---

## 👤 User Endpoints

### Register User
`POST /api/users/register`
- **Body:** `{ firstName, lastName, email, password (8-128 chars), googleApiKey }`
- **Response:** `201 Created` `{ message, email }` - an OTP was emailed (valid for 15 minutes). `409` if the email is already registered.

### Verify OTP (registration **and** password reset)
`POST /api/users/verify-otp`
- **Body:** `{ email, otp }` (`userId` is still accepted for older clients)
- **Registration OTP →** `200 { message, token, user }` and a session cookie is set.
- **Password-reset OTP →** `200 { message, token, user }` where `token` is a 15-minute, single-purpose reset token (it cannot be used as a session).
- Wrong codes → `401`; after 5 failures the account is locked for 15 minutes (`429`) until a new OTP is requested.

### Send password-reset OTP
`POST /api/users/send-otp` — Body `{ email }`. Always answers `200` (no account enumeration). The OTP expires after 10 minutes.

### Login
`POST /api/users/login` — Body `{ email, password }` → `200 { data: { user, token } }`; `401` bad credentials, `403` unverified account.

### Update password (after reset verification)
`POST /api/users/update-password` — `Authorization: Bearer <reset token>`, Body `{ newPassword (min 8) }`. The reset token is single-use.

### Logout
`POST /api/users/logout` (`GET` is kept for older clients) — revokes the current token.

### Other
- `GET /api/users/profile` (auth) → `{ data: { user } }` (token claims)
- `GET /api/users/all` (auth) → `{ data: { users: [{ _id, firstName, lastName }] } }`
- `GET /api/users/leaderboard` (public) → `{ data: { users: [{ firstName, lastName, projects }] } }` (no emails/ids)

---

## 📁 Project Endpoints (all auth required unless noted)

- `POST /api/projects/create` — Body `{ name, category, users? }` → `201 { data: { project } }`; `409` if the name is taken.
- `GET /api/projects/all` → `{ projects }` (file trees omitted)
- `GET /api/projects/get-project/:projectId` → `{ data: { project } }` incl. `fileTree`; `403` if you are not a member.
- `PUT /api/projects/add-user` — Body `{ projectId, users: [userId, ...] }` (valid, existing users only)
- `PUT /api/projects/update-file-tree` — Body `{ projectId, fileTree }`. File names may contain dots (`app.js`); keys starting with `$` are rejected (`400`). Max 2 MB.
- `GET|PUT /api/projects/settings/:projectId`, `GET|PUT /api/projects/sidebar-settings/:projectId`
- `GET /api/projects/showcase` (public) → `{ projects: [{ name, category, memberCount }] }`

---

## 🤖 AI Endpoints

- `POST /api/ai` (auth) — Body `{ prompt }` → `{ data: { response } }`. The Gemini key stored on your account is used (falling back to the server key); keys are never accepted from or returned to clients.
- `GET /api/ai/get-result?prompt=...` (auth) — same, as a GET.

---

## 📝 Blog Endpoints
- `GET /api/blogs` (public) → array of blogs (authors populated)
- `GET /api/blogs/:id` (public) → blog with populated author and comment authors
- `POST /api/blogs` (alias: `POST /api/blogs/create`) (auth) — Body `{ title (<=200), content }` → `201` blog
- `POST /api/blogs/like/:id` (auth) toggles your like → blog
- `POST /api/blogs/comment/:id` (auth) — Body `{ text (<=1000) }` → `201` blog
- `POST /api/blogs/generate` (auth) — Body `{ topic }` → `{ content }`

`content` is a JSON string of blocks: `[{ id, type: "text"|"image"|"video"|"code"|"quote", content }]`.

---

## 🔌 Socket.io Events

### Connection
Connect to the root namespace with the JWT in `handshake.auth.token` and the project in `handshake.query.projectId`.
The connection is refused unless the token is valid, not revoked, not a reset token, **and the user is a member of the project**.

### Inbound Events (Client -> Server)
Identity is always taken from the verified token; any `sender`/`userId` supplied by the client is ignored.
- `project-message`: `{ message (<=5000 chars), parentMessageId? }`. Mentioning `@Chatraj` asks the AI; generated files are merged into the project and saved by the server.
- `message-delivered` / `message-read`: `{ messageId }`
- `message-reaction`: `{ messageId, emoji }` (empty emoji removes your reaction)
- `typing` / `stop-typing`: no payload

### Outbound Events (Server -> Client)
- `project-message`: a new message (AI messages have `sender._id === "Chatraj"`; clients cannot forge this).
- `file-tree-updated`: `{ fileTree }` after the AI generated/changed files.
- `message-delivered`, `message-read`: `{ messageId, userId }`
- `message-reaction`: the updated message
- `typing` / `stop-typing`: `{ userId, projectId }`
- `rate-limited`: you are sending more than 20 messages per 10 seconds
