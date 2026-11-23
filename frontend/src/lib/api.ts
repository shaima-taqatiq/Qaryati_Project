export type Role = 'ADMIN' | 'EDITOR' | 'VERIFIER' | 'VIEWER';
export interface User {
  id: string;
  username: string;
  email: string;
  role: Role;
  enabled?: boolean;
  createdAt?: string;
}
export interface Session {
  user: User;
  expiresAt: number;
}
export interface Page<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}
export interface ReviewRecord {
  id: string;
  villageId: string;
  name?: string;
  meaning?: string;
  explanation?: string;
  sourceId: string;
  language?: string;
  nameType?: string;
  dataStatus: 'PENDING' | 'VERIFIED' | 'DISPUTED' | 'REJECTED';
  verifiedBy?: string | null;
  verifiedAt?: string | null;
}
export interface Village {
  id: string | number;
  nameAr: string;
  nameEn?: string | null;
}
export interface AuditEntry {
  id: string;
  userId: string | null;
  entityType: string;
  entityId: string | null;
  action: string;
  requestId: string | null;
  createdAt: string;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
}
export class ApiError extends Error {
  constructor(
    public status: number,
    public code = '',
    public requestId = '',
    public retryAfter = 0,
    public fields: { field: string; message: string }[] = [],
  ) {
    super(code || 'Request failed');
  }
}
const root = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
let csrfToken: string | undefined;
export function clearSecurityState() {
  csrfToken = undefined;
}
export function query(values: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return params.size ? `?${params}` : '';
}
async function send<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  token?: string,
  signal?: AbortSignal,
): Promise<T> {
  if (!path.startsWith('/api/v1/')) throw new Error('Unsupported API path');
  let response: Response;
  try {
    response = await fetch(root + path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { 'X-CSRF-Token': token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError')
      throw error;
    throw new ApiError(0, 'NETWORK_ERROR');
  }
  if (response.status === 204) return undefined as T;
  let value: unknown;
  try {
    if (!response.headers.get('content-type')?.includes('application/json'))
      throw new Error();
    value = await response.json();
  } catch {
    throw new ApiError(503, 'SERVICE_UNAVAILABLE');
  }
  if (!response.ok) {
    const error = value as {
      code?: string;
      requestId?: string;
      fieldErrors?: { field: string; message: string }[];
    };
    const requestId =
      error.requestId &&
      /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(error.requestId)
        ? error.requestId
        : '';
    const retry = response.headers.get('Retry-After');
    const retryAfter = retry
      ? /^\d+$/.test(retry)
        ? Number(retry)
        : Math.max(0, Math.ceil((Date.parse(retry) - Date.now()) / 1000))
      : 0;
    if (
      response.status === 401 &&
      path !== '/api/v1/auth/browser/session' &&
      path !== '/api/v1/auth/browser/login'
    )
      window.dispatchEvent(new Event('qaryati-unauthorized'));
    throw new ApiError(
      response.status,
      error.code ?? '',
      requestId,
      Number.isFinite(retryAfter) ? retryAfter : 0,
      Array.isArray(error.fieldErrors) ? error.fieldErrors : [],
    );
  }
  return value as T;
}
export const get = <T>(path: string, signal?: AbortSignal) =>
  send<T>(path, 'GET', undefined, undefined, signal);
async function csrf(purpose: 'login' | 'session') {
  const result = await get<{ csrfToken: string }>(
    `/api/v1/auth/browser/csrf?purpose=${purpose}`,
  );
  if (typeof result.csrfToken !== 'string' || !result.csrfToken)
    throw new ApiError(503, 'SERVICE_UNAVAILABLE');
  csrfToken = result.csrfToken;
}
let sequence: Promise<unknown> = Promise.resolve();
export function mutate<T>(
  path: string,
  method: 'POST' | 'PATCH',
  body?: unknown,
  purpose: 'login' | 'session' = 'session',
): Promise<T> {
  const action = async () => {
    await csrf(purpose);
    return send<T>(path, method, body, csrfToken);
  };
  const execute = () =>
    navigator.locks
      ? navigator.locks.request('qaryati-csrf-write', action)
      : action();
  const next = sequence.then(execute, execute);
  sequence = next.catch(() => {});
  return next;
}
export async function currentSession(signal?: AbortSignal): Promise<Session> {
  const result = await get<Session>('/api/v1/auth/browser/session', signal);
  if (
    !result.user ||
    typeof result.user.id !== 'string' ||
    !/^[1-9][0-9]*$/.test(result.user.id) ||
    !['ADMIN', 'EDITOR', 'VERIFIER', 'VIEWER'].includes(result.user.role) ||
    !Number.isSafeInteger(result.expiresAt)
  )
    throw new ApiError(503, 'SERVICE_UNAVAILABLE');
  return result;
}
