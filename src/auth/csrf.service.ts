import { ForbiddenException, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BrowserAuthConfig } from './browser-auth.config';

type Purpose = 'login' | 'session';
@Injectable()
export class CsrfService {
  constructor(private readonly config: BrowserAuthConfig) {}
  private signature(
    purpose: Purpose,
    expiry: number,
    nonce: string,
    binding: string,
  ) {
    if (!this.config.enabled || this.config.csrfSecret.length < 32)
      throw new ForbiddenException('Browser authentication unavailable');
    return createHmac('sha256', this.config.csrfSecret)
      .update(JSON.stringify(['v1', purpose, expiry, nonce, binding]))
      .digest('base64url');
  }
  issue(purpose: Purpose, binding: string, expiresAt?: number) {
    const expiry = Math.min(
      Math.floor(Date.now() / 1000) + (purpose === 'login' ? 300 : 900),
      expiresAt ?? Infinity,
    );
    const nonce = randomBytes(32).toString('base64url');
    return {
      token: [
        'v1',
        purpose,
        expiry,
        nonce,
        this.signature(purpose, expiry, nonce, binding),
      ].join('.'),
      expiresAt: expiry,
    };
  }
  verify(cookie: unknown, header: unknown, purpose: Purpose, binding: string) {
    const deny = () => {
      throw new ForbiddenException('Invalid CSRF protection');
    };
    if (
      typeof cookie !== 'string' ||
      typeof header !== 'string' ||
      cookie.length > 512 ||
      header.length > 512 ||
      cookie.length !== header.length
    )
      return deny();
    if (!/^[A-Za-z0-9_.-]+$/.test(cookie) || !/^[A-Za-z0-9_.-]+$/.test(header))
      return deny();
    if (!timingSafeEqual(Buffer.from(cookie), Buffer.from(header)))
      return deny();
    const parts = header.split('.');
    if (
      parts.length !== 5 ||
      parts[0] !== 'v1' ||
      parts[1] !== purpose ||
      !/^[0-9]{1,12}$/.test(parts[2]) ||
      !/^[A-Za-z0-9_-]{43}$/.test(parts[3]) ||
      !/^[A-Za-z0-9_-]{43}$/.test(parts[4])
    )
      return deny();
    const expiry = Number(parts[2]);
    if (expiry <= Math.floor(Date.now() / 1000)) return deny();
    const expected = this.signature(purpose, expiry, parts[3], binding);
    if (!timingSafeEqual(Buffer.from(parts[4]), Buffer.from(expected)))
      return deny();
  }
}
