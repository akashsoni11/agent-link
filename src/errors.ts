/** Stable wire codes. Human text is explanatory, never the client discriminator. */
export class APIError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
export function wireError(error: unknown) {
  if (error instanceof APIError) return { code: error.code, message: error.message };
  return { code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) };
}
export function integer(value: unknown, fallback: number, name: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max)
    throw new APIError('INVALID_ARGUMENT', `${name} must be an integer between ${min} and ${max}`);
  return value as number;
}
