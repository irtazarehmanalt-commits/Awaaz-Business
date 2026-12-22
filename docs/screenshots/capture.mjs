// Takes the report screenshots from the running test server (mock AI, so no GPU is needed).
//   1. start the test server:   cd e2e && node server.js          (port 4100)
//   2. run:                     node docs/screenshots/capture.mjs
// Every picture is of the real application; the voice commands use the built-in mock samples
// or the "text injection" testing box, as the project description allows.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(new URL('../../e2e/package.json', import.meta.url))('@playwright/test');
const dir = fileURLToPath(new URL('./v2/', import.meta.url));
fs.mkdirSync(dir, { recursive: true });
const BASE = process.env.BASE_URL || 'http://localhost:4100';
const DESK = { width: 1366, height: 768 }, PHONE = { width: 390, height: 844 };

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const shot = async (page, name, opts = {}) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: dir + name + '.png', ...opts });
  console.log('shot', name);
};
const el = async (locator, name) => { await locator.page().waitForTimeout(350); await locator.screenshot({ path: dir + name + '.png' }); console.log('shot', name); };

async function open(viewport) {
  const page = await (await browser.newContext({ viewport, baseURL: BASE, acceptDownloads: true })).newPage();
  page.id = (x) => page.getByTestId(x);
  return page;
}
async function login(page, phone, { as } = {}) {
  await page.goto(as ? `/?as=${as}` : '/login');
  await page.id('phone').fill(phone);
  await page.id('submit').click();
  await page.id('code').waitFor();
  const { code } = await (await page.request.get(`/api/auth/test-otp?phone=${encodeURIComponent('+92' + phone.slice(1))}`)).json();
  await page.id('code').fill(code);
  await page.id('submit').click();
}
async function onboard(page, name, owner, city) {
  await page.id('business-name').fill(name);
  if (owner) await page.locator('#owner').fill(owner);
  if (city) await page.locator('#city').fill(city);
  await page.id('save-profile').click();
  await page.id('tab-customers').waitFor();
}
async function addContact(page, name, phone, email) {
  await page.id('tab-customers').click();
  await page.id('add-customer').click();
  await page.id('customer-name').fill(name);
  await page.id('customer-phone').fill(phone);
  if (email) await page.id('customer-email').fill(email);
  await page.id('customer-save').click();
  await page.locator('.chat-head').getByText(name).first().waitFor();
}
async function say(page, text) {
  await page.id('message-input').fill(text);
  await page.id('message-send').click();
  await page.id('message').last().waitFor();
}
async function chatCommand(page, text) {
  const panel = page.id('chat-test');
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  await page.id('chat-text').fill(text);
  await page.id('chat-send').click();
  await page.id('confirm').last().waitFor();
}
async function dashboardCommand(page, { sample, text }) {
  await page.id('tab-dashboard').click();
  const panel = page.id('test-panel');
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  const before = await page.id('command-card').count();
  if (sample) await page.id(`sample-${sample}`).click();
  else { await page.id('test-text').fill(text); await page.id('test-send').click(); }
  const card = page.id('command-card').first();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid=command-card]').length > n || true, before);
  await card.waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid=command-card]')?.dataset.status !== 'processing', null, { timeout: 15000 }).catch(() => {});
  return card;
}
const confirmCard = async (card) => { await card.getByTestId('confirm').click(); await card.page().waitForFunction(() => ['done', 'failed'].includes(document.querySelector('[data-testid=command-card]')?.dataset.status), null, { timeout: 15000 }).catch(() => {}); };
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log('FAILED', name, e.message.split('\n')[0]); } };

// ---------------------------------------------------------------- shop A, desktop
const a = await open(DESK);
await a.goto('/login');
await shot(a, '01-login-desktop');
await a.id('phone').fill('03001234567');
await a.id('submit').click();
await a.id('code').waitFor();
await shot(a, '02-code-desktop');
const { code } = await (await a.request.get('/api/auth/test-otp?phone=%2B923001234567')).json();
await a.id('code').fill(code);
await a.id('submit').click();
await a.id('business-name').fill('ریاض ٹیلرز');
await a.locator('#owner').fill('ریاض احمد');
await a.locator('#city').fill('لاہور');
await shot(a, '03-profile-desktop');
await a.id('save-profile').click();
await a.id('tab-customers').waitFor();
await shot(a, '04-empty-desktop');

await addContact(a, 'Bilal', '03008888888');
await say(a, 'Salam Bilal bhai, aap ka suit tayyar hai');
await addContact(a, 'Sana', '03009999999', 'sana@example.com');
await say(a, 'کل دکان پر آ جائیں');
await addContact(a, 'Ahmed', '03007777777');
await say(a, 'السلام علیکم، بل بھیج رہا ہوں');
await step('chat confirm', async () => {
  await chatCommand(a, 'Send a bill of 4500 for stitching');
  await shot(a, '05-chat-confirm-desktop');
  await a.id('confirm').last().click();
  await a.id('chat-invoice').first().waitFor();
  await shot(a, '06-chat-bill-desktop');
});
await step('pdf', async () => {
  const [file] = await Promise.all([a.waitForEvent('download'), a.id('bill-pdf').first().click()]);
  const pdf = dir + 'bill.pdf';
  await file.saveAs(pdf);
  const bytes = fs.readFileSync(pdf);
  const start = bytes.indexOf(Buffer.from([0xff, 0xd8, 0xff])), end = bytes.lastIndexOf(Buffer.from([0xff, 0xd9]));
  fs.writeFileSync(dir + '07-bill-pdf.jpg', bytes.subarray(start, end + 2));
  console.log('shot 07-bill-pdf.jpg');
});
await a.id('tab-customers').click();
await shot(a, '08-contacts-desktop');

// Voice commands on the dashboard, using the mock audio samples (Urdu transcripts).
await step('sample invoice', async () => {
  const card = await dashboardCommand(a, { sample: 'ur-invoice' });
  await el(card, '09-card-ready');
  await confirmCard(card);
  await el(a.id('command-card').first(), '10-card-done');
});
await step('missing', async () => el(await dashboardCommand(a, { text: 'Send a bill to Bilal' }), '11-card-missing'));
await step('cancel missing', async () => a.id('cancel').first().click());
await addContact(a, 'Ahmed Khan', '03017777777');
await step('choice', async () => {
  const card = await dashboardCommand(a, { sample: 'ur-payment' });
  await el(card, '12-card-choice');
  await card.getByTestId('pick-customer').click();
  await a.id('contact-picker').waitFor();
  await shot(a, '13-contact-picker');
  await a.id('picker-contact').filter({ hasText: '03007777777' }).click();
  await confirmCard(card);
});
await step('unsupported', async () => el(await dashboardCommand(a, { sample: 'ur-weather' }), '14-card-unsupported'));
await step('stock', async () => {
  let card = await dashboardCommand(a, { sample: 'ur-stock' });
  await el(card, '15-card-stock');
  await confirmCard(card);
  for (const t of ['Add 20 kg of sugar at 160 each', 'Add 3 packets of thread', 'Add 120 meters of lawn cloth at 450 each']) {
    card = await dashboardCommand(a, { text: t });
    if (await card.getByTestId('confirm').isEnabled()) await confirmCard(card);
  }
});
await step('expense', async () => { const card = await dashboardCommand(a, { text: 'I spent 3000 on electricity' }); await confirmCard(card); });
await step('reminder', async () => { const card = await dashboardCommand(a, { sample: 'ur-reminder' }); if (await card.getByTestId('confirm').isEnabled()) await confirmCard(card); });
await step('query', async () => {
  const card = await dashboardCommand(a, { sample: 'ur-query' });
  if (await card.getByTestId('confirm').isEnabled()) await confirmCard(card);
  await el(a.id('command-card').first(), '16-card-questions');
});
await step('dashboard', async () => {
  await a.id('tab-dashboard').click();
  await a.evaluate(() => window.scrollTo(0, 0));
  await shot(a, '17-dashboard-desktop', { fullPage: true });
});
await step('stock tab', async () => { await a.id('tab-stock').click(); await shot(a, '18-stock-desktop'); });
await step('money tab', async () => { await a.id('tab-money').click(); await shot(a, '19-money-desktop'); });

// ---------------------------------------------------------------- shop B: another business that A saved
const b = await open(DESK);
await login(b, '03021234567');
await onboard(b, 'HSN Traders', 'Hassan', 'Multan');
await addContact(b, 'Riaz Tailors', '03001234567');
await say(b, 'Riaz sahib, kapra pohanch gaya?');
await step('A adds B and bills', async () => {
  await addContact(a, 'HSN Traders', '03021234567');
  await say(a, 'Ji pohanch gaya, bill bhej raha hoon');
  await chatCommand(a, 'Send a bill of 25000 for lawn cloth');
  await a.id('confirm').last().click();
  await a.id('chat-invoice').first().waitFor();
  await shot(a, '20-peer-sender-desktop');
});
await step('B receives', async () => {
  await b.id('tab-customers').click();
  await b.locator('.person').filter({ hasText: 'Riaz Tailors' }).click();
  await b.id('accept-bill').first().waitFor();
  await shot(b, '21-peer-receiver-desktop');
  await b.id('tab-bills').click();
  await shot(b, '22-bills-received-desktop');
  await b.id('received-invoice').first().getByTestId('accept-bill').click();
  await b.waitForTimeout(800);
});
await step('A bills tab', async () => { await a.id('tab-bills').click(); await a.waitForTimeout(800); await shot(a, '23-bills-sent-desktop'); });

// A third shop saves B's number, but B has not saved theirs: it shows under "Businesses".
const c = await open(DESK);
await login(c, '03031234567');
await onboard(c, 'جٹ سٹور', 'جٹ', 'ملتان');
await addContact(c, 'HSN', '03021234567');
await say(c, 'آپ کا آرڈر تیار ہے');
await step('B businesses tab', async () => {
  await b.id('tab-customers').click();
  await b.id('switch-shops').click();
  await b.locator('.person, .shop-row, a').filter({ hasText: 'جٹ سٹور' }).first().click();
  await b.waitForTimeout(600);
  await shot(b, '24-businesses-tab-desktop');
});

// ---------------------------------------------------------------- admin
const admin = await open(DESK);
await login(admin, '03000000001', { as: 'admin' });
await admin.id('admin-shop').first().waitFor();
await shot(admin, '25-admin-tree', { fullPage: true });
await admin.id('admin-people-tab').click();
await shot(admin, '26-admin-people', { fullPage: true });

// ---------------------------------------------------------------- phone layout
const m = await open(PHONE);
await m.goto('/login');
await shot(m, '27-login-phone');
await login(m, '03001234567');
await m.id('tab-customers').waitFor();
await shot(m, '28-contacts-phone');
await step('phone chat', async () => { await m.locator('.person').filter({ hasText: 'Ahmed' }).first().click(); await m.id('message-input').waitFor(); await shot(m, '29-chat-phone'); await m.id('chat-back').click(); });
await step('phone dashboard', async () => { await m.id('tab-dashboard').click(); await m.id('mic').waitFor(); await shot(m, '30-dashboard-phone'); });
await step('phone stock', async () => { await m.id('tab-stock').click(); await shot(m, '31-stock-phone'); });

await browser.close();
