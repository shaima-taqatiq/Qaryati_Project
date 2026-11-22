import { AccessSessionModule } from './sessions/access-session.module';
import { BrowserAuthConfig } from './browser-auth.config';
import { BrowserCookieService } from './browser-cookie.service';
import { BrowserCsrfGuard } from './browser-csrf.guard';
import { BrowserAuthController } from './browser-auth.controller';
import { CsrfService } from './csrf.service';
import { LoginRateLimitGuard } from './login-rate-limit.guard';
import { SensitiveResponseCacheGuard } from './sensitive-response-cache.guard';
import {
  AccessTokenService,
  ACCESS_TOKEN_LIFETIME_SECONDS,
} from './access-token.service';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { loginRateLimitOptions } from './login-rate-limit.config';
import { UsersModule } from '../users/users.module';

import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtAuthGuard } from '../common/auth/jwt-auth.guard';
import { RolesGuard } from '../common/auth/roles.guard';

@Module({
  imports: [
    ConfigModule,
    AccessSessionModule,
    UsersModule,
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: loginRateLimitOptions,
    }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');

        if (!secret || secret.length < 32) {
          throw new Error(
            'JWT_SECRET must be configured and at least 32 characters long',
          );
        }

        return {
          secret,
          signOptions: {
            expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
            algorithm: 'HS256',
          },
          verifyOptions: {
            algorithms: ['HS256'],
          },
        };
      },
    }),
  ],
  controllers: [AuthController, BrowserAuthController],
  providers: [
    AuthService,
    AccessTokenService,
    BrowserAuthConfig,
    BrowserCookieService,
    CsrfService,
    { provide: APP_GUARD, useClass: SensitiveResponseCacheGuard },
    { provide: APP_GUARD, useClass: LoginRateLimitGuard },

    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },

    { provide: APP_GUARD, useClass: BrowserCsrfGuard },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
  ],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
