import { randomUUID } from 'node:crypto';
import { AccessSessionService } from './sessions/access-session.service';
import { sessionStub } from '../../test/helpers/access-session.stub';
import { UnauthorizedException, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { AuthModule } from './auth.module';
import { AuthService } from './auth.service';
import { loginRateLimitOptions } from './login-rate-limit.config';
import { AuditLog } from '../audit/entities/audit-log.entity';
import { AppUser } from '../users/entities/app-user.entity';
import { UsersService } from '../users/users.service';
import { HttpExceptionFilter } from '../common/filters/http-exception.filter';

describe('Login-only throttling with the production AuthModule', () => {
  let app: INestApplication;
  const login = jest.fn();
  const body = {
    email: 'rate@example.test',
    password: 'not-a-real-account-password',
  };
  beforeEach(async () => {
    login
      .mockReset()
      .mockRejectedValue(new UnauthorizedException('Invalid credentials'));
    const values: Record<string, string | number> = {
      JWT_SECRET: randomBytes(48).toString('hex'),
      LOGIN_RATE_LIMIT: 3,
      LOGIN_RATE_LIMIT_WINDOW_MS: 60000,
    };
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub({}))
      .overrideProvider(ConfigService)
      .useValue({ get: (key: string) => values[key] })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(AuthService)
      .useValue({ login })
      .overrideProvider(UsersService)
      .useValue({
        findById: jest
          .fn()
          .mockResolvedValue({ id: '42', role: 'ADMIN', enabled: true }),
        findAll: jest.fn().mockResolvedValue([]),
      })
      .compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });
  afterEach(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });
  const send = () =>
    request(app.getHttpServer()).post('/api/v1/auth/login').send(body);

  it('permits exactly the configured attempts, then returns 429 with Retry-After and the standard error envelope', async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const allowed = await send().expect(401);
      expect(allowed.headers['x-ratelimit-limit']).toBe('3');
    }
    const denied = await send().expect(429);
    expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
    expect(denied.body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
      message: 'Too many login attempts. Please try again later.',
      path: '/api/v1/auth/login',
    });
    expect(denied.body).toHaveProperty('timestamp');
    expect(denied.body).toHaveProperty('requestId');
    const document = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../docs/authentication-users-verification.openapi.json',
        ),
        'utf8',
      ),
    );
    const documented =
      document.paths['/api/v1/auth/login'].post.responses['429'];
    const example = documented.content['application/json'].example;
    expect(denied.body).toMatchObject({
      statusCode: example.statusCode,
      code: example.code,
      message: example.message,
      path: example.path,
    });
    expect(document.components.schemas.ApiError.properties.code.enum).toContain(
      denied.body.code,
    );
    const retrySeconds = Number(denied.headers['retry-after']);
    expect(Number.isInteger(retrySeconds)).toBe(true);
    expect(retrySeconds).toBeGreaterThanOrEqual(
      documented.headers['Retry-After'].schema.minimum,
    );
    expect(retrySeconds).toBeLessThanOrEqual(60);
    expect(login).toHaveBeenCalledTimes(3);
  });
  it('counts successful login requests as well as failures', async () => {
    login.mockResolvedValue({ token_type: 'Bearer' });
    for (let attempt = 0; attempt < 3; attempt++) await send().expect(200);
    await send().expect(429);
    expect(login).toHaveBeenCalledTimes(3);
  });
  it('gives each account its own budget from the same IP', async () => {
    for (let attempt = 0; attempt < 3; attempt++) await send().expect(401);
    await send().expect(429);
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ ...body, email: 'colleague@example.test' })
      .expect(401);
    expect(login).toHaveBeenCalledTimes(4);
  });
  it('normalizes the email, so case and spaces do not open a new budget', async () => {
    for (const email of [' RATE@example.test', 'Rate@Example.Test ', 'rate@EXAMPLE.test'])
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ ...body, email })
        .expect(401);
    await send().expect(429);
    expect(login).toHaveBeenCalledTimes(3);
  });
  it('caps attempts across accounts per IP, and forged X-Forwarded-For does not reset it', async () => {
    // LOGIN_RATE_LIMIT=3 here, so the default per-IP cap is 12.
    for (let attempt = 0; attempt < 12; attempt++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '192.0.2.' + (attempt + 1))
        .send({ ...body, email: 'different_' + attempt + '@example.test' })
        .expect(401);
    }
    const denied = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', '198.51.100.22')
      .send({ ...body, email: 'another@example.test' })
      .expect(429);
    expect(Number(denied.headers['retry-after'])).toBeGreaterThan(0);
    expect(denied.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    expect(login).toHaveBeenCalledTimes(12);
  });
  it('accepts requests again after the block expires, without real sleeps', async () => {
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    for (let attempt = 0; attempt < 3; attempt++) await send().expect(401);
    await send().expect(429);
    clock.mockReturnValue(start + 60001);
    await send().expect(401);
    expect(login).toHaveBeenCalledTimes(4);
  });
  it('does not throttle protected user reads after the login budget is exhausted', async () => {
    for (let attempt = 0; attempt < 3; attempt++) await send().expect(401);
    await send().expect(429);
    const token = app
      .get(JwtService)
      .sign({ sub: '42', role: 'ADMIN', jti: randomUUID() });
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await request(app.getHttpServer())
        .get('/api/v1/users')
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect(result.headers['x-ratelimit-limit']).toBeUndefined();
    }
  });
  it('enforces the cap under concurrent attempts', async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => send()));
    expect(results.filter((response) => response.status === 401)).toHaveLength(
      3,
    );
    expect(results.filter((response) => response.status === 429)).toHaveLength(
      5,
    );
    expect(login).toHaveBeenCalledTimes(3);
  });
});

describe('Fail-closed login rate configuration', () => {
  const config = (values: Record<string, unknown>) =>
    ({ get: (key: string) => values[key] }) as ConfigService;
  it('defaults to five requests per account and twenty per IP each minute', () => {
    expect(loginRateLimitOptions(config({}))).toMatchObject({
      throttlers: [
        { limit: 5, ttl: 60000 },
        { name: 'ip', limit: 20, ttl: 60000 },
      ],
    });
  });
  it.each(['0', '-1', 'NaN', '1.5', '', '4001'])(
    'rejects an invalid per-IP cap (%s)',
    (cap) => {
      expect(() =>
        loginRateLimitOptions(config({ LOGIN_RATE_LIMIT_PER_IP: cap })),
      ).toThrow('LOGIN_RATE_LIMIT_PER_IP');
    },
  );
  it('rejects a per-IP cap below the per-account limit', () => {
    expect(() =>
      loginRateLimitOptions(
        config({ LOGIN_RATE_LIMIT: 3, LOGIN_RATE_LIMIT_PER_IP: 2 }),
      ),
    ).toThrow('LOGIN_RATE_LIMIT_PER_IP');
  });
  it.each(['0', '-1', 'NaN', '1.5', '', '1001'])(
    'rejects an invalid limit (%s)',
    (limit) => {
      expect(() =>
        loginRateLimitOptions(config({ LOGIN_RATE_LIMIT: limit })),
      ).toThrow('LOGIN_RATE_LIMIT');
    },
  );
  it.each(['0', '-10', 'NaN', '1.5', '', '86400001'])(
    'rejects an invalid window (%s)',
    (window) => {
      expect(() =>
        loginRateLimitOptions(config({ LOGIN_RATE_LIMIT_WINDOW_MS: window })),
      ).toThrow('LOGIN_RATE_LIMIT_WINDOW_MS');
    },
  );
  const isolated = {
    NODE_ENV: 'test',
    QARYATI_ISOLATED_TESTS: 'true',
    DB_HOST: '127.0.0.1',
    DB_DATABASE: 'qaryati_person2_isolated',
  };
  it.each([
    { LOGIN_RATE_LIMIT: 100 },
    { LOGIN_RATE_LIMIT_WINDOW_MS: 1000 },
    { LOGIN_RATE_LIMIT_PER_IP: 21 },
    { ...isolated, LOGIN_RATE_LIMIT_PER_IP: 21, NODE_ENV: 'production' },
    { ...isolated, LOGIN_RATE_LIMIT: 100, NODE_ENV: 'production' },
    { ...isolated, LOGIN_RATE_LIMIT: 100, QARYATI_ISOLATED_TESTS: 'false' },
    { ...isolated, LOGIN_RATE_LIMIT: 100, DB_HOST: 'database.example.test' },
    { ...isolated, LOGIN_RATE_LIMIT: 100, DB_DATABASE: 'qaryati' },
    { ...isolated, LOGIN_RATE_LIMIT: 100, DB_HOST: undefined },
  ])(
    'rejects relaxed protection outside the explicit isolated profile (%#)',
    (values) => {
      expect(() => loginRateLimitOptions(config(values))).toThrow(
        'NODE_ENV=test',
      );
    },
  );
  it('permits relaxed limits only with all disposable-profile checks satisfied', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1']) {
      for (const database of [
        'qaryati_person2_isolated',
        'qaryati_isolated_aabbccdd00112233',
      ]) {
        expect(
          loginRateLimitOptions(
            config({
              ...isolated,
              DB_HOST: host,
              DB_DATABASE: database,
              LOGIN_RATE_LIMIT: 100,
              LOGIN_RATE_LIMIT_WINDOW_MS: 1000,
            }),
          ),
        ).toMatchObject({
          throttlers: [
            { limit: 100, ttl: 1000 },
            { name: 'ip', limit: 400, ttl: 1000 },
          ],
        });
      }
    }
  });
  it('allows stricter production protection without any test marker', () => {
    expect(
      loginRateLimitOptions(
        config({
          NODE_ENV: 'production',
          LOGIN_RATE_LIMIT: 3,
          LOGIN_RATE_LIMIT_WINDOW_MS: 120000,
        }),
      ),
    ).toMatchObject({
      throttlers: [
        { limit: 3, ttl: 120000 },
        { name: 'ip', limit: 12, ttl: 120000 },
      ],
    });
  });
});
