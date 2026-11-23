import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuthModule } from '../../src/auth/auth.module';
import { AuthService } from '../../src/auth/auth.service';
import { Role } from '../../src/common/auth/role.enum';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { UsersService } from '../../src/users/users.service';
import { VerificationController } from '../../src/verification/verification.controller';
import { VerificationService } from '../../src/verification/verification.service';

describe('Production JWT and RBAC guards over HTTP (no database)', () => {
  let app: INestApplication;
  let jwt: JwtService;
  const secret = randomBytes(48).toString('hex');
  const users = {
    findById: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    createUser: jest.fn(),
    updateRole: jest.fn(),
    updateStatus: jest.fn(),
  };
  const reviews = { verifyVillageName: jest.fn(), verifyNameOrigin: jest.fn() };
  const account = {
    id: '42',
    username: 'guard_fixture',
    email: 'guard@example.test',
    role: Role.ADMIN,
    enabled: true,
  };
  const token = (
    payload: Record<string, unknown> = { sub: '42', role: Role.ADMIN },
  ) => jwt.sign({ jti: randomUUID(), ...payload });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [VerificationController],
      providers: [{ provide: VerificationService, useValue: reviews }],
    })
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
      .useValue({
        login: jest.fn().mockResolvedValue({ publicLoginReached: true }),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
    jwt = app.get(JwtService);
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => {
    jest.clearAllMocks();
    users.findById.mockResolvedValue({ ...account });
    users.findAll.mockResolvedValue([{ ...account }]);
    users.findOne.mockResolvedValue({ ...account });
    users.createUser.mockResolvedValue({ id: '43' });
    users.updateRole.mockResolvedValue({ id: '43' });
    users.updateStatus.mockResolvedValue({ id: '43' });
    reviews.verifyVillageName.mockResolvedValue({
      id: '1',
      dataStatus: 'VERIFIED',
    });
    reviews.verifyNameOrigin.mockResolvedValue({
      id: '1',
      dataStatus: 'VERIFIED',
    });
  });

  it('keeps the actual login route public even with an unusable Authorization header', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Authorization', 'Bearer invalid-test-token')
      .send({
        email: 'public@example.test',
        password: 'not-used-by-mocked-login',
      })
      .expect(200);
    expect(users.findById).not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    'Basic fixture',
    'Bearer ',
    'bearer fixture',
    'Bearer invalid-test-token',
  ])(
    'rejects missing or malformed authorization (%s) before user lookup',
    async (header) => {
      const call = request(app.getHttpServer()).get('/api/v1/users');
      if (header) call.set('Authorization', header);
      const response = await call.expect(401);
      expect(response.body).toMatchObject({
        statusCode: 401,
        code: 'UNAUTHORIZED',
      });
      expect(users.findById).not.toHaveBeenCalled();
      expect(users.findAll).not.toHaveBeenCalled();
    },
  );

  it('rejects a signature from another secret', async () => {
    const invalid = new JwtService({
      secret: randomBytes(48).toString('hex'),
    }).sign({ sub: '42' });
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(invalid, { type: 'bearer' })
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it('rejects expired tokens', async () => {
    const expired = new JwtService({ secret }).sign({
      sub: '42',
      exp: Math.floor(Date.now() / 1000) - 10,
    });
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(expired, { type: 'bearer' })
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it('rejects future not-before claims', async () => {
    const future = token({
      sub: '42',
      nbf: Math.floor(Date.now() / 1000) + 3600,
    });
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(future, { type: 'bearer' })
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it('rejects a signed HS384 token using the correct secret', async () => {
    const wrongAlgorithm = jwt.sign(
      { jti: randomUUID(), sub: '42' },
      { algorithm: 'HS384' },
    );
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(wrongAlgorithm, { type: 'bearer' })
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it.each([
    undefined,
    null,
    42,
    '',
    'invalid',
    '0',
    '01',
    '9223372036854775808',
  ])('rejects invalid JWT subject %s before database lookup', async (sub) => {
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(token({ sub }), { type: 'bearer' })
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it.each(['missing', 'disabled'] as const)(
    'rejects a %s account with an otherwise valid JWT',
    async (state) => {
      users.findById.mockResolvedValue(
        state === 'missing' ? null : { ...account, enabled: false },
      );
      await request(app.getHttpServer())
        .get('/api/v1/users')
        .auth(token(), { type: 'bearer' })
        .expect(401);
      expect(users.findAll).not.toHaveBeenCalled();
    },
  );
  it('uses the current database role rather than a stale ADMIN claim', async () => {
    users.findById.mockResolvedValue({ ...account, role: Role.VIEWER });
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(token(), { type: 'bearer' })
      .expect(403);
    expect(users.findAll).not.toHaveBeenCalled();
  });
  it('allows a current ADMIN even if the token has an old VIEWER claim', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(token({ sub: '42', role: Role.VIEWER }), { type: 'bearer' })
      .expect(200);
    expect(users.findById).toHaveBeenCalledWith('42');
  });
  it.each(Object.values(Role))(
    'enforces ADMIN-only user access for %s',
    async (role) => {
      users.findById.mockResolvedValue({ ...account, role });
      await request(app.getHttpServer())
        .get('/api/v1/users')
        .auth(token(), { type: 'bearer' })
        .expect(role === Role.ADMIN ? 200 : 403);
      expect(users.findAll).toHaveBeenCalledTimes(role === Role.ADMIN ? 1 : 0);
    },
  );
  describe.each(['village-names', 'name-origins'])(
    '%s review permissions',
    (resource) => {
      it.each(Object.values(Role))(
        'enforces review access for %s',
        async (role) => {
          users.findById.mockResolvedValue({ ...account, role });
          const allowed = [Role.ADMIN, Role.VERIFIER].includes(role);
          await request(app.getHttpServer())
            .patch('/api/v1/verification/' + resource + '/1/status')
            .auth(token(), { type: 'bearer' })
            .send({ status: 'VERIFIED' })
            .expect(allowed ? 200 : 403);
          const service =
            resource === 'village-names'
              ? reviews.verifyVillageName
              : reviews.verifyNameOrigin;
          expect(service).toHaveBeenCalledTimes(allowed ? 1 : 0);
          if (allowed)
            expect(service).toHaveBeenCalledWith('1', 'VERIFIED', '42');
        },
      );
    },
  );
  it.each([
    ['post', '/api/v1/users'],
    ['get', '/api/v1/users/43'],
    ['patch', '/api/v1/users/43/role'],
    ['patch', '/api/v1/users/43/status'],
  ] as const)(
    'blocks unauthorized %s %s before its handler',
    async (method, path) => {
      const response = await request(app.getHttpServer())
        [method](path)
        .expect(401);
      expect(response.body).toHaveProperty('path', path);
      expect(users.createUser).not.toHaveBeenCalled();
      expect(users.findOne).not.toHaveBeenCalled();
      expect(users.updateRole).not.toHaveBeenCalled();
      expect(users.updateStatus).not.toHaveBeenCalled();
    },
  );
});
