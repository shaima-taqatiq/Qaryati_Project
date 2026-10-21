
import {
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { UsersService } from '../users/users.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  async login(email: string, password: string) {
    const normalizedEmail = email.trim().toLowerCase();

    const user =
      await this.usersService.findByEmailWithPassword(
        normalizedEmail,
      );

    if (!user || !user.enabled) {
      throw new UnauthorizedException(
        'Invalid credentials',
      );
    }

    const passwordValid = await argon2.verify(
      user.passwordHash,
      password,
    );

    if (!passwordValid) {
      throw new UnauthorizedException(
        'Invalid credentials',
      );
    }

    const accessToken = await this.jwtService.signAsync({
      sub: String(user.id),
      role: user.role,
    });

    return {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 900,
      user: {
        id: String(user.id),
        username: user.username,
        email: user.email,
        role: user.role,
      },
    };
  }
}
