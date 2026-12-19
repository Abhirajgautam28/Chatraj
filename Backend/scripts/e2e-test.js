// Light, production-safe end-to-end flow (no DB access, no admin key, no OTP needed).
// Usage: BASE_URL=https://your-backend node scripts/e2e-test.js
import assert from 'assert';

const base = (process.env.BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
const rnd = Math.random().toString(36).slice(2, 8);
const testUser = {
  firstName: 'E2E',
  lastName: 'Tester',
  email: `e2e+${rnd}@example.com`,
  password: 'Passw0rd!123',
  googleApiKey: 'fake-key-1234567890',
};

const jar = new Map();
const store = (res) => {
  for (const c of res.headers.getSetCookie?.() || []) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
};
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

async function csrfToken() {
  const res = await fetch(`${base}/csrf-token`, { headers: { cookie: cookieHeader() } });
  store(res);
  return (await res.json()).csrfToken;
}

async function post(path, body) {
  const token = await csrfToken();
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-xsrf-token': token, cookie: cookieHeader() },
    body: JSON.stringify(body),
  });
  store(res);
  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  return { status: res.status, json };
}

async function run() {
  console.log('E2E: Using base URL', base);

  console.log('E2E: Registering user', testUser.email);
  let r = await post('/api/users/register', testUser);
  assert.strictEqual(r.status, 201, `Register failed: ${r.status} ${JSON.stringify(r.json)}`);
  assert.strictEqual(r.json.email, testUser.email, 'register must return the email to verify');

  console.log('E2E: Verifying with a wrong OTP must fail');
  r = await post('/api/users/verify-otp', { email: testUser.email, otp: 'WRONG00' });
  assert.ok([401, 429].includes(r.status), `Wrong OTP should be rejected, got ${r.status}`);

  console.log('E2E: Logging in before verification must fail');
  r = await post('/api/users/login', { email: testUser.email, password: testUser.password });
  assert.ok([401, 403].includes(r.status), `Unverified login should be rejected, got ${r.status}`);

  for (const path of ['/health', '/api/blogs', '/api/projects/showcase', '/api/users/leaderboard']) {
    const res = await fetch(`${base}${path}`);
    assert.strictEqual(res.status, 200, `${path} -> ${res.status}`);
    console.log(`E2E: ${path} -> 200`);
  }

  const lb = await (await fetch(`${base}/api/users/leaderboard`)).json();
  const users = (lb.data && lb.data.users) || lb.users || [];
  assert.ok(users.every((u) => !('email' in u)), 'leaderboard must not expose emails');

  console.log('E2E: Completed flow checks successfully');
}

run().catch((err) => {
  console.error('E2E: Error', err.message || err);
  process.exit(1);
});
