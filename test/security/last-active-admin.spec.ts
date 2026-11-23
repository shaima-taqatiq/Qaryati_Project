import { AccessSessionService } from '../../src/auth/sessions/access-session.service';
import { sessionStub } from '../helpers/access-session.stub';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, Repository } from 'typeorm';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module';
import { AccessTokenService } from '../../src/auth/access-token.service';
import { UsersService } from '../../src/users/users.service';
import { AppUser } from '../../src/users/entities/app-user.entity';
import { AuditLog } from '../../src/audit/entities/audit-log.entity';
import { AuditService } from '../../src/audit/audit.service';
import { Role } from '../../src/common/auth/role.enum';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';
import { RequestIdMiddleware } from '../../src/common/middleware/request-id.middleware';

describe('Last ADMIN HTTP contracts with real service/guards and mocked persistence', () => {
  let app: INestApplication,
    tokens: AccessTokenService,
    service: UsersService,
    audit: jest.Mock;
  let alternative: boolean, actor: AppUser;
  const actorId = '9007199254740992',
    targetId = '9007199254740993';
  beforeEach(async () => {
    alternative = false;
    actor = { id: actorId, role: Role.ADMIN, enabled: true } as AppUser;
    audit = jest.fn();
    const qb: any = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn(async () => ({
        id: targetId,
        role: Role.ADMIN,
        enabled: true,
      })),
      getExists: jest.fn(async () => alternative),
    };
    const repo = { createQueryBuilder: () => qb, update: jest.fn() };
    const manager = { query: jest.fn(), getRepository: () => repo };
    service = new UsersService(
      repo as unknown as Repository<AppUser>,
      {
        transaction: async (_isolation: any, callback: any) =>
          callback(manager),
      } as unknown as DataSource,
      { record: audit } as unknown as AuditService,
      { revokeAllWithin: jest.fn().mockResolvedValue(undefined) } as never,
    );
    // Simulates the existing Guard's earlier account read; PostgreSQL tests prove the real race.
    jest.spyOn(service, 'findById').mockImplementation(async () => actor);
    const secret = randomBytes(48).toString('hex');
    const module = await Test.createTestingModule({ imports: [AuthModule] })
      .overrideProvider(AccessSessionService)
      .useValue(sessionStub(service))
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
      })
      .overrideProvider(getRepositoryToken(AppUser))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      .overrideProvider(UsersService)
      .useValue(service)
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
    tokens = app.get(AccessTokenService);
  });
  afterEach(async () => {
    await app?.close();
  });
  it.each(['role', 'status'])(
    'returns safe 409 for %s removal after earlier authorization',
    async (kind) => {
      const response = await request(app.getHttpServer())
        .patch(`/api/v1/users/${targetId}/${kind}`)
        .auth(await tokens.issue(actor), { type: 'bearer' })
        .set('X-Request-Id', 'last-admin-conflict')
        .send(kind === 'role' ? { role: Role.VIEWER } : { enabled: false })
        .expect(409);
      expect(response.body).toMatchObject({
        code: 'CONFLICT',
        message: 'At least one enabled ADMIN account must remain',
        requestId: 'last-admin-conflict',
      });
      expect(response.headers['x-request-id']).toBe('last-admin-conflict');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(audit).not.toHaveBeenCalled();
    },
  );
  it('preserves self-management 403 rather than replacing it with 409', async () => {
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${actorId}/status`)
      .auth(await tokens.issue(actor), { type: 'bearer' })
      .send({ enabled: false })
      .expect(403);
    expect(audit).not.toHaveBeenCalled();
  });
  it.each([401, 403])(
    'preserves authorization rejection %s',
    async (status) => {
      const call = request(app.getHttpServer())
        .patch(`/api/v1/users/${targetId}/status`)
        .send({ enabled: false });
      if (status === 403) {
        actor = { ...actor, role: Role.VIEWER };
        call.auth(await tokens.issue(actor), { type: 'bearer' });
      }
      const response = await call.expect(status);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(audit).not.toHaveBeenCalled();
    },
  );
  it('preserves successful shape and safe exact identifiers', async () => {
    alternative = true;
    const response = await request(app.getHttpServer())
      .patch(`/api/v1/users/${targetId}/role`)
      .auth(await tokens.issue(actor), { type: 'bearer' })
      .send({ role: Role.EDITOR })
      .expect(200);
    expect(response.body).toEqual({
      id: targetId,
      role: 'EDITOR',
      enabled: true,
    });
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
