import { describe, expect, it, vi } from 'vitest';
import {
  buildCapturedPhotoName,
  mapCameraErrorKey,
  prefersNativeCameraCapture,
  stopMediaStream,
} from '../../../web/src/utils/camera.js';

describe('web/src/utils/camera', () => {
  it('formats deterministic timestamped JPEG filenames', () => {
    const sampleDate = new Date(2026, 11, 10, 8, 5, 9);
    expect(buildCapturedPhotoName(sampleDate)).toBe('photo-20261210-080509.jpg');
  });

  it('maps DOMException camera errors to localized i18n keys', () => {
    expect(mapCameraErrorKey({ name: 'NotAllowedError' })).toBe('camera.permissionDenied');
    expect(mapCameraErrorKey({ name: 'PermissionDeniedError' })).toBe('camera.permissionDenied');
    expect(mapCameraErrorKey({ name: 'NotFoundError' })).toBe('camera.notFound');
    expect(mapCameraErrorKey({ name: 'DevicesNotFoundError' })).toBe('camera.notFound');
    expect(mapCameraErrorKey({ name: 'NotReadableError' })).toBe('camera.inUse');
    expect(mapCameraErrorKey(new Error('other'))).toBe('camera.unavailable');
    expect(mapCameraErrorKey(null)).toBe('camera.unavailable');
  });

  it('stops all tracks on a media stream safely', () => {
    const stopA = vi.fn();
    const stopB = vi.fn();
    const fakeStream = {
      getTracks: () => [{ stop: stopA }, { stop: stopB }],
    } as unknown as MediaStream;

    stopMediaStream(fakeStream);
    expect(stopA).toHaveBeenCalledTimes(1);
    expect(stopB).toHaveBeenCalledTimes(1);

    expect(() => stopMediaStream(null)).not.toThrow();
  });

  it('detects coarse-pointer mobile devices for native camera capture', () => {
    expect(
      prefersNativeCameraCapture(
        (query: string) => ({ matches: query === '(pointer: coarse)' }) as MediaQueryList,
      ),
    ).toBe(true);
    expect(prefersNativeCameraCapture(() => ({ matches: false }) as MediaQueryList)).toBe(false);
    expect(prefersNativeCameraCapture(undefined)).toBe(false);
  });
});
