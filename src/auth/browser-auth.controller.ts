import { AccessSessionService } from './sessions/access-session.service';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  SetMetadata,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { BrowserCookieService } from './browser-cookie.service';
import { CsrfService } from './csrf.service';
import { Public } from '../common/auth/public.decorator';
import { LoginDto } from './dto/login.dto';
import {
  BROWSER_AUTH_ROUTE,
  RequestAuthentication,
} from './browser-auth.policy';
import { LOGIN_ATTEMPT } from './login-rate-limit.guard';
import { ACCESS_TOKEN_LIFETIME_SECONDS } from './access-token.service';
import { toPublicLoginUser } from './login-response.mapper';
import type { AppUser } from '../users/entities/app-user.entity';
type BrowserRequest = Request & { authContext: RequestAuthentication };

@Controller('api/v1/auth/browser')
export class BrowserAuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: BrowserCookieService,
    private readonly csrf: CsrfService,
    private readonly sessions: AccessSessionService,
  ) {}
  @Get('session')
  @SetMetadata(BROWSER_AUTH_ROUTE, 'session')
  session(
    @Req()
    req: BrowserRequest & {
      user: Pick<AppUser, 'id' | 'username' | 'email' | 'role'>;
    },
  ) {
    return {
      user: toPublicLoginUser(req.user),
      expiresAt: req.authContext.expiresAt!,
    };
  }
  @Get('csrf')
  @Public()
  @SetMetadata(BROWSER_AUTH_ROUTE, 'csrf')
  bootstrap(
    @Query('purpose') purpose: 'login' | 'session',
    @Req() req: BrowserRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = this.csrf.issue(
      purpose,
      purpose === 'login' ? 'pre-auth' : req.authContext.sessionId!,
      purpose === 'session' ? req.authContext.expiresAt : undefined,
    );
    this.cookies.setCsrf(res, issued.token, issued.expiresAt);
    return { csrfToken: issued.token };
  }
  @Post('login')
  @HttpCode(200)
  @Public()
  @SetMetadata(BROWSER_AUTH_ROUTE, 'login')
  @SetMetadata(LOGIN_ATTEMPT, true)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.loginBrowser(dto.email, dto.password);
    const issued = this.csrf.issue(
      'session',
      result.sessionId,
      result.expiresAt,
    );
    this.cookies.setAuth(res, result.token, result.expiresAt);
    this.cookies.setCsrf(res, issued.token, issued.expiresAt);
    return {
      user: result.user,
      expires_in: ACCESS_TOKEN_LIFETIME_SECONDS,
      csrfToken: issued.token,
    };
  }
  @Post('logout')
  @HttpCode(204)
  @SetMetadata(BROWSER_AUTH_ROUTE, 'logout')
  async logout(
    @Req() req: BrowserRequest & { user: { id: string } },
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.sessions.revokeCurrent(
      req.authContext.sessionId!,
      req.user.id,
      'browser',
    );
    this.cookies.clear(res);
  }
}
