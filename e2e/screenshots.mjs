// Drives a running server (E2E_MODE=true) and saves the screenshots used in the report.
import { chromium, devices } from '@playwright/test';

const base = process.env.BASE_URL || 'http://localhost:4000';
const out = new URL('../docs/screenshots/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const phoneContext = () => browser.newContext({ ...devices['Pixel 7'], baseURL: base, permissions: ['microphone'], deviceScaleFactor: 2 });
const shot = async (page, name, fullPage = false) => { await page.waitForTimeout(700); await page.screenshot({ path: `${out}${name}.png`, fullPage }); console.log(name); };

async function login(page, phone, role, shots) {
  await page.goto('/login');
  await page.getByTestId(`role-${role}`).click();
  await page.getByTestId('phone').fill(phone);
  if (shots) await shot(page, '01-login');
  await page.getByTestId('submit').click();
  await page.getByTestId('code').waitFor();
  const { code } = await (await page.request.get(`/api/auth/test-otp?phone=${phone}`)).json();
  await page.getByTestId('code').fill(code);
  if (shots) await shot(page, '02-otp');
  await page.getByTestId('submit').click();
}

const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: base });
const wide = await desktop.newPage();
await wide.goto('/login');
await shot(wide, '00-login-desktop');
await desktop.close();

const owner = await (await phoneContext()).newPage();
await login(owner, '03001234567', 'owner', true);
await owner.getByTestId('business-name').fill('ریاض ٹیلرز');
await owner.locator('#owner').fill('محمد ریاض');
await owner.locator('#city').fill('ملتان');
await owner.locator('.type').nth(1).click();
await shot(owner, '03-profile', true);
await owner.getByTestId('save-profile').click();
await owner.getByTestId('tab-dashboard').click();
await owner.getByTestId('mic').waitFor();
await shot(owner, '04-home-empty');

const card = owner.getByTestId('command-card').first();
const status = (s) => owner.locator(`[data-testid="command-card"][data-status="${s}"]`).first().waitFor({ timeout: 60_000 });
async function say(text) {
  const panel = owner.getByTestId('test-panel');
  if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click();
  await owner.getByTestId('test-text').fill(text);
  await owner.getByTestId('test-send').click();
  await owner.locator('[data-testid="command-card"]:not([data-status="processing"])').filter({ hasText: text }).first().waitFor({ timeout: 60_000 });
  await owner.waitForTimeout(400);
  await panel.evaluate((e) => { e.open = false; });
}
const confirm = async () => { await owner.getByTestId('confirm').click(); await status('done'); };
const cardShot = async (name) => { await card.scrollIntoViewIfNeeded(); await card.screenshot({ path: `${out}${name}.png` }); console.log(name); };

await say('Add a new customer, Ahmed, phone number 0300-7777777'); await confirm();
await say('Add 50 packets of tea at Rs. 400 each'); await confirm();
await say('Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought');
await cardShot('05-confirm-invoice');
await confirm();
await cardShot('06-done');
await say('Ahmed paid 2000 rupees'); await confirm();
await say('I paid 3000 for electricity'); await confirm();
await say('Send a bill to Ahmed for the chair');
await cardShot('07-missing-amount');
await owner.getByTestId('cancel').click(); await status('cancelled');
await say('Add a new customer, Ahmed Khan'); await confirm();
await say('Send a bill of 900 to Ahmed');
await cardShot('08-which-customer');
await owner.getByTestId('cancel').click(); await status('cancelled');
await say('How much did I sell today? Who still owes me money?'); await confirm();
await cardShot('09-question-answer');
await say('Book me a train ticket to Lahore');
await cardShot('10-unsupported');

const customer = await (await phoneContext()).newPage();
await login(customer, '03007777777', 'customer');
await customer.getByTestId('customer-invoice').first().waitFor();
await say('Remind Ahmed about his pending payment'); await owner.getByTestId('choose-customer').filter({ hasText: '7777' }).click(); await owner.waitForTimeout(800); await confirm();
await customer.getByTestId('toast').waitFor({ timeout: 20_000 });
await shot(customer, '15-customer-live');
await shot(customer, '16-customer-full', true);

await owner.goto('/voice');
await owner.getByTestId('mic').waitFor();
await shot(owner, '11-home');
await shot(owner, '11b-home-full', true);
for (const [tab, name] of [['bills', '12-bills'], ['customers', '13-customers'], ['stock', '13b-stock'], ['money', '14-money']]) {
  await owner.getByTestId(`tab-${tab}`).click();
  await shot(owner, name);
}
await browser.close();
