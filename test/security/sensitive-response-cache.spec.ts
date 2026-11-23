import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import {
  Controller,
  Get,
  Header,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { CsrfService } from '../../src/auth/csrf.service';
import { UsersService } from '../../src/users/users.service';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuditReaderService } from '../../src/audit/audit-reader.service';
import { Role } from '../../src/common/auth/role.enum';
import { Public } from '../../src/common/auth/public.decorator';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';
import { VerificationController } from '../../src/verification/verification.controller';
import { VerificationService } from '../../src/verification/verification.service';

@Controller('cache-probe')
class CacheProbeController {
  @Get()
  @Public()
  @Header('Cache-Control', 'public, max-age=60')
  get() {
    return { unchanged: true };
  }
}

describe('Sensitive HTTP responses with production guards (no database)', () => {
  let app: INestApplication;
  let account: AppUser;
  let hash: string;
  const password = randomBytes(24).toString('hex');
  const origin = 'http://127.0.0.1:43119';
  const credentials = {
    username: 'cache_fixture',
    email: 'cache@example.test',
    password,
    role: 'VIEWER',
  };
  const users = {
    findByEmailWithPassword: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    createUser: jest.fn(),
    updateRole: jest.fn(),
    updateStatus: jest.fn(),
  };
  beforeAll(async () => {
    hash = await argon2.hash(password, { type: argon2.argon2id });
  });
  beforeEach(async () => {
    jest.clearAllMocks();
    account = {
      id: '42',
      username: 'cache_admin',
      email: credentials.email,
      role: Role.ADMIN,
      enabled: true,
      passwordHash: hash,
    } as AppUser;
    users.findByEmailWithPassword.mockImplementation(async () => account);
    users.findById.mockImplementation(async () => account);
    users.findAll.mockResolvedValue([]);
    users.findOne.mockResolvedValue({ id: '43', role: Role.VIEWER });
    users.createUser.mockResolvedValue({ id: '43', role: Role.VIEWER });
    users.updateRole.mockResolvedValue({ id: '43', role: Role.EDITOR });
    users.updateStatus.mockResolvedValue({ id: '43', enabled: false });
    const settings: Record<string, string> = {
      JWT_SECRET: randomBytes(48).toString('hex'),
      NODE_ENV: 'test',
      BROWSER_AUTH_ENABLED: 'true',
      BROWSER_AUTH_ALLOW_LOCAL_HTTP: 'true',
      BROWSER_AUTH_TRUSTED_ORIGINS: origin,
      BROWSER_AUTH_CSRF_SECRET: randomBytes(48).toString('hex'),
    };
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [VerificationController, CacheProbeController],
      providers: [
        {
          provide: VerificationService,
          useValue: {
            verifyVillageName: jest
              .fn()
              .mockResolvedValue({ id: '1', dataStatus: 'VERIFIED' }),
            verifyNameOrigin: jest
              .fn()
              .mockResolvedValue({ id: '1', dataStatus: 'VERIFIED' }),
          },
        },
      ],
    })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(users))
      .overrideProvider(ConfigService)
      .useValue({ get: (key: string) => settings[key] })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(UsersService)
      .useValue(users)
      .overrideProvider(AuditReaderService)
      .useValue({
        findAll: jest.fn().mockResolvedValue({
          content: [],
          page: 1,
          size: 20,
          totalElements: 0,
          totalPages: 0,
        }),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    const middleware = new RequestIdMiddleware();
    app.use(middleware.use.bind(middleware));
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
  });
  const expectPolicy = (response: request.Response) => {
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.pragma).toBe('no-cache');
    expect(response.headers.expires).toBeUndefined();
  };
  const authorize = async (call: request.Test, transport: string) => {
    const tokens = app.get(AccessTokenService);
    if (transport === 'bearer')
      return {
        call: call.auth(await tokens.issue(account), { type: 'bearer' }),
      };
    const token = await tokens.issueBrowser(account);
    const claims = await tokens.verifyBrowser(token);
    const csrf = app.get(CsrfService).issue('session', claims.jti, claims.exp);
    return {
      call: call
        .set(
          'Cookie',
          `qaryati_dev_access=${token}; qaryati_dev_csrf=${csrf.token}`,
        )
        .set('Origin', origin)
        .set('X-CSRF-Token', csrf.token),
    };
  };

  describe.each(['bearer', 'cookie'])('%s authentication', (transport) => {
    it.each([
      ['get', '/api/v1/users', undefined, 200],
      ['get', '/api/v1/users/43', undefined, 200],
      ['post', '/api/v1/users', credentials, 201],
      ['patch', '/api/v1/users/43/role', { role: 'EDITOR' }, 200],
      ['patch', '/api/v1/users/43/status', { enabled: false }, 200],
      [
        'patch',
        '/api/v1/verification/village-names/1/status',
        { status: 'VERIFIED' },
        200,
      ],
      [
        'patch',
        '/api/v1/verification/name-origins/1/status',
        { status: 'VERIFIED' },
        200,
      ],
      ['get', '/api/v1/audit-logs', undefined, 200],
    ] as const)(
      'protects successful %s %s',
      async (method, path, body, status) => {
        const call = request(app.getHttpServer())[method](path);
        if (body) call.send(body);
        const authorized = await authorize(call, transport);
        const response = await authorized.call.expect(status);
        expectPolicy(response);
        expect(response.headers['x-request-id']).toBeDefined();
      },
    );
    it('protects forbidden and validation error responses without changing status or JSON', async () => {
      const forbidden = await authorize(
        request(app.getHttpServer()).get('/api/v1/audit-logs'),
        transport,
      );
      account.role = Role.VIEWER;
      const response = await forbidden.call.expect(403);
      expectPolicy(response);
      expect(response.body).toMatchObject({
        statusCode: 403,
        code: 'FORBIDDEN',
      });
      account.role = Role.ADMIN;
      const invalid = await authorize(
        request(app.getHttpServer()).get(
          '/api/v1/audit-logs?from=2026-11-20T00:00:00%2B16:00',
        ),
        transport,
      );
      const validation = await invalid.call.expect(400);
      expectPolicy(validation);
      expect(validation.body.code).toBe('VALIDATION_ERROR');
    });
  });
  it.each([
    '/api/v1/users',
    '/api/v1/audit-logs',
    '/api/v1/verification/village-names/1/status',
  ])('protects unauthenticated rejection for %s', async (path) => {
    const call = path.includes('verification')
      ? request(app.getHttpServer()).patch(path).send({ status: 'VERIFIED' })
      : request(app.getHttpServer()).get(path);
    const response = await call.expect(401);
    expectPolicy(response);
    expect(response.body.code).toBe('UNAUTHORIZED');
  });
  it('protects malformed JSON rejected before guards and leaves unrelated responses alone', async () => {
    const bad = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    expectPolicy(bad);
    expect(bad.body.code).toBe('VALIDATION_ERROR');
    const probe = await request(app.getHttpServer())
      .get('/cache-probe')
      .expect(200);
    expect(probe.headers['cache-control']).toBe('public, max-age=60');
    expect(probe.headers.pragma).toBeUndefined();
  });
  it('protects Bearer login success, credential errors and the unchanged fifth-attempt budget', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: credentials.email, password })
      .expect(200);
    expectPolicy(login);
    expect(login.body.token_type).toBe('Bearer');
    expect(login.headers['set-cookie']).toBeUndefined();
    for (let i = 0; i < 4; i++)
      expectPolicy(
        await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({
            email: credentials.email,
            password: 'synthetic-wrong-password',
          })
          .expect(401),
      );
    const limited = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: credentials.email, password })
      .expect(429);
    expectPolicy(limited);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
  });
  it('preserves browser CSRF cookies and expiry while protecting login, session-CSRF and logout', async () => {
    const pairs = (response: request.Response) =>
      (response.headers['set-cookie'] as unknown as string[]).map(
        (c) => c.split(';')[0],
      );
    const pre = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=login')
      .set('Origin', origin)
      .expect(200);
    expectPolicy(pre);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Origin', origin)
      .set('Cookie', pairs(pre))
      .set('X-CSRF-Token', pre.body.csrfToken)
      .send({ email: credentials.email, password })
      .expect(200);
    expectPolicy(login);
    expect(login.body).not.toHaveProperty('access_token');
    const cookies = login.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(2);
    for (const cookie of cookies) {
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
    }
    const session = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=session')
      .set('Origin', origin)
      .set('Cookie', pairs(login))
      .expect(200);
    expectPolicy(session);
    const missing = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/logout')
      .set('Origin', origin)
      .set('Cookie', pairs(login))
      .expect(403);
    expectPolicy(missing);
    const combined = [
      ...pairs(login).filter((c) => c.startsWith('qaryati_dev_access=')),
      ...pairs(session),
    ];
    const logout = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/logout')
      .set('Origin', origin)
      .set('Cookie', combined)
      .set('X-CSRF-Token', session.body.csrfToken)
      .expect(204);
    expectPolicy(logout);
    expect(
      (logout.headers['set-cookie'] as unknown as string[]).every((c) =>
        c.includes('Expires=Thu, 01 Jan 1970'),
      ),
    ).toBe(true);
  });
});
