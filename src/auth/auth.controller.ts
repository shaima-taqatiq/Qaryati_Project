import { AccessSessionService } from './sessions/access-session.service';
import { BrowserCookieService } from './browser-cookie.service';
import {
  BEARER_ONLY_ROUTE,
  RequestAuthentication,
} from './browser-auth.policy';
import type { Request, Response } from 'express';
import {
  Body,
  Controller,
  Post,
  HttpCode,
  HttpStatus,
  SetMetadata,
  Req,
  Res,
} from '@nestjs/common';

import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { LOGIN_ATTEMPT } from './login-rate-limit.guard';
import { Public } from '../common/auth/public.decorator';

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: AccessSessionService,
    private readonly cookies: BrowserCookieService,
  ) {}

  @Public()
  @SetMetadata(LOGIN_ATTEMPT, true)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() loginDto: LoginDto) {
    return this.authService.login(loginDto.email, loginDto.password);
  }

  @Post('logout')
  @HttpCode(204)
  @SetMetadata(BEARER_ONLY_ROUTE, true)
  async logout(
    @Req()
    req: Request & { user: { id: string }; authContext: RequestAuthentication },
  ) {
    await this.sessions.revokeCurrent(
      req.authContext.sessionId!,
      req.user.id,
      'bearer',
    );
  }
  @Post('logout-all')
  @HttpCode(204)
  async logoutAll(
    @Req()
    req: Request & { user: { id: string }; authContext: RequestAuthentication },
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.sessions.revokeAll(req.user.id);
    if (req.authContext.transport === 'cookie') this.cookies.clear(res);
  }
}
