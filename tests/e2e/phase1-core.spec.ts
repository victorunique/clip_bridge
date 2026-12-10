import { expect, test, type Page } from '@playwright/test';

const E2E_PASSWORD = process.env.E2E_MASTER_PASSWORD ?? 'ClipBridge-E2E-Test-Password-192bit!';

async function unlockViaUi(page: Page, password = E2E_PASSWORD): Promise<void> {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
  ).toBeVisible();
  await page.getByLabel(/Access password|访问密码/).fill(password);
  await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
  await expect(page.getByRole('heading', { name: /My inbox|我的收件箱/ })).toBeVisible();
}

test.describe('Phase 1 E2E - Auth, Cross-Device Text Exchange, i18n, Responsive', () => {
  test('@smoke F01/F07: denies unauthenticated API access, rejects wrong password, and unlocks cleanly', async ({
    page,
    request,
  }) => {
    const unauthItems = await request.get('/api/items');
    expect(unauthItems.status()).toBe(401);
    const unauthQuota = await request.get('/api/quota');
    expect(unauthQuota.status()).toBe(401);

    await page.goto('/?item=550e8400-e29b-41d4-a716-446655440000');
    await expect(
      page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
    ).toBeVisible();

    await page.getByLabel(/Access password|访问密码/).fill('wrong-password');
    await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
    await expect(page.getByRole('alert')).toBeVisible();

    await page.getByLabel(/Access password|访问密码/).fill(E2E_PASSWORD);
    await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
    await expect(page.getByRole('heading', { name: /My inbox|我的收件箱/ })).toBeVisible();
  });

  test('@smoke F02/F04/F05/UX04: cross-device async text exchange across two isolated BrowserContexts', async ({
    browser,
  }) => {
    const sampleText = `ClipBridge 中文测试 🚀 ${Date.now()}\nconst ok = true;\nhttps://example.com/?x=1`;

    // Device A: isolated context sends text and generates 6-digit pickup code, then goes offline
    const contextA = await browser.newContext({ ignoreHTTPSErrors: true });
    const pageA = await contextA.newPage();
    await unlockViaUi(pageA);

    const sendTabA = pageA.getByRole('button', { name: /^Send$|^发送$/ });
    if (await sendTabA.isVisible()) {
      await sendTabA.click();
    }

    await pageA.getByLabel(/Text, code, or URL|文字、代码或链接/).fill(sampleText);
    await pageA
      .getByRole('button', { name: /^Send$|^发送$/ })
      .last()
      .click();
    await expect(
      pageA.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toBeVisible();

    const inboxTabA = pageA.getByRole('button', { name: /^Inbox$|^收件箱$/ });
    if (await inboxTabA.isVisible()) {
      await inboxTabA.click();
    }

    await pageA
      .getByRole('button', { name: /Details|详情/ })
      .first()
      .click();
    await expect(pageA.getByTestId('item-detail-text')).toHaveText(sampleText);
    await pageA
      .getByRole('button', { name: /Generate 6-digit pickup code|生成 6 位取件码/ })
      .click();
    const codeEl = pageA.getByTestId('item-pickup-code');
    await expect(codeEl).toBeVisible();
    const pickupCode = (await codeEl.textContent())?.trim() ?? '';
    expect(pickupCode).toMatch(/^[0-9]{6}$/);

    // Device A closes completely before Device B connects
    await contextA.close();

    // Device B: fresh isolated context verifies anonymous denial, unlocks, fetches via pickup code, verifies persistence, then deletes
    const contextB = await browser.newContext({ ignoreHTTPSErrors: true });
    const pageB = await contextB.newPage();

    const anonCheck = await contextB.request.get(`/api/items/by-code/${pickupCode}`);
    expect(anonCheck.status()).toBe(401);

    await unlockViaUi(pageB);
    await pageB
      .getByPlaceholder(/Enter the six-digit pickup code|输入 6 位取件码/)
      .fill(pickupCode);
    await pageB.getByRole('button', { name: /^Find$|^查找$/ }).click();
    await expect(pageB.getByTestId('item-detail-text')).toHaveText(sampleText);

    // Close and verify ordinary reading did not delete the item
    await pageB.getByRole('button', { name: /Close|关闭/ }).click();
    await pageB.getByRole('button', { name: /Refresh|刷新/ }).click();
    await expect(pageB.getByText(`#${pickupCode}`)).toBeVisible();

    // Delete via confirmation dialog
    await pageB
      .getByRole('button', { name: /Details|详情/ })
      .first()
      .click();
    await pageB.getByRole('button', { name: /^Delete$|^删除$/ }).click();
    await pageB.getByTestId('confirm-danger-btn').click();
    await expect(pageB.getByTestId('item-detail-text')).toBeHidden();
    await expect(pageB.getByText(`#${pickupCode}`)).toBeHidden();

    await contextB.close();
  });

  test('F10/UX10/UX11: switches zh-CN and en-GB, remembers language, and prevents horizontal overflow', async ({
    page,
  }) => {
    await page.goto('/');
    await page.locator('#unlock-lang-select').selectOption('zh-CN');
    await expect(page.getByRole('heading', { name: '解锁私人空间' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');

    await page.reload();
    await expect(page.getByRole('heading', { name: '解锁私人空间' })).toBeVisible();

    await page.locator('#unlock-lang-select').selectOption('en-GB');
    await expect(page.getByRole('heading', { name: 'Unlock private workspace' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en-GB');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow).toBe(false);
  });
});
