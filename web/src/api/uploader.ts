import type { ApiErrorBody, ApiSuccessBody, UploadPartResponseDto } from '@clipbridge/shared';
import { ApiClientError } from './client.js';

export function isRetryableError(err: unknown): boolean {
  if (!(err instanceof ApiClientError)) return false;
  return err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500;
}

export function computeRetryDelayMs(attempt: number, retryAfterSec?: number): number {
  if (retryAfterSec && retryAfterSec > 0) {
    return Math.min(retryAfterSec * 1000, 30_000);
  }
  const base = Math.min(1000 * 2 ** Math.max(0, attempt - 1), 4000);
  return base + Math.floor(Math.random() * 400);
}

export function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function parseXhrError(xhr: XMLHttpRequest): ApiClientError {
  const retryRaw = xhr.getResponseHeader('Retry-After');
  const retryAfter = retryRaw && /^[0-9]+$/.test(retryRaw) ? Number(retryRaw) : undefined;
  try {
    const body = JSON.parse(xhr.responseText) as ApiErrorBody;
    return new ApiClientError({
      status: xhr.status,
      code: body.error.code,
      messageKey: body.error.messageKey,
      requestId: body.error.requestId,
      retryAfter,
    });
  } catch {
    return new ApiClientError({
      status: xhr.status,
      code: 'SERVICE_UNAVAILABLE',
      messageKey: 'errors.serviceUnavailable',
      requestId: xhr.getResponseHeader('X-Request-Id') ?? 'unknown',
      retryAfter,
    });
  }
}

function networkApiError(): ApiClientError {
  return new ApiClientError({
    status: 0,
    code: 'SERVICE_UNAVAILABLE',
    messageKey: 'errors.serviceUnavailable',
    requestId: 'network',
  });
}

function attachXhrHandlers(
  xhr: XMLHttpRequest,
  signal: AbortSignal,
  resolve: (v: UploadPartResponseDto) => void,
  reject: (err: unknown) => void,
): void {
  const onAbort = () => xhr.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  const cleanup = () => signal.removeEventListener('abort', onAbort);
  xhr.onload = () => {
    cleanup();
    if (xhr.status >= 200 && xhr.status < 300) {
      resolve((JSON.parse(xhr.responseText) as ApiSuccessBody<UploadPartResponseDto>).data);
    } else {
      reject(parseXhrError(xhr));
    }
  };
  xhr.onerror = () => {
    cleanup();
    reject(networkApiError());
  };
  xhr.onabort = () => {
    cleanup();
    reject(new DOMException('Aborted', 'AbortError'));
  };
}

export function uploadPartXhr(params: {
  uploadId: string;
  partNo: number;
  chunk: Blob;
  signal: AbortSignal;
  onProgress: (loadedBytes: number) => void;
}): Promise<UploadPartResponseDto> {
  return new Promise((resolve, reject) => {
    if (params.signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/uploads/${params.uploadId}/parts/${params.partNo}`);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) params.onProgress(e.loaded);
    };
    attachXhrHandlers(xhr, params.signal, resolve, reject);
    xhr.send(params.chunk);
  });
}
