// Stable error codes shared by API, UI and logs (v1.0 §11 error model). Never rename a code.
export const ERROR_CODES = [
  'BRANCH_NOT_ALLOWED',
  'EDIT_TARGET_NOT_FOUND',
  'ILLEGAL_TRANSITION',
  'IDEMPOTENCY_KEY_REUSED',
  'INVALID_BLOB_REF',
  'INVALID_EDIT',
  'MODEL_ERROR',
  'MODEL_KEY_MISSING',
  'MODEL_KEY_REJECTED',
  'MODEL_NO_CREDIT',
  'MODEL_UNAVAILABLE',
  'NOT_FOUND',
  'PROPOSAL_EXPIRED',
  'SCAN_FAILED',
  'SITE_BUSY',
  'STALE_PROPOSAL',
  'TOO_MANY_PAGES',
  'UNMAPPED_LOCAL_MISMATCH',
  'URL_NOT_ALLOWED',
  'USAGE_LIMIT',
  'VERSION_CONFLICT',
  'WRONG_BLOB_STORE',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string = code) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}
