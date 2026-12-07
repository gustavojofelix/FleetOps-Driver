/** Raised when the current session may not access a record (mirrors a future RLS denial). */
export class AccessDeniedError extends Error {
  constructor(message = 'Access denied') {
    super(message);
    this.name = 'AccessDeniedError';
  }
}

/** Raised when a record changed since it was read (optimistic concurrency). */
export class ConcurrencyError extends Error {
  constructor(
    readonly entityId: string,
    readonly expectedVersion: number,
    readonly actualVersion: number,
  ) {
    super(`Version conflict for ${entityId}`);
    this.name = 'ConcurrencyError';
  }
}

/** Raised by domain services when a business rule blocks an operation. */
export class DomainRuleError extends Error {
  constructor(readonly reasons: readonly string[]) {
    super(reasons.join(', '));
    this.name = 'DomainRuleError';
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return typeof error === 'string' ? error : 'Unknown error';
}
