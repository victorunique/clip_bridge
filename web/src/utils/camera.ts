function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function buildCapturedPhotoName(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  return `photo-${y}${m}${d}-${hh}${mm}${ss}.jpg`;
}

const CAMERA_ERROR_KEYS: Readonly<Record<string, string>> = {
  NotAllowedError: 'camera.permissionDenied',
  PermissionDeniedError: 'camera.permissionDenied',
  NotFoundError: 'camera.notFound',
  DevicesNotFoundError: 'camera.notFound',
  NotReadableError: 'camera.inUse',
  TrackStartError: 'camera.inUse',
};

export function mapCameraErrorKey(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'name' in err) {
    const name = String((err as { name: unknown }).name);
    const mapped = CAMERA_ERROR_KEYS[name];
    if (mapped) return mapped;
  }
  return 'camera.unavailable';
}

export function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

export function prefersNativeCameraCapture(
  matchMediaFn: ((query: string) => MediaQueryList) | undefined = typeof window !== 'undefined'
    ? window.matchMedia?.bind(window)
    : undefined,
): boolean {
  if (!matchMediaFn) return false;
  return matchMediaFn('(pointer: coarse)').matches;
}
