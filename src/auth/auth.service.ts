import { AccessSessionService } from './sessions/access-session.service';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AccessTokenService } from './access-token.service';
import { toLoginResponse, toPublicLoginUser } from './login-response.mapper';
import * as argon2 from 'argon2';
import { UsersService } from '../users/users.service';
import { DUMMY_PASSWORD_HASH } from './dummy-password-hash';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly accessTokens: AccessTokenService,
    private readonly sessions: AccessSessionService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.verifyCredentials(email, password);
    const issued = await this.sessions.create(
      user.id,
      'bearer',
      async (current, id) => {
        const token = await this.accessTokens.issue(current, id);
        const claims = await this.accessTokens.verify(token);
        return { token, expiresAt: claims.exp };
      },
    );
    return toLoginResponse(issued.user, issued.token);
  }

  async loginBrowser(email: string, password: string) {
    const user = await this.verifyCredentials(email, password);
    const issued = await this.sessions.create(
      user.id,
      'browser',
      async (current, id) => {
        const token = await this.accessTokens.issueBrowser(current, id);
        const claims = await this.accessTokens.verifyBrowser(token);
        return { token, expiresAt: claims.exp };
      },
    );
    return { ...issued, user: toPublicLoginUser(issued.user) };
  }

  private async verifyCredentials(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();

    const user =
      await this.usersService.findByEmailWithPassword(normalizedEmail);

    // One expensive verification even for missing/disabled accounts. A dummy
    // match must never authenticate a nonexistent account. Operational errors
    // intentionally propagate to the existing sanitized exception filter.
    const passwordValid = await argon2.verify(
      user ? user.passwordHash : DUMMY_PASSWORD_HASH,
      password,
    );

    if (!user || !user.enabled || !passwordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return user;
  }
}
