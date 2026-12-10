export const LIMITS = {
  // Single text item: 256 KiB UTF-8
  MAX_TEXT_BYTES: 262_144,
  // Single file: 500 MiB (524,288,000 bytes)
  MAX_FILE_BYTES: 524_288_000,
  // Multipart chunk size: 8 MiB
  PART_SIZE_BYTES: 8_388_608,
  // Maximum multipart chunks for 500 MiB (ceil(500 / 8) = 63)
  MAX_UPLOAD_PARTS: 63,
  // Batch file upload limits
  MAX_FILES_PER_BATCH: 20,
  MAX_CONCURRENT_FILE_UPLOADS: 2,
  // Instance storage budgets
  DEFAULT_FILE_CAP_BYTES: 5_000_000_000,
  DEFAULT_TEXT_CAP_BYTES: 104_857_600,
  // Monthly R2 operation attempt budgets
  DEFAULT_CLASS_A_LIMIT: 100_000,
  DEFAULT_CLASS_B_LIMIT: 1_000_000,
  // Safe image preview thresholds
  MAX_PREVIEW_BYTES: 10_485_760,
  MAX_PREVIEW_PIXELS: 25_000_000,
  // Session lifetimes (seconds)
  SESSION_TTL_SECONDS: 12 * 3600,
  REMEMBER_SESSION_TTL_SECONDS: 30 * 24 * 3600,
  // Upload session deadline (seconds)
  UPLOAD_DEADLINE_SECONDS: 3600,
  // Auth unlock request body limit (bytes)
  MAX_UNLOCK_BODY_BYTES: 2048,
  // Global D1 auth rate limit window
  AUTH_GLOBAL_WINDOW_SECONDS: 600,
  AUTH_GLOBAL_MAX_ATTEMPTS: 20,
  // Item TTL options (seconds): 1h, 24h (default), 7d
  TTL_1H_SECONDS: 3600,
  TTL_24H_SECONDS: 86_400,
  TTL_7D_SECONDS: 604_800,
  DEFAULT_TTL_SECONDS: 86_400,
  // Pagination
  DEFAULT_PAGE_LIMIT: 30,
  MIN_PAGE_LIMIT: 1,
  MAX_PAGE_LIMIT: 50,
  // Text title derivation length
  TEXT_TITLE_MAX_CHARS: 80,
  // Pickup locator code length
  LOCATOR_CODE_LENGTH: 6,
  // Request tombstone retention (24h)
  TOMBSTONE_TTL_SECONDS: 86_400,
  // Metadata limits & concurrency leases
  MAX_FILENAME_CHARS: 255,
  MAX_MIME_CHARS: 128,
  PART_LEASE_SECONDS: 60,
  CLEANUP_BATCH_SIZE: 5,
  // Cookie name
  SESSION_COOKIE_NAME: '__Host-clipbridge_session',
} as const;

export const ALLOWED_TTL_SECONDS = [
  LIMITS.TTL_1H_SECONDS,
  LIMITS.TTL_24H_SECONDS,
  LIMITS.TTL_7D_SECONDS,
] as const;

export type AllowedTtlSeconds = (typeof ALLOWED_TTL_SECONDS)[number];

export function isAllowedTtl(value: unknown): value is AllowedTtlSeconds {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (ALLOWED_TTL_SECONDS as readonly number[]).includes(value)
  );
}
