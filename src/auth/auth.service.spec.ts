import { AccessSessionService } from './sessions/access-session.service';
import { sessionStub } from '../../test/helpers/access-session.stub';
import { AccessTokenService } from './access-token.service';

import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';

import { AuthService } from './auth.service';
import { UsersService } from '../users/users.service';
import { Role } from '../common/auth/role.enum';

describe('AuthService', () => {
  let service: AuthService;

  let usersService: {
    findByEmailWithPassword: jest.Mock;
  };

  let jwtService: {
    signAsync: jest.Mock;
    verifyAsync: jest.Mock;
  };

  beforeEach(async () => {
    usersService = {
      findByEmailWithPassword: jest.fn(),
    };

    jwtService = {
      signAsync: jest.fn().mockResolvedValue('test.jwt.token'),
      verifyAsync: jest.fn().mockResolvedValue({
        sub: '42',
        jti: '00000000-0000-4000-8000-000000000001',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 900,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AccessSessionService, useValue: sessionStub(usersService) },
        AccessTokenService,
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: JwtService,
          useValue: jwtService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('rejects login when the user does not exist', async () => {
    usersService.findByEmailWithPassword.mockResolvedValue(null);

    await expect(
      service.login('missing@qaryati.local', 'WrongPassword'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('rejects login for a disabled account', async () => {
    const passwordHash = await argon2.hash('SomePassword', {
      type: argon2.argon2id,
    });
    usersService.findByEmailWithPassword.mockResolvedValue({
      id: '1',
      email: 'disabled@qaryati.local',
      enabled: false,
      passwordHash,
    });

    await expect(
      service.login('disabled@qaryati.local', 'SomePassword'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('rejects an incorrect password', async () => {
    const passwordHash = await argon2.hash('CorrectPassword123!', {
      type: argon2.argon2id,
    });

    usersService.findByEmailWithPassword.mockResolvedValue({
      id: '1',
      username: 'testuser',
      email: 'test@qaryati.local',
      passwordHash,
      enabled: true,
      role: Role.VIEWER,
    });

    await expect(
      service.login('test@qaryati.local', 'WrongPassword123!'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });

  it('normalizes email before searching for the user', async () => {
    usersService.findByEmailWithPassword.mockResolvedValue(null);

    await expect(
      service.login('  TEST@QARYATI.LOCAL  ', 'password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(usersService.findByEmailWithPassword).toHaveBeenCalledWith(
      'test@qaryati.local',
    );
  });

  it('returns a JWT and safe user information after successful login', async () => {
    const password = 'CorrectPassword123!';

    const passwordHash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    usersService.findByEmailWithPassword.mockResolvedValue({
      id: '2',
      username: 'admin',
      email: 'admin@qaryati.local',
      passwordHash,
      enabled: true,
      role: Role.ADMIN,
      jti: expect.any(String),
    });

    const result = await service.login('admin@qaryati.local', password);

    expect(jwtService.signAsync).toHaveBeenCalledWith({
      sub: '2',
      role: Role.ADMIN,
      jti: expect.any(String),
    });

    expect(result).toEqual({
      access_token: 'test.jwt.token',
      token_type: 'Bearer',
      expires_in: 900,
      user: {
        id: '2',
        username: 'admin',
        email: 'admin@qaryati.local',
        role: Role.ADMIN,
      },
    });

    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('does not generate a token when password verification fails', async () => {
    const passwordHash = await argon2.hash('ValidPassword123!', {
      type: argon2.argon2id,
    });

    usersService.findByEmailWithPassword.mockResolvedValue({
      id: '3',
      username: 'viewer',
      email: 'viewer@qaryati.local',
      passwordHash,
      enabled: true,
      role: Role.VIEWER,
    });

    await expect(
      service.login('viewer@qaryati.local', 'InvalidPassword'),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(jwtService.signAsync).not.toHaveBeenCalled();
  });
});
