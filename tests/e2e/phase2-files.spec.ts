import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const E2E_PASSWORD = process.env.E2E_MASTER_PASSWORD ?? 'ClipBridge-E2E-Test-Password-192bit!';
const PART_SIZE = 8 * 1024 * 1024;

function sha256(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex');
}

async function unlockViaUi(page: Page): Promise<void> {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
  ).toBeVisible();
  await page.getByLabel(/Access password|访问密码/).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
  await expect(page.getByRole('heading', { name: /My inbox|我的收件箱/ })).toBeVisible();
}

test.describe('Phase 2 E2E - Multi-file Upload, Multipart, Retry, Cross-Device SHA-256 Download', () => {
  test('@smoke F03/F04/F09: uploads 0 B + binary file with transient 503 retry, downloads in isolated context with exact SHA-256 and Range 206/416', async ({
    browser,
  }) => {
    const binaryPayload = new Uint8Array(64 * 1024);
    for (let i = 0; i < binaryPayload.length; i++) binaryPayload[i] = (i * 31) & 0xff;
    const expectedHash = sha256(binaryPayload);
    const fileName = `sample-${Date.now()}.bin`;

    // Device A: upload 0 B file + 64 KiB binary file, injecting one transient 503 on first part PUT
    const contextA = await browser.newContext({ ignoreHTTPSErrors: true });
    const pageA = await contextA.newPage();
    let injected503 = false;
    await pageA.route('**/api/uploads/*/parts/*', async (route) => {
      if (!injected503) {
        injected503 = true;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: {
              code: 'SERVICE_UNAVAILABLE',
              messageKey: 'errors.serviceUnavailable',
              requestId: 'e2e-injected-503',
            },
          }),
        });
        return;
      }
      await route.continue();
    });

    await unlockViaUi(pageA);
    const sendTabA = pageA.getByRole('button', { name: /^Send$|^发送$/ });
    if (await sendTabA.isVisible()) await sendTabA.click();

    await pageA.getByTestId('file-picker-input').setInputFiles([
      { name: 'empty.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) },
      { name: fileName, mimeType: 'application/octet-stream', buffer: Buffer.from(binaryPayload) },
    ]);
    await pageA.getByTestId('send-files-btn').click();

    const rows = pageA.getByTestId('upload-row');
    await expect(rows).toHaveCount(2);
    await expect(
      pageA.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toHaveCount(2, { timeout: 20_000 });
    expect(injected503).toBe(true);
    await contextA.close();

    // Device B: fresh isolated context downloads the binary file and verifies SHA-256 + Range 206/416
    const contextB = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true });
    const pageB = await contextB.newPage();
    await unlockViaUi(pageB);

    await pageB.getByRole('tab', { name: /^Files$|^文件$/ }).click();
    const targetRow = pageB.locator('li', { hasText: fileName }).first();
    await expect(targetRow).toBeVisible();
    await targetRow.getByRole('button', { name: /Details|详情/ }).click();

    const downloadLink = pageB.getByTestId('download-file-link');
    const href = (await downloadLink.getAttribute('href')) ?? '';
    expect(href).toMatch(/^\/api\/items\/[0-9a-f-]+\/file$/);

    const downloadPromise = pageB.waitForEvent('download');
    await downloadLink.click();
    const download = await downloadPromise;
    const savedPath = await download.path();
    expect(savedPath).toBeTruthy();
    const savedBytes = new Uint8Array(readFileSync(savedPath!));
    expect(savedBytes.byteLength).toBe(binaryPayload.byteLength);
    expect(sha256(savedBytes)).toBe(expectedHash);

    // Verify Range 206 and 416 via authenticated contextB.request
    const range206 = await contextB.request.get(href, { headers: { Range: 'bytes=10-19' } });
    expect(range206.status()).toBe(206);
    expect(new Uint8Array(await range206.body())).toEqual(binaryPayload.subarray(10, 20));

    const range416 = await contextB.request.get(href, {
      headers: { Range: 'bytes=0-1, 2-3' },
    });
    expect(range416.status()).toBe(416);

    // Clean up item via confirmation dialog
    await pageB.getByRole('button', { name: /^Delete$|^删除$/ }).click();
    await pageB.getByTestId('confirm-danger-btn').click();
    await expect(pageB.getByTestId('download-file-link')).toBeHidden();
    await contextB.close();
  });

  test('F03/F04: uploads 8 MiB + 1 B multipart file and verifies exact SHA-256 on download', async ({
    browser,
  }) => {
    const multiPayload = new Uint8Array(PART_SIZE + 1);
    multiPayload[0] = 0x11;
    multiPayload[PART_SIZE - 1] = 0x22;
    multiPayload[PART_SIZE] = 0x33;
    const expectedHash = sha256(multiPayload);
    const fileName = `multipart-${Date.now()}.bin`;

    const context = await browser.newContext({ ignoreHTTPSErrors: true, acceptDownloads: true });
    const page = await context.newPage();
    await unlockViaUi(page);

    const sendTab = page.getByRole('button', { name: /^Send$|^发送$/ });
    if (await sendTab.isVisible()) await sendTab.click();

    await page.getByTestId('file-picker-input').setInputFiles({
      name: fileName,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(multiPayload),
    });
    await page.getByTestId('send-files-btn').click();
    await expect(
      page.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toBeVisible({ timeout: 25_000 });

    const inboxTab = page.getByRole('button', { name: /^Inbox$|^收件箱$/ });
    if (await inboxTab.isVisible()) await inboxTab.click();

    const inboxSection = page.getByRole('region', { name: /My inbox|我的收件箱/ });
    const row = inboxSection.locator('li', { hasText: fileName }).first();
    await expect(row).toBeVisible();
    await row.getByRole('button', { name: /Details|详情/ }).click();

    const dlPromise = page.waitForEvent('download');
    await page.getByTestId('download-file-link').click();
    const dl = await dlPromise;
    const saved = new Uint8Array(readFileSync((await dl.path())!));
    expect(saved.byteLength).toBe(PART_SIZE + 1);
    expect(sha256(saved)).toBe(expectedHash);

    await page.getByRole('button', { name: /^Delete$|^删除$/ }).click();
    await page.getByTestId('confirm-danger-btn').click();
    await context.close();
  });
});
