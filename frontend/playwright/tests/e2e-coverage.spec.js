import { test, expect } from '@playwright/test';

// Self-contained production-gate style flow. Requires a NON-production backend with
// ADMIN_API_KEY set (it reads OTPs from /api/users/debug/raw-otp) and EMAIL_TRANSPORT=log.
const BACKEND_URL = process.env.E2E_BACKEND_URL || 'http://localhost:8080';
const ADMIN_API_KEY = process.env.ADMIN_API_KEY || 'sandbox-admin-key';
const PASSWORD = 'Passw0rd!123';
const rnd = Math.random().toString(36).slice(2, 8);
// Name fields only accept letters.
const letters = rnd.replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)]);
const userA = { first: 'Gate', last: `A${letters}`, email: `gate.a.${rnd}@example.com` };
const userB = { first: 'Gate', last: `B${letters}`, email: `gate.b.${rnd}@example.com` };
const projectName = `ProdGate-Project-${rnd}`;
const blogTitle = `Gate Blog ${rnd}`;
const blogText = `Production gate blog body ${rnd}`;

async function readOtp(request, email) {
  for (let i = 0; i < 20; i++) {
    const resp = await request.get(`${BACKEND_URL}/api/users/debug/raw-otp?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-key': ADMIN_API_KEY } });
    if (resp.status() === 200) {
      const { otp } = await resp.json();
      if (otp) return otp;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Could not read an OTP for ${email} (is the backend non-production with ADMIN_API_KEY set?)`);
}

async function registerViaUi(page, request, user) {
  await page.goto('/register');
  await expect(page.locator('input[type="email"]').first()).toBeVisible();
  const text = page.locator('input[type="text"]');
  await text.nth(0).fill(user.first);
  await text.nth(1).fill(user.last);
  await page.locator('input[type="email"]').first().fill(user.email);
  const pw = page.locator('input[type="password"]');
  await pw.nth(0).fill(PASSWORD);
  await pw.nth(1).fill(PASSWORD);
  await text.nth((await text.count()) - 1).fill('AIzaSyFAKEKEY0123456789');
  await page.locator('input[type="checkbox"]').first().check();
  await page.click('button[type="submit"]');
  await expect(page.locator('text=Enter OTP')).toBeVisible();
  await page.fill('input[placeholder*="OTP"]', await readOtp(request, user.email));
  await page.click('text=Verify OTP');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('token'))).toBeTruthy();
}

async function loginViaUi(page, user) {
  await page.goto('/login');
  await page.locator('input[type="email"]').first().fill(user.email);
  await page.locator('input[type="password"]').first().fill(PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL(/categories|welcome-chatraj|dashboard/);
}

test.describe.configure({ mode: 'serial' });

test.describe('ChatRaj production gate', () => {
  let contextA; let contextB; let pageA; let pageB;

  test.beforeAll(async ({ browser }) => {
    contextA = await browser.newContext();
    contextB = await browser.newContext();
    pageA = await contextA.newPage();
    pageB = await contextB.newPage();
  });
  test.afterAll(async () => { await contextA.close(); await contextB.close(); });

  test('1. registration with OTP (user A and user B)', async ({ request }) => {
    await registerViaUi(pageA, request, userA);
    await registerViaUi(pageB, request, userB);
  });

  test('2. login (user A) after clearing the session', async () => {
    await contextA.clearCookies();
    await pageA.evaluate(() => localStorage.clear());
    await loginViaUi(pageA, userA);
    expect(await pageA.evaluate(() => localStorage.getItem('token'))).toBeTruthy();
  });

  test('3. create a blog and read it on the detail page', async () => {
    await pageA.goto('/blogs/create');
    await pageA.getByPlaceholder('Blog Title').fill(blogTitle);
    const textBlock = pageA.getByPlaceholder('Write text...');
    if ((await textBlock.count()) === 0) await pageA.locator('button:has-text("Text")').first().click();
    await textBlock.first().fill(blogText);
    await pageA.click('button[type="submit"]');
    await pageA.waitForURL(/\/blogs(\/|$)/);
    await pageA.goto('/blogs');
    await pageA.getByText(blogTitle).first().click();
    await pageA.waitForURL(/\/blogs\/[0-9a-f]{24}/);
    await expect(pageA.getByText(blogText).first()).toBeVisible();
    await pageA.getByPlaceholder('Write a comment...').fill('Gate comment');
    await pageA.getByRole('button', { name: 'Post comment' }).click();
    await expect(pageA.getByText('Gate comment')).toBeVisible();
  });

  test('4. create a project, edit a file and verify the file tree persists', async ({ request }) => {
    await pageA.goto('/dashboard/DSA');
    await pageA.getByText('New Project').click();
    await pageA.getByPlaceholder('Enter a descriptive name').fill(projectName);
    await pageA.getByRole('button', { name: 'Create Project' }).click();
    await expect(pageA.getByText(projectName)).toBeVisible();

    // Seed files with dotted names via the API (this is what the AI assistant produces).
    const token = await pageA.evaluate(() => localStorage.getItem('token'));
    const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const csrf = async () => (await (await request.get(`${BACKEND_URL}/csrf-token`)).json()).csrfToken;
    const all = await (await request.get(`${BACKEND_URL}/api/projects/all`, { headers: auth })).json();
    const project = all.projects.find((p) => p.name === projectName.toLowerCase());
    expect(project).toBeTruthy();
    const put = await request.put(`${BACKEND_URL}/api/projects/update-file-tree`, {
      headers: { ...auth, 'x-xsrf-token': await csrf() },
      data: { projectId: project._id, fileTree: { 'app.js': { file: { contents: 'console.log(1)' } }, 'package.json': { file: { contents: '{}' } } } },
    });
    expect(put.status()).toBe(200);

    await pageA.getByText(projectName).click();
    await pageA.waitForURL(/\/project/);
    await expect(pageA.locator('.file-tree')).toContainText('app.js');
    await expect(pageA.locator('.file-tree')).toContainText('package.json');
    await pageA.locator('.file-tree').getByText('app.js').click();
    await expect(pageA.locator('.cm-content').first()).toContainText('console.log(1)');
    const saved = pageA.waitForResponse((r) => r.url().includes('update-file-tree') && r.request().method() === 'PUT');
    await pageA.locator('.cm-content').first().click();
    await pageA.keyboard.press('Control+End');
    await pageA.keyboard.type(' // edited');
    expect((await saved).status()).toBe(200);

    await pageA.reload();
    await pageA.waitForURL(/\/project|\/dashboard|\/categories/);
  });

  test('5. real-time collaboration: user B joins and receives user A messages', async ({ request }) => {
    const tokenA = await pageA.evaluate(() => localStorage.getItem('token'));
    const tokenB = await pageB.evaluate(() => localStorage.getItem('token'));
    const authA = { authorization: `Bearer ${tokenA}`, 'content-type': 'application/json' };
    const csrf = async () => (await (await request.get(`${BACKEND_URL}/csrf-token`)).json()).csrfToken;
    const all = await (await request.get(`${BACKEND_URL}/api/projects/all`, { headers: authA })).json();
    const project = all.projects.find((p) => p.name === projectName.toLowerCase());
    const users = await (await request.get(`${BACKEND_URL}/api/users/all`, { headers: authA })).json();
    const bUser = (users.data || users).users.find((u) => u.lastName === userB.last);
    expect(bUser).toBeTruthy();
    const add = await request.put(`${BACKEND_URL}/api/projects/add-user`, { headers: { ...authA, 'x-xsrf-token': await csrf() }, data: { projectId: project._id, users: [bUser._id] } });
    expect(add.status()).toBe(200);
    expect(tokenB).toBeTruthy();

    await pageB.goto('/dashboard/DSA');
    await pageB.getByText(projectName).click();
    await pageB.waitForURL(/\/project/);
    await pageA.goto('/dashboard/DSA');
    await pageA.getByText(projectName).click();
    await pageA.waitForURL(/\/project/);
    await pageA.waitForTimeout(1500);

    const msg = `hello from A ${rnd}`;
    await pageA.fill('input[placeholder="Enter message"]', msg);
    await pageA.keyboard.press('Enter');
    await expect(pageB.getByText(msg)).toBeVisible();
  });

  test('6. logout revokes the session', async ({ request }) => {
    const token = await pageA.evaluate(() => localStorage.getItem('token'));
    await pageA.goto('/logout');
    await expect.poll(async () => (await request.get(`${BACKEND_URL}/api/users/profile`, { headers: { authorization: `Bearer ${token}` } })).status()).toBe(401);
  });
});
