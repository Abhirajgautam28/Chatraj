// Live end-to-end checks against a RUNNING backend + database (+ Redis optional).
// Usage: BASE_URL=http://localhost:8080 ADMIN_API_KEY=... node scripts/live-e2e.mjs
// Requires NODE_ENV!=production on the server (uses /api/users/debug/raw-otp) and EMAIL_TRANSPORT=log.
import { io } from 'socket.io-client';

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const ADMIN = process.env.ADMIN_API_KEY || 'sandbox-admin-key';
const PASSWORD = 'Passw0rd!123';
const run = Date.now().toString(36);
let passed = 0; const failures = [];

const check = (name, cond, extra = '') => { if (cond) passed++; else failures.push(`${name}${extra ? ' :: ' + extra : ''}`); };

class Client {
  constructor() { this.cookies = new Map(); this.token = null; }
  jar() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }
  store(res) { for (const c of res.headers.getSetCookie?.() || []) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v === '' ) this.cookies.delete(k); else this.cookies.set(k, v); } }
  async csrf() { const r = await fetch(`${BASE}/csrf-token`, { headers: { cookie: this.jar() } }); this.store(r); return (await r.json()).csrfToken; }
  async req(method, path, body, { auth = true, headers = {} } = {}) {
    const h = { 'content-type': 'application/json', cookie: this.jar(), ...headers };
    if (!['GET', 'HEAD'].includes(method)) h['x-xsrf-token'] = await this.csrf(), h.cookie = this.jar();
    if (auth && this.token) h.authorization = `Bearer ${this.token}`;
    const r = await fetch(`${BASE}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    this.store(r);
    let json = null; try { json = await r.json(); } catch { /* none */ }
    return { status: r.status, json };
  }
}

const rawOtp = async (email) => (await (await fetch(`${BASE}/api/users/debug/raw-otp?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-key': ADMIN } })).json()).otp;
const unwrap = (j) => (j && j.data) || j;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const connect = (projectId, token) => new Promise((resolve) => {
  const s = io(BASE, { auth: { token }, query: { projectId }, transports: ['websocket'], reconnection: false });
  s.on('connect', () => resolve({ s, ok: true }));
  s.on('connect_error', (e) => { s.close(); resolve({ s: null, ok: false, error: e.message }); });
});

async function register(c, email, first = 'Live') {
  const r = await c.req('POST', '/api/users/register', { firstName: first, lastName: 'Tester', email, password: PASSWORD, googleApiKey: 'AIzaSyFAKEKEY0123456789' }, { auth: false });
  return r;
}

(async () => {
  const A = new Client(), B = new Client();
  const emailA = `live.a.${run}@example.com`, emailB = `live.b.${run}@example.com`;

  // ---- health
  check('health', (await fetch(`${BASE}/health`)).status === 200);

  // ---- registration + OTP
  let r = await register(A, emailA, 'Alice');
  check('register 201', r.status === 201, JSON.stringify(r));
  check('register returns email (no userId needed)', r.json?.email === emailA);
  r = await register(A, emailA, 'Alice');
  check('register while pending still ok (resend)', r.status === 201, JSON.stringify(r));
  let otp = await rawOtp(emailA);
  check('otp is 7 chars', typeof otp === 'string' && otp.length === 7);
  r = await A.req('POST', '/api/users/verify-otp', { email: emailA, otp: 'WRONG12' }, { auth: false });
  check('wrong otp 401', r.status === 401, JSON.stringify(r));
  r = await A.req('POST', '/api/users/verify-otp', { email: emailA, otp }, { auth: false });
  check('verify-otp by email 200 + token', r.status === 200 && !!r.json?.token, JSON.stringify(r));
  check('verify-otp hides secrets', r.json?.user && !('password' in r.json.user) && !('googleApiKey' in r.json.user) && !('otp' in r.json.user));
  A.token = r.json?.token;
  r = await register(new Client(), emailA);
  check('register existing verified -> 409', r.status === 409);

  // ---- OTP brute force lockout (separate account)
  const emailL = `live.lock.${run}@example.com`; const L = new Client();
  await register(L, emailL, 'Lock'); const realL = await rawOtp(emailL);
  let last; for (let i = 0; i < 6; i++) last = await L.req('POST', '/api/users/verify-otp', { email: emailL, otp: `BAD000${i}`.slice(0, 7) }, { auth: false });
  check('otp lockout 429 after repeated failures', last.status === 429, String(last.status));
  r = await L.req('POST', '/api/users/verify-otp', { email: emailL, otp: realL }, { auth: false });
  check('correct otp rejected while locked', r.status === 429, String(r.status));

  // ---- login (+case-insensitive email), profile
  const lc = new Client();
  r = await lc.req('POST', '/api/users/login', { email: emailA.toUpperCase(), password: PASSWORD }, { auth: false });
  check('login case-insensitive email', r.status === 200 && !!unwrap(r.json)?.token, JSON.stringify(r).slice(0, 200));
  check('login hides googleApiKey/password', !('googleApiKey' in (unwrap(r.json)?.user || {})) && !('password' in (unwrap(r.json)?.user || {})));
  r = await lc.req('POST', '/api/users/login', { email: emailA, password: 'wrong-password' }, { auth: false });
  check('bad password 401', r.status === 401, String(r.status));
  r = await A.req('GET', '/api/users/profile');
  check('profile ok', r.status === 200 && unwrap(r.json)?.user?.email === emailA);

  // ---- second user
  const bobName = `Bob${run}`; await register(B, emailB, bobName); const otpB = await rawOtp(emailB);
  r = await B.req('POST', '/api/users/verify-otp', { email: emailB, otp: otpB }, { auth: false }); B.token = r.json?.token;
  check('user B created', !!B.token);
  r = await A.req('GET', '/api/users/all');
  check('users/all lists B, no emails', r.status === 200 && (unwrap(r.json)?.users || []).some((u) => u.firstName === bobName) && !(unwrap(r.json)?.users || []).some((u) => 'email' in u));

  // ---- projects + file tree (dotted names)
  const pname = `live-proj-${run}`;
  r = await A.req('POST', '/api/projects/create', { name: pname, category: 'DSA' });
  check('create project 201', r.status === 201, JSON.stringify(r).slice(0, 200));
  const pid = unwrap(r.json)?.project?._id;
  r = await A.req('POST', '/api/projects/create', { name: pname, category: 'DSA' });
  check('duplicate project name 409', r.status === 409, String(r.status));
  r = await A.req('POST', '/api/projects/create', { name: `x-${pname}` });
  check('create without category 400', r.status === 400, String(r.status));
  const tree = { 'app.js': { file: { contents: "console.log('hi')" } }, 'package.json': { file: { contents: '{"name":"x"}' } }, '.env.example': { file: { contents: 'A=1' } }, Makefile: { file: { contents: 'all:' } } };
  r = await A.req('PUT', '/api/projects/update-file-tree', { projectId: pid, fileTree: tree });
  check('update file tree 200', r.status === 200, JSON.stringify(r).slice(0, 200));
  r = await A.req('GET', `/api/projects/get-project/${pid}`);
  const got = unwrap(r.json)?.project?.fileTree || {};
  check('dotted filenames persisted', JSON.stringify(Object.keys(got).sort()) === JSON.stringify(Object.keys(tree).sort()), JSON.stringify(Object.keys(got)));
  check('file contents intact', got['app.js']?.file?.contents === "console.log('hi')");
  r = await A.req('PUT', '/api/projects/update-file-tree', { projectId: pid, fileTree: { $where: { file: { contents: 'x' } } } });
  check('operator key rejected 400', r.status === 400, String(r.status));
  r = await B.req('GET', `/api/projects/get-project/${pid}`);
  check('non-member get-project 403 (not 401)', r.status === 403, String(r.status));
  r = await B.req('PUT', '/api/projects/update-file-tree', { projectId: pid, fileTree: { a: {} } });
  check('non-member update 403', r.status === 403, String(r.status));
  r = await A.req('GET', '/api/projects/all');
  check('projects/all omits fileTree', r.status === 200 && (r.json.projects || []).every((p) => !('fileTree' in p) || Object.keys(p.fileTree || {}).length === 0));
  r = await A.req('PUT', '/api/projects/add-user', { projectId: pid, users: ['not-an-id'] });
  check('add-user rejects bad ids', r.status === 400, String(r.status));
  r = await A.req('GET', `/api/projects/settings/${pid}`);
  check('settings get ok', r.status === 200);
  r = await B.req('GET', `/api/projects/settings/${pid}`);
  check('settings non-member 403', r.status === 403, String(r.status));

  // ---- public leaks
  const lbRes = await fetch(`${BASE}/api/users/leaderboard`); r = await lbRes.json();
  const lb = unwrap(r)?.users || [];
  check('leaderboard 200 with entries', lbRes.status === 200 && lb.length > 0, String(lbRes.status));
  check('leaderboard has no email/ids', lb.every((u) => !('email' in u) && !('_id' in u) && 'projects' in u), JSON.stringify(lb).slice(0, 200));
  const showRes = await fetch(`${BASE}/api/projects/showcase`); r = await showRes.json();
  check('showcase 200 with entries', showRes.status === 200 && Array.isArray(r.projects) && r.projects.length > 0, String(showRes.status));
  check('showcase has no ids/fileTree/users', (r.projects || []).every((p) => !('_id' in p) && !('fileTree' in p) && !('users' in p) && 'memberCount' in p), JSON.stringify(r).slice(0, 200));

  // ---- add B as collaborator, sockets
  const bId = (unwrap((await A.req('GET', '/api/users/all')).json)?.users || []).find((u) => u.firstName === bobName)?._id;
  r = await A.req('PUT', '/api/projects/add-user', { projectId: pid, users: [bId] });
  check('add collaborator 200', r.status === 200, JSON.stringify(r).slice(0, 300) + ' bId=' + bId);

  const C = new Client(); const emailC = `live.c.${run}@example.com`; await register(C, emailC, 'Carol'); r = await C.req('POST', '/api/users/verify-otp', { email: emailC, otp: await rawOtp(emailC) }, { auth: false }); C.token = r.json?.token;
  const outsider = await connect(pid, C.token);
  check('socket: non-member rejected', outsider.ok === false, outsider.error);
  const noTok = await connect(pid, 'garbage');
  check('socket: bad token rejected', noTok.ok === false);
  const sa = await connect(pid, A.token), sb = await connect(pid, B.token);
  check('socket: members connect', sa.ok && sb.ok, `${sa.error} ${sb.error}`);
  if (!(sa.ok && sb.ok)) { console.log('socket members failed:', sa.error, sb.error); }
  if (!(sa.ok && sb.ok)) { console.log('\nABORT: sockets unavailable'); failures.forEach((f) => console.log('  FAIL ' + f)); process.exit(1); }
  const seen = []; sb.s.on('project-message', (m) => seen.push(m));
  let treeEvt = null; sb.s.on('file-tree-updated', (e) => { treeEvt = e; });
  sa.s.emit('project-message', { message: 'hello from alice', sender: { _id: 'Chatraj', firstName: 'Forged', email: 'Chatraj' } });
  await sleep(700);
  const m1 = seen.find((m) => m.message === 'hello from alice');
  check('socket: message delivered', !!m1);
  check('socket: sender is server-verified, not forged', m1?.sender?.email === emailA && m1?.sender?.firstName === 'Alice' || m1?.sender?.email === emailA, JSON.stringify(m1?.sender));
  sb.s.emit('message-read', { messageId: m1?._id, userId: 'someone-else' }); await sleep(400);
  r = await A.req('GET', '/health');
  sa.s.emit('project-message', { message: '@Chatraj say hi' }); await sleep(2500);
  check('socket: @Chatraj triggers AI reply message', seen.some((m) => m.sender?._id === 'Chatraj'));
  check('socket: AI sender cannot be forged by clients', seen.filter((m) => m.sender?._id === 'Chatraj').length === 1, String(seen.filter((m) => m.sender?._id === 'Chatraj').length));
  sa.s.emit('project-message', { message: 'x'.repeat(6000) }); await sleep(300);
  check('socket: oversized message dropped', !seen.some((m) => m.message?.length === 6000));
  sa.s.close(); sb.s.close();

  // ---- blogs
  r = await A.req('POST', '/api/blogs', { title: '', content: 'x' });
  check('blog empty title 400', r.status === 400, String(r.status));
  const blocks = JSON.stringify([{ id: '1', type: 'text', value: 'Hello blog' }]);
  r = await A.req('POST', '/api/blogs', { title: `Live blog ${run}`, content: blocks });
  check('blog create 201', r.status === 201, JSON.stringify(r).slice(0, 200));
  const bid = r.json?._id;
  r = await (await fetch(`${BASE}/api/blogs/${bid}`)).json();
  check('blog by id returns blog (was 500)', r?.title === `Live blog ${run}` && r?.author?.firstName === 'Alice', JSON.stringify(r).slice(0, 200));
  r = await A.req('POST', `/api/blogs/like/${bid}`);
  check('blog like', r.status === 200 && r.json?.likes?.length === 1, JSON.stringify(r).slice(0, 200));
  r = await B.req('POST', `/api/blogs/comment/${bid}`, { text: 'Nice post' });
  check('blog comment populated author', r.status === 201 && r.json?.comments?.[0]?.user?.firstName === bobName, JSON.stringify(r).slice(0, 300));
  r = await B.req('POST', `/api/blogs/comment/${bid}`, { text: '   ' });
  check('blog empty comment 400', r.status === 400);
  r = await fetch(`${BASE}/api/blogs/not-an-id`);
  check('blog invalid id 400', r.status === 400);
  r = await A.req('POST', '/api/blogs/create', { title: `Alias ${run}`, content: blocks });
  check('blog /create alias 201', r.status === 201);

  // ---- AI endpoint shape + server-side key
  r = await A.req('POST', '/api/ai', { prompt: 'hello' });
  check('ai endpoint is successful or explicitly unavailable',
    (r.status === 200 && typeof r.json?.data?.response === 'string') ||
    (r.status === 503 && typeof r.json?.error === 'string'),
    JSON.stringify(r).slice(0, 200));

  // ---- password reset (token flow)
  const R = new Client();
  r = await R.req('POST', '/api/users/send-otp', { email: `nobody.${run}@example.com` }, { auth: false });
  check('send-otp unknown email is indistinguishable (200)', r.status === 200, String(r.status));
  r = await R.req('POST', '/api/users/send-otp', { email: emailA }, { auth: false });
  check('send-otp 200', r.status === 200);
  const rotp = await rawOtp(emailA);
  r = await R.req('POST', '/api/users/verify-otp', { email: emailA, otp: rotp }, { auth: false });
  check('reset otp verify -> reset token', r.status === 200 && !!r.json?.token, JSON.stringify(r).slice(0, 200));
  const resetToken = r.json?.token;
  const me = await R.req('GET', '/api/users/profile', undefined, { headers: { authorization: `Bearer ${resetToken}` }, auth: false });
  check('reset token cannot be used as a session (profile 401)', me.status === 401, String(me.status));
  const rsock = await connect(pid, resetToken);
  check('reset token cannot open a socket', rsock.ok === false);
  r = await R.req('POST', '/api/users/verify-otp', { email: emailA, otp: rotp }, { auth: false });
  check('reset otp is single-use', r.status === 401, String(r.status));
  const NEWPW = 'N3w-Passw0rd!x';
  r = await R.req('POST', '/api/users/update-password', { newPassword: 'short' }, { auth: false, headers: { authorization: `Bearer ${resetToken}` } });
  check('short new password 400', r.status === 400, String(r.status));
  r = await R.req('POST', '/api/users/update-password', { newPassword: NEWPW }, { auth: false, headers: { authorization: `Bearer ${resetToken}` } });
  check('update-password 200', r.status === 200, JSON.stringify(r));
  r = await R.req('POST', '/api/users/update-password', { newPassword: NEWPW + 'z' }, { auth: false, headers: { authorization: `Bearer ${resetToken}` } });
  check('reset token single-use (blacklisted)', r.status === 401, String(r.status));
  r = await new Client().req('POST', '/api/users/login', { email: emailA, password: NEWPW }, { auth: false });
  check('login with new password', r.status === 200);
  r = await new Client().req('POST', '/api/users/login', { email: emailA, password: PASSWORD }, { auth: false });
  check('old password rejected', r.status === 401);

  // ---- rate limiter: per-account, failures only
  const RL = new Client(); let codes = [];
  for (let i = 0; i < 12; i++) codes.push((await RL.req('POST', '/api/users/login', { email: `rl.${run}@example.com`, password: 'nope-nope' }, { auth: false })).status);
  check('limiter blocks brute force on one account (429)', codes.includes(429), codes.join(','));
  r = await new Client().req('POST', '/api/users/login', { email: emailB, password: PASSWORD }, { auth: false });
  check('other accounts on same IP unaffected', r.status === 200, String(r.status));
  let okLogins = 0; for (let i = 0; i < 12; i++) { const x = await new Client().req('POST', '/api/users/login', { email: emailB, password: PASSWORD }, { auth: false }); if (x.status === 200) okLogins++; }
  check('successful logins are not counted by limiter', okLogins === 12, String(okLogins));

  // ---- logout (POST) blacklists token
  const tokenBefore = B.token;
  r = await B.req('POST', '/api/users/logout');
  check('logout POST 200', r.status === 200, String(r.status));
  r = await new Client().req('GET', '/api/users/profile', undefined, { headers: { authorization: `Bearer ${tokenBefore}` }, auth: false });
  check('token blacklisted after logout', r.status === 401, String(r.status));

  // ---- error handler does not leak internals
  r = await A.req('GET', '/api/projects/get-project/zzz');
  check('invalid project id -> 400 json', r.status === 400);

  console.log(`\nLIVE E2E: ${passed} passed, ${failures.length} failed`);
  failures.forEach((f) => console.log('  FAIL ' + f));
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error('E2E crashed:', e); process.exit(2); });
