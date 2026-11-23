import { AccessSessionService } from '../../auth/sessions/access-session.service';
import { BrowserCookieService } from '../../auth/browser-cookie.service';
import { BrowserAuthConfig } from '../../auth/browser-auth.config';
import {
  BROWSER_AUTH_ROUTE,
  BEARER_ONLY_ROUTE,
  BrowserRoute,
} from '../../auth/browser-auth.policy';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessTokenService } from '../../auth/access-token.service';
import { UsersService } from '../../users/users.service';
import { IS_PUBLIC_KEY } from './public.decorator';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly accessTokens: AccessTokenService,
    private readonly usersService: UsersService,
    private readonly reflector: Reflector,
    private readonly cookies: BrowserCookieService,
    private readonly browserConfig: BrowserAuthConfig,
    private readonly sessions: AccessSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const request = context.switchToHttp().getRequest();
    const browserRoute = this.reflector.getAllAndOverride<BrowserRoute>(
      BROWSER_AUTH_ROUTE,
      [context.getHandler(), context.getClass()],
    );
    // Preserve the public Bearer login behavior; browser routes have independent policy.
    if (isPublic && !browserRoute) return true;
    if (browserRoute) this.browserConfig.assertRoute(request);
    const cookie = this.cookies.readAuth(request);
    if (cookie !== undefined) request.authErrorPath = request.path;
    if (
      cookie !== undefined &&
      this.reflector.getAllAndOverride<boolean>(BEARER_ONLY_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      throw new UnauthorizedException('Invalid token');
    const authorization = request.headers.authorization;
    if (
      (cookie !== undefined && authorization !== undefined) ||
      (browserRoute && authorization !== undefined)
    )
      throw new UnauthorizedException('Conflicting authentication credentials');
    if (
      browserRoute === 'login' ||
      (browserRoute === 'csrf' && request.query.purpose !== 'session')
    )
      return true;
    const cookieOnly =
      browserRoute === 'logout' ||
      browserRoute === 'csrf' ||
      browserRoute === 'session';
    let payload;
    if (cookie !== undefined) {
      if (!this.browserConfig.enabled)
        throw new UnauthorizedException('Invalid token');
      this.browserConfig.assertTransport(request);
      if (request.headers.origin !== undefined)
        this.browserConfig.assertOrigin(request);
      payload = await this.accessTokens.verifyBrowser(cookie);
      request.authContext = {
        transport: 'cookie',
        sessionId: payload.jti,
        expiresAt: payload.exp,
      };
    } else {
      if (
        cookieOnly ||
        typeof authorization !== 'string' ||
        !authorization.startsWith('Bearer ') ||
        !authorization.slice(7).trim()
      )
        throw new UnauthorizedException('Authentication required');
      payload = await this.accessTokens.verify(authorization.slice(7).trim());
      request.authContext = {
        transport: 'bearer',
        sessionId: payload.jti,
        expiresAt: payload.exp,
      };
    }

    await this.sessions.assertActive(
      payload.jti,
      payload.sub,
      request.authContext.transport === 'cookie' ? 'browser' : 'bearer',
      payload.exp,
    );
    const user = await this.usersService.findById(payload.sub);

    if (!user || !user.enabled) {
      throw new UnauthorizedException('Invalid token');
    }

    request.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };

    return true;
  }
}
