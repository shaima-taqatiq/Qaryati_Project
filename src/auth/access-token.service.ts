import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '../common/auth/role.enum';

export const ACCESS_TOKEN_LIFETIME_SECONDS = 900;

type AccessTokenSubject = { id: string; role: Role };
type AccessTokenClaims = {
  sub: string;
  role: string;
  aud?: unknown;
  jti: string;
  exp: number;
  iat: number;
};
export const BROWSER_TOKEN_AUDIENCE = 'qaryati-browser';


@Injectable()
export class AccessTokenService {
  constructor(private readonly jwtService: JwtService) {}

  issue(
    user: AccessTokenSubject,
    sessionId: string = randomUUID(),
  ): Promise<string> {
    return this.jwtService.signAsync({
      sub: this.subjectId(user.id),
      role: user.role,
      jti: sessionId,
    });
  }

  issueBrowser(
    user: AccessTokenSubject,
    sessionId: string = randomUUID(),
  ): Promise<string> {
    return this.jwtService.signAsync({
      sub: this.subjectId(user.id),
      role: user.role,
      jti: sessionId,
      aud: BROWSER_TOKEN_AUDIENCE,
    });
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    const payload = await this.verifyClaims(token);
    if (payload.aud !== undefined)
      throw new UnauthorizedException('Invalid token');
    return payload;
  }

  async verifyBrowser(
    token: string,
  ): Promise<AccessTokenClaims & { jti: string; exp: number }> {
    const payload = await this.verifyClaims(token);
    if (
      payload.aud !== BROWSER_TOKEN_AUDIENCE ||
      typeof payload.jti !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        payload.jti,
      )
    )
      throw new UnauthorizedException('Invalid token');
    return payload as AccessTokenClaims & { jti: string; exp: number };
  }

  private subjectId(id: string): string {
    // Fail closed if an upstream caller ever supplies a numeric/rounded ID.
    if (
      typeof id !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(id) ||
      BigInt(id) > 9223372036854775807n
    )
      throw new UnauthorizedException('Invalid token subject');
    return id;
  }

  private async verifyClaims(token: string): Promise<AccessTokenClaims> {
    let payload: AccessTokenClaims;
    try {
      payload = await this.jwtService.verifyAsync<AccessTokenClaims>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    const now = Math.floor(Date.now() / 1000);
    if (
      !payload ||
      typeof payload.jti !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        payload.jti,
      ) ||
      typeof payload.sub !== 'string' ||
      !/^[1-9]\d{0,18}$/.test(payload.sub) ||
      BigInt(payload.sub) > 9223372036854775807n ||
      !Number.isSafeInteger(payload.exp) ||
      !Number.isSafeInteger(payload.iat) ||
      payload.exp < 0 ||
      payload.iat < 0 ||
      payload.exp <= payload.iat ||
      payload.exp - payload.iat > ACCESS_TOKEN_LIFETIME_SECONDS ||
      payload.iat > now ||
      payload.exp <= now
    ) {
      throw new UnauthorizedException('Invalid token');
    }
    return payload;
  }
}
