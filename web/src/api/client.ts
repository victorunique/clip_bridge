import type {
  AllowedTtlSeconds,
  ApiErrorBody,
  ApiSuccessBody,
  CreateUploadRequestDto,
  CreateUploadResponseDto,
  ErrorCode,
  GenerateCodeResponseDto,
  ItemDetailDto,
  ItemFilter,
  ItemListResponseDto,
  QuotaResponseDto,
  SessionInfoDto,
  UploadStatusResponseDto,
} from '@clipbridge/shared';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly messageKey: string;
  readonly requestId: string;
  readonly retryAfter?: number;

  constructor(params: {
    status: number;
    code: ErrorCode;
    messageKey: string;
    requestId: string;
    retryAfter?: number;
  }) {
    super(params.messageKey);
    this.status = params.status;
    this.code = params.code;
    this.messageKey = params.messageKey;
    this.requestId = params.requestId;
    this.retryAfter = params.retryAfter;
  }
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  const retryRaw = res.headers.get('Retry-After');
  const retryAfter = retryRaw && /^[0-9]+$/.test(retryRaw) ? Number(retryRaw) : undefined;
  try {
    const body = (await res.json()) as ApiErrorBody;
    return new ApiClientError({
      status: res.status,
      code: body.error.code,
      messageKey: body.error.messageKey,
      requestId: body.error.requestId,
      retryAfter,
    });
  } catch {
    return new ApiClientError({
      status: res.status,
      code: 'SERVICE_UNAVAILABLE',
      messageKey: 'errors.serviceUnavailable',
      requestId: res.headers.get('X-Request-Id') ?? 'unknown',
      retryAfter,
    });
  }
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiClientError({
      status: 0,
      code: 'SERVICE_UNAVAILABLE',
      messageKey: 'errors.serviceUnavailable',
      requestId: 'network',
    });
  }
  if (!res.ok) throw await parseErrorResponse(res);
  if (res.status === 204) return undefined as T;
  const body = (await res.json()) as ApiSuccessBody<T>;
  return body.data;
}

export const api = {
  getSession: () => requestJson<SessionInfoDto>('/api/auth/session'),
  unlock: (password: string, remember: boolean) =>
    requestJson<SessionInfoDto>('/api/auth/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, remember }),
    }),
  logout: () => requestJson<void>('/api/auth/logout', { method: 'POST' }),
  revokeAll: () => requestJson<void>('/api/auth/revoke-all', { method: 'POST' }),
  listItems: (params: { kind: ItemFilter; limit?: number; cursor?: string }) => {
    const qs = new URLSearchParams({ kind: params.kind });
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.cursor) qs.set('cursor', params.cursor);
    return requestJson<ItemListResponseDto>(`/api/items?${qs.toString()}`);
  },
  createText: (text: string, ttlSeconds: AllowedTtlSeconds, idempotencyKey: string) =>
    requestJson<ItemDetailDto>('/api/items/text', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({ text, ttlSeconds }),
    }),
  getItem: (id: string) => requestJson<ItemDetailDto>(`/api/items/${id}`),
  getItemByCode: (code: string) => requestJson<ItemDetailDto>(`/api/items/by-code/${code}`),
  generateCode: (id: string) =>
    requestJson<GenerateCodeResponseDto>(`/api/items/${id}/code`, { method: 'POST' }),
  deleteItem: (id: string) => requestJson<void>(`/api/items/${id}`, { method: 'DELETE' }),
  getQuota: () => requestJson<QuotaResponseDto>('/api/quota'),
  createUpload: (payload: CreateUploadRequestDto, idempotencyKey: string) =>
    requestJson<CreateUploadResponseDto>('/api/uploads', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(payload),
    }),
  getUploadStatus: (uploadId: string) =>
    requestJson<UploadStatusResponseDto>(`/api/uploads/${uploadId}`),
  completeUpload: (uploadId: string) =>
    requestJson<ItemDetailDto>(`/api/uploads/${uploadId}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }),
  cancelUpload: (uploadId: string) =>
    requestJson<void>(`/api/uploads/${uploadId}`, { method: 'DELETE' }),
};
