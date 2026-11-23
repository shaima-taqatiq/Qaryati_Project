import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request, Response, CookieOptions } from 'express';
import { BrowserAuthConfig } from './browser-auth.config';

@Injectable()
export class BrowserCookieService {
  constructor(private readonly config: BrowserAuthConfig) {}
  get authName() {
    return this.config.secure ? '__Host-qaryati_access' : 'qaryati_dev_access';
  }
  get csrfName() {
    return this.config.secure ? '__Host-qaryati_csrf' : 'qaryati_dev_csrf';
  }
  private options(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.secure,
      sameSite: 'lax',
      path: '/',
    };
  }
  private read(request: Request, names: string[]): string | undefined {
    const header = request.headers.cookie;
    if (header === undefined) return undefined;
    if (typeof header !== 'string' || header.length > 16384)
      throw new UnauthorizedException('Invalid authentication credentials');
    const matches = header
      .split(';')
      .map((part) => part.trim())
      .filter((part) => names.includes(part.split('=', 1)[0].trim()));
    if (matches.length > 1)
      throw new UnauthorizedException('Conflicting authentication credentials');
    if (!matches.length) return undefined;
    const pair = matches[0];
    const separator = pair.indexOf('=');
    const value = pair.slice(separator + 1);
    if (
      separator < 0 ||
      value.length < 1 ||
      value.length > 4096 ||
      !/^[A-Za-z0-9_.-]+$/.test(value)
    )
      throw new UnauthorizedException('Invalid authentication credentials');
    if (pair.slice(0, separator) !== names[0])
      throw new UnauthorizedException('Invalid authentication cookie profile');
    return value;
  }
  readAuth(request: Request) {
    return this.read(request, [
      this.authName,
      this.config.secure ? 'qaryati_dev_access' : '__Host-qaryati_access',
    ]);
  }
  readCsrf(request: Request) {
    return this.read(request, [
      this.csrfName,
      this.config.secure ? 'qaryati_dev_csrf' : '__Host-qaryati_csrf',
    ]);
  }
  setAuth(response: Response, token: string, expiresAt: number) {
    response.cookie(this.authName, token, {
      ...this.options(),
      maxAge: Math.max(0, expiresAt * 1000 - Date.now()),
    });
  }
  setCsrf(response: Response, token: string, expiresAt: number) {
    response.cookie(this.csrfName, token, {
      ...this.options(),
      maxAge: Math.max(0, expiresAt * 1000 - Date.now()),
    });
  }
  clear(response: Response) {
    response.clearCookie(this.authName, this.options());
    response.clearCookie(this.csrfName, this.options());
  }
}
