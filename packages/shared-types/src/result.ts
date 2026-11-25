/**
 * Unified Result<T, E> and AppError primitives.
 * Enforces explicit error handling across sdk-adapter and storage-drivers without raw throws.
 */

export type ErrorCode =
  | 'INVALID_SCHEMA'
  | 'PAYLOAD_TOO_LARGE'
  | 'HOST_UNAVAILABLE'
  | 'UNAUTHORIZED_GATEWAY'
  | 'STORAGE_UPLOAD_FAILED'
  | 'STORAGE_FETCH_FAILED'
  | 'CONTRACT_CALL_FAILED'
  | 'SIGNATURE_REJECTED'
  | 'POP_REQUIRED'
  | 'DECRYPTION_FAILED';

export interface AppError {
  readonly code: ErrorCode;
  readonly message: string;
  readonly i18nKey?: string;
  readonly i18nParams?: Readonly<Record<string, string | number>>;
  readonly cause?: unknown;
}

export type Result<T, E = AppError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E = AppError>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function appErr(
  code: ErrorCode,
  message: string,
  cause?: unknown
): Result<never, AppError> {
  if (cause !== undefined) {
    return { ok: false, error: { code, message, cause } };
  }
  return { ok: false, error: { code, message } };
}

export function mapResult<T, U, E>(
  result: Result<T, E>,
  fn: (value: T) => U
): Result<U, E> {
  if (!result.ok) {
    return result;
  }
  return { ok: true, value: fn(result.value) };
}

export function unwrapOr<T, E>(result: Result<T, E>, fallback: T): T {
  return result.ok ? result.value : fallback;
}
