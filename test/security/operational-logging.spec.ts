import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import {
  MiddlewareConsumer,
  Module,
  NestModule,
  ValidationPipe,
  type INestApplication,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { get } from 'node:http';
import { randomBytes } from 'node:crypto';
import { AuthModule } from '../../src/auth/auth.module';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { UsersService } from '../../src/users/users.service';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuditService } from '../../src/audit/audit.service';
import { Role } from '../../src/common/auth/role.enum';
import { CommonLoggingModule } from '../../src/common/logging/common-logging.module';
import { OperationalLoggerService } from '../../src/common/logging/operational-logger.service';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';

@Module({ imports: [CommonLoggingModule, AuthModule] })
class LoggingFixtureModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
describe('Operational logging with production guards and module DI (no database)', () => {
  let app: INestApplication,
    logger: OperationalLoggerService,
    tokens: AccessTokenService;
  let records: Record<string, unknown>[], auditRecord: jest.Mock;
  let onRecord: ((record: Record<string, unknown>) => void) | undefined;
  const account = {
    id: '9007199254740993',
    username: 'logging_admin',
    email: 'logging@example.test',
    role: Role.ADMIN,
    enabled: true,
  } as AppUser;
  const users = {
    findById: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    findByEmailWithPassword: jest.fn(),
  };
  beforeEach(async () => {
    records = [];
    onRecord = undefined;
    auditRecord = jest.fn();
    const capture = (line: string) => {
      const record = JSON.parse(line);
      records.push(record);
      onRecord?.(record);
    };
    logger = new OperationalLoggerService({
      log: capture,
      warn: capture,
      error: capture,
    });
    users.findById.mockReset().mockResolvedValue(account);
    users.findAll.mockReset().mockResolvedValue([]);
    users.findOne.mockReset().mockResolvedValue(account);
    const settings: Record<string, string> = {
      JWT_SECRET: randomBytes(48).toString('hex'),
    };
    const module = await Test.createTestingModule({
      imports: [LoggingFixtureModule],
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
      .overrideProvider(AuditService)
      .useValue({ record: auditRecord })
      .overrideProvider(OperationalLoggerService)
      .useValue(logger)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    app.useGlobalFilters(
      new HttpExceptionFilter(app.get(OperationalLoggerService)),
    );
    await app.listen(0, '127.0.0.1');
    tokens = app.get(AccessTokenService);
  });
  afterEach(async () => {
    expect(auditRecord).not.toHaveBeenCalled();
    await app?.close();
  });
  const completion = (id: string) =>
    records.filter(
      (r) => r.requestId === id && String(r.event).startsWith('http.request.'),
    );
  it.each([
    ['logout', 'auth.bearer.logout'],
    ['logout-all', 'auth.logout-all'],
  ])(
    'records one fixed completion for %s without persistent Audit',
    async (path, operation) => {
      const id = 'session-log-' + path;
      await request(app.getHttpServer())
        .post('/api/v1/auth/' + path)
        .auth(await tokens.issue(account), { type: 'bearer' })
        .set('X-Request-Id', id)
        .expect(204);
      const events = completion(id);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ operation, statusCode: 204 });
      expect(auditRecord).not.toHaveBeenCalled();
    },
  );
  it('keeps 401, envelope, Request ID, no-store and one event', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('X-Request-Id', 'reject-1')
      .expect(401);
    expect(response.body).toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      requestId: 'reject-1',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toBe('reject-1');
    expect(completion('reject-1')).toHaveLength(1);
  });
  it('logs early JSON-parser errors once without creating a different correlation contract', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Content-Type', 'application/json')
      .send('{broken')
      .expect(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(
      records.filter((r) => r.event === 'http.request.completed'),
    ).toHaveLength(1);
    expect(JSON.stringify(records)).not.toContain('broken');
  });
  it('keeps current database-role enforcement and 403', async () => {
    users.findById.mockResolvedValue({ ...account, role: Role.VIEWER });
    const token = await tokens.issue(account);
    const response = await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(token, { type: 'bearer' })
      .set('X-Request-Id', 'forbidden-1')
      .expect(403);
    expect(response.body.code).toBe('FORBIDDEN');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(completion('forbidden-1')).toHaveLength(1);
  });
  it('keeps the actual shared 5-attempt login limiter and 429 headers', async () => {
    for (let n = 0; n < 5; n++)
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({})
        .expect(400);
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Request-Id', 'limited-1')
      .send({})
      .expect(429);
    expect(response.body.code).toBe('TOO_MANY_REQUESTS');
    expect(response.headers['retry-after']).toBeDefined();
    expect(response.headers['cache-control']).toBe('no-store');
    expect(completion('limited-1')).toHaveLength(1);
  });
  it('keeps 500 safe and emits fixed diagnostics without raw error data', async () => {
    users.findAll.mockRejectedValueOnce(
      new Error('PRIVATE_SQL_PASSWORD\r\nforged-event'),
    );
    const response = await request(app.getHttpServer())
      .get('/api/v1/users?token=PRIVATE_QUERY')
      .auth(await tokens.issue(account), { type: 'bearer' })
      .set('X-Request-Id', 'error-1')
      .expect(500);
    expect(response.body).toMatchObject({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'error-1',
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(completion('error-1')).toHaveLength(1);
    expect(records.filter((r) => r.event === 'http.server_error')).toHaveLength(
      1,
    );
    expect(JSON.stringify(records)).not.toMatch(
      /PRIVATE|forged-event|stack|authorization|password/i,
    );
  });
  it('does not log headers, credentials, bodies, query, user identity or raw paths', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/users?private=PRIVATE_QUERY')
      .auth(await tokens.issue(account), { type: 'bearer' })
      .set('Cookie', 'unrelated=PRIVATE_COOKIE')
      .set('X-Request-Id', 'injected.with.dots')
      .send({ email: 'private@example.test', password: 'PRIVATE_BODY' })
      .expect(400);
    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(records).toHaveLength(1);
    expect(JSON.stringify(records)).not.toMatch(
      /PRIVATE|example\.test|injected|\/api\//,
    );
  });
  it('isolates concurrent IDs without adding audit writes', async () => {
    const token = await tokens.issue(account);
    await Promise.all(
      ['parallel-a', 'parallel-b'].map((id) =>
        request(app.getHttpServer())
          .get('/api/v1/users')
          .auth(token, { type: 'bearer' })
          .set('X-Request-Id', id)
          .expect(200),
      ),
    );
    for (const id of ['parallel-a', 'parallel-b'])
      expect(completion(id)).toHaveLength(1);
  });
  it('does not change responses even if the injected logger methods throw', async () => {
    jest.spyOn(logger, 'completed').mockImplementation(() => {
      throw Error('PRIVATE_SINK');
    });
    jest.spyOn(logger, 'serverError').mockImplementation(() => {
      throw Error('PRIVATE_SINK');
    });
    users.findAll.mockRejectedValueOnce(new Error('failure'));
    const response = await request(app.getHttpServer())
      .get('/api/v1/users')
      .auth(await tokens.issue(account), { type: 'bearer' })
      .expect(500);
    expect(response.body.message).toBe('Internal server error');
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it('does not observe teammate or documentation paths', async () => {
    await request(app.getHttpServer()).get('/api/v1/villages').expect(404);
    await request(app.getHttpServer()).get('/api/docs').expect(404);
    expect(records).toEqual([]);
  });
  it('logs an actual aborted connection once, without inventing HTTP 499', async () => {
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    users.findOne.mockImplementationOnce(async () => {
      entered();
      await held;
      return account;
    });
    const token = await tokens.issue(account);
    const closed = new Promise<void>((resolve) => {
      onRecord = (record) => {
        if (
          record.requestId === 'aborted-1' &&
          record.event === 'http.request.closed'
        )
          resolve();
      };
    });
    const client = get((await app.getUrl()) + '/api/v1/users/42', {
      headers: {
        Authorization: 'Bearer ' + token,
        'X-Request-Id': 'aborted-1',
      },
    });
    client.on('error', () => {});
    try {
      await started;
      client.destroy();
      await closed;
    } finally {
      client.destroy();
      release();
    }
    expect(completion('aborted-1')).toHaveLength(1);
    expect(completion('aborted-1')[0].statusCode).toBeNull();
  });
});
