/**
 * Normalizes any caught value into an Error object with optional HTTP status and error code properties.
 *
 * This handles cases where a catch block may receive non-Error values (e.g., strings,
 * plain objects, null). It converts them to proper Error instances while preserving
 * any HTTP status code and error code from the caught value (whether it's already an
 * Error or a plain object).
 *
 * @param value - Any value caught from a catch block (typically an Error, but may be unknown)
 * @returns An Error object with optional status property for HTTP errors and code property for SDK errors
 */

export function ensureError(value: unknown): Error & { status?: number; code?: string } {
  const error = value instanceof Error ? value : new Error(String(value))
  const errorWithStatus = error as Error & { status?: number; code?: string }

  const status = (value as { status?: unknown })?.status
  if (typeof status === 'number') {
    errorWithStatus.status = status
  }

  const code = (value as { code?: unknown })?.code
  if (typeof code === 'string') {
    errorWithStatus.code = code
  }

  return errorWithStatus
}
