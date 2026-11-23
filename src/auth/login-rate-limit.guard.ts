import { BROWSER_AUTH_ROUTE } from './browser-auth.policy';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { createHash } from 'node:crypto';
export const LOGIN_ATTEMPT = 'qaryati.login-attempt';
@Injectable()
export class LoginRateLimitGuard extends ThrottlerGuard {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride(BROWSER_AUTH_ROUTE, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      context.switchToHttp().getRequest().authErrorPath = context
        .switchToHttp()
        .getRequest().path;
    }
    return this.reflector.getAllAndOverride<boolean>(LOGIN_ATTEMPT, [
      context.getHandler(),
      context.getClass(),
    ])
      ? super.canActivate(context)
      : true;
  }
  protected generateKey(
    _context: ExecutionContext,
    tracker: string,
    name: string,
  ): string {
    return createHash('sha256')
      .update(`qaryati-shared-login:${name}:${tracker}`)
      .digest('hex');
  }
}
