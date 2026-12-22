import { expect, test } from '@playwright/test';

async function login(page, phone) {
  await page.goto('/login');
  await page.getByTestId('phone').fill(phone);
  await page.getByTestId('submit').click();
  await expect(page.getByTestId('code')).toBeVisible();
  const normal = `+92${phone.slice(1)}`;
  const { code } = await (await page.request.get(`/api/auth/test-otp?phone=${encodeURIComponent(normal)}`)).json();
  await page.getByTestId('code').fill(code);
  await page.getByTestId('submit').click();
}

test('log in, submit a mock voice command, confirm, and both sides see the invoice', async ({ page, browser }) => {
  await login(page, '03001234567', 'owner');

  await page.getByTestId('business-name').fill('ریاض سلائی ہاؤس');
  await page.getByTestId('save-profile').click();
  await page.getByTestId('tab-dashboard').click();
  await expect(page.getByTestId('mic')).toBeVisible();

  const sample = async (id) => {
    const panel = page.getByTestId('test-panel');
    if (!(await panel.getAttribute('open') !== null)) await panel.locator('summary').click();
    await page.getByTestId(`sample-${id}`).click();
  };

  await sample('ur-customer');
  const card = page.getByTestId('command-card').first();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await page.getByTestId('confirm').click();
  await expect(card).toHaveAttribute('data-status', 'done');

  await sample('ur-invoice');
  // "Ahmed" is not saved yet, so the system asks instead of guessing.
  await page.getByTestId('choose-new').click();
  await expect(card).toHaveAttribute('data-status', 'ready');
  await expect(card).toContainText('12,000');
  await page.getByTestId('confirm').click();
  await expect(card).toHaveAttribute('data-status', 'done');

  await page.getByTestId('tab-bills').click();
  await expect(page.getByTestId('invoice')).toContainText('12,000');

  const other = await browser.newContext();
  const second = await other.newPage();
  await login(second, '03009999999', 'owner');
  await expect(second.getByTestId('business-name')).toBeVisible(); // a different, empty business
  await other.close();
});

test('the microphone records and uploads real browser audio', async ({ page }) => {
  await login(page, '03007654321', 'owner');
  await page.getByTestId('business-name').fill('Test Shop');
  await page.getByTestId('save-profile').click();
  await page.getByTestId('tab-dashboard').click();
  await page.getByTestId('mic').click();
  await page.waitForTimeout(1200);
  await page.getByTestId('mic').click();
  await expect(page.getByTestId('command-card').first()).toHaveAttribute('data-status', 'unclear');
});

test('add a customer, open the chat and bill them there', async ({ page }) => {
  await login(page, '03008888888', 'owner');
  await page.getByTestId('business-name').fill('Chat Shop');
  await page.getByTestId('save-profile').click();

  await page.getByTestId('add-customer').click();
  await page.getByTestId('customer-name').fill('Sara');
  await page.getByTestId('customer-phone').fill('03001112233');
  await page.getByTestId('customer-email').fill('sara@example.com');
  await page.getByTestId('customer-save').click();

  await page.getByTestId('chat-test').locator('summary').click();
  await page.getByTestId('chat-text').fill('Send a bill of 700');
  await page.getByTestId('chat-send').click();
  await page.getByTestId('confirm').click();
  const bill = page.getByTestId('chat-invoice');
  await expect(bill).toContainText('700');
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('bill-pdf').click()]);
  expect(file.suggestedFilename()).toBe('bill-1.pdf');
  await file.saveAs(test.info().outputPath('bill.pdf'));
  if (process.env.BILL_COPY) await file.saveAs(process.env.BILL_COPY);

  await page.getByTestId('chat-back').click();
  await page.getByTestId('tab-bills').click();
  await expect(page.getByTestId('invoice')).toContainText('Sara');
});

test('a shop owner chats with another shop that saved their number', async ({ browser }) => {
  const open = async (phone, name) => {
    const page = await (await browser.newContext()).newPage();
    await login(page, phone, 'owner');
    await page.getByTestId('business-name').fill(name);
    await page.getByTestId('save-profile').click();
    return page;
  };
  const jat = await open('03006060606', 'Jat Store');
  const hsn = await open('03007070707', 'HSN Traders');

  await hsn.getByTestId('add-customer').click();
  await hsn.getByTestId('customer-name').fill('Jat');
  await hsn.getByTestId('customer-phone').fill('03006060606');
  await hsn.getByTestId('customer-save').click();
  await hsn.getByTestId('message-input').fill('Your order is ready');
  await hsn.getByTestId('message-send').click();

  // The other owner never opens a "customer login": the chat is in their own app, live.
  await jat.getByTestId('switch-shops').click();
  await expect(jat.getByTestId('shop-unread')).toBeVisible();
  await jat.getByTestId('shop-chat').click();
  await expect(jat.getByTestId('message')).toContainText('Your order is ready');
  await jat.getByTestId('message-input').fill('Thanks, sending someone');
  await jat.getByTestId('message-send').click();
  await expect(hsn.getByTestId('message').last()).toContainText('Thanks, sending someone');
  await expect(hsn.getByTestId('seen')).toBeVisible();
});

test('two shops that added each other talk in one live thread', async ({ browser }) => {
  const open = async (phone, name) => {
    const page = await (await browser.newContext()).newPage();
    await login(page, phone, 'owner');
    await page.getByTestId('business-name').fill(name);
    await page.getByTestId('save-profile').click();
    return page;
  };
  const one = await open('03011234567', 'One Shop');
  const two = await open('03021234567', 'Two Store');
  const addContact = async (page, name, phone) => {
    await page.getByTestId('add-customer').click();
    await page.getByTestId('customer-name').fill(name);
    await page.getByTestId('customer-phone').fill(phone);
    await page.getByTestId('customer-save').click();
  };
  await addContact(one, 'Two', '03021234567');
  await addContact(two, 'One', '03011234567');
  await expect(one.getByTestId('message-input')).toBeVisible();
  await expect(two.getByTestId('message-input')).toBeVisible();

  await one.getByTestId('message-input').fill('hi');
  await one.getByTestId('message-send').click();
  // No refresh, no other tab: it arrives in Two's own chat with One, live.
  await expect(two.getByTestId('message')).toContainText('hi');
  await two.getByTestId('message-input').fill('hello');
  await two.getByTestId('message-send').click();
  await expect(one.getByTestId('message').last()).toContainText('hello');
  await expect(one.getByTestId('message')).toHaveCount(2);
  await expect(two.getByTestId('message')).toHaveCount(2);
  await expect(one.getByTestId('seen')).toBeVisible(); // Two has the chat open, so One's "hi" is read
});

test('a bill sent shop to shop is answered by the other shop and shows in both Bills tabs', async ({ browser }) => {
  const open = async (phone, name) => {
    const page = await (await browser.newContext()).newPage();
    await login(page, phone, 'owner');
    await page.getByTestId('business-name').fill(name);
    await page.getByTestId('save-profile').click();
    return page;
  };
  const sender = await open('03031111111', 'Sender Shop');
  const receiver = await open('03032222222', 'Receiver Shop');
  await sender.getByTestId('add-customer').click();
  await sender.getByTestId('customer-name').fill('Receiver');
  await sender.getByTestId('customer-phone').fill('03032222222');
  await sender.getByTestId('customer-save').click();

  await sender.getByTestId('chat-test').locator('summary').click();
  await sender.getByTestId('chat-text').fill('Send a bill of 1000');
  await sender.getByTestId('chat-send').click();
  await sender.getByTestId('confirm').click();
  await expect(sender.getByTestId('acceptance')).toContainText(/Waiting|انتظار/);

  // It reaches the other shop with no refresh: first in their Bills tab...
  await receiver.getByTestId('tab-bills').click();
  const card = receiver.getByTestId('received-invoice');
  await expect(card).toContainText('1,000');
  await card.getByTestId('accept-bill').click();
  await expect(card.getByTestId('acceptance')).toContainText(/Accepted|منظور/);
  // ...and the sender sees the answer, in the chat and in their own Bills tab.
  await expect(sender.getByTestId('acceptance')).toContainText(/Accepted|منظور/);
  await sender.getByTestId('chat-back').click();
  await sender.getByTestId('tab-bills').click();
  await expect(sender.getByTestId('invoice').getByTestId('acceptance')).toContainText(/Accepted|منظور/);
});

test('owner dashboard shows the day, and the admin sees every shop and who talked to whom', async ({ browser }) => {
  const shop = await (await browser.newContext()).newPage();
  await login(shop, '03045555555', 'owner');
  await shop.getByTestId('business-name').fill('Dashboard Shop');
  await shop.getByTestId('save-profile').click();
  await shop.getByTestId('add-customer').click();
  await shop.getByTestId('customer-name').fill('Kamran');
  await shop.getByTestId('customer-phone').fill('03046666666');
  await shop.getByTestId('customer-save').click();
  await shop.getByTestId('message-input').fill('Salam');
  await shop.getByTestId('message-send').click();
  await shop.getByTestId('chat-test').locator('summary').click();
  await shop.getByTestId('chat-text').fill('Send a bill of 2500');
  await shop.getByTestId('chat-send').click();
  await shop.getByTestId('confirm').click();
  await expect(shop.getByTestId('chat-invoice')).toBeVisible();
  await shop.getByTestId('chat-back').click();
  await shop.getByTestId('tab-dashboard').click();
  await expect(shop.getByTestId('today-sales')).toContainText('2,500');
  await expect(shop.getByTestId('week-chart')).toBeVisible();

  const admin = await (await browser.newContext()).newPage();
  await admin.goto('/?as=admin');
  await admin.getByTestId('phone').fill('03000000001');
  await admin.getByTestId('submit').click();
  await expect(admin.getByTestId('code')).toBeVisible();
  const { code } = await (await admin.request.get('/api/auth/test-otp?phone=%2B923000000001')).json();
  await admin.getByTestId('code').fill(code);
  await admin.getByTestId('submit').click();
  await admin.getByTestId('admin-search').fill('Dashboard Shop');
  const tree = admin.getByTestId('admin-shop');
  await expect(tree).toHaveCount(1);
  await expect(tree.getByTestId('admin-contact')).toContainText('Kamran');
  await expect(tree.getByTestId('admin-contact')).toContainText('03046666666');
  await admin.getByTestId('admin-people-tab').click();
  await admin.getByTestId('admin-search').fill('03046666666');
  await expect(admin.getByTestId('admin-people')).toContainText('03046666666');
});

test('on a desktop screen the chat list and the open chat sit side by side', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 800 } })).newPage();
  await login(page, '03051234567');
  await page.getByTestId('business-name').fill('Desk Shop');
  await page.getByTestId('save-profile').click();
  await page.getByTestId('add-customer').click();
  await page.getByTestId('customer-name').fill('Nadia');
  await page.getByTestId('customer-phone').fill('03052222222');
  await page.getByTestId('customer-save').click();
  await page.getByTestId('message-input').fill('Salam');
  await page.getByTestId('message-send').click();
  await expect(page.getByTestId('message')).toContainText('Salam');
  // The list stays visible next to the chat, with the open chat highlighted.
  await expect(page.locator('.person.active')).toContainText('Nadia');
  await page.getByTestId('tab-bills').click();
  await expect(page.getByTestId('customer')).toHaveCount(0); // pages use the full width
  await page.getByTestId('tab-customers').click();
  await expect(page.getByTestId('customer')).toHaveCount(1);
});

test('a misheard name on the card can be changed from the contact list', async ({ page }) => {
  await login(page, '03006660001', 'owner');
  await page.getByTestId('business-name').fill('Picker Shop');
  await page.getByTestId('save-profile').click();
  for (const [name, phone] of [['Hassan', '03006660002'], ['Kamran', '03006660003']]) {
    await page.getByTestId('add-customer').click();
    await page.getByTestId('customer-name').fill(name);
    await page.getByTestId('customer-phone').fill(phone);
    await page.getByTestId('customer-save').click();
    await expect(page.locator('.chat-head')).toContainText(name);
    if (await page.getByTestId('chat-back').isVisible()) await page.getByTestId('chat-back').click();
  }
  await page.getByTestId('tab-dashboard').click();
  await page.getByTestId('test-panel').locator('summary').click();
  await page.getByTestId('test-text').fill('Ahmed paid 500');
  await page.getByTestId('test-send').click();
  const card = page.getByTestId('command-card').first();
  await card.getByTestId('pick-customer').click();
  const picker = page.getByTestId('contact-picker');
  await expect(picker.getByTestId('picker-contact')).toHaveCount(2);
  await picker.getByTestId('picker-search').fill('066600');
  await expect(picker.getByTestId('picker-contact')).toHaveCount(2);
  await picker.getByTestId('picker-search').fill('kam');
  await picker.getByTestId('picker-contact').click();
  await expect(picker).toHaveCount(0);
  await expect(card.getByTestId('pick-customer')).toContainText('Kamran');
  await expect(card).toHaveAttribute('data-status', 'ready');
  await card.getByTestId('confirm').click();
  await expect(card).toHaveAttribute('data-status', 'done');
});

