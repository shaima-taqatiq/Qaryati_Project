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

describe('Paginated user HTTP contract and current DB-backed guards (mocked persistence)', () => {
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
    findPaginated: jest.fn(),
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
    users.findPaginated.mockImplementation(async (query) => ({
      content: [],
      page: query.page,
      size: query.size,
      totalElements: 0,
      totalPages: 0,
    }));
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

  describe.each(['bearer', 'cookie'])('%s transport', (transport) => {
    it('routes paginated before :id, transforms strict filters and preserves legacy Array', async () => {
      const call = await authorize(
        request(app.getHttpServer()).get(
          '/api/v1/users/paginated?page=2&size=5&role=EDITOR&enabled=false&q=%20Needle%20&sort=id,asc',
        ),
        transport,
      );
      const response = await call.call.expect(200);
      expectPolicy(response);
      expect(response.body).toEqual({
        content: [],
        page: 2,
        size: 5,
        totalElements: 0,
        totalPages: 0,
      });
      expect(users.findPaginated).toHaveBeenCalledWith(
        expect.objectContaining({
          page: 2,
          size: 5,
          role: 'EDITOR',
          enabled: false,
          q: 'Needle',
          sort: 'id,asc',
        }),
      );
      expect(users.findOne).not.toHaveBeenCalled();
      const legacy = await authorize(
        request(app.getHttpServer()).get('/api/v1/users'),
        transport,
      );
      expect((await legacy.call.expect(200)).body).toEqual([]);
    });
    it('supplies page defaults and rejects duplicate/array/unknown/unsafe query values', async () => {
      const call = await authorize(
        request(app.getHttpServer()).get('/api/v1/users/paginated'),
        transport,
      );
      expect((await call.call.expect(200)).body).toMatchObject({
        page: 1,
        size: 20,
      });
      for (const query of [
        'page=1&page=2',
        'enabled=true&enabled=false',
        'q=a&q=b',
        'role=ADMIN&role=VIEWER',
        'sort=id,asc&sort=id,desc',
        'page[]=1',
        'unexpected=x',
        'constructor=x',
        '__proto__=x',
        'toString=x',
        'enabled=1',
        'page=9007199254740992',
        'page=1000002&size=1',
      ]) {
        users.findPaginated.mockClear();
        const invalid = await authorize(
          request(app.getHttpServer()).get('/api/v1/users/paginated?' + query),
          transport,
        );
        const response = await invalid.call.expect(400);
        expectPolicy(response);
        expect(response.body.code).toBe('VALIDATION_ERROR');
        expect(users.findPaginated).not.toHaveBeenCalled();
      }
    });
    it.each([Role.EDITOR, Role.VERIFIER, Role.VIEWER])(
      'rejects current %s role even with a stale ADMIN claim',
      async (role) => {
        const call = await authorize(
          request(app.getHttpServer()).get('/api/v1/users/paginated'),
          transport,
        );
        account.role = role;
        const response = await call.call.expect(403);
        expectPolicy(response);
        expect(response.body.code).toBe('FORBIDDEN');
        expect(users.findPaginated).not.toHaveBeenCalled();
      },
    );
    it('rejects a disabled account', async () => {
      const call = await authorize(
        request(app.getHttpServer()).get('/api/v1/users/paginated'),
        transport,
      );
      account.enabled = false;
      const response = await call.call.expect(401);
      expectPolicy(response);
      expect(users.findPaginated).not.toHaveBeenCalled();
    });
  });
  it('rejects requests without authentication', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/users/paginated')
      .expect(401);
    expectPolicy(response);
    expect(response.body.code).toBe('UNAUTHORIZED');
    expect(users.findPaginated).not.toHaveBeenCalled();
  });
});
