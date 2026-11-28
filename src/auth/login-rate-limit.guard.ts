import { BROWSER_AUTH_ROUTE } from './browser-auth.policy';
import { LOGIN_IP_THROTTLER } from './login-rate-limit.config';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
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
    context: ExecutionContext,
    tracker: string,
    name: string,
  ): string {
    // The account budget is per IP + email, normalized as AuthService does.
    // Guards run before validation, so a non-string email keys as empty.
    const email = context.switchToHttp().getRequest().body?.email;
    const account =
      name === LOGIN_IP_THROTTLER
        ? ''
        : ':' + (typeof email === 'string' ? email.trim().toLowerCase() : '');
    return createHash('sha256')
      .update(`qaryati-shared-login:${name}:${tracker}${account}`)
      .digest('hex');
  }
  protected async throwThrottlingException(
    context: ExecutionContext,
    detail: ThrottlerLimitDetail,
  ): Promise<void> {
    // The framework only sets Retry-After-ip for the per-IP budget; clients
    // and the contract rely on the standard header for every login budget.
    this.setResponseHeader(
      context.switchToHttp().getResponse(),
      'Retry-After',
      detail.timeToBlockExpire,
    );
    return super.throwThrottlingException(context, detail);
  }
}
