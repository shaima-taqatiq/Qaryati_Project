import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isIP } from 'node:net';
import type { Request } from 'express';

@Injectable()
export class BrowserAuthConfig {
  readonly enabled: boolean;
  readonly secure: boolean;
  readonly origins: string[];
  readonly trustedProxies: string[];
  readonly csrfSecret: string;
  constructor(config: ConfigService) {
    const flag = config.get('BROWSER_AUTH_ENABLED');
    if (flag !== undefined && flag !== 'true' && flag !== 'false')
      throw new Error('BROWSER_AUTH_ENABLED must be true or false');
    this.enabled = flag === 'true';
    this.secure = config.get('BROWSER_AUTH_ALLOW_LOCAL_HTTP') !== 'true';
    this.origins = [];
    this.trustedProxies = [];
    this.csrfSecret = '';
    const proxies = String(config.get('BROWSER_AUTH_TRUSTED_PROXIES') ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    for (const proxy of proxies) {
      const [address, bits, extra] = proxy.split('/');
      const version = isIP(address);
      if (
        !version ||
        extra !== undefined ||
        (bits !== undefined &&
          (!/^[0-9]+$/.test(bits) ||
            Number(bits) < 1 ||
            Number(bits) > (version === 4 ? 32 : 128)))
      )
        throw new Error(
          'Trusted proxies must be explicit IP addresses or restricted CIDRs',
        );
    }
    this.trustedProxies = proxies;
    if (!this.enabled) return;
    if (
      !this.secure &&
      !['development', 'test'].includes(String(config.get('NODE_ENV')))
    )
      throw new Error(
        'Local HTTP is restricted to explicit development/test profiles',
      );
    const origins = String(config.get('BROWSER_AUTH_TRUSTED_ORIGINS') ?? '')
      .split(',')
      .map((x) => x.trim());
    for (const origin of origins) {
      let url: URL;
      try {
        url = new URL(origin);
      } catch {
        throw new Error('Invalid trusted browser Origin configuration');
      }
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(
        url.hostname,
      );
      if (
        url.origin !== origin ||
        url.username ||
        url.password ||
        (!this.secure && !loopback) ||
        (this.secure
          ? url.protocol !== 'https:'
          : !['http:', 'https:'].includes(url.protocol))
      )
        throw new Error(
          'Trusted Origins must be explicit secure origins, or local-only development origins',
        );
    }
    this.origins = [...new Set(origins)];
    const secret = config.get<string>('BROWSER_AUTH_CSRF_SECRET');
    if (!secret || secret.length < 32 || secret === config.get('JWT_SECRET'))
      throw new Error(
        'An independent CSRF secret of at least 32 characters is required',
      );
    this.csrfSecret = secret;
    if (!this.secure && proxies.length)
      throw new Error('Local HTTP mode does not allow trusted proxies');
  }
  assertRoute(request: Request) {
    if (!this.enabled) throw new NotFoundException('Resource not found');
    this.assertTransport(request);
  }
  assertTransport(request: Request) {
    if (this.secure && !request.secure)
      throw new ForbiddenException('HTTPS required');
    if (!this.secure) {
      const hostname = request.hostname;
      if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname))
        throw new ForbiddenException('Local browser authentication only');
    }
  }
  assertOrigin(request: Request, bootstrap = false) {
    const origin = request.headers.origin;
    if (typeof origin === 'string' && this.origins.includes(origin)) return;
    // Same-origin GET fetch may omit Origin. Never grant this exception to writes.
    const target = `${request.protocol}://${request.get('host')}`;
    if (
      bootstrap &&
      origin === undefined &&
      request.headers['sec-fetch-site'] === 'same-origin' &&
      this.origins.includes(target)
    )
      return;
    throw new ForbiddenException('Untrusted browser Origin');
  }
}
