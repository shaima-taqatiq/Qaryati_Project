import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { BrowserAuthConfig } from './browser-auth.config';
import { BrowserCookieService } from './browser-cookie.service';
import { CsrfService } from './csrf.service';
import { BROWSER_AUTH_ROUTE, BrowserRoute } from './browser-auth.policy';

@Injectable()
export class BrowserCsrfGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: BrowserAuthConfig,
    private readonly cookies: BrowserCookieService,
    private readonly csrf: CsrfService,
  ) {}
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const route = this.reflector.getAllAndOverride<BrowserRoute>(
      BROWSER_AUTH_ROUTE,
      [context.getHandler(), context.getClass()],
    );
    if (route) {
      this.config.assertRoute(req);
      if (route === 'csrf') {
        if (
          !['login', 'session'].includes(req.query.purpose) ||
          Object.keys(req.query).some((key) => key !== 'purpose')
        )
          throw new BadRequestException('Invalid CSRF purpose');
        this.config.assertOrigin(req, true);
        return true;
      }
    }
    const cookieAuthenticated = req.authContext?.transport === 'cookie';
    const unsafe = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    if (route === 'login' || (cookieAuthenticated && unsafe)) {
      this.config.assertTransport(req);
      this.config.assertOrigin(req);
      if (
        route !== 'logout' &&
        (route === 'login' || req.headers['content-type'] !== undefined) &&
        !req.is('application/json')
      )
        throw new UnsupportedMediaTypeException('JSON required');
      this.csrf.verify(
        this.cookies.readCsrf(req),
        req.headers['x-csrf-token'],
        route === 'login' ? 'login' : 'session',
        route === 'login' ? 'pre-auth' : req.authContext.sessionId,
      );
    }
    return true;
  }
}
