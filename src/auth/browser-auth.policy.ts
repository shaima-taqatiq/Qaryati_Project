export const BEARER_ONLY_ROUTE = 'qaryati.bearer-only';
export const BROWSER_AUTH_ROUTE = 'qaryati.browser-auth-route';
export type BrowserRoute = 'csrf' | 'login' | 'logout' | 'session';
export type RequestAuthentication = {
  transport: 'bearer' | 'cookie';
  sessionId?: string;
  expiresAt?: number;
};
