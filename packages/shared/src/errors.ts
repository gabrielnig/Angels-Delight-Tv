export type ErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation_failed'
  | 'rate_limited'
  | 'challenge_required';

/**
 * Makes `instanceof` work between copies of a package. The production build can give each server bundle its own copy
 * of a class, while the services live once on `globalThis`, so an error thrown by a service may come from another copy.
 * The class is matched by a registered symbol that every copy shares. Call it once under each error class.
 */
export function sharedClass(target: { prototype: object }, name: string): void {
  const kind = Symbol.for(`ad.class.${name}`);
  Object.defineProperty(target.prototype, kind, { value: true });
  Object.defineProperty(target, Symbol.hasInstance, {
    value(this: unknown, value: unknown): boolean {
      // A subclass that is not registered inherits this method and keeps the normal rule.
      if (this !== target) return Function.prototype[Symbol.hasInstance].call(this as object, value);
      return typeof value === 'object' && value !== null && kind in value;
    },
  });
}

export abstract class AppError extends Error {
  abstract readonly code: ErrorCode;
  abstract readonly status: number;
}
sharedClass(AppError, 'AppError');

export class Unauthorized extends AppError {
  readonly code = 'unauthorized';
  readonly status = 401;
  constructor(message = 'Authentication required') {
    super(message);
    this.name = 'Unauthorized';
  }
}
sharedClass(Unauthorized, 'Unauthorized');

export class Forbidden extends AppError {
  readonly code = 'forbidden';
  readonly status = 403;
  constructor(message = 'Not allowed') {
    super(message);
    this.name = 'Forbidden';
  }
}
sharedClass(Forbidden, 'Forbidden');

export class NotFound extends AppError {
  readonly code = 'not_found';
  readonly status = 404;
  constructor(message = 'Not found') {
    super(message);
    this.name = 'NotFound';
  }
}
sharedClass(NotFound, 'NotFound');

export class Conflict extends AppError {
  readonly code = 'conflict';
  readonly status = 409;
  constructor(message = 'Conflict') {
    super(message);
    this.name = 'Conflict';
  }
}
sharedClass(Conflict, 'Conflict');

export class ValidationFailed extends AppError {
  readonly code = 'validation_failed';
  readonly status = 422;
  constructor(
    readonly fields: Record<string, string[]>,
    message = 'Validation failed',
  ) {
    super(message);
    this.name = 'ValidationFailed';
  }
}
sharedClass(ValidationFailed, 'ValidationFailed');

export class RateLimited extends AppError {
  readonly code = 'rate_limited';
  readonly status = 429;
  constructor(
    readonly retryAfterSeconds: number,
    message = 'Too many requests',
  ) {
    super(message);
    this.name = 'RateLimited';
  }
}
sharedClass(RateLimited, 'RateLimited');

/**
 * A visitor with no account must pass a human check before a playback session is minted (M40-S11). 403 so
 * a client that does not know the code treats it as refused, with a code the player can answer.
 */
export class ChallengeRequired extends AppError {
  readonly code = 'challenge_required';
  readonly status = 403;
  constructor(message = 'Please confirm you are a person to keep watching') {
    super(message);
    this.name = 'ChallengeRequired';
  }
}
sharedClass(ChallengeRequired, 'ChallengeRequired');

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** One place that maps errors to status codes. Unknown errors are 500 and must be logged by the caller. */
export function toHttpStatus(error: unknown): number {
  return isAppError(error) ? error.status : 500;
}
