import type { Response } from 'express';

export function applySensitiveResponseCache(
  request: { path?: string; url?: string },
  response: Pick<Response, 'setHeader'>,
): void {
  const path = (request.path ?? request.url ?? '').split('?', 1)[0];
  if (!/^\/api\/v1\/(?:auth|users|verification|audit-logs)(?:\/|$)/i.test(path))
    return;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Pragma', 'no-cache');
}
