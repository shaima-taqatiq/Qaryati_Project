import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { randomBytes, randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module';
import { CsrfService } from '../../src/auth/csrf.service';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { UsersService } from '../../src/users/users.service';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuditReaderService } from '../../src/audit/audit-reader.service';
import { Role } from '../../src/common/auth/role.enum';
import { requestContext } from '../../src/common/context/request-context';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';
import { VerificationController } from '../../src/verification/verification.controller';
import { VerificationService } from '../../src/verification/verification.service';
import { VillageController } from '../../src/village/controllers/village.controller';
import { VillageService } from '../../src/village/services/village.service';
import { GovernorateController } from '../../src/village/controllers/governorate.controller';
import { GovernorateService } from '../../src/village/services/governorate.service';
import { LocalAuthorityController } from '../../src/village/controllers/local-authority.controller';
import { LocalAuthorityService } from '../../src/village/services/local-authority.service';
import { VillageNameController } from '../../src/village/controllers/village-name.controller';
import { VillageNameService } from '../../src/village/services/names/village-name.service';
import { NameOriginController } from '../../src/village/controllers/name-origin.controller';
import { NameOriginService } from '../../src/village/services/name-origins/name-origin.service';

describe('Browser authentication over HTTP with production guards (no database or browser)', () => {
  let app: INestApplication;
  let passwordHash: string;
  let verifyWork: jest.SpyInstance;
  let account: any;
  let observedRequestId: string | undefined;
  const origin = 'http://localhost:3000',
    password = randomBytes(24).toString('hex'),
    secret = randomBytes(48).toString('hex');
  const users = {
    findByEmailWithPassword: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
    createUser: jest.fn(),
    updateRole: jest.fn(),
    updateStatus: jest.fn(),
  };
  const reviews = { verifyVillageName: jest.fn(), verifyNameOrigin: jest.fn() },
    villages = { delete: jest.fn() };
  const build = async (
    settings: { enabled?: boolean; secure?: boolean } = {},
  ) => {
    const values: Record<string, string> = {
      JWT_SECRET: secret,
      NODE_ENV: 'test',
      BROWSER_AUTH_ENABLED: settings.enabled === false ? 'false' : 'true',
      BROWSER_AUTH_ALLOW_LOCAL_HTTP: settings.secure ? 'false' : 'true',
      BROWSER_AUTH_TRUSTED_ORIGINS: settings.secure
        ? 'https://localhost:3000'
        : origin,
      BROWSER_AUTH_CSRF_SECRET: randomBytes(48).toString('hex'),
    };
    const module = await Test.createTestingModule({
      imports: [AuthModule],
      controllers: [
        VerificationController,
        VillageController,
        GovernorateController,
        LocalAuthorityController,
        VillageNameController,
        NameOriginController,
      ],
      providers: [
        { provide: VerificationService, useValue: reviews },
        { provide: VillageService, useValue: villages },
        ...[
          GovernorateService,
          LocalAuthorityService,
          VillageNameService,
          NameOriginService,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(users))
      .overrideProvider(ConfigService)
      .useValue({ get: (key: string) => values[key] })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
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
      .overrideProvider(UsersService)
      .useValue(users)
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
  };
  beforeAll(async () => {
    passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  });
  beforeEach(async () => {
    jest.clearAllMocks();
    verifyWork = jest.spyOn(
      jest.requireActual<typeof argon2>('argon2'),
      'verify',
    );
    observedRequestId = undefined;
    account = {
      id: '42',
      username: 'browser_fixture',
      email: 'browser@example.test',
      role: Role.ADMIN,
      enabled: true,
      passwordHash,
    };
    users.findByEmailWithPassword.mockImplementation(async () => ({
      ...account,
    }));
    users.findById.mockImplementation(async () => ({ ...account }));
    users.findAll.mockResolvedValue([]);
    users.createUser.mockImplementation(async () => {
      observedRequestId = requestContext.getStore()?.requestId;
      return { id: '43', role: 'VIEWER', enabled: true };
    });
    users.updateRole.mockResolvedValue({ id: '43', role: 'EDITOR' });
    users.updateStatus.mockResolvedValue({ id: '43', enabled: false });
    reviews.verifyVillageName.mockResolvedValue({
      id: '1',
      dataStatus: 'VERIFIED',
    });
    reviews.verifyNameOrigin.mockResolvedValue({
      id: '1',
      dataStatus: 'VERIFIED',
    });
    await build();
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await app?.close();
  });
  const pairs = (res: any) =>
    (res.headers['set-cookie'] as string[]).map(
      (cookie) => cookie.split(';')[0],
    );
  const bootstrap = async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=login')
      .set('Origin', origin)
      .expect(200);
    return { cookie: pairs(res)[0], token: res.body.csrfToken };
  };
  const session = async () => {
    const pre = await bootstrap();
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Origin', origin)
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token)
      .send({ email: account.email, password })
      .expect(200);
    const cookies = pairs(res);
    return {
      res,
      cookies: cookies.join('; '),
      auth: cookies.find((x) => x.startsWith('qaryati_dev_access='))!,
      csrf: cookies.find((x) => x.startsWith('qaryati_dev_csrf='))!,
      token: res.body.csrfToken,
    };
  };
  const body = {
    username: 'new_fixture',
    email: 'new@example.test',
    password: 'synthetic-password-only',
    role: 'VIEWER',
  };
  it('returns safe JSON and HttpOnly cookies, with no JWT exposure', async () => {
    const state = await session();
    expect(Object.keys(state.res.body).sort()).toEqual([
      'csrfToken',
      'expires_in',
      'user',
    ]);
    expect(state.res.body.expires_in).toBe(900);
    expect(JSON.stringify(state.res.body)).not.toContain(
      state.auth.split('=')[1],
    );
    expect(state.res.headers['cache-control']).toBe('no-store');
    for (const cookie of state.res.headers['set-cookie']) {
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Lax');
      expect(cookie).toContain('Path=/');
      expect(cookie).not.toContain('Domain=');
    }
    expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(1);
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', state.cookies)
      .expect(200);
  });
  it('restores only a live Cookie session with safe current DB identity, expiry and no-store', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .expect(401);
    const state = await session();
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .expect(200);
    expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'user']);
    expect(res.body.user).toEqual({
      id: '42',
      username: account.username,
      email: account.email,
      role: account.role,
    });
    expect(Number.isSafeInteger(res.body.expiresAt)).toBe(true);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['set-cookie']).toBeUndefined();
    account.role = Role.VIEWER;
    const refreshed = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .expect(200);
    expect(refreshed.body.user.role).toBe(Role.VIEWER);
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .set('Cookie', state.cookies)
      .set('Authorization', 'Bearer invalid')
      .expect(401);
    const bearer = await app
      .get(AccessTokenService)
      .issue({ id: '42', role: Role.VIEWER });
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .set('Authorization', 'Bearer ' + bearer)
      .expect(401);
    account.enabled = false;
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/session')
      .set('Cookie', state.cookies)
      .expect(401);
  });
  it('issues session CSRF only for an active authenticated Cookie session', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=session')
      .set('Origin', origin)
      .expect(401);
    const state = await session();
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=session')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .expect(200);
    expect(res.body.csrfToken).not.toBe(state.token);
    expect(Object.keys(res.body)).toEqual(['csrfToken']);
  });
  it('preserves the actor and Request ID on an authorized write', async () => {
    const state = await session();
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', state.cookies)
      .set('Origin', origin)
      .set('X-CSRF-Token', state.token)
      .set('X-Request-Id', 'browser-write-correlation')
      .send(body)
      .expect(201);
    expect(users.createUser).toHaveBeenCalledWith(
      expect.objectContaining(body),
      '42',
    );
    expect(observedRequestId).toBe('browser-write-correlation');
  });
  it.each(['missing', 'forged', 'wrong-purpose', 'cross-session', 'expired'])(
    'rejects %s CSRF before writing',
    async (kind) => {
      const state = await session();
      let token = state.token,
        cookies = state.cookies;
      if (kind === 'forged')
        token = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
      if (kind === 'wrong-purpose') {
        const pre = await bootstrap();
        token = pre.token;
        cookies = state.auth + '; ' + pre.cookie;
      }
      if (kind === 'cross-session') {
        const other = await session();
        token = other.token;
        cookies = state.auth + '; ' + other.csrf;
      }
      if (kind === 'expired') {
        const claims = await app
          .get(AccessTokenService)
          .verifyBrowser(state.auth.split('=')[1]);
        token = app
          .get(CsrfService)
          .issue(
            'session',
            claims.jti,
            Math.floor(Date.now() / 1000) - 1,
          ).token;
        cookies = state.auth + '; qaryati_dev_csrf=' + token;
      }
      let call = request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', cookies)
        .set('Origin', origin);
      if (kind !== 'missing') call = call.set('X-CSRF-Token', token);
      const res = await call.send(body).expect(403);
      expect(users.createUser).not.toHaveBeenCalled();
      expect(JSON.stringify(res.body)).not.toContain(token);
    },
  );
  it.each([
    undefined,
    'null',
    'https://evil.example.test',
    'http://localhost:3000.evil.test',
    'http://localhost:3001',
  ])('rejects unsafe Origin %# on Cookie writes', async (value) => {
    const state = await session();
    let call = request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Cookie', state.cookies)
      .set('X-CSRF-Token', state.token);
    if (value !== undefined) call = call.set('Origin', value);
    await call.send(body).expect(403);
    expect(users.createUser).not.toHaveBeenCalled();
  });
  it.each(['missing', 'forged', 'wrong-purpose', 'expired', 'cross-session'])(
    'protects Login from %s CSRF',
    async (kind) => {
      const pre = await bootstrap();
      let token = pre.token,
        cookie = pre.cookie;
      if (kind === 'forged')
        token = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
      if (kind === 'wrong-purpose') {
        token = app
          .get(CsrfService)
          .issue('session', 'arbitrary-session').token;
        cookie = 'qaryati_dev_csrf=' + token;
      }
      if (kind === 'expired') {
        token = app
          .get(CsrfService)
          .issue('login', 'pre-auth', Math.floor(Date.now() / 1000) - 1).token;
        cookie = 'qaryati_dev_csrf=' + token;
      }
      if (kind === 'cross-session') token = (await bootstrap()).token;
      let call = request(app.getHttpServer())
        .post('/api/v1/auth/browser/login')
        .set('Origin', origin)
        .set('Cookie', cookie);
      if (kind !== 'missing') call = call.set('X-CSRF-Token', token);
      const res = await call
        .send({ email: account.email, password })
        .expect(403);
      expect(users.findByEmailWithPassword).not.toHaveBeenCalled();
      expect(verifyWork.mock.calls.length).toBe(0);
      expect(res.headers['set-cookie']).toBeUndefined();
    },
  );
  it.each([
    undefined,
    'null',
    'http://localhost:3000.evil.test',
    'https://evil.example.test',
  ])('protects Login from unsafe Origin %#', async (value) => {
    const pre = await bootstrap();
    let call = request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token);
    if (value !== undefined) call = call.set('Origin', value);
    await call.send({ email: account.email, password }).expect(403);
    expect(users.findByEmailWithPassword).not.toHaveBeenCalled();
    expect(verifyWork.mock.calls.length).toBe(0);
  });
  it('protects logout and rejects the revoked copied JWT', async () => {
    const state = await session();
    await request(app.getHttpServer())
      .post('/api/v1/auth/browser/logout')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .expect(403);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/logout')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .set('X-CSRF-Token', state.token)
      .expect(204);
    expect(res.text).toBe('');
    expect(res.headers['set-cookie']).toHaveLength(2);
    for (const cookie of res.headers['set-cookie'])
      expect(cookie).toContain('Expires=Thu, 01 Jan 1970');
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', state.auth)
      .expect(401);
  });
  it('rejects logout with untrusted Origin even with valid CSRF', async () => {
    const state = await session();
    await request(app.getHttpServer())
      .post('/api/v1/auth/browser/logout')
      .set('Origin', 'http://evil.example.test')
      .set('Cookie', state.cookies)
      .set('X-CSRF-Token', state.token)
      .expect(403);
  });
  it.each([
    'conflict',
    'bad-bearer-with-cookie',
    'browser-as-bearer',
    'bearer-as-cookie',
    'duplicate-cookie',
  ])('rejects credential confusion %s', async (kind) => {
    const state = await session(),
      bearer = await app
        .get(AccessTokenService)
        .issue({ id: '42', role: Role.ADMIN });
    let call = request(app.getHttpServer()).get('/api/v1/users');
    if (kind === 'conflict')
      call = call.set('Cookie', state.cookies).auth(bearer, { type: 'bearer' });
    if (kind === 'bad-bearer-with-cookie')
      call = call
        .set('Cookie', state.cookies)
        .auth('invalid', { type: 'bearer' });
    if (kind === 'browser-as-bearer')
      call = call.auth(state.auth.split('=')[1], { type: 'bearer' });
    if (kind === 'bearer-as-cookie')
      call = call.set('Cookie', 'qaryati_dev_access=' + bearer);
    if (kind === 'duplicate-cookie')
      call = call.set('Cookie', state.auth + '; ' + state.auth);
    await call.expect(401);
  });
  it.each([Role.EDITOR, Role.VERIFIER, Role.VIEWER])(
    'uses current database lookup role %s despite ADMIN claims',
    async (role) => {
      const state = await session();
      account.role = role;
      await request(app.getHttpServer())
        .get('/api/v1/audit-logs')
        .set('Cookie', state.cookies)
        .expect(403);
    },
  );
  it('rejects disabled accounts with an existing Cookie JWT', async () => {
    const state = await session();
    account.enabled = false;
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', state.cookies)
      .expect(401);
  });
  it('rejects expired Browser JWT before account lookup', async () => {
    const token = new JwtService({ secret }).sign(
      {
        sub: '42',
        role: 'ADMIN',
        aud: 'qaryati-browser',
        jti: randomUUID(),
        exp: Math.floor(Date.now() / 1000) - 1,
      },
      { algorithm: 'HS256' },
    );
    await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Cookie', 'qaryati_dev_access=' + token)
      .expect(401);
    expect(users.findById).not.toHaveBeenCalled();
  });
  it.each(['bearer-first', 'browser-first'])(
    'shares five login attempts across both methods: %s',
    async (order) => {
      const pre = await bootstrap();
      for (let i = 0; i < 5; i++) {
        const browser = (i % 2 === 0) === (order === 'browser-first');
        let call = request(app.getHttpServer())
          .post(browser ? '/api/v1/auth/browser/login' : '/api/v1/auth/login')
          .set('X-Forwarded-For', '192.0.2.' + i);
        if (browser)
          call = call
            .set('Origin', origin)
            .set('Cookie', pre.cookie)
            .set('X-CSRF-Token', pre.token);
        await call
          .send({ email: account.email, password: 'synthetic-wrong-password' })
          .expect(401);
      }
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/browser/login')
        .set('Origin', origin)
        .set('Cookie', pre.cookie)
        .set('X-CSRF-Token', pre.token)
        .send({ email: account.email, password })
        .expect(429);
      expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
      expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(5);
      expect(verifyWork.mock.calls.length).toBe(5);
    },
  );
  it('preserves legacy Login and Bearer writes without browser CSRF', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: account.email, password })
      .expect(200);
    expect(res.body.token_type).toBe('Bearer');
    expect(res.body.expires_in).toBe(900);
    expect(res.headers['set-cookie']).toBeUndefined();
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .auth(res.body.access_token, { type: 'bearer' })
      .send(body)
      .expect(201);
  });
  it('keeps new endpoints unavailable while disabled', async () => {
    await app.close();
    await build({ enabled: false });
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=login')
      .set('Origin', origin)
      .expect(404);
    await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .send({ email: account.email, password })
      .expect(404);
  });
  it('requires HTTPS and ignores forged proxy headers', async () => {
    await app.close();
    await build({ secure: true });
    await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf?purpose=login')
      .set('Origin', 'https://localhost:3000')
      .set('X-Forwarded-Proto', 'https')
      .expect(403);
  });
  it('rejects non-JSON Login with otherwise valid CSRF', async () => {
    const pre = await bootstrap();
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('X-Request-Id', 'login-media-type')
      .set('Origin', origin)
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token)
      .type('form')
      .send({ email: account.email, password })
      .expect(415);
    expect(response.body).toEqual({
      statusCode: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'JSON required',
      requestId: 'login-media-type',
      timestamp: expect.any(String),
      path: '/api/v1/auth/browser/login',
    });
    expect(response.headers['x-request-id']).toBe('login-media-type');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.pragma).toBe('no-cache');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(users.findByEmailWithPassword).not.toHaveBeenCalled();
    expect(verifyWork.mock.calls.length).toBe(0);
  });
  it.each([
    ['post', '/api/v1/users'],
    ['patch', '/api/v1/users/43/role'],
    ['patch', '/api/v1/users/43/status'],
    ['patch', '/api/v1/verification/village-names/1/status'],
    ['patch', '/api/v1/verification/name-origins/1/status'],
  ] as const)(
    'maps non-JSON cookie-authenticated %s %s to safe 415 without a mutation',
    async (method, path) => {
      const state = await session();
      const response = await request(app.getHttpServer())
        [method](path)
        .set('Cookie', state.cookies)
        .set('Origin', origin)
        .set('X-CSRF-Token', state.token)
        .set('X-Request-Id', 'cookie-media-type')
        .type('form')
        .send({ synthetic: 'value' })
        .expect(415);
      expect(response.body).toEqual({
        statusCode: 415,
        code: 'UNSUPPORTED_MEDIA_TYPE',
        message: 'JSON required',
        requestId: 'cookie-media-type',
        timestamp: expect.any(String),
        path,
      });
      expect(response.headers['x-request-id']).toBe('cookie-media-type');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers.pragma).toBe('no-cache');
      expect(response.headers['set-cookie']).toBeUndefined();
      for (const mutation of [
        users.createUser,
        users.updateRole,
        users.updateStatus,
        reviews.verifyVillageName,
        reviews.verifyNameOrigin,
      ])
        expect(mutation).not.toHaveBeenCalled();
      expect(JSON.stringify(response.body)).not.toContain(state.token);
      expect(JSON.stringify(response.body)).not.toContain(
        state.auth.split('=')[1],
      );
    },
  );
  it('permits bodyless DELETE after CSRF and role checks', async () => {
    const state = await session();
    await request(app.getHttpServer())
      .delete('/api/v1/villages/1')
      .set('Origin', origin)
      .set('Cookie', state.cookies)
      .set('X-CSRF-Token', state.token)
      .expect(204);
    expect(villages.delete).toHaveBeenCalledWith(1, '42');
  });
  it.each([
    ['post', '/api/v1/users'],
    ['patch', '/api/v1/users/43/role'],
    ['patch', '/api/v1/users/43/status'],
    ['patch', '/api/v1/verification/village-names/1/status'],
    ['patch', '/api/v1/verification/name-origins/1/status'],
    ['post', '/api/v1/villages'],
    ['put', '/api/v1/villages/1'],
    ['delete', '/api/v1/villages/1'],
    ['post', '/governorates'],
    ['put', '/governorates/1'],
    ['post', '/local-authorities'],
    ['put', '/local-authorities/1'],
    ['post', '/api/v1/villages/1/names'],
    ['put', '/api/v1/villages/1/names/1'],
    ['delete', '/api/v1/villages/1/names/1'],
    ['post', '/api/v1/villages/1/name-origins'],
    ['put', '/api/v1/villages/1/name-origins/1'],
  ])(
    'globally protects actual %s %s without changing its controller',
    async (method, path) => {
      const state = await session();
      await (request(app.getHttpServer()) as any)
        [method](path)
        .set('Origin', origin)
        .set('Cookie', state.cookies)
        .send({})
        .expect(403);
    },
  );
  it('counts successful browser login in the same Bearer login budget', async () => {
    await session();
    for (let i = 0; i < 4; i++)
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: account.email, password: 'synthetic-wrong-password' })
        .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: account.email, password })
      .expect(429);
    expect(users.findByEmailWithPassword).toHaveBeenCalledTimes(5);
    expect(verifyWork.mock.calls.length).toBe(5);
  });
  it('sets no browser credentials on invalid password', async () => {
    const pre = await bootstrap();
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Origin', origin)
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token)
      .send({ email: account.email, password: 'synthetic-wrong-password' })
      .expect(401);
    expect(res.headers['set-cookie']).toBeUndefined();
    expect(res.body).not.toHaveProperty('access_token');
  });
  it('sets no browser credentials for a disabled account', async () => {
    account.enabled = false;
    const pre = await bootstrap();
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Origin', origin)
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token)
      .send({ email: account.email, password })
      .expect(401);
    expect(res.headers['set-cookie']).toBeUndefined();
  });
  it('retains both verification endpoints with valid Cookie CSRF and current actor', async () => {
    const state = await session();
    for (const path of ['village-names', 'name-origins'])
      await request(app.getHttpServer())
        .patch('/api/v1/verification/' + path + '/1/status')
        .set('Origin', origin)
        .set('Cookie', state.cookies)
        .set('X-CSRF-Token', state.token)
        .send({ status: 'VERIFIED' })
        .expect(200);
    expect(reviews.verifyVillageName).toHaveBeenCalledWith(
      '1',
      'VERIFIED',
      '42',
    );
    expect(reviews.verifyNameOrigin).toHaveBeenCalledWith(
      '1',
      'VERIFIED',
      '42',
    );
  });
  it('does not reflect token material accidentally placed in browser query errors', async () => {
    const pre = await bootstrap();
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/browser/csrf')
      .query({ purpose: pre.token })
      .set('Origin', origin)
      .expect(400);
    expect(res.body.path).toBe('/api/v1/auth/browser/csrf');
    expect(JSON.stringify(res.body)).not.toContain(pre.token);
  });
  it('does not reflect copied JWTs in Cookie-authenticated error query strings', async () => {
    const state = await session();
    const raw = state.auth.split('=')[1];
    const res = await request(app.getHttpServer())
      .post('/api/v1/users')
      .query({ accidentalToken: raw })
      .set('Cookie', state.cookies)
      .set('Origin', origin)
      .send(body)
      .expect(403);
    expect(res.body.path).toBe('/api/v1/users');
    expect(JSON.stringify(res.body)).not.toContain(raw);
  });
  it('sanitizes unexpected Argon2 failures as 500 without issuing browser credentials', async () => {
    const pre = await bootstrap();
    verifyWork.mockRejectedValue(new Error('synthetic-native-error'));
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/browser/login')
      .set('Origin', origin)
      .set('Cookie', pre.cookie)
      .set('X-CSRF-Token', pre.token)
      .set('X-Request-Id', 'timing-operational-error')
      .send({ email: account.email, password })
      .expect(500);
    expect(response.body.code).toBe('INTERNAL_SERVER_ERROR');
    expect(response.body.message).toBe('Internal server error');
    expect(response.body.requestId).toBe('timing-operational-error');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(Object.hasOwn(response.body, 'access_token')).toBe(false);
    expect(
      JSON.stringify(response.body).includes('synthetic-native-error'),
    ).toBe(false);
    expect(verifyWork.mock.calls.length).toBe(1);
  });
});
