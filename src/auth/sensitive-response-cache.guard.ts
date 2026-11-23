import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { applySensitiveResponseCache } from '../common/http/sensitive-response-cache';

/** Runs before authentication/rate limiting, so rejected responses are covered. */
@Injectable()
export class SensitiveResponseCacheGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    applySensitiveResponseCache(http.getRequest(), http.getResponse());
    return true;
  }
}
