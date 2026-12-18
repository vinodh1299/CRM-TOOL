// Error shape mirrors spec 12.1: { statusCode, code, message, details? }.
export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;
  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const unauthorized = (msg = 'Your session is not valid. Sign in again.') =>
  new AppError(401, 'UNAUTHENTICATED', msg);

/** Spec 8.3: resources outside the user's scope return 404, never 403. */
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);

export const forbidden = (msg = 'You do not have permission to do this.') =>
  new AppError(403, 'FORBIDDEN', msg);

export const conflict = (
  msg = 'This asset was changed by someone else. Refresh and try again.',
) => new AppError(409, 'VERSION_CONFLICT', msg);

export const badRequest = (code: string, msg: string, details?: unknown) =>
  new AppError(400, code, msg, details);

export const blocked = (code: string, msg: string, details?: unknown) =>
  new AppError(422, code, msg, details);

export function isDenied(e: unknown): boolean {
  return e instanceof AppError && (e.statusCode === 403 || e.statusCode === 404);
}
