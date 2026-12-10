import { describe, expect, it } from 'vitest';
import {
  createErrorEnvelope,
  ERROR_DEFINITIONS,
  type ErrorCode,
} from '../../../shared/src/errors.js';

describe('errors', () => {
  it('maps every error code to an HTTP status and messageKey', () => {
    const codes: ErrorCode[] = [
      'BAD_REQUEST',
      'INVALID_ORIGIN',
      'UNAUTHORISED',
      'AUTH_FAILED',
      'RATE_LIMITED',
      'NOT_FOUND',
      'CONFLICT',
      'GONE',
      'PAYLOAD_TOO_LARGE',
      'QUOTA_EXCEEDED',
      'UNSUPPORTED_MEDIA_TYPE',
      'RANGE_NOT_SATISFIABLE',
      'OPERATION_BUDGET_EXCEEDED',
      'SERVICE_UNAVAILABLE',
      'INTERNAL_ERROR',
    ];

    for (const code of codes) {
      const def = ERROR_DEFINITIONS[code];
      expect(def.status).toBeGreaterThanOrEqual(400);
      expect(def.messageKey).toMatch(/^errors\./);
    }
  });

  it('creates standard error envelope with default and overridden messageKey', () => {
    expect(createErrorEnvelope('UNAUTHORISED', 'req-123')).toEqual({
      error: {
        code: 'UNAUTHORISED',
        messageKey: 'errors.unauthorised',
        requestId: 'req-123',
      },
    });

    expect(createErrorEnvelope('PAYLOAD_TOO_LARGE', 'req-456', 'errors.textTooLarge')).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        messageKey: 'errors.textTooLarge',
        requestId: 'req-456',
      },
    });
  });
});
