/** Static identifiers only; request paths are inspected, never emitted. */
const routes = [
  ['POST', /^\/api\/v1\/auth\/login\/?$/i, 'auth.bearer.login'],
  ['POST', /^\/api\/v1\/auth\/logout\/?$/i, 'auth.bearer.logout'],
  ['POST', /^\/api\/v1\/auth\/logout-all\/?$/i, 'auth.logout-all'],
  ['GET', /^\/api\/v1\/auth\/browser\/csrf\/?$/i, 'auth.browser.csrf'],
  ['GET', /^\/api\/v1\/auth\/browser\/session\/?$/i, 'auth.browser.session'],
  ['POST', /^\/api\/v1\/auth\/browser\/login\/?$/i, 'auth.browser.login'],
  ['POST', /^\/api\/v1\/auth\/browser\/logout\/?$/i, 'auth.browser.logout'],
  ['GET', /^\/api\/v1\/users\/?$/i, 'users.list'],
  ['POST', /^\/api\/v1\/users\/?$/i, 'users.create'],
  ['GET', /^\/api\/v1\/users\/paginated\/?$/i, 'users.paginated'],
  ['GET', /^\/api\/v1\/users\/[^/]+\/?$/i, 'users.read'],
  ['PATCH', /^\/api\/v1\/users\/[^/]+\/role\/?$/i, 'users.role.update'],
  ['PATCH', /^\/api\/v1\/users\/[^/]+\/status\/?$/i, 'users.status.update'],
  [
    'PATCH',
    /^\/api\/v1\/verification\/village-names\/[^/]+\/status\/?$/i,
    'verification.village-name.decide',
  ],
  [
    'PATCH',
    /^\/api\/v1\/verification\/name-origins\/[^/]+\/status\/?$/i,
    'verification.name-origin.decide',
  ],
  ['GET', /^\/api\/v1\/audit-logs\/?$/i, 'audit.list'],
] as const;
export type Person2Operation = (typeof routes)[number][2];
export const PERSON2_OPERATIONS: readonly string[] = routes.map(
  (route) => route[2],
);
export function person2Operation(request: {
  originalUrl?: unknown;
  method?: unknown;
  path?: unknown;
  url?: unknown;
}): Person2Operation | undefined {
  const raw = request.originalUrl ?? request.path ?? request.url;
  if (typeof request.method !== 'string' || typeof raw !== 'string')
    return undefined;
  const pathname = raw.split('?', 1)[0];
  return routes.find(
    ([method, pattern]) =>
      method === (request.method === 'HEAD' ? 'GET' : request.method) &&
      pattern.test(pathname),
  )?.[2];
}
