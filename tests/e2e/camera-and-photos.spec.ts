import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const E2E_PASSWORD = process.env.E2E_MASTER_PASSWORD ?? 'ClipBridge-E2E-Test-Password-192bit!';

const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function unlockAndOpenSend(page: Page): Promise<void> {
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Unlock private workspace|解锁私人空间/ }),
  ).toBeVisible();
  await page.getByLabel(/Access password|访问密码/).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: /^Unlock$|^解锁$/ }).click();
  await expect(page.getByRole('heading', { name: /My inbox|我的收件箱/ })).toBeVisible();
  const sendTab = page.getByRole('navigation').getByRole('button', { name: /^Send$|^发送$/ });
  if (await sendTab.isVisible()) await sendTab.click();
}

test.describe('Photo Library Picker & Direct Camera Capture E2E', () => {
  test('F03/UX03: exposes photo library and native camera inputs and uploads a picked photo', async ({
    page,
  }) => {
    const photoName = `library-${Date.now()}.png`;
    await unlockAndOpenSend(page);

    const photoInput = page.getByTestId('photo-picker-input');
    await expect(photoInput).toHaveAttribute('accept', 'image/*');
    await expect(photoInput).toHaveAttribute('multiple', '');

    const nativeCameraInput = page.getByTestId('native-camera-input');
    await expect(nativeCameraInput).toHaveAttribute('accept', 'image/*');
    await expect(nativeCameraInput).toHaveAttribute('capture', 'environment');

    await photoInput.setInputFiles({
      name: photoName,
      mimeType: 'image/png',
      buffer: VALID_1X1_PNG,
    });
    await page.getByTestId('send-files-btn').click();
    await expect(
      page.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toBeVisible({ timeout: 20_000 });

    const inboxTab = page.getByRole('navigation').getByRole('button', { name: /^Inbox$|^收件箱$/ });
    if (await inboxTab.isVisible()) await inboxTab.click();
    await expect(page.getByRole('list').getByText(photoName).first()).toBeVisible({
      timeout: 10_000,
    });
  });

  test('F03/UX12: captures a photo via desktop webcam modal, releases tracks, and passes axe WCAG 2.2 AA', async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(
      browserName !== 'chromium' || testInfo.project.name !== 'desktop-chromium',
      'Canvas captureStream webcam simulation runs on desktop-chromium',
    );

    await page.addInitScript(() => {
      (window as unknown as { __cameraTracksStopped: number }).__cameraTracksStopped = 0;
      const mockGetUserMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 160;
        canvas.height = 120;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#2563eb';
          ctx.fillRect(0, 0, 160, 120);
        }
        const stream = canvas.captureStream(5);
        for (const track of stream.getTracks()) {
          const origStop = track.stop.bind(track);
          track.stop = () => {
            (window as unknown as { __cameraTracksStopped: number }).__cameraTracksStopped += 1;
            origStop();
          };
        }
        return stream;
      };
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: mockGetUserMedia },
      });
    });

    await unlockAndOpenSend(page);
    await page.getByTestId('take-photo-btn').click();

    const modal = page.getByTestId('camera-capture-modal');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('camera-shutter-btn')).toBeEnabled({ timeout: 10_000 });

    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeResults.violations).toEqual([]);

    await page.getByTestId('camera-shutter-btn').click();
    await expect(page.getByTestId('camera-use-btn')).toBeVisible();
    await page.getByTestId('camera-retake-btn').click();
    await expect(page.getByTestId('camera-shutter-btn')).toBeEnabled({ timeout: 10_000 });

    await page.getByTestId('camera-shutter-btn').click();
    await page.getByTestId('camera-use-btn').click();
    await expect(modal).toBeHidden();

    const stoppedCount = await page.evaluate(
      () => (window as unknown as { __cameraTracksStopped: number }).__cameraTracksStopped,
    );
    expect(stoppedCount).toBeGreaterThan(0);

    await expect(page.getByText(/photo-\d{8}-\d{6}\.jpg/)).toBeVisible();
    await page.getByTestId('send-files-btn').click();
    await expect(
      page.getByText(/Sent\. Available on your other devices\.|已发送，可在其他设备取件。/),
    ).toBeVisible({ timeout: 20_000 });
  });

  test('F03/UX09: shows localized permission-denied fallback when camera access is blocked', async ({
    page,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.startsWith('desktop-') && !testInfo.project.name.startsWith('laptop-'),
      'Desktop modal fallback runs on fine-pointer desktop/laptop projects',
    );

    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async () => {
            const err = new Error('Permission denied');
            err.name = 'NotAllowedError';
            throw err;
          },
        },
      });
    });

    await unlockAndOpenSend(page);
    await page.getByTestId('take-photo-btn').click();

    const modal = page.getByTestId('camera-capture-modal');
    await expect(modal.getByRole('alert')).toContainText(/permission was denied|摄像头权限被拒绝/i);
    await expect(
      modal.getByRole('button', { name: /Choose from photos instead|从相册或文件选择/ }),
    ).toBeVisible();
  });
});
