import { AsyncLocalStorage } from 'node:async_hooks';
import type { Role } from '@obcrm/shared';

export interface RequestContext {
  requestId: string;
  userId?: number;
  userUlid?: string;
  tenantId?: number | null;
  role?: Role;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function ctx(): RequestContext {
  return requestContext.getStore() ?? { requestId: 'no-context' };
}
