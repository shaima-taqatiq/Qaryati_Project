import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuditReaderService } from '../../src/audit/audit-reader.service';
import { AuthModule } from '../../src/auth/auth.module';
import { AuthService } from '../../src/auth/auth.service';
import { Role } from '../../src/common/auth/role.enum';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { UsersService } from '../../src/users/users.service';

describe('Audit viewer real HTTP with production JWT and RBAC guards', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const users = { findById: jest.fn() };
  const reader = { findAll: jest.fn() };
  beforeAll(async () => {
    const secret = randomBytes(48).toString('hex');
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(users))
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
      })
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(UsersService)
      .useValue(users)
      .overrideProvider(AuthService)
      .useValue({})
      .overrideProvider(AuditReaderService)
      .useValue(reader)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
    jwt = app.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    users.findById.mockResolvedValue({
      id: '42',
      role: Role.ADMIN,
      enabled: true,
    });
    reader.findAll.mockResolvedValue({
      content: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
  });
  const get = (token?: string) => {
    const call = request(app.getHttpServer()).get('/api/v1/audit-logs');
    return token ? call.set('Authorization', 'Bearer ' + token) : call;
  };
  it('returns 401 without authentication and does not read logs', async () => {
    await get().expect(401);
    expect(reader.findAll).not.toHaveBeenCalled();
  });
  it('returns 401 for invalid JWT', async () => {
    await get('invalid').expect(401);
    expect(reader.findAll).not.toHaveBeenCalled();
  });
  it.each([Role.EDITOR, Role.VERIFIER, Role.VIEWER])(
    'returns 403 for current database role %s despite stale ADMIN claim',
    async (role) => {
      users.findById.mockResolvedValue({ id: '42', role, enabled: true });
      await get(
        jwt.sign({ jti: randomUUID(), sub: '42', role: Role.ADMIN }),
      ).expect(403);
      expect(reader.findAll).not.toHaveBeenCalled();
    },
  );
  it('rejects disabled ADMIN', async () => {
    users.findById.mockResolvedValue({
      id: '42',
      role: Role.ADMIN,
      enabled: false,
    });
    await get(
      jwt.sign({ jti: randomUUID(), sub: '42', role: Role.ADMIN }),
    ).expect(401);
    expect(reader.findAll).not.toHaveBeenCalled();
  });
  it('accepts current ADMIN and returns empty standard page', async () => {
    const response = await get(
      jwt.sign({ jti: randomUUID(), sub: '42', role: Role.VIEWER }),
    ).expect(200);
    expect(response.body).toEqual({
      content: [],
      page: 1,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    expect(reader.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, size: 20 }),
    );
  });
  it.each([
    { size: 101 },
    { actorUserId: '-1' },
    { entityId: '1 OR 1=1' },
    { requestId: 'unsafe id' },
    { action: 'UNKNOWN' },
    { from: '2026-02-30T00:00:00Z' },
    { sort: 'id' },
    { page: 'NaN' },
  ])('rejects invalid query %j before read', async (query) => {
    await get(jwt.sign({ jti: randomUUID(), sub: '42', role: Role.ADMIN }))
      .query(query)
      .expect(400);
    expect(reader.findAll).not.toHaveBeenCalled();
  });
  it('preserves large query IDs as strings', async () => {
    await get(jwt.sign({ jti: randomUUID(), sub: '42', role: Role.ADMIN }))
      .query({
        actorUserId: '9223372036854775807',
        entityId: '9007199254740993',
        page: 2,
        size: 100,
      })
      .expect(200);
    expect(reader.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: '9223372036854775807',
        entityId: '9007199254740993',
        page: 2,
        size: 100,
      }),
    );
  });
});
