export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
  ) { super(message); this.name = 'AppError'; }
}

export const Errors = {
  unauthorized: (msg = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', msg),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid username or password'),
  forbidden: (msg = 'You do not have access to this resource') => new AppError(403, 'FORBIDDEN', msg),
  notFound: (msg = 'Resource not found') => new AppError(404, 'NOT_FOUND', msg),
  validation: (msg: string, fields?: Record<string, string>) => new AppError(422, 'VALIDATION_ERROR', msg, fields),
  conflict: (code: string, msg: string) => new AppError(409, code, msg),
  locked: (until: Date) => new AppError(423, 'ACCOUNT_LOCKED', `Account locked until ${until.toISOString()}`),
  expired: () => new AppError(403, 'SUBSCRIPTION_EXPIRED', 'Subscription expired. Contact OnlineBano to renew.'),
  suspended: () => new AppError(403, 'TENANT_SUSPENDED', 'This account is suspended. Contact OnlineBano support.'),
  rateLimited: (retryAfterSec: number) => new AppError(429, 'RATE_LIMITED', `Too many requests. Retry in ${retryAfterSec}s`),
  employeeLimit: () => new AppError(409, 'EMPLOYEE_LIMIT', 'Maximum 2 active employees per account'),
  leadClaimed: (ownerName: string) => new AppError(409, 'LEAD_ALREADY_CLAIMED', `Lead already claimed by ${ownerName}`),
  duplicateLead: (leadId: string) => new AppError(409, 'DUPLICATE_LEAD', `Duplicate lead — existing lead ${leadId}`),
  badSignature: () => new AppError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed'),
  internal: () => new AppError(500, 'INTERNAL', 'Something went wrong. Please try again.'),
};

export function isDuplicateKeyError(e: unknown): boolean {
  const err = e as { code?: string; errno?: number };
  return err?.code === 'ER_DUP_ENTRY' || err?.errno === 1062;
}
