export type ErrorCode =
  | 'BAD_REQUEST'
  | 'INVALID_ORIGIN'
  | 'UNAUTHORISED'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'GONE'
  | 'PAYLOAD_TOO_LARGE'
  | 'QUOTA_EXCEEDED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'RANGE_NOT_SATISFIABLE'
  | 'OPERATION_BUDGET_EXCEEDED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ErrorDefinition {
  readonly status: number;
  readonly messageKey: string;
}

export const ERROR_DEFINITIONS: Record<ErrorCode, ErrorDefinition> = {
  BAD_REQUEST: { status: 400, messageKey: 'errors.badRequest' },
  INVALID_ORIGIN: { status: 403, messageKey: 'errors.forbidden' },
  UNAUTHORISED: { status: 401, messageKey: 'errors.unauthorised' },
  AUTH_FAILED: { status: 401, messageKey: 'errors.authFailed' },
  RATE_LIMITED: { status: 429, messageKey: 'errors.rateLimited' },
  NOT_FOUND: { status: 404, messageKey: 'errors.notFound' },
  CONFLICT: { status: 409, messageKey: 'errors.conflict' },
  GONE: { status: 410, messageKey: 'errors.gone' },
  PAYLOAD_TOO_LARGE: { status: 413, messageKey: 'errors.payloadTooLarge' },
  QUOTA_EXCEEDED: { status: 413, messageKey: 'errors.quotaExceeded' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, messageKey: 'errors.unsupportedMediaType' },
  RANGE_NOT_SATISFIABLE: { status: 416, messageKey: 'errors.rangeNotSatisfiable' },
  OPERATION_BUDGET_EXCEEDED: { status: 429, messageKey: 'errors.rateLimited' },
  SERVICE_UNAVAILABLE: { status: 503, messageKey: 'errors.serviceUnavailable' },
  INTERNAL_ERROR: { status: 500, messageKey: 'errors.internalError' },
};

export interface ApiErrorBody {
  readonly error: {
    readonly code: ErrorCode;
    readonly messageKey: string;
    readonly requestId: string;
  };
}

export interface ApiSuccessBody<T> {
  readonly data: T;
}

export function createErrorEnvelope(
  code: ErrorCode,
  requestId: string,
  overrideMessageKey?: string,
): ApiErrorBody {
  const def = ERROR_DEFINITIONS[code];
  return {
    error: {
      code,
      messageKey: overrideMessageKey ?? def.messageKey,
      requestId,
    },
  };
}
