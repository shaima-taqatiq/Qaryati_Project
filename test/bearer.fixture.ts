import { Injectable, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import {
  AccessTokenService,
  ACCESS_TOKEN_LIFETIME_SECONDS,
} from '../src/auth/access-token.service';
import { BrowserAuthConfig } from '../src/auth/browser-auth.config';
import { BrowserCookieService } from '../src/auth/browser-cookie.service';
import { AccessSessionService } from '../src/auth/sessions/access-session.service';
import { Role } from '../src/common/auth/role.enum';

const accounts = {
  [Role.ADMIN]: '1',
  [Role.EDITOR]: '2',
  [Role.VERIFIER]: '3',
  [Role.VIEWER]: '4',
};

export const testAccount = (id: string) => {
  const entry = Object.entries(accounts).find(([, subject]) => subject === id);
  return entry && { id, role: entry[0], enabled: true };
};

@Injectable()
export class BearerFixture {
  private readonly sessions = new Map<
    string,
    { subject: string; exp: number }
  >();
  constructor(private readonly jwt: JwtService) {}

  issue(role = Role.VIEWER, subject: string = accounts[role]) {
    const jti = randomUUID();
    const token = this.jwt.sign({ sub: subject, role, jti });
    this.sessions.set(jti, { subject, exp: this.jwt.decode(token).exp });
    return token;
  }

  revoke(token: string) {
    this.sessions.delete(this.jwt.decode(token).jti);
  }

  // Test persistence for the production AccessSessionService.assertActive query.
  active([jti, subject, transport, exp]: [string, string, string, number]) {
    const row = this.sessions.get(jti);
    return row &&
      row.subject === subject &&
      row.exp === exp &&
      transport === 'bearer' &&
      exp > Math.floor(Date.now() / 1000)
      ? [{ exists: 1 }]
      : [];
  }
}

@Module({
  imports: [
    JwtModule.register({
      secret: randomBytes(32),
      signOptions: {
        algorithm: 'HS256',
        expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS,
      },
      verifyOptions: { algorithms: ['HS256'] },
    }),
  ],
  providers: [
    BearerFixture,
    AccessTokenService,
    BrowserCookieService,
    {
      provide: BrowserAuthConfig,
      useFactory: () =>
        new BrowserAuthConfig(
          new ConfigService({ BROWSER_AUTH_ENABLED: 'false' }),
        ),
    },
    {
      provide: AccessSessionService,
      inject: [BearerFixture],
      useFactory: (fixture: BearerFixture) =>
        new AccessSessionService({
          query: (_sql: string, args: Parameters<BearerFixture['active']>[0]) =>
            fixture.active(args),
        } as unknown as DataSource),
    },
  ],
  exports: [
    BearerFixture,
    AccessTokenService,
    AccessSessionService,
    BrowserCookieService,
    BrowserAuthConfig,
    JwtModule,
  ],
})
export class BearerFixtureModule {}
