import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const E2E_PASSWORD = process.env.E2E_MASTER_PASSWORD ?? 'ClipBridge-E2E-Test-Password-192bit!';

// Valid 1x1 red PNG (68 bytes)
const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const SPOOFED_SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>window.__xss=1</script></svg>',
  'utf8',
);

async function unlockViaUi(page: Page): Promise<void> {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
  ).toBeVisible();
  await page.getByLabel(/Access password|访问密码/).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
  await expect(page.getByRole('heading', { name: /My inbox|我的收件箱/ })).toBeVisible();
}

test.describe('Phase 3 E2E - Safe Bitmap Preview, WCAG 2.2 AA (axe), Responsive & Privacy', () => {
  test('F08/UX08: renders valid PNG preview and safely degrades spoofed SVG without script execution', async ({
    page,
  }) => {
    const validName = `safe-${Date.now()}.png`;
    const spoofName = `evil-${Date.now()}.png`;

    await unlockViaUi(page);
    const sendTab = page.getByRole('button', { name: /^Send$|^发送$/ });
    if (await sendTab.isVisible()) await sendTab.click();

    await page.getByTestId('file-picker-input').setInputFiles([
      { name: validName, mimeType: 'image/png', buffer: VALID_1X1_PNG },
      { name: spoofName, mimeType: 'image/png', buffer: SPOOFED_SVG },
    ]);
    await page.getByTestId('send-files-btn').click();
    await expect(
      page.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toHaveCount(2, { timeout: 20_000 });

    const inboxTab = page.getByRole('button', { name: /^Inbox$|^收件箱$/ });
    if (await inboxTab.isVisible()) await inboxTab.click();

    const inboxRegion = page.getByRole('region', { name: /My inbox|我的收件箱/ });

    // Valid PNG loads safely in <img>
    const validRow = inboxRegion.locator('li', { hasText: validName }).first();
    await expect(validRow).toBeVisible();
    await validRow.getByRole('button', { name: /Details|详情/ }).click();
    const previewImg = page.getByTestId('safe-image-preview');
    await expect(previewImg).toBeVisible();
    const naturalWidth = await previewImg.evaluate((el: HTMLImageElement) => el.naturalWidth);
    expect(naturalWidth).toBe(1);
    await page.getByRole('button', { name: /^Delete$|^删除$/ }).click();
    await page.getByTestId('confirm-danger-btn').click();
    await expect(previewImg).toBeHidden();

    // Spoofed SVG degrades cleanly to download fallback with zero script execution
    const spoofRow = inboxRegion.locator('li', { hasText: spoofName }).first();
    await expect(spoofRow).toBeVisible();
    await spoofRow.getByRole('button', { name: /Details|详情/ }).click();
    await expect(page.getByTestId('preview-unavailable')).toBeVisible();
    await expect(page.getByTestId('download-file-link')).toBeVisible();
    const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
    expect(xssFlag).toBeUndefined();

    await page.getByRole('button', { name: /^Delete$|^删除$/ }).click();
    await page.getByTestId('confirm-danger-btn').click();
  });

  test('UX11/UX12/UX13: passes axe WCAG 2.2 AA in light & dark themes, 10 breakpoints zero overflow, zero third-party requests', async ({
    page,
    baseURL,
  }) => {
    const externalRequests: string[] = [];
    const expectedOrigin = new URL(baseURL ?? 'https://127.0.0.1:8787').origin;
    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('http') && new URL(url).origin !== expectedOrigin) {
        externalRequests.push(url);
      }
    });

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
    ).toBeVisible();

    const checkAxe = async (label: string) => {
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze();
      const severe = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(severe, `axe violations on ${label}`).toEqual([]);
    };

    await checkAxe('UnlockPage');
    await unlockViaUi(page);
    await checkAxe('Workspace Light');

    // Switch to Dark theme in Settings and scan both Settings and Dark Workspace
    await page.getByRole('button', { name: /Settings|设置/ }).click();
    await checkAxe('SettingsDialog');
    await page.locator('#theme-select').selectOption('dark');
    await page.keyboard.press('Escape');
    await checkAxe('Workspace Dark');

    // Verify all 10 responsive breakpoints (320px to 1920px) have zero horizontal overflow
    const widths = [320, 360, 390, 600, 768, 900, 1024, 1280, 1440, 1920];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow at ${width}px`).toBe(false);
    }

    expect(externalRequests).toEqual([]);
  });
});
